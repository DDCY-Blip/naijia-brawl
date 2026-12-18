/* 手柄映射测试：标准布局按钮 / 扳机阈值 / 摇杆死区 / 边沿触发 / 槽位热插拔 / 菜单长按连发（不依赖浏览器） */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', 'game');
vm.runInThisContext(fs.readFileSync(path.join(root, 'js/gamepad.js'), 'utf8'), { filename: 'gamepad.js' });
const G = globalThis.NAIJIA_GAMEPAD, BTN = G.BTN;

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('  PASS ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? ' -> ' + JSON.stringify(extra) : '')); }
}
function pad(index, o) {
  o = o || {};
  const buttons = [];
  for (let i = 0; i < 17; i++) {
    const v = o.values && o.values[i] != null ? o.values[i] : 0;
    // 数字按键模拟真实标准布局：pressed=true, value=1；扳机走 values 模拟值
    const pressed = o.pressed && o.pressed.indexOf(i) >= 0;
    buttons.push({ pressed: pressed || v >= 0.5, value: pressed ? 1 : v });
  }
  return {
    index: index, id: o.id || ('Fake Pad ' + index),
    mapping: o.mapping != null ? o.mapping : 'standard',
    connected: o.connected !== false,
    buttons: buttons, axes: o.axes || [0, 0],
  };
}

console.log('G1 按钮映射与边沿触发');
{
  const tr = G.createTracker();
  let s = tr.update([pad(0, { pressed: [BTN.A] })], 100);
  const p0 = s.slots[0];
  ok(!!p0 && p0.slot === 0 && p0.index === 0, '首个手柄进入 P1 槽位');
  ok(p0.edge.light && p0.acts.light && !p0.held.left, 'A → 普攻，并产生一次按下边沿');
  s = tr.update([pad(0, { pressed: [BTN.A] })], 116);
  ok(!s.slots[0].edge.light && s.slots[0].acts.light, '按住 A 只在第一帧产生一次边沿');
  s = tr.update([pad(0, {})], 132);
  ok(!s.slots[0].acts.light && !s.slots[0].edge.light, '松开 A 后按下状态清除');
  s = tr.update([pad(0, { pressed: [BTN.A] })], 148);
  ok(s.slots[0].edge.light, '再次按下 A 重新产生边沿');

  const cases = [
    ['skill', [BTN.B], 'B → 技能'],
    ['ult', [BTN.Y], 'Y → 奥义'],
    ['sub', [BTN.X], 'X → 奶遁'],
    ['item', [BTN.LB], 'LB → 添加剂'],
    ['summon', [BTN.RB], 'RB → 奶伴'],
    ['pause', [BTN.START], 'Start → 暂停'],
    ['debug', [BTN.BACK], 'Back → 帧数调试层'],
  ];
  const tr2 = G.createTracker();
  let t = 200;
  cases.forEach(function (c) {
    let st = tr2.update([pad(0, { pressed: c[1] })], t += 20);
    ok(st.slots[0].edge[c[0]], c[2], st.slots[0].edge);
    st = tr2.update([pad(0, {})], t += 20);
    ok(!st.slots[0].acts[c[0]] && !st.slots[0].edge[c[0]], c[0] + ' 松开后复位');
  });

  const tr3 = G.createTracker();
  let st = tr3.update([pad(0, { values: { [BTN.LT]: 0.4 } })], 100);
  ok(!st.slots[0].acts.sub, 'LT 模拟值 0.4 低于阈值不触发');
  st = tr3.update([pad(0, { values: { [BTN.LT]: 0.7 } })], 116);
  ok(st.slots[0].acts.sub && st.slots[0].edge.sub, 'LT 0.7 → 奶遁（带边沿）');
  st = tr3.update([pad(0, { values: { [BTN.RT]: 0.8 } })], 132);
  ok(st.slots[0].acts.ult && st.slots[0].edge.ult && !st.slots[0].acts.sub, 'RT 0.8 → 奥义（带边沿）');
  st = tr3.update([pad(0, { values: { [BTN.RT]: 0.2 } })], 148);
  ok(!st.slots[0].acts.ult, 'RT 松开低于阈值后复位');
}

