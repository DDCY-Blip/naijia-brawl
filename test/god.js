/* 直面奶神（最高难度）定向测试：数值翻倍 / 全招式 0 帧起手 / 5 人挑战 1~3 人阵容 / 换人继承 */
const fs = require('fs'), path = require('path'), vm = require('vm');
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
function lineup(ids) { return ids.map(function (c) { return { charId: c, itemId: D.CHARS[c].defaultItem, summonId: D.CHARS[c].defaultSummon || 'cat' }; }); }
function toFight(b) {
  for (let i = 0; i < 200 && b.phase === 'intro'; i++) b.step([blank(), blank()]);
  return b;
}
function step(b, n) { for (let i = 0; i < n; i++) b.step([blank(), blank()]); }

console.log('DG1 难度档位参数');
{
  const d = E.DIFF;
  ok(!!d.god && !!d.hard, '引擎存在 god 档位');
  ok(d.god.block > d.hard.block && d.god.sub > d.hard.sub && d.god.skill > d.hard.skill && d.god.grab > d.hard.grab && d.god.ult > d.hard.ult, 'god 的反应 / 防御 / 脱壳 / 技能 / 奥义概率均高于困难');
  ok(d.god.thinkMax < d.hard.thinkMax && d.god.attackGap < d.hard.attackGap, 'god 思考间隔与普攻间隔更短');
}

console.log('DG2 全招式 0 帧起手（不改动原始帧数据）');
{
  const grab = E.zeroStartMove(D.MOVES.gou_grab);
  ok(D.MOVES.gou_grab.hits[0].start === 20, '原始帧数据未被修改（奶狗叼走仍是 20 帧发生）');
  ok(grab.hits[0].start === 0 && grab.godZeroStart === true, '有判定的技能：首段判定前移到 0 帧');
  ok(grab.total === D.MOVES.gou_grab.total - 20, '整招时长同步缩短起手帧');
  ok(E.zeroStartMove(D.MOVES.gou_grab) === grab, '零帧化结果按招式缓存复用');

  const place = E.zeroStartMove(D.MOVES.wa_place);
  ok(place.events[0].at === 0 && place.total === D.MOVES.wa_place.total - 5, '无判定的技能（立牌）：生效事件前移到 0 帧');

  const fenUlt = E.zeroStartMove(D.MOVES.fen_ult);
  const projEv = fenUlt.events.filter(function (e) { return e.type === 'proj'; })[0];
  ok(!!projEv && projEv.at === 0 && fenUlt.total === D.MOVES.fen_ult.total - 34, '飞行道具类奥义（奶油巨掌）：发射事件前移到 0 帧', projEv);

  const roll = E.zeroStartMove(D.MOVES.dan_roll);
  ok(roll.hits[0].start === 0 && roll.lowProfile[0] === 0 && roll.moveX[0].from === 0, '位移 / 低身位 / 判定整条时间轴一起前移');
  const drop = roll.events.filter(function (e) { return e.type === 'dropShell'; })[0];
  ok(!!drop && drop.at === 28, '招式后续事件保持相对时序（掉壳 36→28 帧）', drop);
  ok(E.zeroStartMove(D.MOVES.item_candy).events[0].at === 0, '道具投掷类招式 0 帧生效');
  ok(E.zeroStartMove(D.MOVES.summon_cat).events[0].at === 0, '召唤奶伴类招式 0 帧生效');
}

console.log('DG3 直面奶神：AI 数值翻倍');
{
  const bn = toFight(new E.Battle({ lineups: [lineup(['wa']), lineup(['wa'])], ai: [false, true], difficulty: 'normal' }));
  const bg = toFight(new E.Battle({ lineups: [lineup(['wa']), lineup(['wa'])], ai: [false, true], difficulty: 'god' }));
  const base = D.CHARS.wa.stats.hp;
  ok(bn.fighters[1].maxHp === base && bn.fighters[1].godBuff === false, '普通难度 AI 数值不变');
  ok(bg.fighters[1].maxHp === base * 2 && bg.fighters[1].hp === base * 2 && bg.fighters[1].godBuff === true, '直面奶神 AI 血量上限与当前血量 ×2');
  ok(bg.fighters[0].maxHp === base && bg.fighters[0].godBuff === false, '挑战者数值不变');
  ok(bg.speedMult(bg.fighters[1]) === bg.speedMult(bg.fighters[0]) * 2, '直面奶神 AI 移速 ×2');

  // 伤害翻倍（普攻 / 技能 / 道具等所有命中都走 applyHit）
  bg.fighters[0].hp = 300; bg.fighters[0].invuln = 0; bg.fighters[0].state = 'idle'; bg.fighters[0].comboHits = 0;
  bg.applyHit(bg.fighters[1], bg.fighters[0], { damage: 10, hitstun: 16, blockstun: 10, kb: 2, hitstop: 2 }, { dir: 1, sourceX: 400, isSkill: false });
  ok(Math.abs((300 - bg.fighters[0].hp) - 20) < 0.001, 'AI 造成伤害 ×2（10 → 20）', 300 - bg.fighters[0].hp);
  bg.fighters[0].comboHits = 0; bg.fighters[1].hp = 300; bg.fighters[1].invuln = 0; bg.fighters[1].state = 'idle'; bg.fighters[1].comboHits = 0;
  bg.applyHit(bg.fighters[0], bg.fighters[1], { damage: 10, hitstun: 16, blockstun: 10, kb: 2, hitstop: 2 }, { dir: -1, sourceX: 500, isSkill: false });
  ok(Math.abs((300 - bg.fighters[1].hp) - 10) < 0.001, '挑战者伤害保持原值（10）', 300 - bg.fighters[1].hp);
}

