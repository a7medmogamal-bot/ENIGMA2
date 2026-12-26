let currentUser = null;
const listeners = [];
export const browserLocalPersistence = 'local';
export function getAuth(){ return { get currentUser(){ return currentUser; } }; }
export async function setPersistence(){}
export function GoogleAuthProvider(){ return { setCustomParameters(){} }; }
export function onAuthStateChanged(auth, cb){ listeners.push(cb); setTimeout(()=>cb(currentUser), 0); return ()=>{}; }
function setUser(u){ currentUser = u; window.__uid = u ? u.uid : null; listeners.forEach(cb=>cb(u)); }
export async function signInAnonymously(){ setUser({ uid: 'demo-member-ahmed', isAnonymous: true }); return { user: currentUser }; }
export async function signInWithPopup(){ setUser({ uid: 'demo-admin-uid', email: 'admin@demo.local' }); return { user: currentUser }; }
export async function signOut(){ setUser(null); }
export function __setUser(u){ setUser(u); }