console.log('G2 摇杆死区与十字键方向');
{
  const tr = G.createTracker();
  let s = tr.update([pad(0, { axes: [0.2, 0.2] })], 100);
  ok(!s.slots[0].held.left && !s.slots[0].held.right && !s.slots[0].held.up && !s.slots[0].held.down, '摇杆在死区内不移动');
  s = tr.update([pad(0, { axes: [0.7, 0] })], 116);
  ok(s.slots[0].held.right && !s.slots[0].held.left && s.slots[0].edge.right, '摇杆右推 0.7 → 右移（带边沿）');
  s = tr.update([pad(0, { axes: [-0.8, -0.9] })], 132);
  ok(s.slots[0].held.left && s.slots[0].held.up && !s.slots[0].held.right && !s.slots[0].held.down, '摇杆左上 → 同时左移与跳');
  s = tr.update([pad(0, { axes: [0, 0.8] })], 148);
  ok(s.slots[0].held.down && !s.slots[0].held.up, '摇杆下推 → 防御（down）');
  s = tr.update([pad(0, { axes: [0, 0.3] })], 164);
  ok(!s.slots[0].held.up && !s.slots[0].held.down, '纵向小偏移 0.3 仍在死区内');

  s = tr.update([pad(0, { pressed: [BTN.LEFT] })], 180);
  ok(s.slots[0].held.left && !s.slots[0].held.right, '十字键左 → 左移');
  s = tr.update([pad(0, { pressed: [BTN.UP] })], 196);
  ok(s.slots[0].held.up && s.slots[0].edge.up, '十字键上 → 跳（带边沿）');
  s = tr.update([pad(0, { pressed: [BTN.DOWN] })], 212);
  ok(s.slots[0].held.down, '十字键下 → 防御');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 228);
  ok(s.slots[0].held.right, '十字键右 → 右移');
  s = tr.update([pad(0, { pressed: [BTN.LEFT], axes: [0.7, 0] })], 244);
  ok(!s.slots[0].held.left && !s.slots[0].held.right, '十字键左 + 摇杆右同时按 → 互相抵消');
}

console.log('G3 多手柄槽位、热插拔与断线清理');
{
  const tr = G.createTracker();
  let s = tr.update([null, pad(7), pad(3)], 100);
  ok(!!s.slots[0] && s.slots[0].index === 3 && s.slots[1].index === 7, '两只手柄按 index 从小到大分配 P1 / P2');
  s = tr.update([null, pad(7, {}), pad(3, { axes: [0.8, 0] })], 116);
  ok(s.slots[0].held.right && !s.slots[1].held.right, 'P1 / P2 输入互不串扰');

  s = tr.update([pad(7, {})], 132);
  ok(s.slots[0] === null && !!s.slots[1] && s.slots[1].index === 7, 'P1 手柄断开 → 槽位释放，P2 不受影响');
  s = tr.update([pad(7, {}), pad(5, {})], 148);
  ok(!!s.slots[0] && s.slots[0].index === 5 && !!s.slots[1] && s.slots[1].index === 7, '新手柄补到空槽（原 P2 槽位保持稳定）');
  s = tr.update([pad(0, {}), pad(5, {}), pad(7, {})], 164);
  const extra = s.pads.filter(function (x) { return x.index === 0; })[0];
  ok(!!extra && extra.slot === -1 && s.slots[0].index === 5 && s.slots[1].index === 7, '第三只手柄不占用槽位（slot=-1）');

  const tr2 = G.createTracker();
  let s2 = tr2.update([pad(0, { axes: [0.9, 0], pressed: [BTN.A] })], 200);
  ok(s2.slots[0].held.right && s2.slots[0].acts.light, '断线前正在右移 + 普攻');
  s2 = tr2.update([], 216);
  ok(s2.slots[0] === null && s2.slots[1] === null && s2.connected === 0, '拔出手柄后槽位清空，不残留输入');
  s2 = tr2.update([pad(0, {})], 232);
  ok(!!s2.slots[0] && !s2.slots[0].held.right && !s2.slots[0].acts.light && !s2.slots[0].edge.light, '重新接入不继承断线前的按住状态');
}

