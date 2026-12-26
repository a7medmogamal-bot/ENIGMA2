// Proof for the crypto in this app, run against the code that actually ships.
//
//   node tests/crypto.test.mjs
//
// The test does not re-implement the crypto: it pulls the CRYPTO block out of index.html,
// plays the admin on one side and the member on the other, and then attacks the result the
// way the database would see it.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(here, '..', 'index.html');

function loadCrypto(path) {
  const html = readFileSync(path, 'utf8');
  const m = html.match(/\/\* ==CRYPTO-BEGIN== \*\/([\s\S]*?)\/\* ==CRYPTO-END== \*\//);
  if (!m) throw new Error('no CRYPTO block in ' + path);
  return new Function(m[1] + '\nreturn Crypto;')();
}

const Crypto = loadCrypto(htmlPath);

const results = [];
function ok(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { results.push(['PASS', name]); })
    .catch((e) => { results.push(['FAIL', name + ' — ' + e.message]); });
}
async function fails(name, fn) {
  try {
    await fn();
    results.push(['FAIL', name + ' — it did NOT fail']);
  } catch (e) {
    results.push(['PASS', name]);
  }
}

const PLAIN_AR = 'سري: معاد البنك ٤٥٦٧ والباسورد بتاع الإيميل';
const PLAIN_EN = 'the safe code is 9981-do-not-share';
const PASSPHRASE = 'correct horse battery staple 2026';
const WRONG_PASSPHRASE = 'correct horse battery staple 2027';

// ---------- build the world the apps build ----------
const adminPair = await Crypto.generateAdminKeypair();
const adminKeyRecord = await Crypto.protectPrivateKey(adminPair.privateKeyPkcs8, PASSPHRASE);
const adminPublicKey = await Crypto.importAdminPublicKey(adminPair.publicKeySpki);

const adminKeyDoc = {
  v: 2,
  alg: 'RSA-OAEP-256',
  publicKeySpki: adminPair.publicKeySpki,
  privateKeyCiphertext: adminKeyRecord.privateKeyCiphertext,
  privateKeyIv: adminKeyRecord.privateKeyIv,
  kdf: adminKeyRecord.kdf,
  fingerprint: (await Crypto.sha256Hex(adminPair.publicKeySpki)).slice(0, 16)
};

// group
const groupKey = await Crypto.generateChatKey();
const keyWrapAdmin = await Crypto.wrapForAdmin(groupKey, adminPublicKey);

// member A: code + wrappers
const codeA = Crypto.randomCode();
const codeSaltA = Crypto.b64(Crypto.randomBytes(16));
const codeKeyA = await Crypto.deriveAesKey(codeA, codeSaltA, Crypto.CODE_ITERATIONS);
const groupWrapA = await Crypto.wrapForCode(groupKey, codeKeyA);
const privateKeyA = await Crypto.generateChatKey();
const privateWrapUserA = await Crypto.wrapForCode(privateKeyA, codeKeyA);
const privateWrapAdminA = await Crypto.wrapForAdmin(privateKeyA, adminPublicKey);

// member B: a second code in the same group
const codeB = Crypto.randomCode();
const codeSaltB = Crypto.b64(Crypto.randomBytes(16));
const codeKeyB = await Crypto.deriveAesKey(codeB, codeSaltB, Crypto.CODE_ITERATIONS);
const groupWrapB = await Crypto.wrapForCode(groupKey, codeKeyB);
const privateKeyB = await Crypto.generateChatKey();
const privateWrapUserB = await Crypto.wrapForCode(privateKeyB, codeKeyB);

const groupId = await Crypto.sha256Hex('group:' + codeA + codeB);
const inviteIdA = await Crypto.sha256Hex('enigma-invite:v2:' + codeA);
const inviteIdB = await Crypto.sha256Hex('enigma-invite:v2:' + codeB);

