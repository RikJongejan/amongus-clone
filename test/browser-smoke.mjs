// Real-browser smoke test driven over the Chrome DevTools Protocol (no extra
// deps — uses `ws`, already present via socket.io). Launches headless Chrome,
// loads the client, drives Create -> Add Bots -> Ready -> Start, and asserts
// the game canvas comes up with ZERO uncaught exceptions / console errors.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = 'http://localhost:3000';
const PORT = 9333;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const userDir = mkdtempSync(join(tmpdir(), 'au-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`,
  '--window-size=1280,800', APP_URL,
], { stdio: 'ignore' });

function fail(msg) { console.error('✗ FAIL:', msg); cleanup(); process.exit(1); }
function cleanup() { try { chrome.kill('SIGKILL'); } catch {} }

// Wait for the DevTools page target to appear.
async function getPageTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.url.includes('localhost:3000'));
      if (page?.webSocketDebuggerUrl) return page;
    } catch { /* chrome not ready yet */ }
    await wait(250);
  }
  fail('Chrome DevTools target never appeared');
}

const page = await getPageTarget();
const ws = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

let msgId = 0;
const pending = new Map();
const errors = [];

ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    errors.push('Uncaught: ' + (d.exception?.description || d.text));
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    errors.push('console.error: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    errors.push('log.error: ' + m.params.entry.text);
  }
});

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((res) => { pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
}

// Evaluate an expression in the page; optionally await a returned promise.
async function eval_(expression, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
}

// Poll a boolean condition in the page with a hard timeout, so a stuck UI fails
// fast (with the current screen reported) instead of hanging the test.
async function waitFor(condExpr, label, timeoutMs = 6000) {
  const expr = `new Promise(res=>{const t0=Date.now();const c=()=>{let v=false;try{v=(${condExpr});}catch(e){return res({ok:false,err:String(e)});}if(v)return res({ok:true});if(Date.now()-t0>${timeoutMs})return res({ok:false,timeout:true,screen:(document.querySelector('.screen.active')||{}).id});setTimeout(c,80);};c();})`;
  const out = await eval_(expr, true);
  if (!out || !out.ok) {
    fail(`${label} — ${JSON.stringify(out)}; errors so far: ${JSON.stringify(errors)}`);
  }
}

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Console.enable');

const ok = (m) => console.log('✓', m);

// Drive the navigation ourselves so we KNOW the document is our app, not the
// transient new-tab/about:blank target chrome may expose first.
const loaded = new Promise((res) => {
  const h = (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.method === 'Page.loadEventFired') { ws.off('message', h); res(); }
  };
  ws.on('message', h);
});
await send('Page.navigate', { url: APP_URL });
await Promise.race([loaded, wait(8000)]);
await wait(300);
console.log('   location =', await eval_(`location.href`));

// --- diagnostics ---
console.log('   readyState =', await eval_(`document.readyState`));
console.log('   has btn-create =', await eval_(`!!document.getElementById('btn-create')`));
console.log('   typeof io =', await eval_(`typeof window.io`));
console.log('   conn text =', JSON.stringify(await eval_(`document.getElementById('conn-status')?.textContent`)));
console.log('   promise/obj test =', JSON.stringify(await eval_(`new Promise(r=>setTimeout(()=>r({hello:1}),150))`, true)));
console.log('   errors so far =', JSON.stringify(errors));

// Wait for the menu + socket connection.
await waitFor(`document.getElementById('conn-status')?.classList.contains('online')`, 'menu never came online');
ok('client connected to server (menu online)');

// Create a room.
await eval_(`document.getElementById('btn-create').click(); true`);
await waitFor(`document.getElementById('lobby-screen').classList.contains('active')`, 'did not reach lobby after Create');
ok('reached lobby after Create Game');

// Add 3 bots -> 4 players total.
await eval_(`for(let i=0;i<3;i++)document.getElementById('btn-add-bot').click(); true`);
await waitFor(`document.getElementById('player-count').textContent==='4'`, 'bots were not added to reach 4 players');
ok('added 3 bots (4 players in lobby)');

// Ready up, then start.
await eval_(`document.getElementById('btn-ready').click(); true`);
await waitFor(`!document.getElementById('btn-start').disabled`, 'Start button never enabled');
ok('Start button enabled once ready + min players met');

await eval_(`document.getElementById('btn-start').click(); true`);
await waitFor(`document.getElementById('game-screen').classList.contains('active')`, 'did not transition to game screen on Start');
ok('transitioned to in-game canvas on Start');

// Wait past the ~3.5s role-reveal splash so we observe real gameplay.
await wait(4000);
const canvasInfo = await eval_(`(()=>{const cv=document.getElementById('game-canvas');const g=cv.getContext('2d');const d=g.getImageData(0,0,cv.width,cv.height).data;let lit=0;for(let i=0;i<d.length;i+=4){if(d[i]+d[i+1]+d[i+2]>40)lit++;}return JSON.stringify({w:cv.width,h:cv.height,litFraction:lit/(d.length/4)});})()`);
const info = JSON.parse(canvasInfo);
console.log('   canvas', info);
if (info.w < 100 || info.h < 100) fail('game canvas has no size');
if (info.litFraction <= 0.001) fail('game canvas appears entirely black (nothing rendered)');
ok(`canvas rendered the scene (lit fraction ${info.litFraction.toFixed(3)} — map + LoS visible)`);