console.log('DG4 直面奶神：AI 出招使用 0 帧招式');
{
  const b = toFight(new E.Battle({ lineups: [lineup(['wa']), lineup(['shu'])], ai: [false, true], difficulty: 'god' }));
  const p0 = b.fighters[0], p1 = b.fighters[1];
  b.startNormal(p1, 0);
  ok(p1.move && p1.move.hits[0].start === 0 && p1.move.godZeroStart === true, 'AI 普攻 1A 起手帧为 0');
  b.beginAttack(p1, D.MOVES.shu_dash, -1);
  ok(p1.move.hits[0].start === 0 && p1.move.total === D.MOVES.shu_dash.total - 5, 'AI 技能（奶鼠突刺）起手帧为 0');
  p1.state = 'idle'; p1.move = null;
  b.startNormal(p0, 0);
  ok(p0.move.hits[0].start === D.MOVES.wa_1A.hits[0].start && !p0.move.godZeroStart, '挑战者招式仍是原始起手帧');
}

console.log('DG5 换人继承强化 + 5 人挑战 1 人');
{
  const b = toFight(new E.Battle({ lineups: [lineup(['wa', 'dan', 'shu', 'fen', 'gou']), lineup(['wa', 'dan'])], ai: [false, true], difficulty: 'god' }));
  b.phase = 'fight'; b.active = [0, 0]; b.ko = { loserSide: 1, winnerSide: 0 };
  b.promote();
  const nf = b.fighters[1];
  ok(nf.slot === 1 && nf.godBuff === true && nf.maxHp === D.CHARS[nf.charId].stats.hp * 2, '奶神换上的下一位角色同样继承数值翻倍');
  ok(b.active[1] === 1 && b.phase === 'transition', '换人流程正常进入过渡阶段');

  // 挑战者 5 人全部被打倒才判负（AI 1 人阵容）
  const b5 = toFight(new E.Battle({ lineups: [lineup(['wa', 'dan', 'shu', 'fen', 'gou']), lineup(['wa'])], ai: [false, false], difficulty: 'normal' }));
  for (let i = 0; i < 5; i++) {
    ok(b5.fighters[0].slot === i, '挑战者第 ' + (i + 1) + ' 位角色上场的槽位为 ' + i);
    b5.fighters[0].hp = 0;
    b5.onKO(0, 1, b5.fighters[1]);
    step(b5, 190);
  }
  ok(b5.phase === 'end' && b5.result && b5.result.loserSide === 0 && b5.result.winnerSide === 1, '第 5 位角色倒下后比赛结束，AI 方获胜');
  ok(b5.duelNo === 5 && b5.lineups[0].length === 5 && b5.lineups[1].length === 1, '5 人 vs 1 人共打 5 场并正常结算', { duels: b5.duelNo });

  // 挑战者 5 人击败 1 人奶神直接获胜（不需要把 5 人都送掉）
  const b6 = toFight(new E.Battle({ lineups: [lineup(['wa', 'dan', 'shu', 'fen', 'gou']), lineup(['wa'])], ai: [false, false], difficulty: 'god' }));
  b6.fighters[1].hp = 0;
  b6.onKO(1, 0, b6.fighters[0]);
  step(b6, 190);
  ok(b6.phase === 'end' && b6.result && b6.result.winnerSide === 0 && b6.duelNo === 1, '击倒唯一奶神即获胜（1 场结束）', { phase: b6.phase, duel: b6.duelNo });
}

console.log('\nRESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
