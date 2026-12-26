// Firestore rules tests. These run against the real rules engine (the Firestore emulator),
// not against a reading of the file.
//
//   npm install
//   npm run test:rules
//
// Every case below is one thing the deployed rules must allow or refuse.

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where,
  Timestamp
} from 'firebase/firestore';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

const env = await initializeTestEnvironment({
  projectId: 'demo-enigma',
  firestore: { rules, host: '127.0.0.1', port: 8090 }
});

const ADMIN = 'admin-uid';
const A = 'member-a-uid';
const B = 'member-b-uid';
const G1 = 'group-one';
const G2 = 'group-two';
const INV_A = 'invite-for-a';
const INV_B = 'invite-for-b';
const INV_OLD = 'invite-expired';

const future = () => Timestamp.fromMillis(Date.now() + 3600 * 1000);
const past = () => Timestamp.fromMillis(Date.now() - 3600 * 1000);
const now = () => Timestamp.now();

function invite(groupId, expiresAt, name) {
  return {
    v: 2,
    groupId,
    displayName: name,
    createdAt: now(),
    expiresAt,
    codeSalt: 'c2FsdA==',
    codeIterations: 310000,
    keyWrapGroupUser: 'gw',
    keyWrapGroupUserIv: 'gi',
    keyWrapPrivateUser: 'pw',
    keyWrapPrivateUserIv: 'pi',
    keyWrapPrivateAdmin: 'pa'
  };
}

function message(sender, senderUid, extra = {}) {
  return { sender, senderUid, senderName: 'x', ct: 'Y3Q=', iv: 'aXY=', v: 2, sentAt: now(), seen: false, ...extra };
}

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN), { email: 'a7med.mo.gamal@gmail.com' });
  await setDoc(doc(db, 'adminKeys', 'main'), {
    v: 2, alg: 'RSA-OAEP-256', publicKeySpki: 'spki', privateKeyCiphertext: 'ct', privateKeyIv: 'iv',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: 'c2FsdA==' }, fingerprint: 'abc', createdAt: now()
  });
  for (const g of [G1, G2]) {
    await setDoc(doc(db, 'groups', g), {
      v: 2, alg: 'RSA-OAEP-256', name: g, createdAt: now(), disappearOnReply: false, lastMessageAt: null,
      keyWrapAdmin: 'wrapped-' + g
    });
    await setDoc(doc(db, 'groups', g, 'messages', 'm1'), message('admin', ADMIN));
  }
  await setDoc(doc(db, 'invites', INV_A), invite(G1, future(), 'A'));
  await setDoc(doc(db, 'invites', INV_B), invite(G2, future(), 'B'));
  await setDoc(doc(db, 'invites', INV_OLD), invite(G1, past(), 'old'));
  // legacy v1 data
  await setDoc(doc(db, 'chats', 'old-chat'), { displayName: 'old', codeHash: 'h', serverSecret: 's' });
  await setDoc(doc(db, 'chats', 'old-chat', 'messages', 'om1'), { sender: 'user', ciphertext: 'c', iv: 'i', tag: 't' });
});

const anon = env.unauthenticatedContext().firestore();
const asA = env.authenticatedContext(A).firestore();
const asB = env.authenticatedContext(B).firestore();
const asAdmin = env.authenticatedContext(ADMIN).firestore();
const asNobody = env.authenticatedContext('random-signed-in-uid').firestore();

const results = [];
async function expect(name, mode, fn) {
  try {
    if (mode === 'allow') await assertSucceeds(fn());
    else await assertFails(fn());
    results.push(['PASS', name]);
  } catch (e) {
    results.push(['FAIL', name + ' — ' + (e.message || e)]);
  }
}

/* ---------- no token at all ---------- */
await expect('no token: cannot read a group', 'deny', () => getDoc(doc(anon, 'groups', G1)));
await expect('no token: cannot list groups', 'deny', () => getDocs(collection(anon, 'groups')));
await expect('no token: cannot read an invite', 'deny', () => getDoc(doc(anon, 'invites', INV_A)));