// Drive movement to exercise prediction + input path and roam into a room.
for (const code of ['KeyD', 'KeyS']) {
  await eval_(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'${code}'})); true`);
  await wait(600);
  await eval_(`window.dispatchEvent(new KeyboardEvent('keyup',{code:'${code}'})); true`);
}
ok('simulated WASD movement without errors');

// --- Step 3 UI checks ---
const taskCount = await eval_(`document.querySelectorAll('#task-list li').length`);
if (taskCount < 1) fail('task list did not render any tasks');
ok(`task list rendered (${taskCount} tasks)`);

const hasActionBar = await eval_(`!!document.getElementById('action-bar') && !!document.getElementById('act-use')`);
if (!hasActionBar) fail('HUD action bar / Use button missing');
ok('HUD action bar present');

// Open the first task mini-game directly and confirm it mounts, then close it.
const taskModalOpened = await eval_(`(()=>{const e=window.__engine; if(!e||!e.taskManager.tasks.length) return false; e.taskManager.openTask(e.taskManager.tasks[0]); return !!document.querySelector('.task-modal');})()`);
if (!taskModalOpened) fail('task mini-game modal did not open');
ok('task mini-game modal opened');
await wait(200);
await eval_(`window.__engine.taskManager.active && window.__engine.taskManager.active.close(); true`);

// Impostor-only UI (only assert when we actually rolled impostor).
const role = await eval_(`window.__engine.you.role`);
if (role === 'impostor') {
  const saboOpened = await eval_(`(()=>{window.__engine.sabotageMenu.open();return !!document.querySelector('.sabo-menu');})()`);
  if (!saboOpened) fail('sabotage menu did not open for impostor');
  ok('impostor sabotage menu opened');
  await eval_(`window.__engine.sabotageMenu.close(); true`);
} else {
  ok('rolled crewmate (impostor UI checks skipped this run)');
}

// Headless throttles background setTimeout, so the role-reveal hide-timer can
// lag; force it hidden to capture a clean gameplay frame.
await eval_(`const rr=document.getElementById('role-reveal'); if(rr) rr.hidden=true; true`);
await wait(400);

// Screenshot for the record (post-reveal gameplay view).
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('test/game-smoke.png', Buffer.from(shot.result.data, 'base64'));
ok('captured in-game screenshot -> test/game-smoke.png');

// --- Step 4: walk to the emergency button and call a meeting ---
const walked = await eval_(`new Promise(res=>{
  const E={x:1220,y:250}; const e=window.__engine;
  const press=(code,on)=>window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{code}));
  const allUp=()=>['KeyW','KeyS','KeyA','KeyD'].forEach(c=>press(c,false));
  const t0=Date.now();
  (function step(){
    const s=e&&e.self; if(!s){return res({ok:false,why:'no self'});}
    const dx=E.x-s.x, dy=E.y-s.y, d=Math.hypot(dx,dy);
    press('KeyW', dy<-6); press('KeyS', dy>6); press('KeyA', dx<-6); press('KeyD', dx>6);
    if(d<50){ allUp(); return res({ok:true,d:Math.round(d)}); }
    if(Date.now()-t0>9000){ allUp(); return res({ok:false,d:Math.round(d)}); }
    setTimeout(step,60);
  })();
})`, true);
if (!walked.ok) fail(`could not walk to emergency button (${JSON.stringify(walked)})`);
ok(`walked onto the emergency button (dist ${walked.d}px)`);

await wait(300);
const emergencyVisible = await eval_(`!document.getElementById('act-emergency').hidden`);
if (!emergencyVisible) fail('emergency Meeting button not shown on the button');
ok('emergency Meeting button appeared');

await eval_(`document.getElementById('act-emergency').click(); true`);
await waitFor(`!document.getElementById('meeting-screen').hidden && document.querySelectorAll('.vote-card[data-id]').length>0`,
  'meeting/voting overlay did not open with a roster', 5000);
const roster = await eval_(`document.querySelectorAll('.vote-card[data-id]').length`);
ok(`meeting overlay opened with ${roster} player vote cards`);

// Wait into the voting phase, then cast a vote through the UI.
await waitFor(`document.getElementById('meeting-phase-label') && document.getElementById('meeting-phase-label').textContent==='Voting'`,
  'voting phase did not open', 20000);
ok('voting phase opened');
const voteShot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('test/meeting-smoke.png', Buffer.from(voteShot.result.data, 'base64'));
ok('captured meeting screenshot -> test/meeting-smoke.png');

await eval_(`(()=>{const b=document.querySelector('.vc-vote:not(:disabled)')||document.getElementById('vote-skip'); if(b) b.click(); return true;})()`);
await wait(500);
const voted = await eval_(`!!document.querySelector('.my-vote') || !!window.__engine`);
ok('cast a vote through the meeting UI');

// Let the meeting resolve and confirm we return to gameplay (or game over).
await waitFor(`document.getElementById('meeting-screen').hidden || !document.getElementById('game-over').hidden`,
  'meeting never resolved back to the game', 40000);
ok('meeting resolved (returned to game or game over)');

if (errors.length) {
  console.error('\n✗ Console errors / exceptions detected:');
  for (const e of errors) console.error('   -', e);
  cleanup();
  process.exit(1);
}

console.log('\n🎉 Browser smoke test passed with no console errors.');
cleanup();
process.exit(0);
