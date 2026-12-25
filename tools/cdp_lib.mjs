import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9361);
export const OUT = tmpdir();
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let chrome, ws, seq = 0; const pending = new Map(); export const errors = [];
export async function launch(width = 1440, height = 900, url = 'about:blank') {
  const prof = mkdtempSync(path.join(tmpdir(), 'kb_prof_'));
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://localhost:${PORT}/json/list`); list = await r.json(); if (list && list.length) break; } catch (e) {} await sleep(250); }
  const page = list.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push('EXC: ' + JSON.stringify(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE: ' + m.params.args.map(a => a.value || a.description).join(' '));
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (url !== 'about:blank') { await send('Page.navigate', { url }); }
}
export function send(method, params = {}) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }); }
export async function ev(expr) { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval error'); return r.result.value; }
export async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); const p = path.join(OUT, name); writeFileSync(p, Buffer.from(r.data, 'base64')); return p; }
export async function mouse(type, x, y, buttons = 1) { return send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }); }
export async function clickAt(x, y) { await mouse('mouseMoved', x, y, 0); await mouse('mousePressed', x, y, 1); await mouse('mouseReleased', x, y, 0); await sleep(120); }
export async function drag(x1, y1, x2, y2, steps = 12, holdMs = 0) {
  await mouse('mouseMoved', x1, y1, 0); await mouse('mousePressed', x1, y1, 1);
  if (holdMs) await sleep(holdMs);
  for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, 1); await sleep(16); }
  await mouse('mouseReleased', x2, y2, 0); await sleep(200);
}
export async function center(sel) { return ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];})()`); }
export function close() { try { chrome && chrome.kill(); } catch (e) {} }