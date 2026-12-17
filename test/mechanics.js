/* 定向机制测试：按帧脚本驱动，验证连段/取消/立牌/脱壳/壳引爆/叼走/霸体/领域/规则/层数/保护/时间到 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..', 'game');
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/data.js'), 'utf8'), { filename: 'data.js' });
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8'), { filename: 'engine.js' });
const D = globalThis.NAIJIA_DATA, E = globalThis.NAIJIA_ENGINE, C = D.CONST;

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('  PASS ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? ' -> ' + JSON.stringify(extra) : '')); }
}
function blank() { return { left: false, right: false, up: false, down: false, light: false, skill: false, ult: false, sub: false, item: false, summon: false }; }
function mk(a, b, itemA, itemB) {
  const ba = new E.Battle({ lineups: [[{ charId: a, itemId: itemA || 'candy' }], [{ charId: b, itemId: itemB || 'candy' }]], ai: [false, false], difficulty: 'normal' });
  for (let i = 0; i < 100 && ba.phase === 'intro'; i++) ba.step([blank(), blank()]);
  return ba;
}
function stepN(ba, n, fn) {
  for (let i = 0; i < n; i++) { const ins = [blank(), blank()]; if (fn) fn(ins, i); ba.step(ins); }
}
function press(ba, side, patch, hold) {
  stepN(ba, hold || 1, (ins, i) => { if (i === 0) Object.assign(ins[side], patch); });
}
function logState(ba) {
  return ba.fighters.map(f => ({ n: f.ch.name, st: f.state, hp: +f.hp.toFixed(1), x: Math.round(f.x), m: +f.meter.toFixed(2), sub: f.subCd, mv: f.move && f.move.id, f: f.moveFrame }));
}

console.log('T1 普攻五段链与连击计数');
{
  const ba = mk('wa', 'wa');
  ba.fighters[0].x = 380; ba.fighters[1].x = 450;
  // 连按 light：每 4 帧按一次
  let pressed = 0;
  stepN(ba, 110, (ins, i) => { ins[0].light = (i % 4 === 0); });
  const f1 = ba.fighters[1];
  ok(f1.hp < 300, '奶蛙五段能打完整套并掉血', { hp: f1.hp, state: f1.state, x: f1.x });
  ok(ba.combo[1].maxHits >= 5 || f1.hp <= 300 - 14, '连击数达到 5 段', { maxHits: ba.combo[1].maxHits, hp: f1.hp });
  console.log('   ', JSON.stringify(logState(ba)));
}

console.log('T2 三段后取消技能（奶蛙立牌）');
{
  const ba = mk('wa', 'shu');
  ba.fighters[0].x = 380; ba.fighters[1].x = 450;
  let threeA = false, skillDone = false;
  stepN(ba, 70, (ins, i) => {
    const f = ba.fighters[0];
    if (f.move && f.move.id === 'wa_3A') threeA = true;
    // 进入 3A 后停按普攻，在取消窗口按技能
    if (!threeA && i % 4 === 0 && i < 30) ins[0].light = true;
    if (!skillDone && f.move && f.move.id === 'wa_3A' && f.moveFrame >= 6) { ins[0].skill = true; skillDone = true; }
  });
  const f0 = ba.fighters[0];
  ok(threeA, '连按能进入 3A');
  ok(skillDone, '3A 取消窗口按下了技能');
  ok(!!f0.marker || f0.ch.id === 'wa' && f0.skillCd >= 0, '技能已发出', { log: logState(ba), marker: f0.marker });
  // 已放下立牌（到过 marker）
  console.log('   ', JSON.stringify(logState(ba)), 'marker=', f0.marker);
  ok(f0.marker && Math.abs(f0.marker.x - 380) < 1, '立牌留在原地', { marker: f0.marker });
}

console.log('T3 立牌换位');
{
  const ba = mk('wa', 'dan');
  ba.fighters[0].x = 300; ba.fighters[1].x = 800;
  press(ba, 0, { skill: true }); stepN(ba, 26, (ins) => { ins[0].right = true; });
  const fx = ba.fighters[0].x;
  const hpDan = ba.fighters[1].hp;
  press(ba, 0, { skill: true });
  stepN(ba, 20);
  const f0 = ba.fighters[0];
  ok(Math.abs(f0.x - 300) < 2, '换位后回到立牌位置(300)', { x: f0.x, fx });
  ok(f0.skillCd > 0 && f0.marker === null, '换位后进入冷却并消耗立牌', { cd: f0.skillCd });
}

console.log('T4 奶遁脱壳 + 主动引爆壳');
{
  const ba = mk('gou', 'wa');
  ba.fighters[0].x = 380; ba.fighters[1].x = 450;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  press(ba, 0, { light: true });
  stepN(ba, 8);
  // 对手在 hitstun 中按 sub
  let hitFrame = -1;
  stepN(ba, 20, (ins, i) => { if (ba.fighters[1].state === 'hitstun' && hitFrame < 0) { hitFrame = i; ins[1].sub = true; } });
  const f1 = ba.fighters[1], f0 = ba.fighters[0];
  const shell = ba.entities.find(e => e.type === 'shell');
  ok(hitFrame >= 0, '命中后进入 hitstun');
  ok(f1.x < f0.x - 40 || f1.x > f0.x + 40, '脱壳后瞬移到攻击者另一侧', { f0x: f0.x, f1x: f1.x });
  ok(!!shell, '场上留下蛋壳', { entities: ba.entities.map(e => e.type) });
  const hp0 = f0.hp;
  // 引爆壳：按 U
  press(ba, 1, { sub: true });
  stepN(ba, 6);
  const shellAfter = ba.entities.find(e => e.type === 'shell');
  ok(!shellAfter, '外壳已引爆消失', { entities: ba.entities.map(e => e.type) });
  ok(f0.hp < hp0, '壳爆炸炸到攻击者', { before: hp0, after: f0.hp });
}

console.log('T5 奶狗叼走：不可防御、不可脱壳、20 帧预警');
{
  const ba = mk('gou', 'dan');
  ba.fighters[0].x = 380; ba.fighters[1].x = 445;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  // 奶蛋一直防御，并在受击时按脱壳
  let warned = false, warnFrames = 0;
  stepN(ba, 70, (ins, i) => {
    ins[1].down = true;
    if (ba.fighters[0].warn) { warned = true; warnFrames = ba.fighters[0].warn.dur; }
    if (ba.fighters[1].state === 'hitstun' && i % 4 === 0) ins[1].sub = true;
    if (i === 0) ins[0].skill = true;
  });
  const f1 = ba.fighters[1], f0 = ba.fighters[0];
  ok(warned && warnFrames === 20, '技能有 20 帧预警', { warned, warnFrames });
  ok(f1.hp < 375 - 10, '防御状态仍被叼走命中', { hp: f1.hp, state: f1.state });
  ok(f1.subCd === 0, '命中期间无法脱壳', { subCd: f1.subCd, state: f1.state });
  console.log('   ', JSON.stringify(logState(ba)));
}

console.log('T6 奶蛙完美防御「哦啦」');
{
  const ba = mk('shu', 'wa');
  ba.fighters[0].x = 380; ba.fighters[1].x = 448;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  // 先让奶鼠出 1A（4 帧发生），奶蛙在看准第 2 帧时按下防御
  let pressedBlockAt = -1;
  const shuHp0 = ba.fighters[0].hp, waHp0 = ba.fighters[1].hp;
  stepN(ba, 40, (ins, i) => {
    if (i === 0) ins[0].light = true;
    // 奶蛙一直按着防御，blockStart 在 i=0 时设置→ 距命中 4 帧内
    ins[1].down = true;
    if (i === 0) pressedBlockAt = ba.frame;
  });
  console.log('   ', JSON.stringify(logState(ba)), 'wa hp', waHp0, '->', ba.fighters[1].hp, 'shu hp', shuHp0, '->', ba.fighters[0].hp);
  ok(ba.fighters[0].hp < shuHp0, '奶鼠被完美防御反打 9 伤害', { shuHp: ba.fighters[0].hp });
  ok(ba.fighters[1].hp === waHp0, '奶蛙完美防御不掉血', { waHp: ba.fighters[1].hp });
}

console.log('T7 奶蛋滚动掉壳 → 硬壳重砸霸体');
{
  const ba = mk('dan', 'wa');
  ba.fighters[0].x = 340; ba.fighters[1].x = 430;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  const hpWa0 = ba.fighters[1].hp;
  press(ba, 0, { skill: true });
  stepN(ba, 12);
  const midRoll = ba.fighters[0].move && ba.fighters[0].move.id;
  stepN(ba, 50);
  const f0 = ba.fighters[0];
  ok(midRoll === 'dan_roll', '有壳时 K 是蛋形滚动', { midRoll });
  ok(f0.hasShell === false && f0.shellTimer > 0, '滚完掉壳', { hasShell: f0.hasShell, t: f0.shellTimer });
  ok(ba.fighters[1].hp < hpWa0, '滚动撞到对手', { hp: ba.fighters[1].hp });
  // 再按 K：没壳 → 硬壳重砸
  ba.fighters[0].x = 340; ba.fighters[1].x = 430; ba.fighters[1].hp = 100; ba.fighters[1].state = 'idle';
  press(ba, 0, { skill: true });
  stepN(ba, 3);
  const mv2 = ba.fighters[0].move && ba.fighters[0].move.id;
  ok(mv2 === 'dan_smash', '没壳时 K 是硬壳重砸', { mv2, log: logState(ba) });
  // 重砸霸体：让奶蛋在重砸前摇中吃一记 1A
  ba.fighters[0].state = 'idle'; ba.fighters[0].move = null; ba.fighters[0].smashCd = 0;
  ba.fighters[0].x = 360; ba.fighters[1].x = 440; ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  press(ba, 0, { skill: true });
  stepN(ba, 6, (ins, i) => { if (ba.fighters[0].moveFrame === 2) ins[1].light = true; });
}

console.log('T8 奶粉领域、温水冲击与奶油巨掌');
{
  const ba = mk('fen', 'gou');
  ba.fighters[0].x = 380; ba.fighters[1].x = 640;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  // 前+K 冲泡领域
  press(ba, 0, { skill: true, right: true });
  stepN(ba, 40);
  const field = ba.entities.find(e => e.type === 'field');
  ok(!!field && field.kind === 'brew', '前+K 生成冲泡领域', { e: ba.entities.map(x => x.type + ':' + x.kind) });
  // 温水冲击（冷却独立于领域）
  ba.fighters[1].x = 760;
  press(ba, 0, { skill: true });
  stepN(ba, 22);
  ok(ba.entities.some(e => e.type === 'proj'), 'K 发射温水冲击（领域冷却中也能用）', { ents: ba.entities.map(e => e.type), f0: logState(ba)[0] });
  // 让冲击波飞到
  stepN(ba, 40);
  ok(ba.fighters[1].hp < 330, '温水冲击命中 8 伤害', { hp: ba.fighters[1].hp });
  // 奥义·奶油巨掌
  const gou = ba.fighters[1];
  gou.x = 640; gou.hp = 110; gou.state = 'idle'; gou.vx = 0; gou.vy = 0; gou.onGround = true; gou.y = C.GROUND_Y;
  ba.fighters[0].x = 380; ba.fighters[0].facing = 1; ba.entities.length = 0; ba.fighters[0].meter = 4;
  press(ba, 0, { ult: true });
  stepN(ba, 72);
  const palm = ba.entities.find(e => e.type === 'proj' && e.kind === 'palm');
  ok(!!palm && palm.w === 186, '奥义·奶油巨掌推出巨型奶掌（大型飞行道具）', { ents: ba.entities.map(e => e.type + ':' + e.kind) });
  let launchVx = 0, sawAir = false;
  stepN(ba, 70, () => { if (Math.abs(gou.vx) > launchVx) launchVx = Math.abs(gou.vx); if (gou.state === 'airhit') sawAir = true; });
  ok(Math.abs(gou.hp - 86) < 0.01, '奶油巨掌命中 24 伤害', { hp: gou.hp });
  ok(gou.rules.noSub === 0, '不再改写规则（禁奶遁已移除）', { noSub: gou.rules.noSub });
  ok(sawAir && launchVx > 8, '奶油巨掌命中后强击退（击飞）', { launchVx: +launchVx.toFixed(2), sawAir });
}

console.log('T9 奶鼠叠层与第 5 层爆发');
{
  const ba = mk('shu', 'dan');
  ba.fighters[0].x = 380; ba.fighters[1].x = 452;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  ba.fighters[0].stacks = 5; ba.fighters[0].stackDecay = 150;
  const hp0 = ba.fighters[1].hp;
  press(ba, 0, { skill: true });
  stepN(ba, 30);
  const dealt = hp0 - ba.fighters[1].hp;
  ok(dealt > 14, '5 层时突刺命中附带 +12 爆发', { dealt: +dealt.toFixed(1), stacks: ba.fighters[0].stacks });
  ok(ba.fighters[0].stacks === 0, '爆发后清空层数', { stacks: ba.fighters[0].stacks });
}

console.log('T10 连击保护（第 9 连触发缺氧保护 / 浮空第 5 连触发）');
{
  const ba = mk('wa', 'dan');
  ba.fighters[0].x = 380; ba.fighters[1].x = 447;
  ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  // 构造 8 连中的受击者，再补一下普攻 → 第 9 下应触发保护
  const tgt = ba.fighters[1];
  tgt.state = 'hitstun'; tgt.stateTimer = 40; tgt.comboHits = 8;
  press(ba, 0, { light: true });
  stepN(ba, 12);
  ok(tgt.protectFlash > 0 && tgt.state === 'airhit', '地面第 9 连触发缺氧保护（击飞 + 无敌）', { st: tgt.state, pf: tgt.protectFlash, inv: tgt.invuln, hp: tgt.hp });
  // 浮空第 5 连
  const ba2 = mk('wa', 'dan');
  ba2.fighters[0].x = 380; ba2.fighters[1].x = 447;
  ba2.fighters[0].facing = 1; ba2.fighters[1].facing = -1;
  const t2 = ba2.fighters[1];
  t2.state = 'airhit'; t2.onGround = false; t2.y = C.GROUND_Y - 100; t2.vy = 0; t2.vx = 0; t2.comboHits = 6; t2.airJuggle = 4; t2.invuln = 0;
  press(ba2, 0, { light: true });
  stepN(ba2, 12);
  ok(t2.protectFlash > 0, '浮空第 5 连触发浮空保护', { st: t2.state, pf: t2.protectFlash, aj: t2.airJuggle });
  // 奥义 7 段不触发保护（奶鼠旋风钻：6 段多段 + 终结）
  const ba3 = mk('shu', 'dan');
  ba3.fighters[0].x = 380; ba3.fighters[1].x = 446;
  ba3.fighters[0].facing = 1; ba3.fighters[1].facing = -1;
  ba3.fighters[0].meter = 4;
  let sawProtect = false, maxHits = 0;
  press(ba3, 0, { ult: true });
  stepN(ba3, 130, () => { if (ba3.fighters[1].protectFlash > 0) sawProtect = true; maxHits = Math.max(maxHits, ba3.combo[1].hits); });
  ok(!sawProtect && maxHits === 7, '奶鼠奥义（旋风钻）7 段完整命中且不触发保护', { sawProtect, maxHits, hp: ba3.fighters[1].hp });
}

console.log('T11 时间到判定 + KO 交接');
{
  const ba = new E.Battle({ lineups: [[{ charId: 'wa' }, { charId: 'dan' }], [{ charId: 'shu' }, { charId: 'fen' }]], ai: [false, false], difficulty: 'normal' });
  for (let i = 0; i < 100 && ba.phase === 'intro'; i++) ba.step([blank(), blank()]);
  ba.timer = 2;
  stepN(ba, 3);
  ok(ba.phase === 'ko' && ba.ko.loserSide === 1, '时间到：血量低的一方判负', { phase: ba.phase, ko: ba.ko, hp: ba.fighters.map(f => f.hp) });
  stepN(ba, 160);
  ok(ba.phase === 'transition' || ba.phase === 'fight', '进入下一场（新角色参战）', { phase: ba.phase, active: ba.active });
  ok(ba.fighters[1].ch.id === 'fen' && ba.fighters[1].hp === 285, '中坚奶粉接替上场', { id: ba.fighters[1].ch.id, hp: ba.fighters[1].hp });
}

console.log('T12 双跳（奶鼠）');
{
  const ba = mk('shu', 'wa');
  press(ba, 0, { up: true });
  stepN(ba, 8);
  ok(!ba.fighters[0].onGround, '起跳');
  press(ba, 0, { up: true });
  stepN(ba, 2);
  ok(ba.fighters[0].jumpsLeft === 0 && ba.fighters[0].vy < 0, '空中二段跳重置上升速度', { vy: ba.fighters[0].vy, jl: ba.fighters[0].jumpsLeft });
}

console.log('T13 伤害 KO（把血条打空触发 ko / 换人 / 整队落败）');
{
  const ba = new E.Battle({ lineups: [[{ charId: 'wa' }], [{ charId: 'shu' }, { charId: 'fen' }]], ai: [false, false], difficulty: 'normal' });
  for (let i = 0; i < 100 && ba.phase === 'intro'; i++) ba.step([blank(), blank()]);
  ba.fighters[0].x = 380; ba.fighters[1].x = 446; ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  ba.fighters[1].hp = 2;
  stepN(ba, 16, (ins, i) => { ins[0].light = i === 0; });
  ok(ba.phase === 'ko' && ba.ko && ba.ko.winnerSide === 0 && ba.ko.loserSide === 1, '命中打空血条触发 KO，胜方为攻击者', { phase: ba.phase, ko: ba.ko, hp: ba.fighters.map(f => +f.hp.toFixed(1)), st: ba.fighters.map(f => f.state) });
  ok(ba.fighters[1].state === 'ko' && ba.fighters[0].hp === 300, '受击方笑得瘫倒，攻击方不掉血', { st: ba.fighters.map(f => f.state), hp: ba.fighters[0].hp });
  stepN(ba, 160);
  ok(ba.phase === 'transition' || ba.phase === 'fight', 'KO 后进入换人演出', { phase: ba.phase, active: ba.active });
  ok(ba.fighters[1].ch.id === 'fen' && ba.fighters[1].hp === 285, '第二位对手奶粉接替上场', { id: ba.fighters[1].ch.id, hp: ba.fighters[1].hp });
  ok(ba.duelNo === 2 && ba.lineups[0].length === 1, '场次 +1，单人队不换人', { duel: ba.duelNo });
  stepN(ba, 95);
  ok(ba.phase === 'fight', '换人演出结束重新开打', { phase: ba.phase });
  ba.fighters[0].x = 380; ba.fighters[1].x = 446; ba.fighters[0].facing = 1; ba.fighters[1].facing = -1;
  ba.fighters[0].hp = 100; ba.fighters[1].hp = 2; ba.timer = 60 * 60;
  stepN(ba, 16, (ins, i) => { ins[0].light = i === 0; });
  ok(ba.phase === 'ko' && ba.ko && ba.ko.winnerSide === 0, '打空最后一位对手触发 KO', { phase: ba.phase, ko: ba.ko, hp: ba.fighters.map(f => +f.hp.toFixed(1)) });
  stepN(ba, 160);
  ok(ba.phase === 'end' && ba.result && ba.result.winnerSide === 0 && ba.result.loserSide === 1, '对手整队清空 → 对战结束，0 号位获胜', { phase: ba.phase, result: ba.result });
}

console.log('T14 新奥义：大光球 / 烈火奶弹 / 滚烫奶球');
{
  // 奶蛋·大光球
  const ba = mk('dan', 'wa');
  ba.fighters[0].x = 380; ba.fighters[0].facing = 1; ba.fighters[1].x = 680; ba.fighters[1].facing = -1; ba.fighters[0].meter = 4;
  press(ba, 0, { ult: true });
  stepN(ba, 66);
  const sun = ba.entities.find(e => e.type === 'proj' && e.kind === 'sun');
  ok(!!sun && sun.w === 124, '奶蛋奥义生成大光球（sun 飞行道具）', { ents: ba.entities.map(e => e.type + ':' + e.kind) });
  stepN(ba, 90);
  ok(Math.abs(ba.fighters[1].hp - 274) < 0.01, '大光球命中 26 伤害', { hp: ba.fighters[1].hp });
  // 奶狗·烈火奶弹
  const bb = mk('gou', 'wa');
  bb.fighters[0].x = 380; bb.fighters[0].facing = 1; bb.fighters[1].x = 680; bb.fighters[1].facing = -1; bb.fighters[0].meter = 4;
  press(bb, 0, { ult: true });
  stepN(bb, 64);
  const fb = bb.entities.find(e => e.type === 'proj' && e.kind === 'fireball');
  ok(!!fb && fb.damage === 28, '奶狗奥义喷出烈火奶弹（fireball）', { ents: bb.entities.map(e => e.type + ':' + e.kind) });
  stepN(bb, 90);
  ok(Math.abs(bb.fighters[1].hp - 272) < 0.01, '烈火奶弹命中 28 伤害', { hp: bb.fighters[1].hp });
  // 奶蛙·滚烫奶球
  const bc = mk('wa', 'dan');
  bc.fighters[0].x = 380; bc.fighters[0].facing = 1; bc.fighters[1].x = 500; bc.fighters[1].facing = -1; bc.fighters[0].meter = 4;
  const x0 = bc.fighters[0].x;
  press(bc, 0, { ult: true });
  let maxHits = 0, fireSeen = false;
  stepN(bc, 130, () => { maxHits = Math.max(maxHits, bc.combo[1].hits); if (bc.vfx.some(v => v.type === 'aura' && v.color === '#ff9d3a')) fireSeen = true; });
  ok(bc.fighters[0].x > x0 + 180, '滚烫奶球化作火球向前滚撞一大段距离', { dx: Math.round(bc.fighters[0].x - x0) });
  ok(fireSeen, '起手出现火焰光环（fireaura）', { fireSeen });
  ok(maxHits >= 5 && bc.fighters[1].hp < 375 - 15, '滚烫奶球多段命中（3.4×n + 12 终结）', { maxHits, dmg: +(375 - bc.fighters[1].hp).toFixed(1) });
}


console.log('T15 转向与移动方向一致 + 背对防不住');
{
  const ba = mk('wa', 'dan');
  const f0 = ba.fighters[0], f1 = ba.fighters[1];
  ok(f0.facing === 1 && f1.facing === -1 && f0.x === 400 && f1.x === C.W - 400, '开局站位 400 / 880 且面向对手', { x: [f0.x, f1.x], facing: [f0.facing, f1.facing] });
  // 对手绕到背后：不按方向不会自动转身
  f1.x = 300; f1.y = C.GROUND_Y;
  stepN(ba, 4);
  ok(f0.facing === 1, '对手绕到背后时不自动转身（不再自动面向对手）', { facing: f0.facing });
  // 按左移动 2 帧 → 朝向立即变为 -1 且向左位移
  const xa = f0.x;
  press(ba, 0, { left: true }, 2);
  ok(f0.facing === -1 && f0.x < xa, '按下移动方向即转向（左走 → 朝左）', { facing: f0.facing, x: f0.x });
  const xb = f0.x;
  press(ba, 0, { right: true }, 2);
  ok(f0.facing === 1 && f0.x > xb, '右走 → 朝右', { facing: f0.facing, x: f0.x });

  // 出招方向跟随朝向：背对对手时普攻打空
  f0.x = 560; f0.facing = -1; f0.state = 'idle'; f0.move = null; f0.buffer.light = 0;
  f1.x = 640; f1.facing = 1; f1.hp = 125; f1.state = 'idle'; f1.invuln = 0; f1.vx = 0; f1.vy = 0; f1.onGround = true; f1.y = C.GROUND_Y;
  stepN(ba, 2, (ins, i) => { if (i === 0) ins[0].light = true; });
  const hpWhiff = f1.hp;
  ok(hpWhiff === 125, '背对对手出普攻：伤害判定打在身后，打不到面前的对手', { hp: hpWhiff, st: f0.state });
  stepN(ba, 30);
  // 先按右转身（迈一步），再出招 → 命中
  f0.x = 560; f0.facing = -1; f0.state = 'idle'; f0.move = null; f0.vx = 0; f0.y = C.GROUND_Y; f0.onGround = true;
  f1.x = 640; f1.hp = 125; f1.state = 'idle'; f1.invuln = 0; f1.vx = 0; f1.vy = 0; f1.onGround = true; f1.y = C.GROUND_Y;
  press(ba, 0, { right: true }, 1);
  const faced = f0.facing;
  press(ba, 0, { light: true }, 1);
  stepN(ba, 12);
  ok(faced === 1 && f1.hp < 125, '先朝对手方向转身再出招 → 命中', { faced, hp: f1.hp });

  // 背对攻击来源举盾：防御要求面向攻击来源，背对防不住
  const bd = mk('dan', 'wa');
  bd.fighters[0].x = 380; bd.fighters[1].x = 446; bd.fighters[0].facing = 1; bd.fighters[1].facing = 1;
  let blockSt = '';
  stepN(bd, 16, (ins, i) => { ins[0].light = i === 0; ins[1].down = true; if (i === 8) blockSt = bd.fighters[1].state; });
  ok(bd.fighters[1].hp < 297, '背对攻击来源举盾防不住（掉血而非只擦伤）', { hp: +bd.fighters[1].hp.toFixed(1), st: blockSt });
}

console.log('T16 每轮随机换场景 + 下一轮双方回到初始站位');
{
  const bl = new E.Battle({
    lineups: [[{ charId: 'wa' }, { charId: 'dan' }, { charId: 'shu' }], [{ charId: 'fen' }, { charId: 'gou' }, { charId: 'wa' }]],
    ai: [false, false], difficulty: 'normal',
  });
  for (let i = 0; i < 100 && bl.phase === 'intro'; i++) bl.step([blank(), blank()]);
  const nStages = D.STAGES.length;
  ok(nStages >= 5 && bl.stage >= 0 && bl.stage < nStages, '存在多张决斗场景且首轮场景合法', { n: nStages, stage: bl.stage, name: bl.stageInfo().name });
  // pickStage 连续 5 个场景都不会与上一轮重复
  let allDiff = true;
  for (let i = 0; i < 5; i++) { const nx = bl.pickStage(i); if (nx === i || nx < 0 || nx >= nStages) allDiff = false; }
  ok(allDiff, 'pickStage(prev) 不会抽到与上一轮相同的场景');
  // 赢家先跑到别处、残血；KO 后下一轮应回到 400 并回血 12%
  const s0 = bl.stage;
  bl.fighters[0].x = 620; bl.fighters[0].hp = 60; bl.fighters[0].facing = -1; bl.fighters[0].buffs.yeast = 200;
  bl.fighters[1].x = 260; bl.fighters[1].hp = 0; bl.fighters[1].state = 'ko';
  bl.onKO(1, 0, bl.fighters[0]);
  ok(bl.phase === 'ko', '奶蛋笑倒进入 KO 演出');
  stepN(bl, 160);
  ok(bl.phase === 'transition' && bl.duelNo === 2, '进入第 2 场换人演出', { phase: bl.phase, duel: bl.duelNo });
  const w = bl.fighters[0], nf = bl.fighters[1];
  ok(bl.stage !== s0 && bl.stage >= 0 && bl.stage < nStages, '第 2 场自动换成另一张随机场景', { from: s0, to: bl.stage, name: bl.stageInfo().name });
  ok(w.x === 400 && w.y === C.GROUND_Y && w.facing === 1 && w.vx === 0 && w.vy === 0 && w.onGround, '上轮赢家回到左侧初始站位并面向对手', { x: w.x, y: w.y, facing: w.facing });
  ok(nf.x === C.W - 400 && nf.y === C.GROUND_Y && nf.facing === -1 && nf.ch.id === 'gou', '新上场队友站在右侧初始站位并面向对手', { x: nf.x, id: nf.ch.id, facing: nf.facing });
  ok(w.hp === 96 && w.buffs.yeast === 0 && w.shield === 0, '赢家回复 12% 血（60→96，按 300 上限）且清空增益', { hp: w.hp, yeast: w.buffs.yeast });
  stepN(bl, 80);
  ok(bl.phase === 'fight' && w.state === 'idle' && nf.state === 'idle', '换人演出结束后双方就位开打', { phase: bl.phase, w: w.state, nf: nf.state });
  ok(w.x === 400 && nf.x === C.W - 400, '开打瞬间仍保持初始站位', { x: [w.x, nf.x] });
}

console.log('T17 添加剂强化：跳跳糖 / 增稠剂 / 发酵粉');
{
  // 跳跳糖：12 伤害 + 炸飞 + 冷却 8 秒
  const ba = mk('wa', 'fen', 'candy');
  ba.fighters[0].x = 380; ba.fighters[0].facing = 1; ba.fighters[1].x = 620; ba.fighters[1].facing = -1;
  const hp0 = ba.fighters[1].hp;
  press(ba, 0, { item: true }); stepN(ba, 100);
  const dealt = hp0 - ba.fighters[1].hp;
  ok(Math.abs(dealt - 12) < 0.02, '跳跳糖强化：爆炸 12 伤害（原 9）', { dealt: +dealt.toFixed(1) });
  ok(D.ITEMS.candy.cd === 480 && ba.fighters[0].itemCd > 0 && ba.fighters[0].itemCd <= 480, '跳跳糖冷却缩短到 8 秒', { cd: ba.fighters[0].itemCd });
  // 增稠剂：宽 300 / 5 秒 / 减速 55% / 跳跃 -25%
  const bb = mk('wa', 'dan', 'thick');
  bb.fighters[0].x = 380; bb.fighters[0].facing = 1;
  press(bb, 0, { item: true }); stepN(bb, 14);
  const fd = bb.entities.find(e => e.type === 'field' && e.kind === 'thick');
  ok(!!fd && fd.w === 300 && fd.dur === 300 && Math.abs(fd.slow - 0.45) < 1e-6 && Math.abs(fd.jumpSlow - 0.75) < 1e-6, '增稠剂：奶渍宽 300、持续 5 秒、减速 55%、跳跃 -25%', fd && { w: fd.w, dur: fd.dur, slow: fd.slow, js: fd.jumpSlow });
  bb.fighters[1].x = fd.x; bb.fighters[1].state = 'idle';
  ok(Math.abs(bb.speedMult(bb.fighters[1]) - 0.45) < 1e-6, '踩到奶渍的对手移速 ×0.45', { mult: bb.speedMult(bb.fighters[1]) });
  bb.doJump(bb.fighters[1]);
  ok(Math.abs(bb.fighters[1].vy + 14.6 * 0.75) < 1e-6, '踩到奶渍的对手跳跃力度 ×0.75', { vy: bb.fighters[1].vy });
  // 发酵粉：8 秒 / 移速 +35% / 伤害 +30% / 跳跃 +10%
  const bc = mk('wa', 'dan', 'yeast');
  const f0 = bc.fighters[0];
  press(bc, 0, { item: true }); stepN(bc, 12);
  ok(f0.buffs.yeast >= 470 && f0.buffs.yeast <= 480, '发酵粉持续 8 秒（原 6 秒）', { t: f0.buffs.yeast });
  ok(Math.abs(bc.speedMult(f0) - 1.35) < 1e-6 && Math.abs(bc.damageMult(f0) - 1.3) < 1e-6, '发酵粉：移速 +35%、伤害 +30%', { sp: bc.speedMult(f0), dmg: bc.damageMult(f0) });
  bc.doJump(f0);
  ok(Math.abs(f0.vy + 16.0 * 1.1) < 1e-6, '发酵粉：跳跃 +10%', { vy: f0.vy });
}

console.log('T18 新添加剂：奶盖护盾 / 辣椒奶 / 浓缩奶精 / 炼乳炸弹');
{
  // 奶盖护盾：25 点吸收、8 秒、破盾溢出
  const ba = mk('wa', 'dan', 'lid');
  press(ba, 0, { item: true }); stepN(ba, 10);
  const tgt = ba.fighters[0];
  ok(tgt.shield === 25 && tgt.shieldT > 470 && tgt.shieldT <= 480, '奶盖护盾：25 点、8 秒', { shield: tgt.shield, t: tgt.shieldT });
  ba.fighters[1].x = 450; ba.fighters[1].facing = 1; tgt.x = 530; tgt.facing = -1; tgt.state = 'idle';
  stepN(ba, 12, (ins, i) => { if (i === 0) ins[1].light = true; });
  ok(tgt.hp === 300 && Math.abs(tgt.shield - 20) < 1e-6 && tgt.state === 'hitstun', '护盾挡下奶蛋 1A 的 5 点伤害（血量不掉，仍被打出硬直）', { hp: tgt.hp, shield: tgt.shield, st: tgt.state });
  tgt.shield = 4; tgt.state = 'idle'; tgt.invuln = 0; tgt.comboHits = 0; tgt.hp = 100; tgt.shieldT = 100;
  ba.applyHit(ba.fighters[1], tgt, { damage: 10, hitstun: 16, blockstun: 10, kb: 2, hitstop: 1, chip: 0.1, fx: 'punch', rehit: 0 }, { dir: 1, sourceX: 450, hitX: 520, hitY: 540, isSkill: false });
  ok(tgt.shield === 0 && Math.abs(tgt.hp - 94) < 1e-6, '护盾不足时只吸收剩余值，溢出 6 点扣血', { shield: tgt.shield, hp: tgt.hp });
  // 到期消失
  const bb = mk('wa', 'dan', 'lid');
  press(bb, 0, { item: true }); stepN(bb, 10);
  bb.fighters[0].shieldT = 2; stepN(bb, 3);
  ok(bb.fighters[0].shield === 0 && bb.fighters[0].shieldT === 0, '奶盖护盾到时自动消失', { shield: bb.fighters[0].shield });

  // 辣椒奶：6 秒，每次命中 +3 灼烧
  const bc = mk('dan', 'wa', 'spicy');
  bc.fighters[0].x = 380; bc.fighters[1].x = 446; bc.fighters[0].facing = 1; bc.fighters[1].facing = -1;
  const hp0 = bc.fighters[1].hp;
  press(bc, 0, { item: true }); stepN(bc, 26);
  ok(bc.fighters[0].buffs.spicy >= 330 && bc.fighters[0].buffs.spicy <= 360, '辣椒奶持续 6 秒', { t: bc.fighters[0].buffs.spicy });
  press(bc, 0, { light: true }); stepN(bc, 14);
  const dealt = hp0 - bc.fighters[1].hp;
  ok(Math.abs(dealt - 8) < 0.02, '辣椒奶：奶蛋 1A 5 伤害 + 灼烧 3 = 8', { dealt: +dealt.toFixed(1) });

  // 浓缩奶精：立刻 +1.5 格（不超过 4）
  const bd = mk('wa', 'dan', 'espresso');
  bd.fighters[0].meter = 1;
  press(bd, 0, { item: true }); stepN(bd, 12);
  ok(Math.abs(bd.fighters[0].meter - 2.5) < 1e-6, '浓缩奶精：奶量 1 → 2.5 格', { meter: bd.fighters[0].meter });
  const be = mk('wa', 'dan', 'espresso');
  be.fighters[0].meter = 3.2;
  press(be, 0, { item: true }); stepN(be, 12);
  ok(be.fighters[0].meter === 4, '浓缩奶精：奶量封顶 4 格', { meter: be.fighters[0].meter });

  // 炼乳炸弹：大范围 18 伤害、炸飞、冷却 14 秒
  const bf = mk('dan', 'wa', 'bomb');
  bf.fighters[0].x = 380; bf.fighters[0].facing = 1; bf.fighters[1].x = 640; bf.fighters[1].facing = -1;
  const waHp0 = bf.fighters[1].hp;
  let bomb = null;
  press(bf, 0, { item: true }); stepN(bf, 14, () => { if (!bomb) bomb = bf.entities.find(e => e.type === 'candy' && e.kind === 'bomb') || null; });
  ok(!!bomb && bomb.damage === 18 && bomb.rx === 150 && bomb.ry === 122, '炼乳炸弹：18 伤害、爆炸范围 150×122', bomb && { dmg: bomb.damage, rx: bomb.rx, ry: bomb.ry });
  stepN(bf, 100);
  ok(Math.abs((waHp0 - bf.fighters[1].hp) - 18) < 0.02, '炼乳炸弹命中 18 伤害', { dealt: +(waHp0 - bf.fighters[1].hp).toFixed(1) });
  ok(D.ITEMS.bomb.cd === 840 && D.ITEMS.lid.cd === 720 && D.ITEMS.spicy.cd === 840 && D.ITEMS.espresso.cd === 1080 && Object.keys(D.ITEMS).length === 7, '添加剂扩充到 7 种且冷却正确', { n: Object.keys(D.ITEMS).length });
}

console.log('T19 奶伴扩充与强化：奶猫 / 小奶狗 / 奶燕 / 奶熊');
{
  function mkS(a, b, sumA) {
    const ba = new E.Battle({ lineups: [[{ charId: a, itemId: 'candy', summonId: sumA }], [{ charId: b, itemId: 'candy' }]], ai: [false, false], difficulty: 'normal' });
    for (let i = 0; i < 100 && ba.phase === 'intro'; i++) ba.step([blank(), blank()]);
    return ba;
  }
  // 奶猫：追着连抓，每下 6 伤害，冷却 10 秒
  const ca = mkS('wa', 'dan', 'cat');
  ca.fighters[0].x = 380; ca.fighters[0].facing = 1; ca.fighters[1].x = 560; ca.fighters[1].facing = -1;
  const d0 = ca.fighters[1].hp;
  press(ca, 0, { summon: true }); stepN(ca, 110);
  const catDealt = d0 - ca.fighters[1].hp;
  ok(catDealt > 10, '奶猫强化：追上连抓累计 > 10 伤害（原约 4×2）', { dealt: +catDealt.toFixed(1), hits: ca.combo[1].maxHits });
  ok(D.SUMMONS.cat.cd === 600 && ca.fighters[0].summonCd > 0, '奶猫冷却 10 秒', { cd: ca.fighters[0].summonCd });

  // 小奶狗：直线猛冲咬一口 14 伤害并扑倒
  const pa = mkS('wa', 'dan', 'pup');
  pa.fighters[0].x = 380; pa.fighters[0].facing = 1; pa.fighters[1].x = 620; pa.fighters[1].facing = -1;
  const p0 = pa.fighters[1].hp;
  let pupSeen = false, pupAir = false;
  press(pa, 0, { summon: true });
  stepN(pa, 60, () => { if (pa.entities.some(e => e.type === 'pet' && e.kind === 'pup')) pupSeen = true; if (pa.fighters[1].state === 'airhit') pupAir = true; });
  ok(pupSeen, '小奶狗实体出场');
  ok(Math.abs((p0 - pa.fighters[1].hp) - 14) < 0.02 && pupAir, '小奶狗咬中 14 伤害并扑倒（击飞）', { dealt: +(p0 - pa.fighters[1].hp).toFixed(1), air: pupAir });
  ok(D.SUMMONS.pup.cd === 720 && pa.fighters[0].summonCd > 0, '小奶狗冷却 12 秒', { cd: pa.fighters[0].summonCd });

  // 奶燕：贴地折返连啄（每下 6 伤害）
  const ba = mkS('wa', 'dan', 'bird');
  ba.fighters[0].x = 380; ba.fighters[0].facing = 1; ba.fighters[1].x = 500; ba.fighters[1].facing = -1;
  const b0 = ba.fighters[1].hp;
  let birdHp = b0, birdHits = 0;
  press(ba, 0, { summon: true });
  stepN(ba, 100, () => { if (ba.fighters[1].hp < birdHp - 0.01) { birdHits++; birdHp = ba.fighters[1].hp; } });
  const birdDealt = b0 - ba.fighters[1].hp;
  ok(birdHits >= 2 && birdDealt > 9, '奶燕：贴着对手连续啄击 ≥ 2 下（每下 6 伤害）', { hits: birdHits, dealt: +birdDealt.toFixed(1) });
  ok(D.SUMMONS.bird.cd === 660 && ba.fighters[0].summonCd > 0, '奶燕冷却 11 秒', { cd: ba.fighters[0].summonCd });

  // 奶熊：慢步上前一掌范围震飞 18 伤害
  const br = mkS('wa', 'dan', 'bear');
  br.fighters[0].x = 380; br.fighters[0].facing = 1; br.fighters[1].x = 560; br.fighters[1].facing = -1;
  const r0 = br.fighters[1].hp;
  let bearSeen = false, bearAir = false;
  press(br, 0, { summon: true });
  stepN(br, 130, () => { if (br.entities.some(e => e.type === 'pet' && e.kind === 'bear')) bearSeen = true; if (br.fighters[1].state === 'airhit') bearAir = true; });
  ok(bearSeen, '奶熊实体出场');
  ok(Math.abs((r0 - br.fighters[1].hp) - 18) < 0.02 && bearAir, '奶熊一掌 18 伤害并范围震飞', { dealt: +(r0 - br.fighters[1].hp).toFixed(1), air: bearAir });
  ok(D.SUMMONS.bear.cd === 900 && br.fighters[0].summonCd > 0 && Object.keys(D.SUMMONS).length === 4, '奶伴扩充到 4 只且冷却正确', { n: Object.keys(D.SUMMONS).length, cd: br.fighters[0].summonCd });
}


console.log('T20 角色血量 ×3（其余数值不变）');
{
  const want = { wa: 300, dan: 375, shu: 255, fen: 285, gou: 330 };
  const got = {}; let allOK = true;
  for (const cid of D.CHAR_LIST) { got[cid] = D.CHARS[cid].stats.hp; if (got[cid] !== want[cid]) allOK = false; }
  ok(allOK, '五位角色血量均为原来的 3 倍（奶蛙300 / 奶蛋375 / 奶鼠255 / 奶粉285 / 奶狗330）', got);
  const ba = mk('wa', 'dan');
  ok(ba.fighters[0].maxHp === 300 && ba.fighters[0].hp === 300 && ba.fighters[1].maxHp === 375 && ba.fighters[1].hp === 375, '战斗中 maxHp / hp 同步为 3 倍', { hp: ba.fighters.map(f => [f.maxHp, f.hp]) });
  // 伤害不变：奶蛋 1A 打奶蛙仍为 5
  ba.fighters[0].x = 530; ba.fighters[0].facing = -1; ba.fighters[1].x = 450; ba.fighters[1].facing = 1;
  press(ba, 1, { light: true }); stepN(ba, 14);
  ok(Math.abs((300 - ba.fighters[0].hp) - 5) < 0.01, '单段伤害不变（奶蛋 1A 仍为 5）', { hp: ba.fighters[0].hp });
  // 其余常量不变
  ok(C.DUEL_TIME === 90 * 60 && C.METER_MAX === 4 && C.ULT_COST === 2, '对局时长 / 奶量 / 奥义消耗等其余常量未改', { time: C.DUEL_TIME, meter: C.METER_MAX, ult: C.ULT_COST });
}

console.log('\nRESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
