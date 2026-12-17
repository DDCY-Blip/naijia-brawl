// BGM 数据校验：乐句每小节时值、音域、事件表（无需浏览器）
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..', 'game');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/audio.js'), 'utf8'), { filename: 'audio.js' });
const A = globalThis.NAIJIA_AUDIO, s = A.bgmSong;
let fail = 0;
function check(name, cond, extra) {
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
  if (!cond) fail++;
}
console.log('BGM:', s.name, s.bpm + 'BPM', 'bars=' + s.bars, 'totalBeats=' + s.totalBeats, 'events=' + s.events.length);
check('无解析错误（每小节 4 拍 / 和弦数对齐）', s.errors.length === 0, s.errors.slice(0, 6).join('; '));
check('55 小节 × 4 拍 = 220 拍', s.bars === 55 && s.totalBeats === 220 && s.bars * 4 === s.totalBeats);
const lead = s.events.filter(e => e.voice === 'lead');
const others = s.events.filter(e => e.voice !== 'lead');
const bad = s.events.filter(e => !(e.beat >= 0 && e.beat < s.totalBeats) || (e.voice !== 'kick' && e.voice !== 'snare' && e.voice !== 'hat' && e.voice !== 'crash' && !(e.midi >= 30 && e.midi <= 100)));
check('所有事件拍点/音高合法', bad.length === 0, bad.length + ' bad');
const min = Math.min.apply(null, lead.map(e => e.midi)), max = Math.max.apply(null, lead.map(e => e.midi));
check('主旋律音域在 D3–D6 内', min >= 50 && max <= 86, 'midi ' + min + '–' + max);
check('伴奏含贝斯/和弦/鼓组', ['bass', 'pah', 'kick', 'snare', 'hat', 'crash'].every(v => others.some(e => e.voice === v)));
check('事件按时拍排序', s.events.every((e, i) => i === 0 || s.events[i - 1].beat <= e.beat + 1e-9));
check('lead 无 NaN', lead.every(e => isFinite(e.midi) && isFinite(e.dur) && e.dur > 0));
console.log('\nBGM RESULT ' + (fail ? 'FAIL ' + fail : 'PASS') + ' lead=' + lead.length + ' accomp=' + others.length + ' range=' + min + '-' + max);
process.exit(fail ? 1 : 0);
