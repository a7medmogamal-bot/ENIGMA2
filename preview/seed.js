// Builds a consistent demo world with the app's own crypto code.
export async function seedWorld(Crypto, __seed, opts = {}){
  const PASS = 'demo-passphrase-2026';
  const kp = await crypto.subtle.generateKey({ name:'RSA-OAEP', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256' }, true, ['encrypt','decrypt','wrapKey','unwrapKey']);
  const pair = {
    publicKeySpki: Crypto.b64(await crypto.subtle.exportKey('spki', kp.publicKey)),
    privateKeyPkcs8: Crypto.b64(await crypto.subtle.exportKey('pkcs8', kp.privateKey))
  };
  const protectedKey = await Crypto.protectPrivateKey(pair.privateKeyPkcs8, PASS);
  if (!opts.noKeys) {
    __seed('admins/demo-admin-uid', { email: 'admin@demo.local' });
    __seed('adminKeys/main', {
      v: 2, alg: 'RSA-OAEP-256', publicKeySpki: pair.publicKeySpki,
      privateKeyCiphertext: protectedKey.privateKeyCiphertext, privateKeyIv: protectedKey.privateKeyIv,
      kdf: protectedKey.kdf, fingerprint: 'demo', createdAt: { __ts: Date.now() - 86400000 }
    });
  }
  const adminPub = await Crypto.importAdminPublicKey(pair.publicKeySpki);
  const T = (min) => ({ __ts: Date.now() - min * 60000 });

  async function makeGroup(id, name, agoMin){
    const key = await Crypto.generateChatKey();
    __seed('groups/' + id, {
      v: 2, alg: 'RSA-OAEP-256', name, createdAt: T(agoMin), disappearOnReply: false,
      lastMessageAt: T(4), keyWrapAdmin: await Crypto.wrapForAdmin(key, adminPub)
    });
    return key;
  }

  async function addMember(groupId, groupKey, uid, name, avatar, code, agoMin){
    const salt = Crypto.b64(Crypto.randomBytes(16));
    const codeKey = await Crypto.deriveAesKey(code, salt, Crypto.CODE_ITERATIONS);
    const groupWrap = await Crypto.wrapForCode(groupKey, codeKey);
    const privKey = await Crypto.generateChatKey();
    const privUser = await Crypto.wrapForCode(privKey, codeKey);
    const privAdmin = await Crypto.wrapForAdmin(privKey, adminPub);
    const codeId = await Crypto.sha256Hex('enigma-invite:v2:' + code);
    __seed('invites/' + codeId, {
      v: 2, groupId, displayName: name, avatar: String(avatar), createdAt: T(agoMin),
      expiresAt: null, codeSalt: salt, codeIterations: Crypto.CODE_ITERATIONS,
      keyWrapGroupUser: groupWrap.keyWrapUser, keyWrapGroupUserIv: groupWrap.keyWrapUserIv,
      keyWrapPrivateUser: privUser.keyWrapUser, keyWrapPrivateUserIv: privUser.keyWrapUserIv,
      keyWrapPrivateAdmin: privAdmin
    });
    __seed('invites/' + codeId + '/claim/current', { uid, deviceId: 'demo-dev', claimedAt: T(agoMin) });
    __seed('groups/' + groupId + '/members/' + uid, {
      codeId, displayName: name, avatar: String(avatar), deviceId: 'demo-dev', joinedAt: T(agoMin)
    });
    return { groupKey, privKey, codeId };
  }

  let seq = 0;
  async function msg(groupId, uid, sender, senderName, text, key, agoMin, extra = {}){
    const enc = await Crypto.encryptText(key, text);
    const mid = 'm' + (++seq);
    __seed('groups/' + groupId + '/messages/' + mid, {
      sender, senderUid: uid, senderName, ct: enc.ct, iv: enc.iv, v: 2, sentAt: T(agoMin), seen: false, ...extra
    });
    return mid;
  }
  async function priv(groupId, memberUid, id, sender, senderName, text, key, agoMin){
    const enc = await Crypto.encryptText(key, text);
    __seed('groups/' + groupId + '/members/' + memberUid + '/messages/' + id, {
      sender, senderUid: sender === 'admin' ? 'demo-admin-uid' : memberUid, senderName,
      ct: enc.ct, iv: enc.iv, v: 2, sentAt: T(agoMin), seen: sender === 'admin' ? true : false
    });
  }

  const g1 = await makeGroup('demo-g1', 'الشلة', 2880);
  const g2 = await makeGroup('demo-g2', 'جروب الشغل', 1440);

  const ahmed = await addMember('demo-g1', g1, 'demo-member-ahmed', 'أحمد جمال', 0, 'DEMO1234ABCD', 2600);
  const mona = await addMember('demo-g1', g1, 'demo-member-mona', 'منة سامي', 3, 'MONA2345EFGH', 2400);
  const karim = await addMember('demo-g1', g1, 'demo-member-karim', 'كريم فؤاد', 5, 'KARE3456IJKL', 2300);
  const ahmed2 = await addMember('demo-g2', g2, 'demo-member-ahmed', 'أحمد جمال', 0, 'WORK7890MNOP', 1400);

  await msg('demo-g1', 'demo-admin-uid', 'admin', 'المشرف', 'الجروب هنا للناس بس. أي حاجة خاصة ابعتوها في المحادثة الخاصة.', g1, 300);
  await msg('demo-g1', 'demo-member-mona', 'member', 'منة سامي', 'تمام، وصلني الكود وفهمت.', g1, 240);
  await msg('demo-g1', 'demo-member-karim', 'member', 'كريم فؤاد', 'أنا كمان جاهز.', g1, 200);
  await msg('demo-g1', 'demo-member-ahmed', 'member', 'أحمد جمال', 'أي حد عنده ملف الشغل يبعتهولي هنا.', g1, 150);
  const mentioned = await msg('demo-g1', 'demo-member-mona', 'member', 'منة سامي', '@أحمد جمال خد الملف ده', g1, 120, { mentions: ['demo-member-ahmed'] });
  await msg('demo-g1', 'demo-member-ahmed', 'member', 'أحمد جمال', 'وصل، شكراً يا منة.', g1, 90, { replyToId: mentioned });
  await msg('demo-g1', 'demo-admin-uid', 'admin', 'المشرف', 'خدوا بالكو، الرسايل بتتشفر على الجهاز قبل ما تطلع.', g1, 60);
  await msg('demo-g2', 'demo-admin-uid', 'admin', 'المشرف', 'الجروب ده للشغل بس.', g2, 900);

  await priv('demo-g1', 'demo-member-ahmed', 'p1', 'admin', 'المشرف', 'الكود بتاعك جاهز. أي حاجة محتاجها قول لي هنا.', ahmed.privKey, 210);
  await priv('demo-g1', 'demo-member-ahmed', 'p2', 'member', 'أحمد جمال', 'تمام يا ريّس، شكراً.', ahmed.privKey, 190);
  await priv('demo-g1', 'demo-member-mona', 'p3', 'member', 'منة سامي', 'ممكن تبعتلي تفاصيل الجروب؟', mona.privKey, 100);

  // a message karim deleted: the copy only the admin can read
  const enc = await Crypto.encryptText(g1, 'الرسالة دي كريم حذفها بعد ما بعتها.');
  __seed('groups/demo-g1/deleted/mdel1', {
    sender: 'member', senderUid: 'demo-member-karim', senderName: 'كريم فؤاد',
    ct: enc.ct, iv: enc.iv, v: 2, sentAt: T(45), seen: false,
    deletedAt: T(30), deletedBy: 'demo-member-karim'
  });
  return { PASS };
}
