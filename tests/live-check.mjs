// Live check against the real project, no credentials beyond the public web API key.
// It signs in anonymously, exactly like a visitor's browser does, and asks Firestore for
// things a visitor must not be able to get.
//
//   node tests/live-check.mjs
//
// Run it after the rules are published. Before that it FAILS on purpose: that failure is the
// proof the checks are real.

const PROJECT = 'enigma-442cf';
const API_KEY = 'AIzaSyAerZYYs0mbIsrsCKCaspDaHiWTlDVWRMA';

async function anonToken(label) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  });
  if (!r.ok) throw new Error(`anonymous sign-in failed for ${label}: HTTP ${r.status}`);
  const j = await r.json();
  return j.idToken;
}

async function get(path, token) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${path}`;
  const r = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const body = await r.text();
  return { status: r.status, body: body.slice(0, 200) };
}

const results = [];
function check(name, got, okStatuses) {
  const ok = okStatuses.includes(got.status);
  results.push([ok ? 'PASS' : 'FAIL', `${name} — HTTP ${got.status}${ok ? '' : ' (expected ' + okStatuses.join('/') + ')'}`]);
  if (!ok) console.log('   response: ' + got.body.replace(/\s+/g, ' '));
}

const DENIED = [401, 403];

console.log('project: ' + PROJECT);
const tokenA = await anonToken('browser A');
const tokenB = await anonToken('browser B');
console.log('two anonymous sessions created (these are the two browsers)\n');

check('no token: listing groups is refused', await get('groups', null), DENIED);
check('browser A: listing groups is refused', await get('groups', tokenA), DENIED);
check('browser B: listing groups is refused', await get('groups', tokenB), DENIED);
check('browser A: listing invites is refused', await get('invites', tokenA), DENIED);
check('browser A: listing the admin roster is refused', await get('admins', tokenA), DENIED);
check('browser A: reading the admin key material is refused', await get('adminKeys/main', tokenA), DENIED);
check('browser A: reading the legacy v1 chats is refused', await get('chats', tokenA), DENIED);
check('browser A: guessing a group id gets nothing', await get('groups/not-a-real-group', tokenA), DENIED);

let failed = 0;
for (const [state, line] of results) {
  if (state === 'FAIL') failed++;
  console.log(state + '  ' + line);
}
console.log('\n' + (results.length - failed) + '/' + results.length + ' live checks passed');
process.exit(failed ? 1 : 0);
