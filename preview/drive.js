import { seedWorld } from './seed.js';
import { __seed } from './fake-firestore.js';

const params = new URLSearchParams(location.search);
const screen = params.get('screen') || 'code';
const wait = ms => new Promise(r => setTimeout(r, ms));
window.__log = [];
const log = m => { window.__log.push(m); };
const $ = s => document.querySelector(s);
function click(el){ if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
window.confirm = () => true;

function audit(){
  const uid = window.__uid || '';
  const mid = window.innerWidth / 2;
  const rows = [...document.querySelectorAll('.msg')].map(n=>{
    const id = n.dataset.msgId;
    let data = null;
    window.__store.forEach((v,k)=>{
      const segs = k.split('/');
      if (segs[segs.length-1] === id && (k.indexOf('/messages/') >= 0 || k.indexOf('/deleted/') >= 0)) data = v;
    });
    const mine = data ? (data.senderUid ? data.senderUid === uid : data.sender === 'admin') : null;
    const r = n.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cls = n.classList.contains('user') ? 'own' : 'other';
    return { id, cls, mine, cx, ok: mine === null ? 'nodata' : ((cls === 'own') === mine) };
  });
  const own = rows.filter(r=>r.mine === true), other = rows.filter(r=>r.mine === false);
  const sides = {
    ownCount: own.length, otherCount: other.length,
    ownOnStartSide: own.every(r=>r.cx > mid),
    otherOnEndSide: other.every(r=>r.cx < mid)
  };
  const ok = rows.every(r=>r.ok === true) && sides.ownOnStartSide && sides.otherOnEndSide;
  window.__audit = { uid, ok, sides, rows };
  log('AUDIT ok=' + ok + ' ' + JSON.stringify(sides) + ' | ' + rows.map(r=>r.id+':'+r.cls+':'+(r.mine?'mine':'theirs')+(r.ok===true?'':'!')).join(' '));
  return ok;
}


async function run(){
  const isAdmin = !!document.getElementById('google-login-btn');
  let cryptoBlock = window.__ENIGMA_CRYPTO__;
  for (let i = 0; i < 60 && !cryptoBlock; i++){ await wait(100); cryptoBlock = window.__ENIGMA_CRYPTO__; }
  if (!cryptoBlock) { document.title = 'ERR: no crypto'; return; }
  await seedWorld(cryptoBlock, __seed, { noKeys: screen === 'setup' });
  await wait(150);
  log('seeded docs=' + (window.__store ? window.__store.size : -1));

  if (isAdmin){
    if (screen === 'signin') return;
    click($('#google-login-btn'));
    await wait(600);
    log('after google click, screens=' + [...document.querySelectorAll('.screen.active')].map(s=>s.id).join(','));
    if (screen === 'setup') return;
    if ($('#unlock-pass')){
      $('#unlock-pass').value = 'demo-passphrase-2026';
      click($('#unlock-btn'));
      await wait(1800);
      log('after unlock, screens=' + [...document.querySelectorAll('.screen.active')].map(s=>s.id).join(',') + ' err=' + $('#unlock-error').textContent);
    }
    if (screen === 'groups' || !screen) return;
    if (screen === 'settings'){ click($('#settings-btn')); await wait(300); return; }
    // open the first group
    const items = [...document.querySelectorAll('#chat-list .chat-item')];
    const item = items.find(i => i.textContent.indexOf('الشلة') >= 0) || items[0];
    if (item){ click(item); await wait(1400); }
    if (screen === 'thread') return;
    if (screen === 'members'){ click($('#members-btn')); await wait(600); return; }
    if (screen === 'member-edit'){ click($('#members-btn')); await wait(500); const e = document.querySelector('#members-list [data-edit]'); if (e) click(e); await wait(500); return; }
    if (screen === 'private'){
      click($('#members-btn')); await wait(500);
      const row = document.querySelector('#members-list .chat-item'); if (row) click(row);
      await wait(1200); return;
    }
    if (screen === 'deleted-admin'){ await wait(600); return; }
    return;
  }

  // user app
  if (screen === 'code') return;
  $('#code-input').value = 'DEMO1234ABCD';
  click($('#login-btn'));
  await wait(4600);
  log('after login, screens=' + [...document.querySelectorAll('.screen.active')].map(s=>s.id).join(','));
  if (screen === 'private') return;
  if (screen === 'groups'){ click($('#groups-btn')); await wait(1100); return; }
  // group tab
  const seg = document.querySelectorAll('#chat-seg .seg-btn')[1];
  if (seg) click(seg);
  await wait(1200);
  log('group tab msgs=' + document.querySelectorAll('.msg').length + ' storeMsgs=' + (window.__store ? [...window.__store.keys()].filter(k=>k.includes('/messages/')).length : -1));
  if (screen === 'mention' || screen === 'deleted'){
    if (screen === 'deleted'){
      await wait(1500);
      const btns = document.querySelectorAll('.msg.user [data-act="delete"]');
      if (btns.length) click(btns[btns.length - 1]);
      await wait(900);
    }
    return;
  }
  if (screen === 'reply'){
    const btns = [...document.querySelectorAll('.msg.admin [data-act="reply"]')];
    const btn = btns[btns.length - 1];
    if (btn) click(btn);
    await wait(400);
  }
}
run().then(async ()=>{
  const w = document.querySelector('#messages-wrap');
  if (w){ w.scrollTop = w.scrollHeight; await wait(400); w.scrollTop = w.scrollHeight; await wait(250); }
  audit();
  document.title = 'READY ' + screen;
}).catch(e=>{ document.title='ERR: '+(e && e.message || e); console.error(e); });
