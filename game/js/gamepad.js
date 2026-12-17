/*
 * 奶家乱斗 · 手柄支持（Gamepad API）
 * 负责：标准布局手柄 → 游戏动作映射（方向 / 按键 / 边沿触发 / 菜单长按连发）、
 * P1 / P2 槽位分配（按接入顺序，支持热插拔）。
 *
 * 标准布局（Gamepad API "standard" mapping，XInput / DualShock / DualSense 等通用）：
 *   左摇杆 / 十字键 左右 → 移动；十字键 ↑ / 左摇杆 ↑ → 跳；十字键 ↓ / 左摇杆 ↓ → 防御
 *   A(0) 普攻；B(1) 技能；X(2) / LT(6) 奶遁；Y(3) / RT(7) 奥义；LB(4) 添加剂；RB(5) 奶伴
 *   Start(9) 暂停；Back(8) 帧数调试层（对应 F1）
 * 菜单里：A / Start 确认（对应 light / pause 边沿），B 返回（对应 skill 边沿）。
 *
 * 本文件不依赖 DOM，可在 Node 中直接测试（test/gamepad.js）。
 */
(function (root) {
  'use strict';

  const BTN = {
    A: 0, B: 1, X: 2, Y: 3,
    LB: 4, RB: 5, LT: 6, RT: 7,
    BACK: 8, START: 9,
    UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
  };
  const DIRS = ['left', 'right', 'up', 'down'];
  const ACTIONS = ['light', 'skill', 'ult', 'sub', 'item', 'summon', 'pause', 'debug'];
  const ACTION_BUTTONS = {
    light: [BTN.A],
    skill: [BTN.B],
    ult: [BTN.Y, BTN.RT],
    sub: [BTN.X, BTN.LT],
    item: [BTN.LB],
    summon: [BTN.RB],
    pause: [BTN.START],
    debug: [BTN.BACK],
  };
  const STICK_X_DEAD = 0.38;   // 左摇杆横向死区
  const STICK_Y_DEAD = 0.55;   // 左摇杆纵向死区（跳 / 防御要稳一点，避免误触）
  const BUTTON_DEAD = 0.5;     // 数字键 / 扳机模拟值的按下阈值
  const BTN_RELEASE = 0.3;     // 模拟键松开阈值（低于按下阈值形成回差，防止扳机抖动连发）
  const REPEAT_DELAY = 360;    // 菜单方向键长按多久后开始连发（毫秒）
  const REPEAT_INTERVAL = 110; // 连发间隔（毫秒）

  // 原始按键对象 / 数字 / 布尔统一转成 0..1 的模拟值
  function buttonValue(b) {
    if (typeof b === 'number') return isFinite(b) ? b : 0;
    if (!b) return 0;
    const v = typeof b.value === 'number' && isFinite(b.value) ? b.value : 0;
    return Math.max(v, b.pressed ? 1 : 0);
  }

  // 读取单个原始 Gamepad 对象 → { held: 方向持续按住, acts: 动作按下状态, btnDown: 各键按住状态 }
  // prevBtnDown 用于模拟键 / 扳机回差：按下需 ≥ 0.5，已按住则需跌到 < 0.3 才算松开
  function readPad(raw, prevBtnDown) {
    const axes = raw && raw.axes ? raw.axes : [];
    const btns = raw && raw.buttons ? raw.buttons : [];
    const btnDown = [];
    for (let i = 0; i < 17; i++) {
      const v = buttonValue(btns[i]);
      const was = !!(prevBtnDown && prevBtnDown[i]);
      btnDown[i] = v >= (was ? BTN_RELEASE : BUTTON_DEAD);
    }
    const ax = Number(axes[0]) || 0;
    const ay = Number(axes[1]) || 0;
    const held = {
      left: btnDown[BTN.LEFT] || ax < -STICK_X_DEAD,
      right: btnDown[BTN.RIGHT] || ax > STICK_X_DEAD,
      up: btnDown[BTN.UP] || ay < -STICK_Y_DEAD,
      down: btnDown[BTN.DOWN] || ay > STICK_Y_DEAD,
    };
    // 同时按到相反方向（例如十字键左 + 摇杆右）时互相抵消
    if (held.left && held.right) held.left = held.right = false;
    if (held.up && held.down) held.up = held.down = false;
    const acts = {};
    for (let i = 0; i < ACTIONS.length; i++) {
      const a = ACTIONS[i], idxs = ACTION_BUTTONS[a];
      let on = false;
      for (let j = 0; j < idxs.length; j++) if (btnDown[idxs[j]]) { on = true; break; }
      acts[a] = on;
    }
    return { held: held, acts: acts, btnDown: btnDown };
  }

  function createTracker(opts) {
    opts = opts || {};
    const repeatDelay = typeof opts.repeatDelay === 'number' ? opts.repeatDelay : REPEAT_DELAY;
    const repeatInterval = typeof opts.repeatInterval === 'number' ? opts.repeatInterval : REPEAT_INTERVAL;
    const slots = [null, null];   // 槽位 → 手柄 index：0 = P1，1 = P2
    const prev = {};              // 上次轮询：index → { held, acts }
    const dirTiming = {};         // 菜单方向键长按计时：index → { dir: { start, last } }

    function update(rawPads, now) {
      const t = typeof now === 'number' && isFinite(now) ? now : Date.now();
      const rawList = rawPads || [];
      const rawLen = rawList.length || 0;
      const connected = {};
      for (let i = 0; i < rawLen; i++) {
        const p = rawList[i];
        if (!p || !p.connected) continue;
        const idx = p.index != null ? p.index : i;
        connected[idx] = p;
      }

      // 1) 断开的手柄：释放槽位并清掉按住记忆
      for (let s = 0; s < 2; s++) {
        if (slots[s] != null && !connected[slots[s]]) {
          delete prev[slots[s]];
          delete dirTiming[slots[s]];
          slots[s] = null;
        }
      }
      // 2) 新接入的手柄按 index 从小到大补空槽（先接上的当 P1，第二只当 P2）
      const idxs = Object.keys(connected).map(Number).sort(function (a, b) { return a - b; });
      for (let i = 0; i < idxs.length; i++) {
        const idx = idxs[i];
        if (slots.indexOf(idx) >= 0) continue;
        const free = slots.indexOf(null);
        if (free < 0) break;
        slots[free] = idx;
      }

      // 3) 逐只计算：持续按住 / 本次轮询新按下（边沿）/ 菜单方向长按连发
      const pads = [];
      const slotStates = [null, null];
      for (let i = 0; i < idxs.length; i++) {
        const idx = idxs[i], raw = connected[idx];
        const pv = prev[idx];
        const cur = readPad(raw, pv && pv.btnDown);
        const edge = {}, repeat = {};
        const timing = dirTiming[idx] || (dirTiming[idx] = {});
        for (let d = 0; d < DIRS.length; d++) {
          const dir = DIRS[d];
          const on = cur.held[dir];
          const wasOn = !!(pv && pv.held && pv.held[dir]);
          edge[dir] = on && !wasOn;
          repeat[dir] = false;
          if (!on) { delete timing[dir]; continue; }
          if (!wasOn) { timing[dir] = { start: t, last: t }; continue; }
          const tm = timing[dir] || (timing[dir] = { start: t, last: t });
          if (t - tm.start >= repeatDelay && t - tm.last >= repeatInterval) {
            repeat[dir] = true;
            tm.last = t;
          }
        }
        for (let a = 0; a < ACTIONS.length; a++) {
          const act = ACTIONS[a];
          edge[act] = !!cur.acts[act] && !(pv && pv.acts && pv.acts[act]);
        }
        prev[idx] = cur;
        const st = {
          index: idx,
          id: raw.id || '',
          mapping: raw.mapping || '',
          slot: slots.indexOf(idx),
          held: cur.held,
          acts: cur.acts,
          edge: edge,
          repeat: repeat,
        };
        pads.push(st);
        if (st.slot >= 0) slotStates[st.slot] = st;
      }
      return { pads: pads, slots: slotStates, connected: pads.length };
    }

    function reset() {
      slots[0] = slots[1] = null;
      for (const k in prev) delete prev[k];
      for (const k in dirTiming) delete dirTiming[k];
    }

    return { update: update, reset: reset, slots: slots };
  }

  root.NAIJIA_GAMEPAD = {
    createTracker: createTracker,
    readPad: readPad,
    buttonValue: buttonValue,
    BTN: BTN,
    ACTIONS: ACTIONS,
    STICK_X_DEAD: STICK_X_DEAD,
    STICK_Y_DEAD: STICK_Y_DEAD,
    BUTTON_DEAD: BUTTON_DEAD,
    BTN_RELEASE: BTN_RELEASE,
    REPEAT_DELAY: REPEAT_DELAY,
    REPEAT_INTERVAL: REPEAT_INTERVAL,
  };
})(typeof window !== 'undefined' ? window : globalThis);
