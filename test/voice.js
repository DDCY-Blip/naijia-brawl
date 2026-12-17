/* 角色语音片段与胜利动作测试：映射表 / 内嵌音频数据 / 引擎事件负载 / 每局胜利进入「大笑」动作 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..', 'game');
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/clips.js'), 'utf8'), { filename: 'clips.js' });
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/audio.js'), 'utf8'), { filename: 'audio.js' });
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/data.js'), 'utf8'), { filename: 'data.js' });
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8'), { filename: 'engine.js' });
const A = globalThis.NAIJIA_AUDIO, D = globalThis.NAIJIA_DATA, E = globalThis.NAIJIA_ENGINE;

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('  PASS ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? ' -> ' + JSON.stringify(extra) : '')); }
}
function blank() { return { left: false, right: false, up: false, down: false, light: false, skill: false, ult: false, sub: false, item: false, summon: false }; }
function mk(lineups) {
  const ba = new E.Battle({ lineups: lineups, ai: [false, false], difficulty: 'normal' });
  for (let i = 0; i < 100 && ba.phase === 'intro'; i++) ba.step([blank(), blank()]);
  ba.takeSfx();
  return ba;
}
function findSfx(list, key) { return list.filter(function (e) { return e.key === key; }); }

console.log('V1 语音映射表');
ok(A.voiceClipFor('victory', 'wa') === 'victory' && A.voiceClipFor('victory', 'gou') === 'victory', '胜利语音：奶蛙 / 奶狗 → clip1（victory）');
ok(['dan', 'shu', 'fen'].every(function (c) { return A.voiceClipFor('victory', c) == null; }), '其余角色没有专属胜利语音');
ok(A.voiceClipFor('ultStart', 'shu') === 'ultShu', '奶鼠开奥义 → clip2（ultShu）');
ok(A.voiceClipFor('ultStart', 'dan') === 'ultDanFen' && A.voiceClipFor('ultStart', 'fen') === 'ultDanFen', '奶蛋 / 奶粉开奥义 → clip3（ultDanFen）');
ok(A.voiceClipFor('ultStart', 'wa') === 'waFlow', '奶蛙开奥义 → clip4（waFlow）');
ok(A.voiceClipFor('sub', 'wa') === 'waFlow', '奶蛙奶遁 → clip4（waFlow）');
ok(A.voiceClipFor('ultStart', 'gou') == null && A.voiceClipFor('sub', 'dan') == null && A.voiceClipFor('sub', 'shu') == null && A.voiceClipFor('ultStart', 'nobody') == null, '未指定的角色/事件不误配语音');

console.log('V2 内嵌音频数据（js/clips.js ← audio/*.mp3）');
const info = A.clipInfo();
ok(info.keys.slice().sort().join(',') === 'ultDanFen,ultShu,victory,waFlow', '4 段片段齐全', info.keys);
const src = globalThis.NAIJIA_AUDIO_CLIPS;
for (const key of ['victory', 'ultShu', 'ultDanFen', 'waFlow']) {
  const s = String(src[key] || '');
  const b = Buffer.from(s.replace(/^data:audio\/mpeg;base64,/, ''), 'base64');
  const isMp3 = (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0);
  ok(s.indexOf('data:audio/mpeg;base64,') === 0 && isMp3 && b.length > 35000 && b.length < 60000, '片段 ' + key + ' 是合法 mp3 且大小吻合', { bytes: b.length });
}

console.log('V3 引擎事件：开奥义 ultStart 携带角色');
const ULT_KEY = { wa: 'waFlow', dan: 'ultDanFen', shu: 'ultShu', fen: 'ultDanFen', gou: null };
for (const cid of ['wa', 'dan', 'shu', 'fen', 'gou']) {
  const ba = mk([[{ charId: cid, itemId: 'candy' }], [{ charId: 'wa', itemId: 'candy' }]]);
  const f = ba.fighters[0];
  f.meter = 4;
  const started = ba.startUlt(f);
  const evs = findSfx(ba.takeSfx(), 'ultStart');
  ok(started && evs.length === 1 && evs[0].charId === cid && (A.voiceClipFor('ultStart', evs[0].charId) || null) === ULT_KEY[cid],
    cid + ' 开奥义：ultStart.charId=' + cid + ' → 片段 ' + (ULT_KEY[cid] || '（无，走合成音）'),
    evs);
}

console.log('V4 引擎事件：奶遁 sub 携带角色');
{
  const ba = mk([[{ charId: 'wa', itemId: 'candy' }], [{ charId: 'dan', itemId: 'candy' }]]);
  const f = ba.fighters[0], opp = ba.fighters[1];
  f.x = 400; opp.x = 520; f.subCd = 0;
  const done = ba.trySub(f, opp);
  const evs = findSfx(ba.takeSfx(), 'sub');
  ok(done && evs.length === 1 && evs[0].charId === 'wa' && A.voiceClipFor('sub', evs[0].charId) === 'waFlow', '奶蛙奶遁成功：sub.charId=wa → clip4（waFlow）', evs);
  const ba2 = mk([[{ charId: 'shu', itemId: 'candy' }], [{ charId: 'dan', itemId: 'candy' }]]);
  ba2.fighters[0].subCd = 0;
  ba2.trySub(ba2.fighters[0], ba2.fighters[1]);
  const ev2 = findSfx(ba2.takeSfx(), 'sub');
  ok(ev2.length === 1 && ev2[0].charId === 'shu' && A.voiceClipFor('sub', 'shu') == null, '奶鼠奶遁：sub.charId=shu，无专属语音（走合成音）', ev2);
}

console.log('V5 每局结束：胜利方进入「大笑」胜利动作 + victory 事件');
{
  const ba = mk([[{ charId: 'wa', itemId: 'candy' }, { charId: 'shu', itemId: 'candy' }], [{ charId: 'fen', itemId: 'candy' }, { charId: 'gou', itemId: 'candy' }]]);
  ba.fighters[1].hp = 0;
  ba.onKO(1, 0, ba.fighters[0]);
  const evs = findSfx(ba.takeSfx(), 'victory');
  const w = ba.fighters[0], l = ba.fighters[1];
  ok(evs.length === 1 && evs[0].charId === 'wa' && evs[0].side === 0 && A.voiceClipFor('victory', evs[0].charId) === 'victory', '第 1 局奶蛙胜：victory.charId=wa → clip1', evs);
  ok(w.state === 'win' && w.stateTimer === 0, '胜者状态切到 win（大笑胜利动作）', { st: w.state, t: w.stateTimer });
  ok(l.state === 'ko', '败者状态为 ko（笑瘫）', l.state);
  ok(ba.ko && typeof ba.ko.startFrame === 'number' && ba.ko.winnerSide === 0 && ba.ko.loserSide === 1, 'ko 记录 startFrame（供大笑动画计时）', ba.ko);
  for (let i = 0; i < 42; i++) ba.step([blank(), blank()]);
  ok(w.state === 'win' && w.stateTimer >= 18, '大笑动作持续计时（顿帧结束后 stateTimer 递增）', { st: w.state, t: w.stateTimer });
  // 打完 ko 的 115 帧 → 进入 transition 换人：胜者留在场上复位 idle，败方换下一位
  for (let i = 0; i < 120 && ba.phase === 'ko'; i++) ba.step([blank(), blank()]);
  ok(ba.phase === 'transition' && ba.fighters[0].state !== 'win' && ba.fighters[0].ch.id === 'wa', '换人阶段：胜者留在场上并收招', { phase: ba.phase, st: ba.fighters[0].state, cid: ba.fighters[0].ch.id });
  for (let i = 0; i < 90 && ba.phase !== 'fight'; i++) ba.step([blank(), blank()]);
  ba.takeSfx();
  const w2 = ba.fighters[1];
  ok(ba.phase === 'fight' && w2.ch.id === 'gou', '第 2 局奶狗作为败方下一人上场', { phase: ba.phase, cid: w2.ch.id });
  ba.fighters[0].hp = 0;
  ba.onKO(0, 1, w2);
  const evs2 = findSfx(ba.takeSfx(), 'victory');
  ok(evs2.length === 1 && evs2[0].charId === 'gou' && evs2[0].side === 1 && A.voiceClipFor('victory', evs2[0].charId) === 'victory' && w2.state === 'win' && w2.stateTimer === 0, '第 2 局奶狗胜：victory.charId=gou → clip1，并进入 win', evs2);
}

console.log('V6 时间到结束同样触发胜利方大笑与 victory');
{
  const ba = mk([[{ charId: 'dan', itemId: 'candy' }], [{ charId: 'fen', itemId: 'candy' }]]);
  ba.timer = 1; ba.fighters[0].hp = ba.fighters[0].maxHp; ba.fighters[1].hp = ba.fighters[1].maxHp * 0.5;
  ba.step([blank(), blank()]);
  const evs = findSfx(ba.takeSfx(), 'victory');
  ok(ba.phase === 'ko' && evs.length === 1 && evs[0].charId === 'dan' && A.voiceClipFor('victory', 'dan') == null && ba.fighters[0].state === 'win', '时间到：血量高的一方（奶蛋）胜，进入 win；无专属胜利语音则只走合成音', evs);
}

console.log('V7 胜利方在空中 KO 对手：落地后同样进入大笑动作');
{
  const ba = mk([[{ charId: 'gou', itemId: 'candy' }], [{ charId: 'wa', itemId: 'candy' }]]);
  const w = ba.fighters[0];
  w.onGround = false; w.y = 520; w.vy = -2; w.state = 'attack';
  ba.fighters[1].hp = 0;
  ba.onKO(1, 0, w);
  ok(w.state !== 'win', '空中获胜时先保持空中状态', w.state);
  for (let i = 0; i < 70 && w.state !== 'win'; i++) ba.step([blank(), blank()]);
  ok(w.onGround && w.state === 'win', '落地后自动切到 win（大笑胜利动作）', { st: w.state, y: w.y, onGround: w.onGround });
}

console.log('V8 奶遁·脱壳释放特效（残影烟雾 / 位移拖尾 / 落点双环）');
{
  const ba = mk([[{ charId: 'wa', itemId: 'candy' }], [{ charId: 'dan', itemId: 'candy' }]]);
  const f = ba.fighters[0], opp = ba.fighters[1];
  f.x = 400; opp.x = 560; opp.facing = -1; f.subCd = 0; ba.takeSfx();
  const oldX = f.x;
  const done = ba.trySub(f, opp);
  const byType = {};
  ba.vfx.forEach(function (v) { byType[v.type] = v; });
  ok(done && !!byType.subburst && !!byType.subtrail && !!byType.subappear && !!byType.text, '成功脱壳时生成 subburst / subtrail / subappear / 文字四类特效', Object.keys(byType));
  ok(byType.subburst && byType.subburst.x === oldX && byType.subburst.charId === 'wa' && byType.subburst.facing === 1, '原地爆点带角色残影信息（charId / 朝向）', byType.subburst);
  ok(byType.subtrail && byType.subtrail.x === oldX && byType.subtrail.x2 === f.x && byType.subtrail.dir === 1, '位移拖尾从原地连到落点', byType.subtrail);
  ok(byType.subappear && byType.subappear.x === f.x && Math.abs(f.x - oldX) > 40, '落点特效出现在新位置', { x: byType.subappear && byType.subappear.x, nx: f.x });
  ok(byType.text && byType.text.text === '奶遁·脱壳！' && byType.text.bold === true, '提示文字为「奶遁·脱壳！」加粗', byType.text);
  ok(ba.shake >= 7, '脱壳瞬间镜头震动增强（shake ≥ 7）', ba.shake);
  for (let i = 0; i < 40; i++) ba.step([blank(), blank(), blank()].slice(0, 2).map(function () { return blank(); }));
  ok(ba.vfx.every(function (v) { return v.type !== 'subburst' && v.type !== 'subtrail' && v.type !== 'subappear'; }), '特效在寿命结束后自动清理', ba.vfx.length);
}

console.log('\nVOICE RESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
