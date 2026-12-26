// Minimal CDP driver: navigate, wait for document.title to start with READY, screenshot.
import { writeFileSync } from 'node:fs';
const [,, url, out, waitMs] = process.argv;
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
const deadline = Date.now() + Number(waitMs || 30000);
let title = '';
while (Date.now() < deadline) {
  await new Promise(r => setTimeout(r, 400));
  const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
  title = r.result?.result?.value || '';
  if (title.startsWith('READY') || title.startsWith('ERR')) break;
}
const aud = await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__audit ? {ok:window.__audit.ok, uid:window.__audit.uid, sides:window.__audit.sides} : null)', returnByValue: true });
const auditLine = aud.result?.result?.value || 'no-audit';
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(out, title.slice(0, 60), shot.result ? 'ok' : JSON.stringify(shot).slice(0,120), 'audit=' + auditLine);
ws.close();
