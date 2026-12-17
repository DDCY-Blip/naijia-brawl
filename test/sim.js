/* Node 无头模拟：跑 AI 对 AI，检查异常、NaN、对局能否结束，并统计角色胜率 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', 'game');
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/data.js'), 'utf8'), { filename: 'data.js' });
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8'), { filename: 'engine.js' });

const D = globalThis.NAIJIA_DATA;
const E = globalThis.NAIJIA_ENGINE;

function pickTeam(exclude) {
  const pool = D.CHAR_LIST.filter(c => !exclude || exclude.indexOf(c) < 0);
  const arr = pool.slice();
  for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
  return arr.slice(0, 3).map(c => ({ charId: c, itemId: D.CHARS[c].defaultItem }));
}

function runMatch(t0, t1, diff, maxFrames, verbose) {
  const b = new E.Battle({ lineups: [t0, t1], ai: [true, true], difficulty: diff });
  let steps = 0, k = 0;
  while (b.phase !== 'end' && steps < maxFrames) {
    b.step(null);
    steps++;
    if (verbose && steps % 600 === 0) {
      const f = b.fighters;
      console.log('  t=' + steps, b.phase, 'p' + (b.timer/60).toFixed(0), f.map(x => `${x.ch.name}[${x.state}] hp=${x.hp.toFixed(1)}/${x.maxHp} m=${x.meter.toFixed(2)} @${x.x.toFixed(0)}`).join(' | '));
    }
    for (const f of b.fighters) {
      if (!isFinite(f.x) || !isFinite(f.y) || !isFinite(f.hp) || !isFinite(f.vx) || !isFinite(f.vy) || !isFinite(f.meter)) {
        throw new Error('NaN detected at step ' + steps + ' ' + JSON.stringify({ side: f.side, x: f.x, y: f.y, hp: f.hp, vx: f.vx, vy: f.vy, state: f.state, move: f.move && f.move.id }));
      }
    }
    k++;
  }
  const sfx = b.takeSfx();
  return { frames: steps, ended: b.phase === 'end', result: b.result, duelNo: b.duelNo, sfxCount: sfx.length, battle: b };
}

const stats = { wins: {}, ults: 0, matches: 0, timeouts: 0, maxDuel: 0, totalDamage: 0, totalHits: 0 };
const N = parseInt(process.argv[2] || '30', 10);
const diff = process.argv[3] || 'normal';
for (let i = 0; i < N; i++) {
  const a = pickTeam(), c = pickTeam();
  const r = runMatch(a, c, diff, 60 * 60 * 9, process.argv[4] === 'v');
  stats.matches++;
  if (!r.ended) { stats.timeouts++; console.log('TIMEOUT', JSON.stringify(a.map(x => x.charId)), JSON.stringify(c.map(x => x.charId)), 'phase', r.battle.phase, 'duel', r.duelNo); continue; }
  const ws = r.result.winnerSide;
  const winTeam = ws === 0 ? a : c, loseTeam = ws === 0 ? c : a;
  stats.ults += r.battle.vfx.length; // noop
  stats.maxDuel = Math.max(stats.maxDuel, r.duelNo);
  r.battle.fighters.forEach(f => { /* current fighters only */ });
  // 简化统计：按胜方队伍角色计胜场
  winTeam.forEach(e => { stats.wins[e.charId] = (stats.wins[e.charId] || 0) + 1; });
  if (process.argv[4] === 'v') console.log('END', ws, 'duels', r.duelNo, 'frames', r.frames);
}
console.log('diff=' + diff, 'matches=' + stats.matches, 'timeouts=' + stats.timeouts, 'maxDuel=' + stats.maxDuel);
console.log('winTeamCharCounts', stats.wins);
