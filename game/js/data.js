/*
 * 奶家乱斗 · 数据层（帧数据的唯一来源）
 * 所有招式都用「命中窗口」描述：start 为发生帧，end 为判定结束（不含），
 * total 为整招总帧。改数值只改这里，引擎、帧数表、调试层都读它。
 */
(function (global) {
  'use strict';

  const CONST = {
    W: 1280, H: 720, GROUND_Y: 612, WALL_L: 58, WALL_R: 1222,
    GRAVITY: 0.88,
    BUFFER: 10,                 // 输入缓冲帧
    METER_MAX: 4, METER_START: 1, ULT_COST: 2,
    COMBO_SCALE_STEP: 0.075, COMBO_SCALE_MIN: 0.35,
    PROTECT_HITS: 8,            // 地面连击保护阈值（第 9 下触发）
    PROTECT_JUGGLE: 4,          // 浮空连击保护阈值（第 5 下空中命中触发）
    DUEL_TIME: 90 * 60,         // 每场 90 秒
    PERFECT_BLOCK_FRAMES: 4,    // 奶蛙「哦啦」完美防御窗口
  };

  // ---------- 命中窗口助手 ----------
  function H(start, dur, o) {
    return Object.assign({
      start: start, end: start + dur,
      hitbox: { x: 56, y: 58, w: 68, h: 46 },
      damage: 4, hitstun: 16, blockstun: 10, kb: 3, kbY: 0, hitstop: 2, rehit: 0,
      otg: false, unblockable: false, grab: false, canSub: true, chip: 0.12,
      fx: 'spark', shake: 0, heal: 0, knockdown: false,
    }, o || {});
  }

  // ---------- 招式助手 ----------
  function M(id, o) {
    const hits = o.hits || [];
    let maxEnd = 0;
    hits.forEach(function (h) { if (h.end > maxEnd) maxEnd = h.end; });
    const firstStart = hits.length ? Math.min.apply(null, hits.map(function (h) { return h.start; })) : Math.round((o.total || 24) * 0.4);
    const total = o.total || Math.max(maxEnd + 12, firstStart + 24);
    const res = Object.assign({
      id: id, label: id, total: total, pose: 'punch', hits: hits, events: [],
      cancel: [], cancelFrom: firstStart, cd: 0, isNormal: false, isUlt: false, isSkill: false,
    }, o);
    res.hits = hits; res.events = o.events || [];
    return res;
  }

  // ---------- 五段普攻生成器 ----------
  // cfg: [{s,a,r,dmg,hs?,kb?,kbY?,pose,hb?,cf?,effects...}]
  function buildNormals(cid, cfg) {
    const out = {};
    cfg.forEach(function (c, i) {
      const idx = i + 1;
      const hit = H(c.s, c.a, {
        damage: c.dmg,
        hitstun: c.hs != null ? c.hs : 15 + i * 1.6,
        blockstun: c.bs != null ? c.bs : 10 + (i >= 3 ? 2 : 0),
        kb: c.kb != null ? c.kb : 2.2 + i * 0.5,
        kbY: c.kbY || 0,
        hitstop: c.hitstop != null ? c.hitstop : 2 + (i >= 3 ? 1 : 0),
        hitbox: c.hb || { x: 56 + (i === 4 ? 4 : 0), y: 58, w: 68 + (i === 4 ? 14 : 0), h: 46 + (i === 4 ? 22 : 0) },
        rehit: c.rehit || 0,
        knockdown: c.kd || false,
        otg: c.otg || false,
        fx: c.fx || (i === 4 ? 'launch' : 'spark'),
        shake: c.shake || 0,
        chip: c.chip != null ? c.chip : 0.12,
      });
      const total = c.s + c.a + c.r;
      const cancel = i < 4 ? (i >= 2 ? ['chain', 'skill', 'ult'] : ['chain']) : ['ult'];
      const mv = M(cid + '_' + idx + 'A', {
        label: idx + 'A', short: idx + 'A', total: total, pose: c.pose, hits: [hit],
        cancel: cancel,
        cancelFrom: c.cf != null ? c.cf : c.s + Math.max(0, c.a - 2),
        isNormal: true, normalIndex: i, events: c.events || [],
      });
      out[mv.id] = mv;
    });
    return out;
  }

  const MOVES = {};

  // ======================= 奶蛙 =======================
  Object.assign(MOVES, buildNormals('wa', [
    { s: 4, a: 3, r: 8, dmg: 4, hs: 15, kb: 2.2, pose: 'punch' },
    { s: 5, a: 3, r: 9, dmg: 4, hs: 16, kb: 2.6, pose: 'punchB' },
    { s: 6, a: 3, r: 10, dmg: 5, hs: 18, kb: 3.0, pose: 'kick' },
    { s: 6, a: 4, r: 11, dmg: 6, hs: 20, kb: 3.6, pose: 'punch' },
    { s: 8, a: 4, r: 20, dmg: 8, hs: 26, kb: 5.0, kbY: -13, pose: 'spin', fx: 'launch', hb: { x: 60, y: 62, w: 84, h: 70 } },
  ]));
  MOVES.wa_place = M('wa_place', {
    label: '立牌', total: 22, pose: 'place', cd: 0,
    events: [{ at: 5, type: 'marker' }],
  });
  MOVES.wa_swap = M('wa_swap', {
    label: '立牌·换位', total: 28, pose: 'spin', invuln: [0, 10], cd: 240,
    events: [{ at: 1, type: 'swapToMarker' }, { at: 1, type: 'text', str: '换位！', size: 'small' }, { at: 1, type: 'sfx', key: 'pop' }],
    hits: [H(8, 5, { hitbox: { x: 0, y: 56, w: 156, h: 112 }, damage: 9, hitstun: 22, blockstun: 13, kb: 5, kbY: -4, hitstop: 4, fx: 'ring', shake: 4 })],
  });
  MOVES.wa_ult = M('wa_ult', {
    label: '奥义·滚烫奶球', short: '滚烫奶球', total: 68, pose: 'fireball', isUlt: true, superflash: 30, cost: 2,
    invuln: [0, 14],
    moveX: [{ from: 22, to: 48, vx: 9.6 }],
    events: [
      { at: 4, type: 'sfx', key: 'ult' },
      { at: 4, type: 'text', str: '滚烫奶球！', size: 'big' },
      { at: 8, type: 'fx', fx: 'fireaura' },
      { at: 22, type: 'sfx', key: 'power' },
      { at: 22, type: 'fx', fx: 'fireform' },
      { at: 22, type: 'sfx', key: 'shoot' },
    ],
    hits: [
      H(24, 22, { rehit: 4, hitbox: { x: -22, y: 50, w: 168, h: 96 }, damage: 3.4, hitstun: 20, blockstun: 8, kb: 0.8, hitstop: 2, fx: 'fire' }),
      H(47, 5, { hitbox: { x: -18, y: 48, w: 190, h: 108 }, damage: 12, hitstun: 32, blockstun: 16, kb: 9.5, kbY: -12, hitstop: 8, fx: 'burst', shake: 8 }),
    ],
  });

  // ======================= 奶蛋 =======================
  Object.assign(MOVES, buildNormals('dan', [
    { s: 5, a: 4, r: 10, dmg: 5, hs: 16, kb: 2.4, pose: 'punch' },
    { s: 6, a: 4, r: 11, dmg: 5, hs: 17, kb: 2.8, pose: 'punchB' },
    { s: 7, a: 4, r: 12, dmg: 6, hs: 19, kb: 3.2, pose: 'kick' },
    { s: 8, a: 5, r: 13, dmg: 7, hs: 21, kb: 4.0, pose: 'slam' },
    { s: 10, a: 5, r: 24, dmg: 11, hs: 28, kb: 6.0, kbY: -8, pose: 'slam', kd: true, fx: 'quake', shake: 5, hb: { x: 66, y: 54, w: 96, h: 86 } },
  ]));
  MOVES.dan_roll = M('dan_roll', {
    label: '蛋形滚动', total: 46, pose: 'roll', cd: 120, lowProfile: [4, 36],
    moveX: [{ from: 6, to: 36, vx: 7.4 }],
    events: [{ at: 4, type: 'text', str: '滚起来！', size: 'small' }, { at: 36, type: 'dropShell' }],
    hits: [H(8, 26, { hitbox: { x: 52, y: 42, w: 86, h: 64 }, damage: 12, hitstun: 22, blockstun: 15, kb: 7, kbY: -7, hitstop: 4, otg: true, fx: 'puff' })],
  });
  MOVES.dan_smash = M('dan_smash', {
    label: '硬壳重砸', total: 42, pose: 'slam', cd: 180, armor: [3, 20], armorHits: 1,
    events: [{ at: 2, type: 'text', str: '硬壳！', size: 'small' }],
    hits: [H(12, 6, { hitbox: { x: 60, y: 44, w: 128, h: 92 }, damage: 16, hitstun: 26, blockstun: 16, kb: 8, kbY: -9, hitstop: 6, fx: 'quake', shake: 6 })],
  });
  MOVES.dan_ult = M('dan_ult', {
    label: '奥义·大光球', short: '大光球', total: 64, pose: 'cast', isUlt: true, superflash: 30, cost: 2,
    invuln: [0, 14],
    events: [
      { at: 2, type: 'sfx', key: 'ult' },
      { at: 4, type: 'text', str: '接住这球！', size: 'big' },
      { at: 8, type: 'fx', fx: 'charge' },
      { at: 26, type: 'proj', proj: { kind: 'sun', x: 74, y: 64, vx: 7.6, w: 124, h: 124, damage: 26, hitstun: 38, blockstun: 20, kb: 9, kbY: -9, hitstop: 10, life: 70, color: '#ffd24a' } },
      { at: 26, type: 'sfx', key: 'shoot' },
      { at: 26, type: 'fx', fx: 'sunflash' },
    ],
  });

  // ======================= 奶鼠 =======================
  Object.assign(MOVES, buildNormals('shu', [
    { s: 3, a: 2, r: 6, dmg: 3, hs: 14, kb: 1.8, pose: 'scratch', hb: { x: 46, y: 52, w: 56, h: 38 } },
    { s: 3, a: 2, r: 7, dmg: 3, hs: 15, kb: 2.0, pose: 'scratch', hb: { x: 46, y: 52, w: 58, h: 38 } },
    { s: 4, a: 3, r: 8, dmg: 4, hs: 17, kb: 2.4, pose: 'scratch' },
    { s: 4, a: 3, r: 8, dmg: 4, hs: 19, kb: 3.0, pose: 'kick', hb: { x: 50, y: 50, w: 64, h: 44 } },
    {
      s: 6, a: 3, r: 14, dmg: 6, hs: 26, kb: 4.6, kbY: -12.5, pose: 'spin', fx: 'launch', hb: { x: 52, y: 56, w: 72, h: 58 },
      events: [{ at: 6, type: 'stacks', n: 1 }],
    },
  ]));
  MOVES.shu_dash = M('shu_dash', {
    label: '钻裆突刺', total: 36, pose: 'dash', cd: 180, lowProfile: [3, 17],
    moveX: [{ from: 3, to: 17, vx: 11 }],
    events: [{ at: 3, type: 'text', str: '奶鼠奶鼠～', size: 'small' }, { at: 3, type: 'stacks', n: 1 }, { at: 3, type: 'sfx', key: 'zip' }],
    hits: [
      H(5, 9, { hitbox: { x: 44, y: 52, w: 66, h: 62 }, damage: 5, hitstun: 18, blockstun: 9, kb: 1.2, hitstop: 2, fx: 'slash' }),
      H(12, 7, { hitbox: { x: 42, y: 52, w: 80, h: 66 }, damage: 8, hitstun: 22, blockstun: 11, kb: 5, kbY: -5, hitstop: 4, fx: 'slash' }),
    ],
  });
  MOVES.shu_ult = M('shu_ult', {
    label: '奥义·奶鼠旋风钻', short: '旋风钻', total: 68, pose: 'drill', isUlt: true, superflash: 30, cost: 2,
    invuln: [0, 14],
    moveX: [{ from: 22, to: 46, vx: 9.4 }],
    events: [
      { at: 4, type: 'text', str: '奶鼠旋风钻！', size: 'big' },
      { at: 4, type: 'stacks', n: 1 },
      { at: 2, type: 'sfx', key: 'ult' },
      { at: 8, type: 'fx', fx: 'vortexstart' },
      { at: 22, type: 'sfx', key: 'zip' },
    ],
    hits: [
      H(24, 22, { rehit: 4, hitbox: { x: -34, y: 50, w: 188, h: 104 }, damage: 2.6, hitstun: 18, blockstun: 7, kb: 0.5, hitstop: 1, fx: 'slash' }),
      H(47, 5, { hitbox: { x: -28, y: 50, w: 204, h: 112 }, damage: 11, hitstun: 32, blockstun: 15, kb: 10, kbY: -11, hitstop: 8, fx: 'burst', shake: 8 }),
    ],
  });

  // ======================= 奶粉 =======================
  Object.assign(MOVES, buildNormals('fen', [
    { s: 5, a: 3, r: 9, dmg: 4, hs: 15, kb: 2.4, pose: 'swing' },
    { s: 5, a: 3, r: 10, dmg: 4, hs: 16, kb: 2.8, pose: 'swing' },
    { s: 6, a: 3, r: 11, dmg: 5, hs: 18, kb: 3.2, pose: 'kick' },
    { s: 7, a: 4, r: 12, dmg: 6, hs: 20, kb: 3.8, pose: 'swing' },
    { s: 9, a: 5, r: 20, dmg: 9, hs: 27, kb: 5.0, kbY: -14, pose: 'scoop', fx: 'launch', hb: { x: 60, y: 56, w: 92, h: 84 } },
  ]));
  MOVES.fen_wave = M('fen_wave', {
    label: '温水冲击', total: 32, pose: 'shoot', cd: 50,
    events: [
      { at: 12, type: 'proj', proj: { kind: 'wave', x: 64, y: 58, vx: 9.5, w: 54, h: 48, damage: 8, hitstun: 19, blockstun: 12, kb: 5, hitstop: 3, life: 80, color: '#8fd8f2' } },
      { at: 12, type: 'sfx', key: 'shoot' },
    ],
  });
  MOVES.fen_field = M('fen_field', {
    label: '冲泡领域', total: 38, pose: 'cast', cd: 360,
    events: [
      { at: 10, type: 'text', str: '冲泡～', size: 'small' },
      { at: 10, type: 'field', field: { kind: 'brew', off: 150, w: 230, dur: 300, slow: 0.6 } },
      { at: 10, type: 'sfx', key: 'pour' },
    ],
  });
  MOVES.fen_ult = M('fen_ult', {
    label: '奥义·奶油巨掌', short: '奶油巨掌', total: 70, pose: 'cast', isUlt: true, superflash: 30, cost: 2,
    invuln: [0, 14],
    events: [
      { at: 2, type: 'sfx', key: 'ult' },
      { at: 4, type: 'text', str: '奶油大掌，拍扁你！', size: 'big' },
      { at: 10, type: 'fx', fx: 'palmaurora' },
      { at: 34, type: 'proj', proj: { kind: 'palm', x: 98, y: 60, vx: 8.6, w: 186, h: 164, damage: 24, hitstun: 34, blockstun: 20, kb: 11, kbY: -10, hitstop: 10, life: 60, color: '#ff9fc4' } },
      { at: 34, type: 'sfx', key: 'shoot' },
      { at: 34, type: 'fx', fx: 'palmburst' },
    ],
  });

  // ======================= 奶狗 =======================
  Object.assign(MOVES, buildNormals('gou', [
    { s: 5, a: 3, r: 9, dmg: 5, hs: 16, kb: 2.4, pose: 'paw' },
    { s: 5, a: 3, r: 10, dmg: 5, hs: 17, kb: 2.8, pose: 'paw' },
    { s: 6, a: 3, r: 11, dmg: 5, hs: 19, kb: 3.2, pose: 'bite' },
    { s: 6, a: 4, r: 12, dmg: 6, hs: 21, kb: 3.8, pose: 'paw' },
    { s: 8, a: 4, r: 20, dmg: 10, hs: 28, kb: 6.0, kbY: -12, pose: 'headbutt', fx: 'launch', hb: { x: 60, y: 58, w: 82, h: 64 } },
  ]));
  MOVES.gou_grab = M('gou_grab', {
    label: '叼走', total: 54, pose: 'grab', cd: 240,
    events: [
      { at: 0, type: 'sfx', key: 'bark' },
      { at: 0, type: 'warn', dur: 20, label: '叼走！' },
      { at: 4, type: 'text', str: '叼走！', size: 'small' },
    ],
    hits: [H(20, 5, { hitbox: { x: 56, y: 52, w: 84, h: 96 }, damage: 16, hitstun: 34, blockstun: 18, kb: 7.5, kbY: -9, hitstop: 8, fx: 'bite', shake: 5, unblockable: true, grab: true, canSub: false, chip: 0 })],
  });
  MOVES.gou_ult = M('gou_ult', {
    label: '奥义·烈火奶弹', short: '烈火奶弹', total: 60, pose: 'breathe', isUlt: true, superflash: 30, cost: 2,
    invuln: [0, 14],
    events: [
      { at: 2, type: 'sfx', key: 'ult' },
      { at: 4, type: 'text', str: '汪！烈火奶弹！', size: 'big' },
      { at: 8, type: 'fx', fx: 'fireaura' },
      { at: 24, type: 'proj', proj: { kind: 'fireball', x: 86, y: 64, vx: 10, w: 116, h: 84, damage: 28, hitstun: 36, blockstun: 20, kb: 10, kbY: -11, hitstop: 10, life: 76, color: '#ff9d3a' } },
      { at: 24, type: 'sfx', key: 'shoot' },
    ],
  });

  // ======================= 添加剂 / 奶伴 =======================
  // 添加剂（I 键）：整场携带一种。active=丢出/铺设型，self=喝下立刻生效的强化型，盾/火辣/回奶为自身状态。
  MOVES.item_candy = M('item_candy', { label: '跳跳糖', total: 26, pose: 'item', events: [{ at: 9, type: 'item', item: 'candy' }, { at: 9, type: 'sfx', key: 'toss' }] });
  MOVES.item_thick = M('item_thick', { label: '增稠剂', total: 28, pose: 'item', events: [{ at: 10, type: 'item', item: 'thick' }, { at: 10, type: 'sfx', key: 'splat' }] });
  MOVES.item_yeast = M('item_yeast', { label: '发酵粉', total: 24, pose: 'item', events: [{ at: 8, type: 'item', item: 'yeast' }, { at: 8, type: 'sfx', key: 'power' }] });
  MOVES.item_lid = M('item_lid', { label: '奶盖护盾', total: 24, pose: 'item', events: [{ at: 8, type: 'item', item: 'lid' }, { at: 8, type: 'sfx', key: 'power' }] });
  MOVES.item_spicy = M('item_spicy', { label: '辣椒奶', total: 24, pose: 'item', events: [{ at: 8, type: 'item', item: 'spicy' }, { at: 8, type: 'sfx', key: 'power' }] });
  MOVES.item_espresso = M('item_espresso', { label: '浓缩奶精', total: 26, pose: 'item', events: [{ at: 9, type: 'item', item: 'espresso' }, { at: 9, type: 'sfx', key: 'pour' }] });
  MOVES.item_bomb = M('item_bomb', { label: '炼乳炸弹', total: 30, pose: 'item', events: [{ at: 11, type: 'item', item: 'bomb' }, { at: 11, type: 'sfx', key: 'toss' }] });

  // 奶伴（O 键）：整场携带一只，冷却独立于添加剂。
  MOVES.summon_cat = M('summon_cat', { label: '奶伴·奶猫', total: 30, pose: 'summon', events: [{ at: 11, type: 'summon', kind: 'cat' }, { at: 11, type: 'sfx', key: 'meow' }] });
  MOVES.summon_pup = M('summon_pup', { label: '奶伴·小奶狗', total: 30, pose: 'summon', events: [{ at: 10, type: 'summon', kind: 'pup' }, { at: 10, type: 'sfx', key: 'bark' }] });
  MOVES.summon_bird = M('summon_bird', { label: '奶伴·奶燕', total: 28, pose: 'summon', events: [{ at: 10, type: 'summon', kind: 'bird' }, { at: 10, type: 'sfx', key: 'jump' }] });
  MOVES.summon_bear = M('summon_bear', { label: '奶伴·奶熊', total: 34, pose: 'summon', events: [{ at: 13, type: 'summon', kind: 'bear' }, { at: 13, type: 'sfx', key: 'bark' }] });

  const ITEMS = {
    candy:    { id: 'candy',    name: '跳跳糖',   kind: 'active', desc: '丢出跳跳糖炸弹：落地或碰到对手炸开，12 伤害并炸飞（冷却 8 秒）。', cd: 480, move: 'item_candy', color: '#ff8fb3' },
    thick:    { id: 'thick',    name: '增稠剂',   kind: 'active', desc: '身前铺 5 秒黏稠奶渍：踩到的对手移速 -55%、跳跃 -25%（冷却 12 秒）。', cd: 720, move: 'item_thick', color: '#c8a56b' },
    yeast:    { id: 'yeast',    name: '发酵粉',   kind: 'self',   desc: '8 秒内自身移速 +35%、伤害 +30%、跳跃 +10%（冷却 14 秒）。', cd: 840, move: 'item_yeast', color: '#ffd166' },
    lid:      { id: 'lid',      name: '奶盖护盾', kind: 'self',   desc: '8 秒内套上奶盖护盾，吸收 25 点伤害（冷却 12 秒）。', cd: 720, move: 'item_lid', color: '#5fc9b4' },
    spicy:    { id: 'spicy',    name: '辣椒奶',   kind: 'self',   desc: '6 秒内每次命中额外追加 3 点灼烧伤害（冷却 14 秒）。', cd: 840, move: 'item_spicy', color: '#ff6b4a' },
    espresso: { id: 'espresso', name: '浓缩奶精', kind: 'self',   desc: '立刻补充 1.5 格奶量（冷却 18 秒）。', cd: 1080, move: 'item_espresso', color: '#8a6a4a' },
    bomb:     { id: 'bomb',     name: '炼乳炸弹', kind: 'active', desc: '丢出炼乳炸弹：大范围爆炸 18 伤害并炸飞（冷却 14 秒）。', cd: 840, move: 'item_bomb', color: '#f2a93b' },
  };

  const SUMMONS = {
    cat:  { id: 'cat',  name: '奶猫',   desc: '追上对手连续抓挠，每下 6 伤害（冷却 10 秒）。', cd: 600, move: 'summon_cat', color: '#e98fa8' },
    pup:  { id: 'pup',  name: '小奶狗', desc: '直线猛冲咬一口：14 伤害并扑倒（冷却 12 秒）。', cd: 720, move: 'summon_pup', color: '#f0b85a' },
    bird: { id: 'bird', name: '奶燕',   desc: '贴地疾飞折返啄击，每下 6 伤害（冷却 11 秒）。', cd: 660, move: 'summon_bird', color: '#6fb8e8' },
    bear: { id: 'bear', name: '奶熊',   desc: '慢步上前一掌拍下：范围震飞 18 伤害（冷却 15 秒）。', cd: 900, move: 'summon_bear', color: '#b98a5e' },
  };

  // 决斗场景（每轮随机切换，不同场次必换图）
  const STAGES = [
    { id: 0, name: '奶盒小城', file: 'stage_1.png' },
    { id: 1, name: '奶油蛋糕工坊', file: 'stage_2.png' },
    { id: 2, name: '星夜糖果森林', file: 'stage_3.png' },
    { id: 3, name: '牛奶瀑布山谷', file: 'stage_4.png' },
    { id: 4, name: '云端糖果乐园', file: 'stage_5.png' },
  ];

  // ======================= 角色 =======================
  const CHARS = {
    wa: {
      id: 'wa', name: '奶蛙', title: '均衡门面', role: '均衡', color: '#e8c14a', color2: '#a87a1f', light: '#fff6d6', accent: '#ffe066',
      quote: '哦啦！',
      desc: '立牌摆好就能搬来搬去；防御按得准，还能“哦啦”直接反打；奥义化身滚烫奶球横冲直撞。',
      kit: {
        passive: '哦啦·完美防御：防御按下 4 帧内挡到攻击，不受伤并反打 9 伤害。',
        skill: '立牌（K）：第一次按放下立牌；再按瞬移到立牌处，震开周围对手（冷却 4 秒）。',
        ult: '奥义·滚烫奶球：全身燃起烈焰化成奶球向前滚撞（3.4×6 多段 + 12 终结）。',
      },
      stats: { hp: 300, speed: 5.2, jump: 16.0, weight: 1.0, hurtW: 58, hurtH: 106, subCd: 420 },   // 血量 = 原 100 × 3
      moves: { normals: ['wa_1A', 'wa_2A', 'wa_3A', 'wa_4A', 'wa_5A'], skill: 'wa_place', skillAlt: 'wa_swap', ult: 'wa_ult' },
      defaultItem: 'candy', defaultSummon: 'cat',
    },
    dan: {
      id: 'dan', name: '奶蛋', title: '硬壳重装', role: '重装', color: '#e8c14a', color2: '#a87a1f', light: '#fff6d6', accent: '#ffb703',
      quote: '接住这球！',
      desc: '滚动碾压后会掉壳：壳没了变硬、变慢、减伤，蛋壳还会自己长回来；奥义还会轰出巨型光球。',
      kit: {
        passive: '掉壳：滚动结束后 6 秒没有蛋壳——移速 -15%、受伤 -25%，被动“硬壳重砸”带霸体。',
        skill: 'K·有壳＝蛋形滚动（可追地，滚完掉壳）；K·没壳＝硬壳重砸（霸体一击）。',
        ult: '奥义·大光球：起手聚光，向前轰出巨型光球（26 伤害，击飞）。',
      },
      stats: { hp: 375, speed: 4.05, jump: 14.6, weight: 1.3, hurtW: 70, hurtH: 118, subCd: 420 },   // 血量 = 原 125 × 3
      moves: { normals: ['dan_1A', 'dan_2A', 'dan_3A', 'dan_4A', 'dan_5A'], skill: 'dan_roll', skillAlt: 'dan_smash', ult: 'dan_ult' },
      defaultItem: 'thick', defaultSummon: 'bear',
    },
    shu: {
      id: 'shu', name: '奶鼠', title: '叠层刺客', role: '刺客', color: '#e8c14a', color2: '#a87a1f', light: '#fff6d6', accent: '#ff7fa8',
      quote: '奶鼠奶鼠～',
      desc: '每次听到“奶鼠奶鼠～”就多一层；叠到第 5 层，下一次技能命中会直接炸开。',
      kit: {
        passive: '叠层：技能、5A、奥义都会叠 1 层“奶鼠奶鼠～”（最多 5 层，每层伤害 +5%、移速 +2%，2.5 秒不叠掉 1 层）。',
        skill: '钻裆突刺（K）：11 帧穿过对手打两段，位移中身位很低（冷却 3 秒）。',
        ult: '奥义·奶鼠旋风钻：卷起旋风化作钻头向前突进（2.6×6 多段 + 11 终结）；5 层时任意技能/奥义命中额外 +12 并清空层数。',
      },
      stats: { hp: 255, speed: 6.1, jump: 17.3, weight: 0.85, hurtW: 52, hurtH: 94, subCd: 420, jumps: 2, doubleJump: true },   // 血量 = 原 85 × 3
      moves: { normals: ['shu_1A', 'shu_2A', 'shu_3A', 'shu_4A', 'shu_5A'], skill: 'shu_dash', ult: 'shu_ult' },
      defaultItem: 'yeast', defaultSummon: 'bird',
    },
    fen: {
      id: 'fen', name: '奶粉', title: '远程控场', role: '控场', color: '#f4a9bf', color2: '#b26c80', light: '#fdeaf0', accent: '#ffe066',
      quote: '冲！',
      desc: '“冲”有三层意思：温水冲击、冲泡领域、奶油巨掌。',
      kit: {
        passive: '无被动，但三招“冲”互相衔接：远程消耗、领域减速、奥义巨型奶掌一锤定音。',
        skill: 'K＝温水冲击（飞行道具 8 伤害）；→+K＝冲泡领域（前方铺 5 秒减速 40% 的奶池，冷却 6 秒）。',
        ult: '奥义·奶油巨掌：聚气后推出一只巨型奶油手掌冲击波（24 伤害，强击退）。',
      },
      stats: { hp: 285, speed: 4.75, jump: 15.6, weight: 1.0, hurtW: 58, hurtH: 108, subCd: 420 },   // 血量 = 原 95 × 3
      moves: { normals: ['fen_1A', 'fen_2A', 'fen_3A', 'fen_4A', 'fen_5A'], skill: 'fen_wave', skillF: 'fen_field', ult: 'fen_ult' },
      defaultItem: 'thick', defaultSummon: 'cat',
    },
    gou: {
      id: 'gou', name: '奶狗', title: '抓取克星', role: '投技', color: '#e8c14a', color2: '#a87a1f', light: '#fff6d6', accent: '#6fe3c2',
      quote: '汪！烈火奶弹！',
      desc: '全队唯一的“叼走”：不可防御、不可脱壳，但起手 20 帧会大声预警；奶遁冷却也更短，奥义还能喷出大火球。',
      kit: {
        passive: '找出口：奶狗的奶遁冷却只有 5 秒（其他人 7 秒）。',
        skill: '叼走（K）：20 帧起手预警 + 叫声，不可防御、不可脱壳，命中 16 伤害击倒（冷却 4 秒）。',
        ult: '奥义·烈火奶弹：仰头蓄火，喷出一颗巨大的火球（28 伤害，远程飞行道具）。',
      },
      stats: { hp: 330, speed: 5.0, jump: 15.8, weight: 1.1, hurtW: 62, hurtH: 108, subCd: 300 },   // 血量 = 原 110 × 3
      moves: { normals: ['gou_1A', 'gou_2A', 'gou_3A', 'gou_4A', 'gou_5A'], skill: 'gou_grab', ult: 'gou_ult' },
      defaultItem: 'candy', defaultSummon: 'pup',
    },
  };

  const CHAR_LIST = ['wa', 'dan', 'shu', 'fen', 'gou'];

  const RANKS = [
    { name: '奶民', min: 0, color: '#b9a48f' },
    { name: '奶兵', min: 100, color: '#7fb8dd' },
    { name: '奶将', min: 250, color: '#7fc99a' },
    { name: '奶王', min: 450, color: '#eda94a' },
    { name: '奶皇', min: 700, color: '#ff6f96' },
  ];

  global.NAIJIA_DATA = { CONST: CONST, MOVES: MOVES, CHARS: CHARS, CHAR_LIST: CHAR_LIST, ITEMS: ITEMS, SUMMONS: SUMMONS, STAGES: STAGES, RANKS: RANKS, H: H, M: M };
})(typeof window !== 'undefined' ? window : globalThis);