console.log('G4 菜单方向长按连发');
{
  const tr = G.createTracker({ repeatDelay: 300, repeatInterval: 100 });
  let s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1000);
  ok(s.slots[0].edge.right && !s.slots[0].repeat.right, '首次按下方向：边沿 1 次，不连发');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1250);
  ok(!s.slots[0].edge.right && !s.slots[0].repeat.right, '未到长按延迟不连发');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1300);
  ok(!s.slots[0].edge.right && s.slots[0].repeat.right, '长按满 300ms 后开始连发');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1350);
  ok(!s.slots[0].repeat.right, '连发间隔内不重复触发');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1400);
  ok(s.slots[0].repeat.right, '每 100ms 连发一次');
  s = tr.update([pad(0, {})], 1420);
  ok(!s.slots[0].repeat.right && !s.slots[0].held.right, '松开后停止连发');
  s = tr.update([pad(0, { pressed: [BTN.RIGHT] })], 1440);
  ok(s.slots[0].edge.right && !s.slots[0].repeat.right, '重新按下重新计时');
}

console.log('G5 容错');
{
  const tr = G.createTracker();
  let s = null, threw = false;
  try { s = tr.update([{ connected: true, index: 0 }], 100); } catch (e) { threw = true; }
  ok(!threw, '缺少 buttons / axes 的残缺手柄对象不抛异常');
  ok(!!s && !!s.slots[0] && !s.slots[0].held.left && !s.slots[0].acts.light, '残缺对象按无输入处理');
  threw = false;
  try { tr.update(null, 116); tr.update(undefined, 132); } catch (e) { threw = true; }
  ok(!threw, 'getGamepads 返回 null / undefined 时安全');
  tr.reset();
  s = tr.update([pad(0, { pressed: [BTN.A] })], 148);
  ok(!!s.slots[0] && s.slots[0].slot === 0 && s.slots[0].edge.light, 'reset 后可重新分配槽位并识别按键');
}

console.log('G6 扳机模拟键回差（防抖动连发）');
{
  const tr = G.createTracker();
  let s = tr.update([pad(0, { values: { [BTN.RT]: 0.7 } })], 100);
  ok(s.slots[0].acts.ult && s.slots[0].edge.ult, 'RT 0.7 触发奥义');
  s = tr.update([pad(0, { values: { [BTN.RT]: 0.4 } })], 116);
  ok(s.slots[0].acts.ult && !s.slots[0].edge.ult, '回落到 0.4 仍保持按住（未破 0.3 回差），不重复触发');
  s = tr.update([pad(0, { values: { [BTN.RT]: 0.5 } })], 132);
  ok(s.slots[0].acts.ult && !s.slots[0].edge.ult, '在阈值附近抖动多次也不会重复触发');
  s = tr.update([pad(0, { values: { [BTN.RT]: 0.2 } })], 148);
  ok(!s.slots[0].acts.ult && !s.slots[0].edge.ult, '跌到 0.2 才松开');
  s = tr.update([pad(0, { values: { [BTN.RT]: 0.42 } })], 164);
  ok(!s.slots[0].acts.ult, '松开后 0.42 未达 0.5 按下阈值不会触发');
  s = tr.update([pad(0, { values: { [BTN.RT]: 0.55 } })], 180);
  ok(s.slots[0].acts.ult && s.slots[0].edge.ult, '再次超过 0.5 重新触发一次');
  // 数字键行为不受回差影响
  const tr2 = G.createTracker();
  let s2 = tr2.update([pad(0, { pressed: [BTN.A] })], 100);
  ok(s2.slots[0].acts.light && s2.slots[0].edge.light, '数字键 A 仍即按即触发');
  s2 = tr2.update([pad(0, {})], 116);
  ok(!s2.slots[0].acts.light, '数字键 A 松开后立即复位');
}

console.log('\nRESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