/* ---------- listing is closed ---------- */
await expect('signed-in stranger: cannot list groups', 'deny', () => getDocs(collection(asNobody, 'groups')));
await expect('signed-in stranger: cannot list invites', 'deny', () => getDocs(collection(asNobody, 'invites')));
await expect('signed-in stranger: cannot list members of a group', 'deny', () => getDocs(collection(asNobody, 'groups', G1, 'members')));
await expect('signed-in stranger: cannot read a group document', 'deny', () => getDoc(doc(asNobody, 'groups', G1)));
await expect('signed-in stranger: cannot read group messages', 'deny', () => getDocs(collection(asNobody, 'groups', G1, 'messages')));
await expect('signed-in stranger: cannot read the admin key material', 'deny', () => getDoc(doc(asNobody, 'adminKeys', 'main')));
await expect('signed-in stranger: cannot read the legacy chats collection', 'deny', () => getDocs(collection(asNobody, 'chats')));

/* ---------- redeeming a code ---------- */
await expect('member A: reads their own invite by id', 'allow', () => getDoc(doc(asA, 'invites', INV_A)));
await expect('member A: claims their code', 'allow', () =>
  setDoc(doc(asA, 'invites', INV_A, 'claim', 'current'), { uid: A, deviceId: 'dev-a', claimedAt: now() }));
await expect('member B: cannot claim the code A already claimed', 'deny', () =>
  setDoc(doc(asB, 'invites', INV_A, 'claim', 'current'), { uid: B, deviceId: 'dev-b', claimedAt: now() }));
await expect('member B: cannot read A\u2019s claim', 'deny', () => getDoc(doc(asB, 'invites', INV_A, 'claim', 'current')));
await expect('member B: cannot forge a claim in A\u2019s name', 'deny', () =>
  setDoc(doc(asB, 'invites', INV_B, 'claim', 'current'), { uid: A, deviceId: 'dev-b', claimedAt: now() }));
await expect('nobody: cannot claim an expired code', 'deny', () =>
  setDoc(doc(asA, 'invites', INV_OLD, 'claim', 'current'), { uid: A, deviceId: 'dev-a', claimedAt: now() }));

await expect('member A: joins the group with a claim in their name', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'members', A), { codeId: INV_A, displayName: 'A', deviceId: 'dev-a', joinedAt: now() }));
await expect('member B: cannot join a group with a code that is not theirs', 'deny', () =>
  setDoc(doc(asB, 'groups', G1, 'members', B), { codeId: INV_A, displayName: 'B', deviceId: 'dev-b', joinedAt: now() }));
await expect('member B: cannot create a membership for someone else', 'deny', () =>
  setDoc(doc(asB, 'groups', G2, 'members', A), { codeId: INV_B, displayName: 'A', deviceId: 'dev-b', joinedAt: now() }));
await expect('member B: claims their own code', 'allow', () =>
  setDoc(doc(asB, 'invites', INV_B, 'claim', 'current'), { uid: B, deviceId: 'dev-b', claimedAt: now() }));
await expect('member B: joins their own group with their own code', 'allow', () =>
  setDoc(doc(asB, 'groups', G2, 'members', B), { codeId: INV_B, displayName: 'B', deviceId: 'dev-b', joinedAt: now() }));

/* ---------- membership decides what you see ---------- */
await expect('member A: reads their group', 'allow', () => getDoc(doc(asA, 'groups', G1)));
await expect('member A: reads the group conversation', 'allow', () => getDocs(collection(asA, 'groups', G1, 'messages')));
await expect('member A: cannot read a group they are not in', 'deny', () => getDoc(doc(asA, 'groups', G2)));
await expect('member A: cannot read another group\u2019s conversation', 'deny', () => getDocs(collection(asA, 'groups', G2, 'messages')));
await expect('member A: cannot read the private chat of another member', 'deny', () =>
  getDoc(doc(asA, 'groups', G2, 'members', B, 'messages', 'x')));

