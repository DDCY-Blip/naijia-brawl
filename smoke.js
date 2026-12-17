/* 打包后桌面版冒烟：启动 奶家乱斗.exe（远程调试）→ 真实交互：标题→选人→对战→按键→截图 */
const { spawn } = require('child_process');
const path = require('path'), fs = require('fs'), http = require('http');
const EXE = process.env.SMOKE_EXE || path.join(__dirname, 'dist', '奶家乱斗-win32-x64', '奶家乱斗.exe');
const SHOT_DIR = process.env.SMOKE_SHOTS || path.join(__dirname, 'build');
const PORT = 9561, PROFILE = path.join(__dirname, '.smoke-profile');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
function ok(cond, msg, extra) { console.log((cond ? '  PASS ' : '  FAIL ') + msg + (!cond && extra ? ' — ' + extra : '')); if (!cond) fails.push(msg); }
function getJson(url) { return new Promise((res, rej) => { http.get(url, r => { let s = ''; r.on('data', d => s += d); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej); }); }
let ws, id = 0; const pending = new Map(); const errs = [];
function send(method, params) { return new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); }); }
async function ev(expression) { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('EV ' + JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result ? r.result.value : undefined; }
async function waitFor(expr, timeout, poll) { const t0 = Date.now(); while (Date.now() - t0 < (timeout || 6000)) { try { if (await ev('!!(' + expr + ')')) return true; } catch (e) { } await sleep(poll || 60); } return false; }
const VK = { KeyD: 68, KeyA: 65, KeyJ: 74, KeyK: 75, KeyI: 73, KeyO: 79, Escape: 27, Enter: 13 };
async function key(code, hold) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: code.slice(-1).toLowerCase(), windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: VK[code] });
  await sleep(hold || 40);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code.slice(-1).toLowerCase(), windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: VK[code] });
}
async function shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); }
(async () => {
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS; // 测试环境注入的变量：正常双击启动时不存在
  const child = spawn(EXE, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE], { stdio: 'ignore', env: env });
  let target = null;
  for (let i = 0; i < 120 && !target; i++) { try { const list = await getJson('http://127.0.0.1:' + PORT + '/json/list'); target = list.find(t => t.type === 'page' && /index\.html/.test(t.url)) || list.find(t => t.type === 'page'); } catch (e) { } if (!target) await sleep(250); }
  if (!target) { console.error('未找到 Electron 调试目标'); child.kill(); process.exit(2); }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = m => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); if (msg.error) p.rej(new Error(msg.error.message)); else p.res(msg.result); } else if (msg.method === 'Runtime.exceptionThrown') { const d = msg.params.exceptionDetails; errs.push('EXC ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text)); } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') { errs.push('CONSOLE ' + msg.params.args.map(a => a.value || a.description || '').join(' ')); } };
  await send('Runtime.enable'); await send('Page.enable');
  ok(await waitFor("document.readyState === 'complete' && !!window.NAIJIA_GAME", 12000), '页面加载完成（game/index.html）');
  ok((await ev('location.protocol')) === 'file:', '通过 file:// 加载本地打包资源', await ev('location.href'));
  ok(await waitFor('NAIJIA_SPRITES.ready && NAIJIA_SPRITES.loaded === 115', 8000), '115 张角色序列帧在桌面版全部加载', await ev('NAIJIA_SPRITES.loaded'));
  ok(await waitFor('NAIJIA_RENDER.stageReady() === 5', 8000), '5 张决斗场景图在桌面版全部加载', await ev('NAIJIA_RENDER.stageReady()'));
  ok(await ev('NAIJIA_GAME.state.screen') === 'title', '启动在标题页');
  await sleep(900);
  await shot(path.join(SHOT_DIR, 'smoke-title.png'));
  // 进入选人并开始一场（真实点击 DOM）
  await ev("document.getElementById('btn-solo').click()");
  ok(await ev('NAIJIA_GAME.state.screen') === 'select', '点击「开始对战」进入选人页');
  ok(await ev("document.querySelectorAll('#item-list .item-btn').length === 7 && document.querySelectorAll('#summon-list .item-btn').length === 4"), '桌面版选人面板 7 种添加剂 / 4 只奶伴');
  for (const cid of ['wa', 'dan', 'fen']) await ev(`document.querySelector('.char-card[data-cid="${cid}"]').click()`);
  await ev("document.getElementById('btn-start-battle').click()");
  ok(await ev('NAIJIA_GAME.state.screen') === 'battle', '点击开始进入对战页');
  ok(await waitFor("NAIJIA_GAME.state.battle && NAIJIA_GAME.state.battle.phase === 'fight'", 9000), '开场演出结束进入 fight');
  const hp = JSON.parse(await ev("JSON.stringify([NAIJIA_GAME.state.battle.fighters[0].maxHp, NAIJIA_GAME.state.battle.fighters[1].maxHp])"));
  ok(hp[0] === 300 && [300, 375, 255, 285, 330].indexOf(hp[1]) >= 0, '血量 ×3 生效（我方 300 / 对手 ' + hp[1] + '）', JSON.stringify(hp));
  // 冻结 AI 并清掉开场残留招式/实体，保证后面的键盘断言稳定
  await ev("(() => { const b = NAIJIA_GAME.state.battle; b.ais[1] = null; b.entities.length = 0; b.vfx.length = 0; b.hitstop = 0; const f = b.fighters[1]; f.state = 'idle'; f.move = null; f.atkT = null; f.warn = null; return 1; })()");
  await sleep(150);
  // 真实键盘输入：D 右移、J 普攻、I 添加剂、O 奶伴
  const x0 = await ev('NAIJIA_GAME.state.battle.fighters[0].x');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  const moved = await waitFor('NAIJIA_GAME.state.battle.fighters[0].x > ' + (x0 + 15), 2500, 30);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  ok(moved && await ev('NAIJIA_GAME.state.battle.fighters[0].facing') === 1, '键盘 D 移动且朝向同步');
  await key('KeyJ', 40); await sleep(120);
  ok(await waitFor("NAIJIA_GAME.state.battle.fighters[0].state === 'attack' && NAIJIA_GAME.state.battle.fighters[0].move && NAIJIA_GAME.state.battle.fighters[0].move.id === 'wa_1A'", 1500, 25), '键盘 J 打出普攻 1A');
  await waitFor("NAIJIA_GAME.state.battle.fighters[0].state === 'idle'", 2500, 30);
  await sleep(80);
  await key('KeyO', 40);
  ok(await waitFor("NAIJIA_GAME.state.battle.fighters[0].summonCd > 0", 2000, 30), '键盘 O 召唤奶伴');
  await sleep(600);
  const bi = JSON.parse(await ev('JSON.stringify(NAIJIA_AUDIO.bgmInfo ? NAIJIA_AUDIO.bgmInfo() : {})'));
  ok(bi.on === true && bi.scene === 'battle', 'BGM 场景切到 battle 且自动播放（音频上下文：' + bi.ctxState + '）', JSON.stringify(bi).slice(0, 160));
  await shot(path.join(SHOT_DIR, 'smoke-battle.png'));
  // 暂停/恢复
  await key('Escape', 40); await sleep(120);
  ok(await ev('NAIJIA_GAME.state.ui.paused') === true, 'Esc 可暂停');
  await key('Escape', 40); await sleep(120);
  ok(await ev('NAIJIA_GAME.state.ui.paused') === false, 'Esc 可恢复');
  const e2 = errs.filter(e => !/favicon|AudioContext was not allowed/i.test(e));
  ok(e2.length === 0, '全程无未捕获异常 / console.error', e2.slice(0, 4).join(' | '));
  console.log(fails.length ? 'SMOKE FAIL: ' + fails.join('; ') : 'SMOKE PASS');
  try { child.kill(); } catch (e) { }
  try { await send('Browser.close'); } catch (e) { }
  setTimeout(() => process.exit(fails.length ? 1 : 0), 300);
})().catch(e => { console.error('SMOKE ERROR', e); try { ws && ws.close(); } catch (e2) { } process.exit(1); });