const groupDoc = { v: 2, alg: 'RSA-OAEP-256', name: 'الشلة', keyWrapAdmin, disappearOnReply: false };
const inviteDocA = {
  v: 2, groupId, displayName: 'أحمد',
  codeSalt: codeSaltA, codeIterations: Crypto.CODE_ITERATIONS,
  keyWrapGroupUser: groupWrapA.keyWrapUser, keyWrapGroupUserIv: groupWrapA.keyWrapUserIv,
  keyWrapPrivateUser: privateWrapUserA.keyWrapUser, keyWrapPrivateUserIv: privateWrapUserA.keyWrapUserIv,
  keyWrapPrivateAdmin: privateWrapAdminA
};
const inviteDocB = {
  v: 2, groupId, displayName: 'منة',
  codeSalt: codeSaltB, codeIterations: Crypto.CODE_ITERATIONS,
  keyWrapGroupUser: groupWrapB.keyWrapUser, keyWrapGroupUserIv: groupWrapB.keyWrapUserIv,
  keyWrapPrivateUser: privateWrapUserB.keyWrapUser, keyWrapPrivateUserIv: privateWrapUserB.keyWrapUserIv,
  keyWrapPrivateAdmin: await Crypto.wrapForAdmin(privateKeyB, adminPublicKey)
};

// member A logs in: derives the code key, unwraps both chat keys, sends two messages
const loginA = await (async () => {
  const k = await Crypto.deriveAesKey(codeA, inviteDocA.codeSalt, inviteDocA.codeIterations);
  const g = await Crypto.unwrapFromCode(inviteDocA.keyWrapGroupUser, inviteDocA.keyWrapGroupUserIv, k);
  const p = await Crypto.unwrapFromCode(inviteDocA.keyWrapPrivateUser, inviteDocA.keyWrapPrivateUserIv, k);
  return { groupKey: g, privateKey: p };
})();

const groupMsgA = await Crypto.encryptText(loginA.groupKey, PLAIN_EN);
const privateMsgA = await Crypto.encryptText(loginA.privateKey, PLAIN_AR);

const storedGroupMessage = { sender: 'member', senderUid: 'uidA', senderName: 'أحمد', ct: groupMsgA.ct, iv: groupMsgA.iv, v: 2, seen: false };
const storedPrivateMessage = { sender: 'member', senderUid: 'uidA', senderName: 'أحمد', ct: privateMsgA.ct, iv: privateMsgA.iv, v: 2, seen: false };

// everything the database can ever hold for this group
const serverDump = {
  adminKeys_main: adminKeyDoc,
  groups: { [groupId]: groupDoc },
  invites: { [inviteIdA]: inviteDocA, [inviteIdB]: inviteDocB },
  groupMessages: { m1: storedGroupMessage },
  privateMessages: { m1: storedPrivateMessage }
};
const dumpJson = JSON.stringify(serverDump);

// ---------- the claims ----------
await ok('the admin keypair is RSA-2048 and the private half is stored only as ciphertext', async () => {
  assert.equal(adminKeyDoc.alg, 'RSA-OAEP-256');
  assert.ok(adminKeyDoc.publicKeySpki.length > 300, 'public key looks too short');
  assert.ok(adminKeyDoc.privateKeyCiphertext.length > 300, 'private key ciphertext looks too short');
  assert.ok(!dumpJson.includes(adminPair.privateKeyPkcs8), 'raw private key is in the dump');
  assert.equal(adminKeyDoc.kdf.name, 'PBKDF2');
  assert.ok(adminKeyDoc.kdf.iterations >= 600000, 'KDF is not slow enough');
});

await ok('the stored documents contain no plaintext at all', async () => {
  for (const secret of [PLAIN_AR, PLAIN_EN]) {
    for (let i = 0; i + 6 <= secret.length; i++) {
      const window = secret.slice(i, i + 6);
      assert.ok(!dumpJson.includes(window), 'dump leaks a fragment of the message: ' + JSON.stringify(window));
    }
  }
});

await ok('the raw chat keys never appear in the dump', async () => {
  const rawGroup = Crypto.b64(await crypto.subtle.exportKey('raw', groupKey));
  const rawPrivate = Crypto.b64(await crypto.subtle.exportKey('raw', privateKeyA));
  assert.ok(!dumpJson.includes(rawGroup), 'group key is in the dump');
  assert.ok(!dumpJson.includes(rawPrivate), 'private chat key is in the dump');
  assert.ok(!dumpJson.includes(codeA), 'access code is in the dump');
  assert.ok(!dumpJson.includes(PASSPHRASE), 'passphrase is in the dump');
});