/* ---------- no chat writes by users ---------- */
await expect('member A: cannot rename the group', 'deny', () => updateDoc(doc(asA, 'groups', G1), { name: 'hacked' }));
await expect('member A: cannot delete the group', 'deny', () => deleteDoc(doc(asA, 'groups', G1)));
await expect('member A: cannot create a group', 'deny', () =>
  setDoc(doc(asA, 'groups', 'new-group'), { v: 2, alg: 'RSA-OAEP-256', name: 'x', createdAt: now(), disappearOnReply: false, lastMessageAt: null, keyWrapAdmin: 'k' }));
await expect('member A: cannot change their own membership', 'deny', () =>
  updateDoc(doc(asA, 'groups', G1, 'members', A), { codeId: INV_B }));

/* ---------- messages ---------- */
await expect('member A: writes a message to their group', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a1'), message('member', A)));
await expect('member A: writes a message with a reply and a mention', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a2'), message('member', A, { replyToId: 'a1', mentions: [B] })));
await expect('member A: cannot send a message as another member', 'deny', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a3'), message('member', B)));
await expect('member A: cannot send a message that claims to be the admin', 'deny', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a4'), message('admin', A)));
await expect('member A: cannot write into a group they are not in', 'deny', () =>
  setDoc(doc(asA, 'groups', G2, 'messages', 'a5'), message('member', A)));
await expect('member A: cannot smuggle extra fields into a message', 'deny', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a6'), message('member', A, { plaintext: 'hello' })));
await expect('member A: cannot write a message with no ciphertext', 'deny', () =>
  setDoc(doc(asA, 'groups', G1, 'messages', 'a7'), { sender: 'member', senderUid: A, v: 2, sentAt: now(), seen: false }));

/* ---------- delete for the user: real delete, admin keeps a copy ---------- */
await expect('member A: deletes their own group message', 'allow', () =>
  deleteDoc(doc(asA, 'groups', G1, 'messages', 'a1')));
await expect('member A: leaves the admin a copy of what they deleted', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'deleted', 'a1'), { ...message('member', A), deletedAt: now(), deletedBy: A }));
await expect('member A: cannot delete another member\u2019s message', 'deny', () =>
  deleteDoc(doc(asA, 'groups', G1, 'messages', 'm1')));
await expect('member A: cannot leave a copy in someone else\u2019s name', 'deny', () =>
  setDoc(doc(asA, 'groups', G1, 'deleted', 'fake'), { ...message('member', B), deletedAt: now(), deletedBy: B }));
await expect('member A: cannot read the deleted copies', 'deny', () =>
  getDocs(collection(asA, 'groups', G1, 'deleted')));
await expect('member B: cannot read the deleted copies either', 'deny', () =>
  getDoc(doc(asB, 'groups', G1, 'deleted', 'a1')));
await expect('admin: reads the deleted copy of a member message', 'allow', () =>
  getDoc(doc(asAdmin, 'groups', G1, 'deleted', 'a1')));
await expect('admin: deletes the deleted copy for good', 'allow', () =>
  deleteDoc(doc(asAdmin, 'groups', G1, 'deleted', 'a1')));

/* ---------- private chat with the admin ---------- */
await expect('member A: writes to their private chat', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'members', A, 'messages', 'p1'), message('member', A)));
await expect('member B: cannot read A\u2019s private chat', 'deny', () =>
  getDocs(collection(asB, 'groups', G1, 'members', A, 'messages')));
await expect('admin: writes into a member\u2019s private chat', 'allow', () =>
  setDoc(doc(asAdmin, 'groups', G1, 'members', A, 'messages', 'p2'), message('admin', ADMIN)));
await expect('member A: marks an admin message as seen', 'allow', () =>
  updateDoc(doc(asA, 'groups', G1, 'members', A, 'messages', 'p2'), { seen: true, seenAt: now() }));
await expect('member A: cannot mark their own private message as seen by the admin', 'deny', () =>
  updateDoc(doc(asA, 'groups', G1, 'members', A, 'messages', 'p1'), { seen: true }));

await expect('member A: deletes their own private message', 'allow', () =>
  deleteDoc(doc(asA, 'groups', G1, 'members', A, 'messages', 'p1')));
await expect('member A: leaves the admin a copy of the private message', 'allow', () =>
  setDoc(doc(asA, 'groups', G1, 'members', A, 'deleted', 'p1'), { ...message('member', A), deletedAt: now(), deletedBy: A }));
await expect('member B: cannot read A\u2019s deleted private copy', 'deny', () =>
  getDoc(doc(asB, 'groups', G1, 'members', A, 'deleted', 'p1')));
await expect('admin: reads A\u2019s deleted private copy', 'allow', () =>
  getDoc(doc(asAdmin, 'groups', G1, 'members', A, 'deleted', 'p1')));

/* ---------- the admin ---------- */
await expect('admin: lists every group', 'allow', () => getDocs(collection(asAdmin, 'groups')));
await expect('admin: reads any group conversation', 'allow', () => getDocs(collection(asAdmin, 'groups', G2, 'messages')));
await expect('admin: reads any member\u2019s private chat', 'allow', () =>
  getDocs(collection(asAdmin, 'groups', G1, 'members', A, 'messages')));
await expect('admin: reads the key material', 'allow', () => getDoc(doc(asAdmin, 'adminKeys', 'main')));
await expect('admin: creates a group', 'allow', () =>
  setDoc(doc(asAdmin, 'groups', 'admin-group'), {
    v: 2, alg: 'RSA-OAEP-256', name: 'x', createdAt: now(), disappearOnReply: false, lastMessageAt: null, keyWrapAdmin: 'k'
  }));
await expect('admin: creates a code for a group', 'allow', () =>
  setDoc(doc(asAdmin, 'invites', 'admin-invite'), invite('admin-group', future(), 'new')));
await expect('admin: renames a group', 'allow', () => updateDoc(doc(asAdmin, 'groups', G1), { name: 'renamed' }));
await expect('admin: sends a message into a group', 'allow', () =>
  setDoc(doc(asAdmin, 'groups', G1, 'messages', 'adm1'), message('admin', ADMIN)));
await expect('admin: hard-deletes a message', 'allow', () => deleteDoc(doc(asAdmin, 'groups', G1, 'messages', 'a2')));
await expect('admin: deletes a group', 'allow', () => deleteDoc(doc(asAdmin, 'groups', 'admin-group')));
await expect('admin: cannot overwrite the key material', 'deny', () =>
  setDoc(doc(asAdmin, 'adminKeys', 'main'), { v: 2, alg: 'RSA-OAEP-256', publicKeySpki: 'x', privateKeyCiphertext: 'y', privateKeyIv: 'z', kdf: {}, fingerprint: 'q', createdAt: now() }));

/* ---------- legacy v1 data ---------- */
await expect('admin: can list the legacy chats to clean them up', 'allow', () => getDocs(collection(asAdmin, 'chats')));
await expect('admin: can delete legacy messages', 'allow', () => deleteDoc(doc(asAdmin, 'chats', 'old-chat', 'messages', 'om1')));
await expect('member A: cannot read legacy chats', 'deny', () => getDocs(collection(asA, 'chats')));
await expect('nobody: cannot write legacy chats', 'deny', () =>
  setDoc(doc(asA, 'chats', 'old-chat', 'messages', 'x'), { sender: 'user', ciphertext: 'c' }));

/* ---------- closed by default ---------- */
await expect('nobody: cannot touch an unknown collection', 'deny', () =>
  setDoc(doc(asA, 'config', 'x'), { a: 1 }));

let failed = 0;
for (const [state, line] of results) {
  if (state === 'FAIL') failed++;
  console.log(state + '  ' + line);
}
console.log('\n' + (results.length - failed) + '/' + results.length + ' rules checks passed');
await env.cleanup();
process.exit(failed ? 1 : 0);
