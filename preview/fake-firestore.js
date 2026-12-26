const store = new Map();
const listeners = new Set();
let idc = 0;
const ts = v => ({ __ts: v, toMillis(){ return this.__ts; }, toDate(){ return new Date(this.__ts); } });
export function getFirestore(){ return { __demo: true }; }
export function serverTimestamp(){ return ts(Date.now()); }
function parts(args){
  const segs = args.slice();
  if (segs.length && segs[segs.length-1] && typeof segs[segs.length-1] === 'object' && segs[segs.length-1].path) segs.pop();
  return segs;
}
export function doc(db, ...args){
  const segs = parts(args);
  if (segs.length % 2 === 1) segs.push('d' + (++idc) + Math.random().toString(36).slice(2,7));
  return { path: segs.join('/'), id: segs[segs.length-1], __doc: true };
}
export function collection(db, ...args){ return { path: parts(args).join('/'), __col: true }; }
export function query(ref, ...constraints){ return { path: ref.path, constraints }; }
export function orderBy(field, dir){ return { t:'orderBy', field, dir }; }
export function where(field, op, value){ return { t:'where', field, op, value }; }
function materialize(data){
  const out = {};
  Object.keys(data || {}).forEach(k=>{
    const v = data[k];
    out[k] = (v && typeof v === 'object' && typeof v.__ts === 'number') ? ts(v.__ts) : v;
  });
  return out;
}
function docsOf(path, constraints){
  const prefix = path + '/';
  const out = [];
  store.forEach((data, p)=>{
    if (p.startsWith(prefix) && !p.slice(prefix.length).includes('/')) out.push({ id: p.slice(prefix.length), data: materialize(data) });
  });
  (constraints || []).forEach(c=>{ if (c.t === 'orderBy') out.sort((a,b)=>{
    const av = a.data[c.field] && a.data[c.field].toMillis ? a.data[c.field].toMillis() : (a.data[c.field] || 0);
    const bv = b.data[c.field] && b.data[c.field].toMillis ? b.data[c.field].toMillis() : (b.data[c.field] || 0);
    return c.dir === 'desc' ? bv - av : av - bv;
  }); });
  return out;
}
function emit(){
  listeners.forEach(l=>{
    const docs = docsOf(l.path, l.constraints);
    const changes = [];
    docs.forEach(d=>{
      const prev = l.seen.get(d.id);
      if (!prev) changes.push({ type:'added', doc:{ id:d.id, data:()=>d.data } });
      else if (JSON.stringify(prev) !== JSON.stringify(d.data)) changes.push({ type:'modified', doc:{ id:d.id, data:()=>d.data } });
      l.seen.set(d.id, d.data);
    });
    [...l.seen.keys()].forEach(id=>{
      if (!docs.find(d=>d.id===id)){ changes.push({ type:'removed', doc:{ id, data:()=>l.seen.get(id) } }); l.seen.delete(id); }
    });
    if (changes.length) l.cb({ docChanges:()=>changes, docs: docs.map(d=>({ id:d.id, data:()=>d.data })), size: docs.length });
  });
}
export async function getDoc(ref){
  const data = store.get(ref.path);
  return { id: ref.id, exists: ()=>!!data, data: ()=> data ? materialize(data) : undefined };
}
export async function getDocs(ref){
  let docs = docsOf(ref.path, ref.constraints);
  (ref.constraints||[]).forEach(c=>{ if (c.t==='where') docs = docs.filter(d=> c.op==='==' ? d.data[c.field] === c.value : true); });
  (ref.constraints||[]).forEach(c=>{ if (c.t==='orderBy') docs.sort((a,b)=>{
    const av = a.data[c.field] && a.data[c.field].toMillis ? a.data[c.field].toMillis() : (a.data[c.field]||0);
    const bv = b.data[c.field] && b.data[c.field].toMillis ? b.data[c.field].toMillis() : (b.data[c.field]||0);
    return c.dir==='desc' ? bv-av : av-bv;
  }); });
  return {
    docs: docs.map(d=>({ id:d.id, data:()=>d.data, ref:{ path: ref.path + '/' + d.id } })),
    size: docs.length,
    forEach(fn){ docs.forEach(d=>fn({ id:d.id, data:()=>d.data })); }
  };
}
export async function setDoc(ref, data){ store.set(ref.path, { ...data }); emit(); }
export async function updateDoc(ref, data){ store.set(ref.path, { ...(store.get(ref.path)||{}), ...data }); emit(); }
export async function deleteDoc(ref){ store.delete(ref.path); emit(); }
export async function addDoc(ref, data){ const id='a'+(++idc); store.set(ref.path+'/'+id, { ...data }); emit(); return { id }; }
export function onSnapshot(ref, cb){
  const l = { path: ref.path, constraints: ref.constraints, cb, seen: new Map() };
  listeners.add(l);
  setTimeout(()=>{ try { emit(); } catch(e){ console.error(e); } }, 0);
  return ()=>listeners.delete(l);
}
export function writeBatch(){
  const ops = [];
  return {
    delete(ref){ ops.push(['del', ref.path]); },
    set(ref, data){ ops.push(['set', ref.path, data]); },
    update(ref, data){ ops.push(['upd', ref.path, data]); },
    async commit(){
      ops.forEach(o=>{
        if (o[0]==='del') store.delete(o[1]);
        if (o[0]==='set') store.set(o[1], { ...o[2] });
        if (o[0]==='upd') store.set(o[1], { ...(store.get(o[1])||{}), ...o[2] });
      });
      emit();
    }
  };
}
export function __seed(path, data){ store.set(path, data); }
if (typeof window !== 'undefined') window.__store = store;