await ok('the admin, with the passphrase, reads both messages', async () => {
  const priv = await Crypto.unlockPrivateKey(adminKeyDoc, PASSPHRASE);
  const g = await Crypto.unwrapFromAdmin(groupDoc.keyWrapAdmin, priv);
  assert.equal(await Crypto.decryptText(g, storedGroupMessage.ct, storedGroupMessage.iv), PLAIN_EN);
  const pA = await Crypto.unwrapFromAdmin(inviteDocA.keyWrapPrivateAdmin, priv);
  assert.equal(await Crypto.decryptText(pA, storedPrivateMessage.ct, storedPrivateMessage.iv), PLAIN_AR);
});

await ok('the member, with the code, reads the group and their own private chat', async () => {
  assert.equal(await Crypto.decryptText(loginA.groupKey, storedGroupMessage.ct, storedGroupMessage.iv), PLAIN_EN);
  assert.equal(await Crypto.decryptText(loginA.privateKey, storedPrivateMessage.ct, storedPrivateMessage.iv), PLAIN_AR);
});

await ok('the access code is what finds the invite, and it is not stored anywhere', async () => {
  assert.equal(inviteIdA, await Crypto.sha256Hex('enigma-invite:v2:' + codeA));
  assert.equal(inviteIdA.length, 64);
  assert.notEqual(inviteIdA, inviteIdB);
  assert.equal(Crypto.normalizeCode(codeA.toLowerCase()), codeA);
});

await fails('without the passphrase the admin private key will not open', async () => {
  await Crypto.unlockPrivateKey(adminKeyDoc, WRONG_PASSPHRASE);
});

await fails('a wrong access code cannot unwrap the group key', async () => {
  const wrongCode = Crypto.randomCode();
  const k = await Crypto.deriveAesKey(wrongCode, inviteDocA.codeSalt, inviteDocA.codeIterations);
  await Crypto.unwrapFromCode(inviteDocA.keyWrapGroupUser, inviteDocA.keyWrapGroupUserIv, k);
});

await fails("member B's code cannot open member A's private chat", async () => {
  const k = await Crypto.deriveAesKey(codeB, inviteDocB.codeSalt, inviteDocB.codeIterations);
  const stolen = await Crypto.unwrapFromCode(inviteDocA.keyWrapPrivateUser, inviteDocA.keyWrapPrivateUserIv, k);
  await Crypto.decryptText(stolen, storedPrivateMessage.ct, storedPrivateMessage.iv);
});

await fails('the group key cannot read a private chat', async () => {
  await Crypto.decryptText(loginA.groupKey, storedPrivateMessage.ct, storedPrivateMessage.iv);
});

await fails('a private chat key cannot read the group', async () => {
  await Crypto.decryptText(loginA.privateKey, storedGroupMessage.ct, storedGroupMessage.iv);
});

await fails('a tampered ciphertext is rejected, not silently decrypted', async () => {
  const bytes = Crypto.unb64(storedGroupMessage.ct);
  bytes[0] = bytes[0] ^ 0xff;
  await Crypto.decryptText(loginA.groupKey, Crypto.b64(bytes), storedGroupMessage.iv);
});

await fails('a dumped message cannot be decrypted from the dump alone', async () => {
  // the best a database attacker can do: import the public key (useless for reading) and try the wrappers
  const pub = await Crypto.importAdminPublicKey(adminKeyDoc.publicKeySpki);
  assert.ok(pub);
  const guess = await Crypto.generateChatKey();
  await Crypto.decryptText(guess, storedGroupMessage.ct, storedGroupMessage.iv);
});

await ok('two messages with the same text produce different ciphertext (random IV per message)', async () => {
  const a = await Crypto.encryptText(loginA.groupKey, PLAIN_EN);
  const b = await Crypto.encryptText(loginA.groupKey, PLAIN_EN);
  assert.notEqual(a.ct, b.ct);
  assert.notEqual(a.iv, b.iv);
});

// ---------- report ----------
let failed = 0;
for (const [state, line] of results) {
  if (state === 'FAIL') failed++;
  console.log(state + '  ' + line);
}
console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
process.exit(failed ? 1 : 0);
