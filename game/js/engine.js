/*
 * 奶家乱斗 · 战斗引擎（60fps 固定帧、纯逻辑，不依赖 DOM）
 * 帧数据驱动：招式 = { total, hits:[命中窗口], events:[帧事件], cancel:[取消类型], cancelFrom }
 * 同一份引擎同时驱动玩家、AI 演示和 Node 无头测试。
 */
(function (global) {
  'use strict';

  const D = global.NAIJIA_DATA;
  const C = D.CONST;
  const MOVES = D.MOVES;

  // 直面奶神（god）专用：把整条招式时间轴前移，让首个判定 / 有效事件在 0 帧发生（零帧起手）。
  // 结果按招式缓存，不改动 data.js 的原始帧数据（帧数表与普通难度仍展示原始数据）。
  const GOD_MOVES = {};
  const GOD_ACTIVE_EVENTS = { proj: 1, field: 1, marker: 1, swapToMarker: 1, summon: 1, item: 1, stacks: 1 };
  function zeroStartMove(move) {
    if (!move) return move;
    if (GOD_MOVES[move.id]) return GOD_MOVES[move.id];
    let onset = Infinity;
    if (move.hits && move.hits.length) {
      for (let i = 0; i < move.hits.length; i++) if (move.hits[i].start < onset) onset = move.hits[i].start;
    } else if (move.events && move.events.length) {
      // 没有命中窗口的招式（飞行道具 / 道具 / 奶伴 / 立牌 / 领域）：以第一个生效事件为起手
      let active = Infinity;
      for (let i = 0; i < move.events.length; i++) {
        const ev = move.events[i], at = ev.at || 0;
        if (GOD_ACTIVE_EVENTS[ev.type] && at < active) active = at;
      }
      if (active === Infinity) {
        for (let i = 0; i < move.events.length; i++) {
          const at = move.events[i].at || 0;
          if (at < active) active = at;
        }
      }
      onset = active === Infinity ? 0 : active;
    } else onset = 0;
    if (!(onset > 0)) { GOD_MOVES[move.id] = move; return move; }
    const sh = function (t) { return Math.max(0, t - onset); };
    const clone = Object.assign({}, move);
    clone.hits = (move.hits || []).map(function (h) {
      const ns = sh(h.start);
      return Object.assign({}, h, { start: ns, end: Math.max(ns + 1, sh(h.end)) });
    });
    clone.events = (move.events || []).map(function (ev) { return Object.assign({}, ev, { at: sh(ev.at || 0) }); });
    if (move.moveX) clone.moveX = move.moveX.map(function (seg) { return Object.assign({}, seg, { from: sh(seg.from), to: sh(seg.to) }); });
    if (move.invuln) clone.invuln = [sh(move.invuln[0]), sh(move.invuln[1])];
    if (move.armor) clone.armor = [sh(move.armor[0]), sh(move.armor[1])];
    if (move.lowProfile) clone.lowProfile = [sh(move.lowProfile[0]), sh(move.lowProfile[1])];
    clone.cancelFrom = sh(move.cancelFrom || 0);
    clone.total = Math.max(1, move.total - onset);
    clone.godZeroStart = true;
    GOD_MOVES[move.id] = clone;
    return clone;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sign(v) { return v < 0 ? -1 : 1; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function aabb(a, b) {
    return Math.abs(a.x - b.x) * 2 < (a.w + b.w) && Math.abs(a.y - b.y) * 2 < (a.h + b.h);
  }
  function hurtbox(f) {
    let w = f.ch.stats.hurtW, h = f.ch.stats.hurtH;
    if (f.lowProfile) h = Math.min(h, f.ch.stats.hurtH * 0.66);
    return { x: f.x, y: f.y - h * 0.5, w: w, h: h };
  }

  // ============================== 斗士 ==============================
  class Fighter {
    constructor(side, slot, charId, itemId, summonId) {
      this.side = side; this.slot = slot; this.charId = charId;
      this.ch = D.CHARS[charId];
      this.itemId = D.ITEMS[itemId] ? itemId : this.ch.defaultItem;
      this.summonId = (D.SUMMONS && D.SUMMONS[summonId]) ? summonId : (this.ch.defaultSummon || 'cat');
      this.maxHp = this.ch.stats.hp; this.hp = this.maxHp;
      this.meter = C.METER_START;
      this.x = 0; this.y = C.GROUND_Y; this.vx = 0; this.vy = 0;
      this.facing = side === 0 ? 1 : -1;
      this.onGround = true; this.jumpsLeft = this.ch.stats.jumps || 1;
      this.state = 'intro'; this.stateTimer = 0; this.stateMax = 0;
      this.move = null; this.moveFrame = 0; this.atkT = null; this.normalIndex = -1; this.hitLog = {}; this.attackSerial = 0;
      this.invuln = 0; this.armorHits = 0; this.lowProfile = false;
      this.subCd = 0; this.skillCd = 0; this.smashCd = 0; this.fieldCd = 0; this.itemCd = 0; this.summonCd = 0;
      this.hasShell = true; this.shellTimer = 0;
      this.stacks = 0; this.stackDecay = 0; this.glow = 0; this.burstUsed = false;
      this.marker = null;
      this.buffs = { yeast: 0, spicy: 0 };
      this.shield = 0; this.shieldT = 0;
      this.rules = { noSub: 0, slow: 0 };
      this.subBlocked = 0; this.subMsgCd = 0;
      this.comboHits = 0; this.airJuggle = 0; this.protectFlash = 0; this.landT = 0;
      this.blockStart = -999;
      this.buffer = { light: 0, skill: 0, ult: 0, sub: 0, item: 0, summon: 0, jump: 0 };
      this.chainQueued = false; this.skillQueued = false; this.ultQueued = false;
      this.held = { left: false, right: false, up: false, down: false }; this.prevUp = false;
      this.warn = null;
      this.totalDamageDealt = 0; this.totalHits = 0;
      this.godBuff = false;
    }
  }

  // ============================== 对战 ==============================
  class Battle {
    constructor(cfg) {
      this.cfg = cfg || {};
      this.lineups = this.cfg.lineups;
      this.ai = this.cfg.ai || [false, true];
      this.difficulty = this.cfg.difficulty || 'normal';
      this.active = [0, 0];
      this.duelNo = 1;
      this.frame = 0;
      this.timer = C.DUEL_TIME;
      this.phase = 'intro'; this.phaseTimer = 90;
      this.hitstop = 0; this.superfreeze = 0; this.superflash = null;
      this.shake = 0;
      this.vfx = []; this.entities = [];
      this.combo = [
        { hits: 0, dmg: 0, timer: 0, maxHits: 0 },
        { hits: 0, dmg: 0, timer: 0, maxHits: 0 },
      ];
      this.sfxQueue = [];
      this.ais = [this.ai[0] ? new AI(0, this.difficulty) : null, this.ai[1] ? new AI(1, this.difficulty) : null];
      this.stage = this.pickStage(-1);
      this.fighters = [this.makeFighter(0), this.makeFighter(1)];
      this.banner = {
        text: '准备！', sub: this.fighters[0].ch.name + '  VS  ' + this.fighters[1].ch.name,
        t: 0, dur: 90, kind: 'intro', color: '#ff7fa5',
      };
      this.ko = null; this.result = null; this.debugHit = null;
    }

    // 每轮随机场景：与上一轮不同（多张场景图轮换）
    pickStage(prev) {
      const n = (D.STAGES && D.STAGES.length) || 1;
      if (n <= 1) return 0;
      let i = Math.floor(Math.random() * n);
      if (i === prev) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
      return i;
    }
    stageInfo() { return (D.STAGES && D.STAGES[this.stage]) || { name: '', file: '' }; }
    // 初始站位（每轮开场都回到这里）
    initX(side) { return side === 0 ? 400 : C.W - 400; }

    makeFighter(side) {
      const e = this.lineups[side][this.active[side]];
      const f = new Fighter(side, this.active[side], e.charId, e.itemId, e.summonId);
      f.x = this.initX(side);
      f.facing = side === 0 ? 1 : -1;
      this.applyGodBuff(f);
      return f;
    }

    // 直面奶神（最高难度）：AI 一侧数值翻倍（血量 / 伤害 / 移速 ×2；所有招式 0 帧起手在 beginAttack 处理）
    applyGodBuff(f) {
      if (!f || this.difficulty !== 'god' || !this.ai[f.side]) return;
      f.godBuff = true;
      f.maxHp = f.ch.stats.hp * 2;
      f.hp = f.maxHp;
    }

    emitSfx(key, o) { this.sfxQueue.push(Object.assign({ key: key }, o || {})); }
    takeSfx() { return this.sfxQueue.splice(0, this.sfxQueue.length); }
    spawnVfx(v) { v.max = v.max || v.life; v.vx = v.vx || 0; v.vy = v.vy || 0; this.vfx.push(v); return v; }
    pitch(f) {
      if (!f) return 1;
      return { wa: 1.0, dan: 0.82, shu: 1.32, fen: 0.95, gou: 0.88 }[f.ch.id] || 1;
    }
    addMeter(f, v) { if (f && v > 0 && f.hp > 0) f.meter = clamp(f.meter + v, 0, C.METER_MAX); }
    findShell(side) {
      for (let i = 0; i < this.entities.length; i++) {
        const e = this.entities[i];
        if (e.type === 'shell' && e.side === side && !e.dead) return e;
      }
      return null;
    }
    clearEntities() { this.entities.length = 0; }

    // ------------------------------ 主步进 ------------------------------
    step(inputs) {
      this.frame++;
      this.updateVfx();
      if (this.phase === 'end') return;
      if (this.superfreeze > 0) {
        this.superfreeze--;
        if (this.superflash) this.superflash.t++;
        if (this.superfreeze <= 0) this.superflash = null;
        this.captureBuffers(inputs);
        return;
      }
      if (this.hitstop > 0) { this.hitstop--; this.captureBuffers(inputs); return; }

      const active = this.phase === 'fight';
      if (active) {
        if (this.timer > 0) this.timer--;
        if (this.timer <= 0) this.onTimeUp();
      }

      const inArr = inputs || [];
      const ctrls = [null, null];
      for (let s = 0; s < 2; s++) {
        ctrls[s] = this.ais[s] ? this.ais[s].think(this) : (inArr[s] || null);
      }
      for (let s = 0; s < 2; s++) {
        this.feedInput(this.fighters[s], ctrls[s], active);
        this.tickFighterTimers(this.fighters[s]);
      }
      for (let s = 0; s < 2; s++) {
        const f = this.fighters[s], opp = this.fighters[1 - s];
        this.updateFighterState(f, opp, active);
        this.updateFighterPhysics(f);
      }
      if (this.phase === 'fight') {
        this.resolveAttacks(this.fighters[0], this.fighters[1]);
        this.resolveAttacks(this.fighters[1], this.fighters[0]);
        if (this.phase === 'fight') this.updateEntities();
      }
      this.updatePhase();
      for (let s = 0; s < 2; s++) {
        const cb = this.combo[s];
        if (cb.hits > 0) { cb.timer--; if (cb.timer <= 0) { cb.hits = 0; cb.dmg = 0; cb.maxHits = 0; } }
      }
      if (this.shake > 0.3) this.shake *= 0.88; else this.shake = 0;
    }

    updateVfx() {
      const list = this.vfx;
      let j = 0;
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        v.life--;
        if (v.life <= 0) continue;
        if (v.vx) v.x += v.vx;
        if (v.vy) v.y += v.vy;
        if (v.grav) v.vy += v.grav;
        if (v.vr) v.rot = (v.rot || 0) + v.vr;
        list[j++] = v;
      }
      list.length = j;
      if (this.banner) { this.banner.t++; if (this.banner.t > this.banner.dur) this.banner = null; }
    }

    // ------------------------------ 输入 ------------------------------
    feedInput(f, ctrl, active) {
      for (const k in f.buffer) { if (f.buffer[k] > 0) f.buffer[k]--; }
      if (!ctrl || !active) {
        f.held.left = f.held.right = f.held.up = f.held.down = false;
        f.prevUp = false;
        return;
      }
      f.held.left = !!ctrl.left; f.held.right = !!ctrl.right; f.held.up = !!ctrl.up; f.held.down = !!ctrl.down;
      if (ctrl.light) f.buffer.light = C.BUFFER;
      if (ctrl.skill) f.buffer.skill = C.BUFFER;
      if (ctrl.ult) f.buffer.ult = C.BUFFER;
      if (ctrl.sub) f.buffer.sub = C.BUFFER;
      if (ctrl.item) f.buffer.item = C.BUFFER;
      if (ctrl.summon) f.buffer.summon = C.BUFFER;
      if (f.held.up && !f.prevUp) f.buffer.jump = C.BUFFER;
      f.prevUp = f.held.up;
    }

    // 顿帧/超必杀定格时只收按键缓冲，不推进任何帧
    captureBuffers(inputs) {
      const inArr = inputs || [];
      for (let s = 0; s < 2; s++) {
        const f = this.fighters[s];
        for (const k in f.buffer) { if (f.buffer[k] > 0) f.buffer[k]--; }
        if (this.phase !== 'fight') continue;
        const ctrl = this.ais[s] ? this.ais[s].think(this) : (inArr[s] || null);
        if (!ctrl) continue;
        f.held.left = !!ctrl.left; f.held.right = !!ctrl.right; f.held.down = !!ctrl.down;
        if (ctrl.light) f.buffer.light = C.BUFFER;
        if (ctrl.skill) f.buffer.skill = C.BUFFER;
        if (ctrl.ult) f.buffer.ult = C.BUFFER;
        if (ctrl.sub) f.buffer.sub = C.BUFFER;
        if (ctrl.item) f.buffer.item = C.BUFFER;
        if (ctrl.summon) f.buffer.summon = C.BUFFER;
      }
    }

    canSkillNow(f) {
      if (f.ch.id === 'dan') return f.hasShell ? f.skillCd <= 0 : f.smashCd <= 0;
      if (f.ch.id === 'fen') {
        const fwd = (f.held.right && f.facing > 0) || (f.held.left && f.facing < 0);
        if (f.ch.moves.skillF && fwd) return f.fieldCd <= 0;
        return f.skillCd <= 0;
      }
      return f.skillCd <= 0;
    }

    tickFighterTimers(f) {
      if (f.invuln > 0) f.invuln--;
      if (f.subCd > 0) f.subCd--;
      if (f.skillCd > 0) f.skillCd--;
      if (f.smashCd > 0) f.smashCd--;
      if (f.fieldCd > 0) f.fieldCd--;
      if (f.itemCd > 0) f.itemCd--;
      if (f.summonCd > 0) f.summonCd--;
      if (f.subBlocked > 0) f.subBlocked--;
      if (f.subMsgCd > 0) f.subMsgCd--;
      if (f.protectFlash > 0) f.protectFlash--;
      if (f.landT > 0) f.landT--;
      if (f.glow > 0) f.glow--;
      if (f.buffs.yeast > 0) f.buffs.yeast--;
      if (f.buffs.spicy > 0) f.buffs.spicy--;
      if (f.shieldT > 0) {
        f.shieldT--;
        if (f.shieldT <= 0) {
          f.shield = 0;
          this.spawnVfx({ type: 'puff', x: f.x, y: f.y - 54, life: 16, size: 16, color: '#c9f2ea' });
        }
      }
      if (f.rules.noSub > 0) f.rules.noSub--;
      if (f.rules.slow > 0) f.rules.slow--;
      if (!f.hasShell) {
        f.shellTimer--;
        if (f.shellTimer <= 0) {
          f.hasShell = true;
          this.spawnVfx({ type: 'puff', x: f.x, y: f.y - 46, life: 22, size: 18, color: '#fff3d6' });
          this.spawnVfx({ type: 'text', x: f.x, y: f.y - 150, text: '蛋壳长回来了！', color: '#b08a4a', life: 36, size: 22, outline: '#fff' });
          this.emitSfx('pop');
        }
      }
      if (f.stacks > 0) {
        f.stackDecay--;
        if (f.stackDecay <= 0) { f.stacks--; f.stackDecay = 150; }
      }
      if (f.warn && this.frame > f.warn.until) f.warn = null;
      if (f.marker) f.marker.t = (f.marker.t || 0) + 1;
    }

    // ------------------------------ 状态机 ------------------------------
    updateFighterState(f, opp, active) {
      // 场上有自己的壳时，按 U 可以主动引爆（受击时优先脱壳）
      if (f.buffer.sub > 0 && f.state !== 'hitstun' && f.state !== 'airhit') {
        const shell = this.findShell(f.side);
        if (shell) { this.explodeShell(shell); f.buffer.sub = 0; }
      }
      switch (f.state) {
        case 'idle': case 'walk': case 'block': case 'jump': case 'fall':
          if (active) this.neutralInputs(f, opp, active);
          break;
        case 'attack':
          this.updateAttack(f, opp, active);
          break;
        case 'hitstun': {
          f.stateTimer--;
          if (active && f.buffer.sub > 0) {
            if (this.trySub(f, opp)) break;
            const shell = this.findShell(f.side);
            if (shell) { this.explodeShell(shell); f.buffer.sub = 0; }
          }
          if (f.stateTimer <= 0) { f.state = 'idle'; f.vx = 0; f.comboHits = 0; f.airJuggle = 0; }
          break;
        }
        case 'blockstun': {
          f.stateTimer--;
          if (active && f.buffer.sub > 0) {
            const shell = this.findShell(f.side);
            if (shell) { this.explodeShell(shell); f.buffer.sub = 0; }
          }
          if (f.stateTimer <= 0) {
            if (f.onGround && f.held.down) { f.state = 'block'; f.blockStart = this.frame; }
            else f.state = 'idle';
          }
          break;
        }
        case 'airhit':
          if (active && f.buffer.sub > 0) {
            if (this.trySub(f, opp)) break;
            const shell = this.findShell(f.side);
            if (shell) { this.explodeShell(shell); f.buffer.sub = 0; }
          }
          break;
        case 'down':
          f.stateTimer--;
          if (f.stateTimer <= 0) { f.state = 'getup'; f.stateTimer = 12; f.invuln = Math.max(f.invuln, 13); }
          break;
        case 'getup':
          f.stateTimer--;
          if (f.stateTimer <= 0) { f.state = 'idle'; f.comboHits = 0; f.airJuggle = 0; }
          break;
        case 'win':
          f.stateTimer++;
          break;
        case 'ko': case 'intro':
        default: break;
      }
    }

    neutralInputs(f, opp) {
      const held = f.held;
      const dir = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      // 转向与移动方向一致：按住左/右就朝该方向转身（举盾防御时不转身；不再自动面向对手）
      if (dir !== 0 && !(f.onGround && held.down)) f.facing = dir;

      if (f.buffer.ult > 0 && f.meter >= C.ULT_COST) { if (this.startUlt(f)) return; }
      if (f.buffer.skill > 0 && this.canSkillNow(f)) { if (this.startSkill(f, opp)) return; }
      if (f.buffer.light > 0) { this.startNormal(f, 0); return; }
      if (f.buffer.item > 0 && f.itemCd <= 0) { this.startItem(f); return; }
      if (f.buffer.summon > 0 && f.summonCd <= 0) { this.startSummon(f); return; }

      if (f.buffer.jump > 0) {
        const canDouble = f.ch.stats.doubleJump && !f.onGround && f.jumpsLeft > 0;
        if (f.onGround || canDouble) {
          const wasAir = !f.onGround;
          this.doJump(f);
          f.state = 'jump';
          if (wasAir) {
            this.spawnVfx({ type: 'ring', x: f.x, y: f.y + 8, color: '#dfe9f7', life: 12, max: 60, flat: true });
            this.emitSfx('jump2');
          }
        }
      }

      if (f.onGround && held.down) {
        if (f.state !== 'block') { f.state = 'block'; f.blockStart = this.frame; }
        f.vx *= 0.5;
        return;
      }
      if (f.state === 'block') f.state = 'idle';

      if (f.onGround) {
        if (dir !== 0) {
          f.facing = dir;
          f.x += dir * f.ch.stats.speed * this.speedMult(f);
          f.state = 'walk'; f.vx = 0;
        } else {
          f.state = 'idle'; f.vx = 0;
        }
      } else {
        const sp = f.ch.stats.speed * this.speedMult(f);
        if (dir !== 0) f.vx = clamp(f.vx + dir * 0.55, -sp, sp);
        f.state = f.vy < 0 ? 'jump' : 'fall';
      }
    }

    doJump(f) {
      let jv = f.ch.stats.jump;
      if (f.buffs.yeast > 0) jv *= 1.1;
      if (f.onGround) {
        for (let i = 0; i < this.entities.length; i++) {
          const e = this.entities[i];
          if (e.type === 'field' && e.side !== f.side && e.jumpSlow && Math.abs(f.x - e.x) <= e.w * 0.5 + 8) jv *= e.jumpSlow;
        }
      }
      f.vy = -jv; f.onGround = false; f.state = 'jump';
      f.jumpsLeft = Math.max(0, f.jumpsLeft - 1); f.buffer.jump = 0;
      this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y, life: 12, size: 10, color: '#ffffff' });
      this.emitSfx('jump');
    }

    speedMult(f) {
      let m = 1;
      if (f.godBuff) m *= 2;
      if (f.buffs.yeast > 0) m *= 1.35;
      if (f.ch.id === 'shu') m *= 1 + 0.02 * f.stacks;
      if (f.ch.id === 'dan' && !f.hasShell) m *= 0.85;
      if (f.rules.slow > 0) m *= f.rules.slow;
      if (f.onGround) {
        for (let i = 0; i < this.entities.length; i++) {
          const e = this.entities[i];
          if (e.type === 'field' && e.side !== f.side && Math.abs(f.x - e.x) <= e.w * 0.5 + 8) m *= e.slow;
        }
      }
      return m;
    }

    damageMult(att) {
      if (!att) return 1;
      let m = 1;
      if (att.buffs.yeast > 0) m *= 1.3;
      if (att.ch.id === 'shu') m *= 1 + 0.05 * att.stacks;
      return m;
    }

    // ------------------------------ 起招 ------------------------------
    startNormal(f, idx) {
      if (idx > 4) return;
      const mv = MOVES[f.ch.moves.normals[idx]];
      f.buffer.light = 0; f.chainQueued = false;
      this.beginAttack(f, mv, idx);
    }

    startSkill(f, opp) {
      const c = f.ch, held = f.held;
      let mid;
      if (c.id === 'wa') {
        mid = (f.marker && f.skillCd <= 0) ? c.moves.skillAlt : c.moves.skill;
      } else if (c.id === 'dan') {
        mid = f.hasShell ? c.moves.skill : c.moves.skillAlt;
      } else {
        const fwd = (held.right && f.facing > 0) || (held.left && f.facing < 0);
        mid = (c.moves.skillF && fwd) ? c.moves.skillF : c.moves.skill;
      }
      const mv = MOVES[mid];
      if (!mv) return false;
      f.buffer.skill = 0; f.skillQueued = false;
      if (c.id === 'dan') {
        if (f.hasShell) f.skillCd = mv.cd || 0; else f.smashCd = mv.cd || 0;
      } else if (c.id === 'fen' && mid === c.moves.skillF) {
        f.fieldCd = mv.cd || 0;
      } else {
        f.skillCd = mv.cd || 0;
      }
      this.beginAttack(f, mv, -1);
      return true;
    }

    startUlt(f) {
      const mv = MOVES[f.ch.moves.ult];
      if (!mv || f.meter < C.ULT_COST) return false;
      f.meter = Math.max(0, f.meter - C.ULT_COST);
      f.buffer.ult = 0; f.ultQueued = false;
      this.beginAttack(f, mv, -1);
      return true;
    }

    startItem(f) {
      const item = D.ITEMS[f.itemId];
      if (!item) return false;
      f.buffer.item = 0; f.itemCd = item.cd;
      this.beginAttack(f, MOVES[item.move], -1);
      return true;
    }

    startSummon(f) {
      const sm = D.SUMMONS && D.SUMMONS[f.summonId];
      if (!sm || !MOVES[sm.move]) return false;
      f.buffer.summon = 0; f.summonCd = sm.cd || 600;
      this.beginAttack(f, MOVES[sm.move], -1);
      return true;
    }

    beginAttack(f, move, idx) {
      if (f.godBuff) move = zeroStartMove(move);
      f.state = 'attack'; f.move = move; f.moveFrame = 0; f.atkT = null; f.normalIndex = idx;
      f.hitLog = {}; f.attackSerial++;
      f.chainQueued = false; f.skillQueued = false; f.ultQueued = false; f.burstUsed = false;
      f.lowProfile = false; f.warn = null; f.armorHits = 0;
      if (move.armor) f.armorHits = move.armorHits || 1;
      if (move.superflash) {
        this.superfreeze = Math.max(this.superfreeze || 0, move.superflash);
        this.superflash = { side: f.side, charId: f.ch.id, move: move, t: 0, dur: move.superflash };
        this.emitSfx('ultStart', { charId: f.ch.id });
      }
    }

    endAttack(f) {
      f.state = 'idle'; f.move = null; f.normalIndex = -1; f.lowProfile = false;
      f.armorHits = 0; f.vx = 0; f.atkT = null;
      f.chainQueued = false; f.skillQueued = false; f.ultQueued = false;
    }

    updateAttack(f, opp, active) {
      const m = f.move;
      if (!m) { f.state = 'idle'; return; }
      const t = f.moveFrame;
      if (t >= m.total) { this.endAttack(f); return; }
      f.atkT = t;

      if (m.moveX) {
        for (let i = 0; i < m.moveX.length; i++) {
          const seg = m.moveX[i];
          if (t >= seg.from && t <= seg.to) f.x += f.facing * seg.vx;
        }
      }
      if (m.events) {
        for (let i = 0; i < m.events.length; i++) {
          const ev = m.events[i];
          if (ev.at === t) this.handleEvent(f, opp, m, ev);
        }
      }
      if (m.invuln && t >= m.invuln[0] && t <= m.invuln[1]) f.invuln = Math.max(f.invuln, 2);
      f.lowProfile = !!(m.lowProfile && t >= m.lowProfile[0] && t <= m.lowProfile[1]);

      const canChain = m.cancel.indexOf('chain') >= 0 && f.normalIndex >= 0 && f.normalIndex < 4;
      const canSkill = m.cancel.indexOf('skill') >= 0;
      const canUlt = m.cancel.indexOf('ult') >= 0;

      if (t >= m.cancelFrom) {
        if (canChain && (f.chainQueued || f.buffer.light > 0)) { f.chainQueued = false; this.startNormal(f, f.normalIndex + 1); return; }
        if (canSkill && (f.skillQueued || f.buffer.skill > 0) && this.canSkillNow(f)) {
          f.skillQueued = false;
          if (this.startSkill(f, opp)) return;
        }
        if (canUlt && (f.ultQueued || f.buffer.ult > 0) && f.meter >= C.ULT_COST) {
          f.ultQueued = false;
          if (this.startUlt(f)) return;
        }
      }
      if (canChain && f.buffer.light > 0) f.chainQueued = true;
      if (canSkill && f.buffer.skill > 0) f.skillQueued = true;
      if (canUlt && f.buffer.ult > 0) f.ultQueued = true;

      f.moveFrame = t + 1;
    }

    // ------------------------------ 帧事件 ------------------------------
    handleEvent(f, opp, m, ev) {
      switch (ev.type) {
        case 'sfx': this.emitSfx(ev.key); break;
        case 'text': {
          const big = ev.size === 'big';
          this.spawnVfx({
            type: 'text', x: f.x + f.facing * 26, y: f.y - (big ? 170 : 142), text: ev.str,
            color: big ? '#ffffff' : f.ch.color2, size: big ? 34 : 23, life: 46, vy: -1.3, vx: 0.15 * f.facing,
            outline: big ? f.ch.color2 : '#ffffff', bold: true,
          });
          break;
        }
        case 'marker': {
          f.marker = { x: f.x, facing: f.facing, t: 0 };
          this.spawnVfx({ type: 'ring', x: f.x, y: C.GROUND_Y - 24, color: '#9be86a', life: 18, max: 80, flat: true });
          this.spawnVfx({ type: 'text', x: f.x, y: C.GROUND_Y - 142, text: '立牌摆好了！', color: '#2f9e44', life: 34, size: 22, outline: '#fff' });
          this.emitSfx('pop');
          break;
        }
        case 'swapToMarker': {
          if (f.marker) {
            const oldX = f.x;
            f.x = clamp(f.marker.x, C.WALL_L, C.WALL_R);
            f.marker = null;
            if (opp) f.facing = (opp.x >= f.x) ? 1 : -1;
            f.skillCd = Math.max(f.skillCd, 240);
            f.invuln = Math.max(f.invuln, 10);
            this.spawnVfx({ type: 'puff', x: oldX, y: C.GROUND_Y - 46, life: 22, size: 20, color: '#dff7cf' });
            this.spawnVfx({ type: 'ring', x: oldX, y: C.GROUND_Y - 46, color: '#9be86a', life: 14, max: 90 });
            this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y - 46, life: 22, size: 20, color: '#dff7cf' });
            this.spawnVfx({ type: 'ring', x: f.x, y: C.GROUND_Y - 46, color: '#9be86a', life: 16, max: 140 });
            this.emitSfx('teleport');
          }
          break;
        }
        case 'stacks': this.addStacks(f, ev.n); break;
        case 'dropShell': {
          f.hasShell = false; f.shellTimer = 360;
          this.spawnVfx({ type: 'puff', x: f.x, y: f.y - 46, life: 24, size: 20, color: '#f3e3bd' });
          this.spawnVfx({ type: 'text', x: f.x, y: f.y - 150, text: '掉壳了！变硬变慢', color: '#b08a4a', life: 44, size: 23, outline: '#fff' });
          this.emitSfx('crack');
          break;
        }
        case 'proj': {
          const p = ev.proj;
          this.entities.push({
            type: 'proj', side: f.side, kind: p.kind, x: f.x + f.facing * p.x, y: C.GROUND_Y - p.y,
            vx: f.facing * p.vx, w: p.w, h: p.h, damage: p.damage, hitstun: p.hitstun, blockstun: p.blockstun,
            kb: p.kb, kbY: p.kbY || 0, hitstop: p.hitstop, life: p.life, maxLife: p.life, color: p.color, t: 0,
          });
          if (p.kind === 'wave') this.spawnVfx({ type: 'puff', x: f.x + f.facing * p.x, y: C.GROUND_Y - p.y, life: 14, size: 12, color: '#cfeffc' });
          else this.spawnVfx({ type: 'crescent', x: f.x + f.facing * p.x, y: C.GROUND_Y - p.y, dir: f.facing, color: p.color, life: 10, max: 10, size: p.w * 0.55, seed: this.frame });
          break;
        }
        case 'field': {
          const fd = ev.field;
          const fx = clamp(f.x + f.facing * fd.off, C.WALL_L + 60, C.WALL_R - 60);
          this.entities.push({
            type: 'field', kind: fd.kind, side: f.side, x: fx, w: fd.w, dur: fd.dur, maxDur: fd.dur,
            life: fd.dur, slow: fd.slow, t: 0, color: fd.kind === 'thick' ? '#e3c48f' : '#cfeeff',
          });
          this.spawnVfx({ type: 'fieldpop', x: fx, y: C.GROUND_Y, color: fd.kind === 'thick' ? '#e3c48f' : '#cfeeff', life: 20 });
          break;
        }
        case 'rule': {
          const rt = (ev.side === 'enemy') ? opp : f;
          if (rt) {
            rt.rules.noSub = Math.max(rt.rules.noSub, ev.rule.noSub || 0);
            rt.rules.slow = Math.max(rt.rules.slow, ev.rule.slow || 0);
          }
          this.spawnVfx({ type: 'rule', text: ev.label, life: 78, color: '#4b8fb5' });
          this.emitSfx('rewrite');
          break;
        }
        case 'fx': {
          if (ev.fx === 'milkwave') {
            this.spawnVfx({ type: 'milkwave', x: f.x + f.facing * 70, y: C.GROUND_Y, dir: f.facing, life: 26, color: '#bfe9ff' });
            this.shake = Math.max(this.shake, 6);
          } else if (ev.fx === 'charge' || ev.fx === 'sunflash' || ev.fx === 'fireaura' || ev.fx === 'fireform' || ev.fx === 'palmaurora' || ev.fx === 'palmburst' || ev.fx === 'vortexstart') {
            const colMap = { charge: '#ffe27a', sunflash: '#ffd24a', fireaura: '#ff9d3a', fireform: '#ffb347', palmaurora: '#ff9fc4', palmburst: '#ffb7d2', vortexstart: '#ffd166' };
            const col = colMap[ev.fx];
            const fxX = f.x + f.facing * (ev.fx === 'sunflash' || ev.fx === 'palmburst' ? 52 : 0);
            this.spawnVfx({ type: 'aura', x: fxX, y: f.y - 52, color: col, life: ev.fx === 'fireaura' ? 30 : 24, max: 30, seed: this.frame, dir: f.facing });
            for (let i = 0; i < 7; i++) this.spawnVfx({ type: 'spark', x: fxX + rand(-26, 26), y: f.y - rand(16, 104), color: col, size: rand(14, 28), life: 12, seed: this.frame + i * 3 });
            if (ev.fx === 'fireform' || ev.fx === 'palmburst' || ev.fx === 'sunflash') {
              this.spawnVfx({ type: 'burst', x: fxX + f.facing * 14, y: f.y - 54, color: col, life: 22, max: 140, seed: this.frame });
              this.shake = Math.max(this.shake, 7);
            } else {
              this.shake = Math.max(this.shake, 4);
            }
          }
          break;
        }
        case 'warn': {
          f.warn = { label: ev.label, start: this.frame, until: this.frame + ev.dur, dur: ev.dur };
          break;
        }
        case 'doors': {
          if (opp) {
            const offs = [-118, 0, 118];
            for (let i = 0; i < offs.length; i++) {
              this.spawnVfx({
                type: 'door', x: clamp(opp.x + offs[i], C.WALL_L + 30, C.WALL_R - 30), y: C.GROUND_Y,
                life: ev.dur + 14, max: ev.dur + 14, seed: i, openAt: Math.max(0, ev.dur - 5), side: f.side,
              });
            }
          }
          break;
        }
        case 'item': {
          if (ev.item === 'candy' || ev.item === 'bomb') {
            const big = ev.item === 'bomb';
            this.entities.push({
              type: 'candy', kind: ev.item, side: f.side, x: f.x + f.facing * 24, y: C.GROUND_Y - 78,
              vx: f.facing * (big ? 5.8 : 8.2), vy: big ? -7.4 : -9.0, w: big ? 36 : 28, h: big ? 36 : 28, t: 0, spin: 0,
              damage: big ? 18 : 12, rx: big ? 150 : 122, ry: big ? 122 : 100,
              hitstun: big ? 30 : 24, blockstun: big ? 16 : 14, kb: big ? 8.5 : 6.5, kbY: big ? -11 : -9, hitstop: big ? 6 : 4,
              label: big ? '炼乳炸弹' : '跳跳糖', color: big ? '#f2a93b' : '#ff8fb3',
            });
          } else if (ev.item === 'thick') {
            const fx = clamp(f.x + f.facing * 110, C.WALL_L + 60, C.WALL_R - 60);
            this.entities.push({
              type: 'field', kind: 'thick', side: f.side, x: fx, w: 300, dur: 300, maxDur: 300,
              life: 300, slow: 0.45, jumpSlow: 0.75, t: 0, color: '#e3c48f',
            });
            this.spawnVfx({ type: 'fieldpop', x: fx, y: C.GROUND_Y, color: '#e3c48f', life: 20 });
          } else if (ev.item === 'yeast') {
            f.buffs.yeast = 480;
            this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 50, color: '#ffd166', life: 22, max: 120 });
            this.spawnVfx({ type: 'text', x: f.x, y: f.y - 156, text: '发酵粉！变大变快！', color: '#d99316', life: 42, size: 24, outline: '#fff' });
          } else if (ev.item === 'lid') {
            f.shield = 25; f.shieldT = 480;
            this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 52, color: '#7fd6c2', life: 22, max: 130 });
            this.spawnVfx({ type: 'burst', x: f.x, y: f.y - 56, color: '#b8f2e6', life: 18, max: 96 });
            this.spawnVfx({ type: 'text', x: f.x, y: f.y - 156, text: '奶盖护盾！吸收 25', color: '#2f9e8f', life: 42, size: 24, outline: '#fff' });
          } else if (ev.item === 'spicy') {
            f.buffs.spicy = 360;
            this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 50, color: '#ff6b4a', life: 22, max: 130 });
            for (let i = 0; i < 6; i++) this.spawnVfx({ type: 'spark', x: f.x + rand(-24, 24), y: f.y - rand(24, 104), color: '#ff6b4a', size: rand(12, 22), life: 14, seed: this.frame + i * 3 });
            this.spawnVfx({ type: 'text', x: f.x, y: f.y - 156, text: '辣椒奶！火辣上头！', color: '#e0432a', life: 42, size: 24, outline: '#fff' });
          } else if (ev.item === 'espresso') {
            const before = f.meter;
            f.meter = clamp(f.meter + 1.5, 0, C.METER_MAX);
            this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 50, color: '#c9975a', life: 22, max: 120 });
            this.spawnVfx({ type: 'text', x: f.x, y: f.y - 156, text: '浓缩奶精！奶量 +' + (Math.round((f.meter - before) * 10) / 10) + ' 格', color: '#8a5a2a', life: 42, size: 24, outline: '#fff' });
          }
          break;
        }
        case 'summon':
        case 'cat': {
          const kind = ev.kind || 'cat';
          const sm = (D.SUMMONS && D.SUMMONS[kind]) || { name: '奶猫' };
          const sx = f.x + f.facing * 34;
          if (kind === 'pup') {
            this.entities.push({ type: 'pet', kind: 'pup', side: f.side, x: sx, y: C.GROUND_Y, vx: f.facing * 10.5, w: 46, h: 44, life: 70, hitCd: 0, t: 0, face: f.facing });
          } else if (kind === 'bird') {
            this.entities.push({ type: 'pet', kind: 'bird', side: f.side, x: sx, y: C.GROUND_Y - 86, vx: f.facing * 4.2, w: 40, h: 34, life: 96, hitCd: 0, t: 0, face: f.facing });
          } else if (kind === 'bear') {
            this.entities.push({ type: 'pet', kind: 'bear', side: f.side, x: sx, y: C.GROUND_Y, vx: f.facing * 2.9, w: 62, h: 74, life: 150, hitCd: 0, t: 0, face: f.facing });
          } else {
            this.entities.push({ type: 'pet', kind: 'cat', side: f.side, x: sx, y: C.GROUND_Y, vx: f.facing * 6.8, w: 46, h: 50, life: 112, hitCd: 0, t: 0, face: f.facing });
          }
          this.spawnVfx({ type: 'text', x: f.x + f.facing * 44, y: C.GROUND_Y - 112, text: sm.name + '，上！', color: f.ch.color2, life: 30, size: 22, outline: '#fff' });
          break;
        }
        default: break;
      }
    }

    addStacks(f, n) {
      if (f.ch.id !== 'shu') return;
      const before = f.stacks;
      f.stacks = clamp(f.stacks + n, 0, 5);
      f.stackDecay = 150;
      this.spawnVfx({
        type: 'text', x: f.x + rand(-10, 10), y: f.y - 134, text: '奶鼠奶鼠～ ' + f.stacks,
        color: '#6f8099', life: 32, size: 18, vy: -1.3, outline: '#fff',
      });
      if (before < 5 && f.stacks >= 5) {
        f.glow = 40;
        this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 50, color: '#ff7fa8', life: 24, max: 120 });
        this.spawnVfx({ type: 'text', x: f.x, y: f.y - 172, text: '奶鼠奶鼠奶鼠奶鼠奶鼠！', color: '#ff4d8d', life: 54, size: 26, outline: '#fff' });
        this.emitSfx('chant');
      }
    }

    // ------------------------------ 物理 ------------------------------
    updateFighterPhysics(f) {
      if (!f.onGround) {
        f.vy += C.GRAVITY;
        f.y += f.vy;
        f.x += f.vx;
        if (f.y >= C.GROUND_Y) {
          f.y = C.GROUND_Y; f.vy = 0; f.onGround = true; f.jumpsLeft = f.ch.stats.jumps || 1;
          if (f.state === 'airhit') {
            this.landDown(f);
          } else if ((this.phase === 'ko' || this.phase === 'end') && this.ko && f.side === this.ko.winnerSide) {
            // 胜利方在空中（跳跃攻击 / 跳跃中 KO 对手）落地后也要进入「大笑」胜利动作
            f.state = 'win'; f.vx = 0;
            this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y, life: 12, size: 10, color: '#ffffff' });
            this.emitSfx('land');
          } else if (f.state === 'jump' || f.state === 'fall') {
            f.state = 'idle'; f.vx = 0; f.landT = 7;
            this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y, life: 12, size: 10, color: '#ffffff' });
            this.emitSfx('land');
          } else if (f.state === 'ko') {
            f.vx *= 0.2;
            this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y, life: 18, size: 16, color: '#ffffff' });
            this.shake = Math.max(this.shake, 5);
          } else if (f.state === 'attack') {
            f.state = 'idle'; f.move = null; f.normalIndex = -1; f.vx = 0;
          }
        }
      } else if (f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'down' || f.state === 'ko') {
        f.x += f.vx;
        f.vx *= 0.86;
        if (Math.abs(f.vx) < 0.08) f.vx = 0;
      }
      f.x = clamp(f.x, C.WALL_L, C.WALL_R);
      if (f.y > C.GROUND_Y) f.y = C.GROUND_Y;
    }

    landDown(f) {
      f.state = 'down'; f.stateTimer = 30; f.stateMax = 30; f.vx *= 0.3; f.landT = 7;
      this.spawnVfx({ type: 'puff', x: f.x, y: C.GROUND_Y, life: 18, size: 18, color: '#ffffff' });
      this.shake = Math.max(this.shake, 2.5);
      this.emitSfx('down');
    }

    // ------------------------------ 攻击判定 ------------------------------
    resolveAttacks(att, tgt) {
      if (!att || !tgt || att.state !== 'attack' || !att.move || att.atkT == null) return;
      if (tgt.hp <= 0 || tgt.state === 'ko') return;
      const t = att.atkT, m = att.move;
      for (let wi = 0; wi < m.hits.length; wi++) {
        const w = m.hits[wi];
        if (t < w.start || t >= w.end) continue;
        const last = att.hitLog[wi];
        if (last !== undefined) {
          if (!(w.rehit > 0) || t - last < w.rehit) continue;
        }
        if (w.grab && !tgt.onGround) continue;
        const hb = { x: att.x + att.facing * w.hitbox.x, y: att.y - w.hitbox.y, w: w.hitbox.w, h: w.hitbox.h };
        if (!aabb(hb, hurtbox(tgt))) continue;
        const hit = this.applyHit(att, tgt, w, {
          dir: att.facing, sourceX: att.x, hitX: hb.x, hitY: hb.y,
          move: m, isUlt: !!m.isUlt, isSkill: !m.isNormal, label: m.label,
        });
        if (hit) att.hitLog[wi] = t;
      }
    }

    // 奶盖护盾：先扣护盾值，返回剩余要扣血的伤害
    absorb(f, dmg) {
      if (!f || f.shield <= 0 || dmg <= 0) return dmg;
      const take = Math.min(f.shield, dmg);
      f.shield -= take;
      this.spawnVfx({ type: 'ring', x: f.x, y: f.y - 54, color: '#7fd6c2', life: 14, max: 84 });
      this.spawnVfx({ type: 'text', x: f.x, y: f.y - 150, text: '奶盖 -' + (Math.round(take * 10) / 10), color: '#2f9e8f', life: 26, size: 20, outline: '#fff', vy: -1 });
      if (f.shield <= 0) {
        f.shield = 0; f.shieldT = 0;
        this.spawnVfx({ type: 'puff', x: f.x, y: f.y - 56, life: 18, size: 18, color: '#c9f2ea' });
      }
      return dmg - take;
    }

    applyHit(att, target, w, ctx) {
      if (!target || target.hp <= 0 || target.state === 'ko') return false;
      if (target.invuln > 0) return false;
      if (target.state === 'getup') return false;
      if (target.state === 'down' && !w.otg) return false;
      ctx = ctx || {};
      const dir = ctx.dir != null ? ctx.dir : (att ? att.facing : 1);
      const sourceX = ctx.sourceX != null ? ctx.sourceX : (att ? att.x - dir * 20 : target.x - dir * 60);
      const facingTheHit = (sourceX - target.x) * target.facing > 0;
      const blocking = (target.state === 'block' || target.state === 'blockstun') && facingTheHit && target.onGround;
      const hy = ctx.hitY != null ? ctx.hitY : target.y - 60;
      const hx = ctx.hitX != null ? ctx.hitX : target.x - dir * 12;
      const godMul = (att && att.godBuff) ? 2 : 1; // 直面奶神：AI 造成的所有伤害 ×2

      // 奶蛋·硬壳霸体（护住一次，吃一半伤害）
      if (att && att.state === 'attack' && att.move && att.move.armor && att.armorHits > 0 && !w.grab && !ctx.ignoreArmor) {
        const at = att.atkT != null ? att.atkT : att.moveFrame;
        if (at >= att.move.armor[0] && at <= att.move.armor[1]) {
          att.armorHits--;
          const d = w.damage * 0.5 * godMul;
          att.hp = Math.max(0, att.hp - d);
          if (att.hp <= 0) { this.onKO(att.side, 1 - att.side, target); return true; }
          this.spawnVfx({ type: 'text', x: att.x, y: att.y - 152, text: '硬壳防住！', color: '#b08a4a', life: 34, size: 22, outline: '#fff' });
          this.spawnVfx({ type: 'ring', x: att.x, y: att.y - 58, color: '#ffe08a', life: 14, max: 80 });
          this.hitstop = Math.max(this.hitstop, 2);
          this.emitSfx('block');
          return true;
        }
      }

      // 防御 / 奶蛙完美防御
      if (blocking && !w.unblockable && !w.grab) {
        if (target.ch.id === 'wa' && target.state === 'block' && (this.frame - target.blockStart) <= C.PERFECT_BLOCK_FRAMES) {
          return this.waCounter(target, att, dir, hx, hy);
        }
        const chip = w.chip != null ? w.chip : 0.12;
        const dmg = this.absorb(target, w.damage * chip * godMul);
        target.hp = Math.max(0, target.hp - dmg);
        target.state = 'blockstun'; target.stateTimer = w.blockstun || 10; target.stateMax = target.stateTimer;
        target.vx = dir * (w.kb || 3) * 0.9;
        this.addMeter(target, 0.03 + dmg * 0.02);
        if (att) this.addMeter(att, 0.035);
        this.hitstop = Math.max(this.hitstop, Math.min(4, w.hitstop != null ? w.hitstop : 2));
        this.spawnVfx({ type: 'block', x: hx, y: hy, life: 14 });
        this.spawnVfx({ type: 'text', x: hx, y: hy - 36, text: '防御', color: '#6f9bbd', life: 22, size: 18, outline: '#fff' });
        this.emitSfx('block');
        if (target.hp <= 0) this.onKO(target.side, 1 - target.side, att);
        return true;
      }

      // 追地（扫地）
      if (target.state === 'down' && w.otg) {
        const dmg = this.absorb(target, w.damage * 0.8 * godMul);
        target.hp = Math.max(0, target.hp - dmg);
        target.stateTimer = Math.max(target.stateTimer, 24);
        target.vx = dir * 3;
        this.hitstop = Math.max(this.hitstop, 3);
        this.shake = Math.max(this.shake, 3);
        this.spawnVfx({ type: 'spark', x: hx, y: hy, color: '#ffe9b0', size: 26, life: 12, seed: this.frame });
        this.spawnVfx({ type: 'dmg', x: hx, y: hy - 26, text: String(Math.round(dmg * 10) / 10), color: '#fff', life: 32, size: 24, outline: '#3a2a20', vy: -2 });
        this.spawnVfx({ type: 'text', x: target.x, y: target.y - 112, text: '扫地！', color: '#c98a3a', life: 28, size: 20, outline: '#fff' });
        if (att) { this.addMeter(att, 0.03 + dmg * 0.03); att.totalDamageDealt += dmg; }
        this.addMeter(target, 0.02);
        this.emitSfx('hitLight'); this.emitSfx('giggle', { pitch: this.pitch(target), heavy: false });
        if (target.hp <= 0) this.onKO(target.side, 1 - target.side, att);
        return true;
      }

      // 正常命中
      const wasStunned = target.state === 'hitstun' || target.state === 'airhit';
      if (!wasStunned) { target.comboHits = 0; target.airJuggle = 0; }
      const nextCombo = target.comboHits + 1;
      const airborne = !target.onGround;
      const airNow = target.state === 'airhit' && airborne;
      const nextJuggle = airborne ? (airNow ? target.airJuggle + 1 : 1) : 0;
      const protect = (nextCombo > C.PROTECT_HITS) || (nextJuggle > C.PROTECT_JUGGLE);
      const scale = Math.max(C.COMBO_SCALE_MIN, 1 - C.COMBO_SCALE_STEP * target.comboHits);
      const dmg = w.damage * scale * this.damageMult(att) * godMul;
      let bonus = 0;
      const spicy = !!(att && att.buffs && att.buffs.spicy > 0);
      if (spicy) bonus += 3;
      if (att && att.ch.id === 'shu' && att.stacks >= 5 && (ctx.isSkill || ctx.isUlt) && !att.burstUsed) {
        bonus += 12; att.burstUsed = true; att.stacks = 0; att.stackDecay = 0;
      }
      const totalDmg = dmg + bonus * godMul;
      const dealt = this.absorb(target, totalDmg);
      target.hp = Math.max(0, target.hp - dealt);

      // 打断目标当前动作
      target.move = null; target.normalIndex = -1; target.lowProfile = false;
      target.chainQueued = false; target.skillQueued = false; target.ultQueued = false;
      target.armorHits = 0; target.atkT = null;
      target.subBlocked = (w.canSub === false) ? 30 : 0;

      const cb = this.combo[target.side];
      if (protect) {
        target.state = 'airhit'; target.onGround = false;
        target.vx = dir * 10.5; target.vy = -6.5;
        target.invuln = Math.max(target.invuln, 70);
        target.protectFlash = 80;
        target.comboHits = 0; target.airJuggle = 0;
        cb.hits = 0; cb.dmg = 0; cb.timer = 0; cb.maxHits = 0;
        this.spawnVfx({ type: 'ring', x: target.x, y: target.y - 50, color: '#ffe066', life: 24, max: 130 });
        this.spawnVfx({ type: 'burst', x: target.x, y: target.y - 56, color: '#ffe066', life: 24, max: 90 });
        this.spawnVfx({ type: 'text', x: target.x, y: target.y - 160, text: '笑到缺氧·保护！', color: '#e8590c', life: 54, size: 28, outline: '#fff' });
        this.spawnVfx({ type: 'text', x: target.x, y: target.y - 128, text: '哈…哈…', color: '#c96f2a', life: 40, size: 18, outline: '#fff', vy: -1.2 });
        this.emitSfx('protect'); this.emitSfx('laughBig');
      } else {
        target.comboHits = nextCombo; target.airJuggle = nextJuggle;
        if (w.kbY < 0) {
          target.state = 'airhit'; target.onGround = false;
          target.vx = dir * Math.max(2.5, w.kb || 3);
          target.vy = w.kbY;
          target.airJuggle = 0;
        } else if (airNow || airborne) {
          target.state = 'airhit';
          target.vx = dir * Math.max(1.5, (w.kb || 3) * 0.8);
          if (!airNow) { target.airJuggle = 1; target.vy = Math.min(target.vy, -2.6); }
          else target.vy = Math.min(target.vy, -4.2);
        } else {
          target.state = 'hitstun'; target.stateTimer = w.hitstun || 16; target.stateMax = target.stateTimer;
          target.onGround = true; target.vy = 0;
          target.vx = dir * (w.kb || 3);
        }
        cb.hits = nextCombo; cb.dmg += dealt; cb.timer = 60; cb.maxHits = Math.max(cb.maxHits || 0, nextCombo);
      }

      // 奶量
      if (att) {
        if (!ctx.isUlt) this.addMeter(att, 0.045 + dmg * 0.04);
        att.totalDamageDealt += dealt; att.totalHits = (att.totalHits || 0) + 1;
        this.addMeter(target, 0.025 + dmg * 0.022);
      } else {
        this.addMeter(target, 0.03);
      }

      // 调试：帧数优势
      if (ctx.move && att) {
        const rem = ctx.move.total - (w.end - 1);
        this.debugHit = {
          attSide: att.side, label: ctx.label, moveId: ctx.move.id,
          advHit: Math.max(0, w.hitstun - rem), advBlock: Math.max(0, (w.blockstun || 0) - rem),
          startup: w.start, active: w.end - w.start, recovery: Math.max(0, ctx.move.total - w.end), dmg: totalDmg,
        };
      }

      // 受击反馈
      const hs = w.hitstop != null ? w.hitstop : 2;
      this.hitstop = Math.max(this.hitstop, protect ? 6 : hs);
      this.shake = Math.max(this.shake, Math.min(14, (w.shake || 0) + (ctx.isUlt ? 4 : 0) + Math.min(5, totalDmg * 0.25)));
      this.spawnHitFx(w.fx || 'spark', hx, hy, dir, totalDmg, w, ctx);
      if (spicy) {
        this.spawnVfx({ type: 'spark', x: hx + rand(-10, 10), y: hy + rand(-10, 10), color: '#ff6b4a', size: 26, life: 12, seed: this.frame + 7 });
        this.spawnVfx({ type: 'drop', x: hx, y: hy, vx: rand(-2, 2), vy: rand(-4, -1), grav: 0.3, color: '#ff8a3c', life: 20, size: 6 });
      }
      this.spawnVfx({
        type: 'dmg', x: hx + rand(-6, 6), y: hy - 34, text: String(Math.round(dealt * 10) / 10),
        color: bonus > 0 ? '#ff4d6d' : '#fffdf2', life: 38, size: 26 + Math.min(10, totalDmg * 0.4), vy: -2.4, vx: rand(-0.7, 0.7), outline: '#3a2a20',
      });
      if (!protect && Math.random() < 0.8) {
        const laughs = ['哈', '哈…', '嘿哈', '噗', '哈哈'];
        this.spawnVfx({
          type: 'text', x: target.x + rand(-16, 16), y: target.y - 112 + rand(-8, 8),
          text: laughs[(Math.random() * laughs.length) | 0], color: '#ffb03a', life: 34, size: 20, vy: -1.5, vx: dir * rand(0.8, 2.2), outline: '#fff',
        });
      }
      if (bonus > 0) {
        this.spawnVfx({ type: 'burst', x: hx, y: hy, color: '#ff7b9c', life: 28, max: 120 });
        this.spawnVfx({ type: 'text', x: target.x, y: target.y - 180, text: '第 5 层！奶鼠奶鼠奶鼠奶鼠奶鼠！', color: '#ff4d8d', life: 56, size: 28, outline: '#fff' });
        this.emitSfx('burst');
      } else if (totalDmg >= 10) this.emitSfx('hitHeavy');
      else if (totalDmg >= 5.5) this.emitSfx('hitMid');
      else this.emitSfx('hitLight');
      if (ctx.isUlt) this.emitSfx('ultHit');
      this.emitSfx('giggle', { pitch: this.pitch(target), heavy: totalDmg >= 9 });

      if (w.heal && att) {
        att.hp = Math.min(att.maxHp, att.hp + w.heal);
        this.spawnVfx({ type: 'heal', x: att.x, y: att.y - 80, life: 26 });
        this.spawnVfx({ type: 'text', x: att.x, y: att.y - 158, text: '+' + w.heal + ' 掰赢了！', color: '#4caf50', life: 44, size: 24, outline: '#fff' });
      }
      if (target.hp <= 0) this.onKO(target.side, 1 - target.side, att);
      return true;
    }

    waCounter(target, att, dir, hx, hy) {
      target.state = 'idle'; target.stateTimer = 0; target.blockStart = -999;
      target.invuln = Math.max(target.invuln, 10);
      this.addMeter(target, 0.25);
      this.hitstop = Math.max(this.hitstop, 6); this.shake = Math.max(this.shake, 6);
      this.spawnVfx({ type: 'burst', x: hx, y: hy, color: '#9be86a', life: 24, max: 100 });
      this.spawnVfx({ type: 'ring', x: hx, y: hy, color: '#d8ffb8', life: 18, max: 110 });
      this.spawnVfx({ type: 'text', x: target.x, y: target.y - 158, text: '哦啦！', color: '#2f9e44', life: 46, size: 40, outline: '#fff' });
      this.emitSfx('perfect');
      if (att && att.hp > 0 && att.state !== 'ko') {
        this.emitSfx('giggle', { pitch: this.pitch(att), heavy: true });
        const w = { damage: 9, hitstun: 24, blockstun: 12, kb: 6, kbY: -5, hitstop: 5, canSub: true, chip: 0, fx: 'ring', rehit: 0, otg: false, unblockable: true, grab: false, heal: 0 };
        this.applyHit(target, att, w, { dir: target.facing, sourceX: target.x, hitX: hx, hitY: hy, label: '哦啦（完美防御）', ignoreArmor: true, isSkill: false, isUlt: false });
      }
      return true;
    }

    spawnHitFx(fx, x, y, dir, dmg, w, ctx) {
      let col = '#fff2b0';
      if (fx === 'milk' || fx === 'splash') col = '#bfe9ff';
      else if (fx === 'bite' || fx === 'doorslam' || fx === 'quake') col = '#ffd166';
      else if (fx === 'ring') col = '#9be86a';
      else if (fx === 'slash' || fx === 'punch') col = '#ffffff';
      else if (fx === 'fire') col = '#ffb347';
      else if (fx === 'puff') col = '#fff3d6';
      const size = 24 + Math.min(32, dmg * 2.2);
      this.spawnVfx({ type: 'spark', x: x, y: y, color: fx === 'slash' ? '#ffffff' : '#fff0a0', size: size, life: 14, seed: this.frame + Math.round(x) });
      this.spawnVfx({ type: 'ring', x: x, y: y, color: col, life: 16, max: 80 + dmg * 3, lw: 4 });
      if (dmg >= 9 || fx === 'burst' || fx === 'quake' || fx === 'doorslam' || fx === 'milk' || fx === 'fire') {
        this.spawnVfx({ type: 'burst', x: x, y: y, color: col, life: 22, max: 130, seed: this.frame });
      }
      if (fx === 'slash') this.spawnVfx({ type: 'slash', x: x, y: y, dir: dir, life: 9, color: '#ffffff' });
      if (fx === 'milk') {
        for (let i = 0; i < 9; i++) {
          this.spawnVfx({
            type: 'drop', x: x + rand(-20, 20), y: y + rand(-10, 20), vx: dir * rand(1, 6) + rand(-2, 2), vy: rand(-9, -3),
            grav: 0.5, color: '#cdeeff', life: 34, size: rand(4, 9),
          });
        }
      }
      if (fx === 'fire') {
        for (let i = 0; i < 7; i++) {
          this.spawnVfx({ type: 'drop', x: x + rand(-18, 18), y: y + rand(-10, 14), vx: dir * rand(1, 5) + rand(-2, 2), vy: rand(-8, -2), grav: 0.35, color: i % 2 ? '#ffb347' : '#ffe27a', life: 26, size: rand(4, 8) });
        }
      }
      if (fx === 'quake' || fx === 'doorslam') {
        this.spawnVfx({ type: 'ring', x: x, y: C.GROUND_Y - 8, color: '#e7c58f', life: 20, max: 150, lw: 6, flat: true });
        for (let i = 0; i < 5; i++) {
          this.spawnVfx({ type: 'puff', x: x + rand(-48, 48), y: C.GROUND_Y - 8, vx: rand(-1.5, 1.5), vy: rand(-1.6, -0.4), life: 24, size: rand(10, 20), color: '#f1e3c6' });
        }
      }
      if (fx === 'bite') this.spawnVfx({ type: 'text', x: x, y: y - 40, text: '嗷呜！', color: '#b0602f', life: 30, size: 30, outline: '#fff' });
      if (fx === 'doorslam') this.spawnVfx({ type: 'text', x: x, y: y - 70, text: '哐！！', color: '#8a5a2e', life: 40, size: 46, outline: '#fff' });
    }

    // ------------------------------ 实体（道具/领域/壳） ------------------------------
    updateEntities() {
      const es = this.entities;
      for (let i = 0; i < es.length; i++) {
        const e = es[i];
        if (e.dead) continue;
        if (this.phase !== 'fight') continue;
        e.t = (e.t || 0) + 1;
        const opp = this.fighters[1 - e.side], owner = this.fighters[e.side];
        if (e.type === 'proj') {
          e.x += e.vx; e.life--;
          if (e.life <= 0 || e.x < C.WALL_L - 40 || e.x > C.WALL_R + 40) {
            if (e.kind && e.kind !== 'wave') this.spawnVfx({ type: 'burst', x: clamp(e.x, C.WALL_L, C.WALL_R), y: e.y, color: e.color || '#ffd24a', life: 16, max: 90, seed: this.frame });
            e.dead = true; continue;
          }
          const phb = (!e.kind || e.kind === 'wave')
            ? { x: e.x, y: e.y, w: e.w, h: e.h }
            : { x: e.x - e.w * 0.4, y: e.y - e.h * 0.42, w: e.w * 0.8, h: e.h * 0.84 };
          if (opp && opp.hp > 0 && opp.state !== 'ko' && aabb(phb, hurtbox(opp))) {
            const kind = e.kind || 'wave';
            const fx = kind === 'sun' ? 'burst' : kind === 'fireball' ? 'fire' : kind === 'palm' ? 'burst' : 'splash';
            const label = kind === 'sun' ? '大光球' : kind === 'fireball' ? '烈火奶弹' : kind === 'palm' ? '奶油巨掌' : '温水冲击';
            const chip = kind === 'wave' ? 0.14 : kind === 'palm' ? 0.18 : 0.16;
            const w = { damage: e.damage, hitstun: e.hitstun, blockstun: e.blockstun, kb: e.kb, kbY: e.kbY || 0, hitstop: e.hitstop, chip: chip, canSub: true, fx: fx, rehit: 0, otg: false, unblockable: false, grab: false };
            const dir = e.vx >= 0 ? 1 : -1;
            const hit = this.applyHit(owner, opp, w, { dir: dir, sourceX: e.x - dir * 24, hitX: e.x + dir * Math.min(30, e.w * 0.22), hitY: e.y, isSkill: true, isUlt: kind !== 'wave', label: label });
            if (hit) { e.dead = true; this.explodeProj(e, dir); }
          }
        } else if (e.type === 'candy') {
          e.vy += e.kind === 'bomb' ? 0.5 : 0.55; e.x += e.vx; e.y += e.vy; e.spin = (e.spin || 0) + (e.kind === 'bomb' ? 0.2 : 0.32);
          let boom = false;
          if (e.y >= C.GROUND_Y - 16) { e.y = C.GROUND_Y - 16; boom = true; }
          if (e.x < C.WALL_L - 10 || e.x > C.WALL_R + 10) boom = true;
          if (!boom && opp && opp.hp > 0 && opp.state !== 'ko' && aabb({ x: e.x, y: e.y, w: 36, h: 36 }, hurtbox(opp))) boom = true;
          if (boom) { e.dead = true; this.explodeCandy(e); }
        } else if (e.type === 'pet') {
          const kind = e.kind || 'cat';
          e.life--; if (e.hitCd > 0) e.hitCd--;
          if (e.life <= 0 || e.x < C.WALL_L - 40 || e.x > C.WALL_R + 40 || e.y > C.GROUND_Y + 30) { e.dead = true; continue; }
          if (!opp || opp.hp <= 0 || opp.state === 'ko' || !owner || owner.hp <= 0) continue;
          const dir = opp.x >= e.x ? 1 : -1;
          if (e.slamT > 0) {
            e.slamT--;
            if (e.slamT <= 0) e.dead = true;
            continue;
          }
          if (kind === 'cat') {
            e.face = dir;
            e.vx = clamp(e.vx + dir * 0.55, -8.4, 8.4);
            if (Math.abs(opp.x - e.x) < 40) e.vx *= 0.7;
            e.x += e.vx; e.y = C.GROUND_Y;
            if (e.hitCd <= 0 && opp.state !== 'down' && opp.state !== 'getup' && opp.state !== 'intro' && aabb({ x: e.x, y: e.y - 26, w: 46, h: 50 }, hurtbox(opp))) {
              const w = { damage: 6, hitstun: 18, blockstun: 10, kb: 2.4, kbY: 0, hitstop: 2, chip: 0.1, canSub: true, fx: 'paw', rehit: 0, otg: false, unblockable: false, grab: false };
              if (this.applyHit(owner, opp, w, { dir: dir, sourceX: e.x - dir * 16, hitX: e.x, hitY: C.GROUND_Y - 32, isSkill: false, label: '奶猫' })) e.hitCd = 14;
            }
          } else if (kind === 'pup') {
            e.x += e.vx; e.y = C.GROUND_Y;
            if (e.hitCd <= 0 && aabb({ x: e.x, y: C.GROUND_Y - 24, w: 48, h: 46 }, hurtbox(opp))) {
              const w = { damage: 14, hitstun: 26, blockstun: 14, kb: 6.5, kbY: -8, hitstop: 5, chip: 0.12, canSub: true, fx: 'bite', rehit: 0, otg: false, unblockable: false, grab: false };
              if (this.applyHit(owner, opp, w, { dir: e.face || 1, sourceX: e.x - (e.face || 1) * 20, hitX: e.x, hitY: C.GROUND_Y - 36, isSkill: false, label: '小奶狗' })) { e.hitCd = 30; e.life = Math.min(e.life, 5); }
            }
          } else if (kind === 'bird') {
            e.face = dir;
            e.x += dir * 4.4;
            e.y = C.GROUND_Y - 86 + Math.sin(e.t * 0.28) * 12;
            if (e.hitCd <= 0 && opp.state !== 'down' && opp.state !== 'getup' && opp.state !== 'intro' && aabb({ x: e.x, y: e.y, w: 42, h: 38 }, hurtbox(opp))) {
              const w = { damage: 6, hitstun: 16, blockstun: 9, kb: 1.6, kbY: 0, hitstop: 2, chip: 0.1, canSub: true, fx: 'slash', rehit: 0, otg: false, unblockable: false, grab: false };
              if (this.applyHit(owner, opp, w, { dir: dir, sourceX: e.x - dir * 14, hitX: e.x, hitY: e.y, isSkill: false, label: '奶燕' })) e.hitCd = 20;
            }
          } else if (kind === 'bear') {
            e.face = dir;
            e.vx = dir * 2.9;
            e.x += e.vx; e.y = C.GROUND_Y;
            if (e.hitCd <= 0 && Math.abs(opp.x - e.x) < 68 && Math.abs(opp.y - e.y) < 100 && opp.state !== 'intro') {
              const w = { damage: 18, hitstun: 30, blockstun: 16, kb: 7.5, kbY: -10, hitstop: 6, chip: 0.15, canSub: true, fx: 'quake', rehit: 0, otg: false, unblockable: false, grab: false, shake: 7 };
              this.applyHit(owner, opp, w, { dir: dir, sourceX: e.x - dir * 20, hitX: e.x + dir * 26, hitY: C.GROUND_Y - 40, isSkill: false, label: '奶熊' });
              e.slamT = 14; e.slamHit = true; e.hitCd = 999; e.vx = 0;
              this.spawnVfx({ type: 'ring', x: e.x + dir * 26, y: C.GROUND_Y - 8, color: '#c99a66', life: 20, max: 140, lw: 6, flat: true });
              this.spawnVfx({ type: 'burst', x: e.x + dir * 26, y: C.GROUND_Y - 40, color: '#e7c58f', life: 22, max: 110 });
              this.shake = Math.max(this.shake, 7);
            }
          }
        } else if (e.type === 'field') {
          e.life--;
          if (e.life <= 0) e.dead = true;
        } else if (e.type === 'shell') {
          e.timer--;
          if (e.timer <= 0) this.explodeShell(e);
        }
      }
      if (this.phase === 'fight') {
        let j = 0;
        for (let i = 0; i < es.length; i++) { if (!es[i].dead) es[j++] = es[i]; }
        es.length = j;
      } else {
        es.length = 0;
      }
    }

    explodeProj(e, dir) {
      const k = e.kind || 'wave';
      if (k === 'wave') {
        this.spawnVfx({ type: 'ring', x: e.x, y: e.y, color: '#9adcf5', life: 14, max: 70 });
        for (let i = 0; i < 4; i++) this.spawnVfx({ type: 'drop', x: e.x, y: e.y, vx: rand(-1, 1) + dir * 2, vy: rand(-5, -2), grav: 0.45, color: '#cdeeff', life: 24, size: rand(3, 6) });
        return;
      }
      if (k === 'sun') {
        this.spawnVfx({ type: 'burst', x: e.x, y: e.y, color: '#ffd24a', life: 28, max: 200, seed: this.frame });
        this.spawnVfx({ type: 'ring', x: e.x, y: e.y, color: '#ffe27a', life: 22, max: 180, lw: 7 });
        this.spawnVfx({ type: 'aura', x: e.x, y: e.y, color: '#ffe27a', life: 22, max: 26, seed: this.frame });
        for (let i = 0; i < 9; i++) this.spawnVfx({ type: 'spark', x: e.x, y: e.y, color: '#fff2b0', size: rand(26, 44), life: 13, seed: this.frame + i * 2 });
        for (let i = 0; i < 6; i++) this.spawnVfx({ type: 'drop', x: e.x, y: e.y, vx: rand(-5, 5), vy: rand(-6, -1), grav: 0.3, color: '#ffd24a', life: 24, size: rand(4, 8) });
        this.shake = Math.max(this.shake, 10);
        this.emitSfx('boom');
      } else if (k === 'fireball') {
        this.spawnVfx({ type: 'burst', x: e.x, y: e.y, color: '#ff9d3a', life: 26, max: 180, seed: this.frame });
        this.spawnVfx({ type: 'ring', x: e.x, y: e.y, color: '#ffcf6e', life: 20, max: 150, lw: 6 });
        for (let i = 0; i < 10; i++) this.spawnVfx({ type: 'drop', x: e.x + rand(-14, 14), y: e.y + rand(-12, 12), vx: dir * rand(1, 6) + rand(-3, 3), vy: rand(-7, -1), grav: 0.25, color: i % 2 ? '#ff9d3a' : '#ffd166', life: 28, size: rand(4, 9) });
        this.shake = Math.max(this.shake, 9);
        this.emitSfx('boom');
      } else if (k === 'palm') {
        this.spawnVfx({ type: 'burst', x: e.x, y: e.y, color: '#ff9fc4', life: 28, max: 220, seed: this.frame });
        this.spawnVfx({ type: 'ring', x: e.x, y: e.y, color: '#ffd0e0', life: 22, max: 200, lw: 7 });
        this.spawnVfx({ type: 'text', x: e.x, y: e.y - 66, text: '啪！！', color: '#e0568a', life: 40, size: 46, outline: '#fff', bold: true });
        for (let i = 0; i < 9; i++) this.spawnVfx({ type: 'drop', x: e.x, y: e.y, vx: dir * rand(2, 7) + rand(-2, 2), vy: rand(-7, -1), grav: 0.35, color: i % 2 ? '#ff9fc4' : '#fff0f5', life: 26, size: rand(4, 9) });
        this.shake = Math.max(this.shake, 11);
        this.emitSfx('boom');
      }
    }

    explodeCandy(e) {
      const big = e.kind === 'bomb';
      const col = e.color || (big ? '#f2a93b' : '#ff8fb3');
      this.spawnVfx({ type: 'burst', x: e.x, y: e.y, color: col, life: 24, max: big ? 150 : 112, seed: this.frame });
      this.spawnVfx({ type: 'ring', x: e.x, y: e.y, color: big ? '#ffe0a0' : '#ffc2d4', life: 20, max: big ? 150 : 120 });
      this.spawnVfx({ type: 'text', x: e.x, y: e.y - 54, text: (e.label || '跳跳糖') + '！', color: big ? '#b06a10' : '#e3568a', life: 32, size: big ? 28 : 24, outline: '#fff' });
      this.emitSfx('boom'); this.shake = Math.max(this.shake, big ? 8 : 5);
      const opp = this.fighters[1 - e.side], owner = this.fighters[e.side];
      if (opp && opp.hp > 0 && opp.state !== 'ko') {
        const dx = opp.x - e.x, dy = (opp.y - 55) - e.y;
        if (Math.abs(dx) <= (e.rx || 110) && Math.abs(dy) <= (e.ry || 90)) {
          const dir = dx >= 0 ? 1 : -1;
          const w = {
            damage: e.damage || 12, hitstun: e.hitstun || 22, blockstun: e.blockstun || 13,
            kb: e.kb || 6, kbY: e.kbY || -8, hitstop: e.hitstop || 4, chip: 0.15, canSub: true,
            fx: 'burst', rehit: 0, otg: true, unblockable: false, grab: false, shake: big ? 8 : 5,
          };
          this.applyHit(owner, opp, w, { dir: dir, sourceX: e.x - dir * 4, hitX: e.x, hitY: e.y, isSkill: false, label: e.label || '跳跳糖' });
        }
      }
    }

    explodeShell(e) {
      if (e.dead) return;
      e.dead = true;
      this.spawnVfx({ type: 'burst', x: e.x, y: e.y - 42, color: '#fff1c9', life: 24, max: 110 });
      this.spawnVfx({ type: 'ring', x: e.x, y: e.y - 44, color: '#ffe066', life: 20, max: 120 });
      this.spawnVfx({ type: 'text', x: e.x, y: e.y - 122, text: '壳爆了！', color: '#b08a4a', life: 38, size: 26, outline: '#fff' });
      this.emitSfx('boom'); this.shake = Math.max(this.shake, 6);
      const owner = this.fighters[e.side], target = this.fighters[1 - e.side];
      if (target && this.phase === 'fight' && target.hp > 0 && target.state !== 'ko') {
        const dx = target.x - e.x, dy = (target.y - 55) - (e.y - 44);
        if (Math.abs(dx) <= 112 && Math.abs(dy) <= 86) {
          const dir = dx >= 0 ? 1 : -1;
          const w = { damage: 7, hitstun: 20, blockstun: 12, kb: 5.5, kbY: -6, hitstop: 4, chip: 0.1, canSub: true, fx: 'puff', rehit: 0, otg: false, unblockable: false, grab: false };
          this.applyHit(owner, target, w, { dir: dir, sourceX: e.x, hitX: e.x, hitY: e.y - 44, isSkill: true, label: '壳爆了' });
        }
      }
    }

    // ------------------------------ 奶遁·脱壳 ------------------------------
    trySub(f, opp) {
      if (!f || f.subCd > 0 || f.protectFlash > 0) return false;
      if (f.rules.noSub > 0) {
        if (f.subMsgCd <= 0) {
          f.subMsgCd = 45;
          this.spawnVfx({ type: 'text', x: f.x, y: f.y - 150, text: '规则改写中：无法奶遁！', color: '#3f7fa3', life: 36, size: 22, outline: '#fff' });
        }
        return false;
      }
      if (f.subBlocked > 0) {
        if (f.subMsgCd <= 0) {
          f.subMsgCd = 45;
          this.spawnVfx({ type: 'text', x: f.x, y: f.y - 150, text: '这一下没法脱壳！', color: '#b0602f', life: 36, size: 22, outline: '#fff' });
        }
        return false;
      }
      f.buffer.sub = 0;
      f.subCd = f.ch.stats.subCd || 420;
      const oldX = f.x;
      this.entities.push({ type: 'shell', side: f.side, x: oldX, y: C.GROUND_Y, timer: 50, max: 50, t: 0, charId: f.ch.id });
      let nx = opp.x - opp.facing * 96;
      nx = clamp(nx, C.WALL_L, C.WALL_R);
      if (Math.abs(nx - opp.x) < 46) nx = clamp(opp.x + opp.facing * 96, C.WALL_L, C.WALL_R);
      f.x = nx; f.y = C.GROUND_Y; f.vx = 0; f.vy = 0; f.onGround = true; f.jumpsLeft = f.ch.stats.jumps || 1;
      f.state = 'idle'; f.stateTimer = 0; f.move = null; f.lowProfile = false; f.normalIndex = -1; f.armorHits = 0; f.warn = null; f.atkT = null;
      f.facing = (opp.x >= f.x) ? 1 : -1;
      f.invuln = Math.max(f.invuln, 20);
      f.comboHits = 0; f.airJuggle = 0;
      this.combo[f.side] = { hits: 0, dmg: 0, timer: 0, maxHits: 0 };
      this.hitstop = Math.max(this.hitstop, 4);
      this.shake = Math.max(this.shake, 7);
      this.spawnVfx({ type: 'subburst', x: oldX, y: C.GROUND_Y - 48, charId: f.ch.id, facing: (opp.x >= oldX) ? 1 : -1, life: 34, max: 34, seed: this.frame });
      this.spawnVfx({ type: 'subtrail', x: oldX, x2: f.x, y: C.GROUND_Y - 46, dir: f.x >= oldX ? 1 : -1, life: 16, max: 16, seed: this.frame });
      this.spawnVfx({ type: 'subappear', x: f.x, y: C.GROUND_Y - 48, life: 28, max: 28, seed: this.frame + 5 });
      this.spawnVfx({ type: 'text', x: f.x, y: C.GROUND_Y - 158, text: '奶遁·脱壳！', life: 42, size: 30, color: '#3f7fa3', outline: '#fff', bold: true, vy: -0.5 });
      this.emitSfx('sub', { charId: f.ch.id });
      return true;
    }

    // ------------------------------ 阶段流转 ------------------------------
    updatePhase() {
      if (this.phase === 'intro') {
        this.phaseTimer--;
        if (this.phaseTimer <= 0) {
          this.phase = 'fight';
          for (const f of this.fighters) if (f.state === 'intro') f.state = 'idle';
          this.banner = { text: '开打！', sub: '', t: 0, dur: 42, kind: 'go', color: '#ff7fa5' };
          this.emitSfx('go');
        }
      } else if (this.phase === 'ko') {
        this.phaseTimer--;
        if (this.phaseTimer <= 0) this.promote();
      } else if (this.phase === 'transition') {
        this.phaseTimer--;
        if (this.phaseTimer <= 0) {
          this.phase = 'fight';
          for (const f of this.fighters) if (f.state === 'intro') f.state = 'idle';
          this.timer = C.DUEL_TIME;
          this.banner = { text: '开打！', sub: '', t: 0, dur: 36, kind: 'go', color: '#ff7fa5' };
          this.emitSfx('go');
        }
      }
    }

    onTimeUp() {
      if (this.phase !== 'fight') return;
      const f0 = this.fighters[0], f1 = this.fighters[1];
      const ws = (f0.hp / f0.maxHp) >= (f1.hp / f1.maxHp) ? 0 : 1;
      const ls = 1 - ws;
      this.fighters[ls].hp = 0;
      this.emitSfx('bell');
      this.onKO(ls, ws, null);
      this.banner = { text: '时间到！', sub: this.fighters[ls].ch.name + ' 笑不动了', t: 0, dur: 112, kind: 'ko', color: '#6f9bbd' };
    }

    onKO(loserSide, winnerSide, killer) {
      if (this.phase === 'ko' || this.phase === 'end') return;
      const loser = this.fighters[loserSide], winner = this.fighters[winnerSide];
      if (!loser || loser.hp > 0) return;
      this.phase = 'ko'; this.phaseTimer = 115; this.ko = { loserSide: loserSide, winnerSide: winnerSide, startFrame: this.frame };
      loser.state = 'ko'; loser.stateTimer = 0; loser.move = null; loser.normalIndex = -1; loser.lowProfile = false;
      loser.armorHits = 0; loser.warn = null; loser.invuln = 999; loser.hp = 0; loser.buffer.sub = 0; loser.atkT = null;
      if (loser.onGround) {
        loser.onGround = false;
        const dir = killer ? killer.facing : (loser.x < C.W / 2 ? 1 : -1);
        loser.vx = dir * 4.5; loser.vy = -8.5;
      }
      if (winner) {
        winner.move = null; winner.normalIndex = -1; winner.lowProfile = false; winner.armorHits = 0; winner.warn = null; winner.vx = 0; winner.atkT = null;
        winner.invuln = Math.max(winner.invuln, 80);
        winner.stateTimer = 0;
        if (winner.onGround) winner.state = 'win';
      }
      this.clearEntities();
      this.banner = { text: '笑到缺氧！', sub: loser.ch.name + ' 笑得喘不上气了', t: 0, dur: 112, kind: 'ko', color: loser.ch.color2 };
      // 每局结束：胜利方进入「大笑」胜利动作；若该角色配了胜利语音，会带 charId 触发
      this.emitSfx('ko');
      this.emitSfx('victory', { charId: winner ? winner.ch.id : null, side: winnerSide });
      this.emitSfx('laughBig');
      this.hitstop = Math.max(this.hitstop, 18);
      this.shake = Math.max(this.shake, 14);
      this.debugHit = null;
    }

    promote() {
      const ls = this.ko.loserSide, ws = this.ko.winnerSide;
      const team = this.lineups[ls];
      const nextSlot = this.active[ls] + 1;
      this.combo = [
        { hits: 0, dmg: 0, timer: 0, maxHits: 0 },
        { hits: 0, dmg: 0, timer: 0, maxHits: 0 },
      ];
      this.clearEntities();
      this.vfx = this.vfx.filter(function (v) { return v.type !== 'door' && v.type !== 'milkwave'; });
      if (nextSlot >= team.length) {
        this.phase = 'end';
        this.result = { winnerSide: ws, loserSide: ls };
        this.banner = { text: '胜利！', sub: this.fighters[ws].ch.name + ' 笑到了最后', t: 0, dur: 90, kind: 'win', color: this.fighters[ws].ch.color2 };
        this.emitSfx('win');
        return;
      }
      // 新一轮：随机换一张决斗场景（与上一轮不同）
      this.stage = this.pickStage(this.stage);
      this.active[ls] = nextSlot;
      // 赢家留在场上：回复 12% 血量，状态/增益/冷却清空，站位与朝向回到初始位置
      const winner = this.fighters[ws];
      winner.state = 'idle'; winner.stateTimer = 0; winner.warn = null; winner.move = null; winner.normalIndex = -1;
      winner.atkT = null; winner.lowProfile = false; winner.armorHits = 0; winner.marker = null;
      winner.rules.noSub = 0; winner.rules.slow = 0;
      winner.buffs.yeast = 0; winner.buffs.spicy = 0; winner.shield = 0; winner.shieldT = 0;
      winner.skillCd = 0; winner.smashCd = 0; winner.fieldCd = 0; winner.itemCd = 0; winner.summonCd = 0; winner.subCd = 0; winner.subBlocked = 0;
      winner.x = this.initX(ws); winner.y = C.GROUND_Y; winner.vx = 0; winner.vy = 0; winner.onGround = true;
      winner.jumpsLeft = winner.ch.stats.jumps || 1; winner.facing = ws === 0 ? 1 : -1;
      winner.invuln = 0; winner.comboHits = 0; winner.airJuggle = 0; winner.protectFlash = 0; winner.landT = 0;
      const healAmt = Math.round(winner.maxHp * 0.12);
      if (winner.hp > 0) {
        winner.hp = Math.min(winner.maxHp, winner.hp + healAmt);
        this.spawnVfx({ type: 'heal', x: winner.x, y: winner.y - 80, life: 26 });
        this.spawnVfx({ type: 'text', x: winner.x, y: winner.y - 156, text: '喘了口气 +' + healAmt + ' 血', color: '#4caf50', life: 42, size: 22, outline: '#fff' });
      }
      // 新上场队友：也站在初始位置、面向对手
      const entry = team[nextSlot];
      const nf = new Fighter(ls, nextSlot, entry.charId, entry.itemId, entry.summonId);
      this.applyGodBuff(nf);
      nf.x = this.initX(ls); nf.y = C.GROUND_Y; nf.facing = ls === 0 ? 1 : -1;
      nf.meter = 1.5;
      nf.state = 'intro';
      this.fighters[ls] = nf;
      this.ko = null;
      this.phase = 'transition'; this.phaseTimer = 70;
      this.timer = C.DUEL_TIME;
      this.banner = { text: nf.ch.name + ' 参战！', sub: nf.ch.title + ' · 场景：' + this.stageInfo().name, t: 0, dur: 70, kind: 'join', color: nf.ch.color2 };
      this.duelNo++;
      this.emitSfx('join');
      this.debugHit = null;
    }
  }

  // ============================== AI ==============================
  const DIFF = {
    easy:   { block: 0.12, sub: 0.10, chainMax: 2, chainSkill: 0.12, ult: 0.15, skill: 0.30, grab: 0.25, item: 0.12, thinkMin: 26, thinkMax: 52, jumpEvade: 0.08, attackGap: 36 },
    normal: { block: 0.42, sub: 0.38, chainMax: 4, chainSkill: 0.45, ult: 0.45, skill: 0.55, grab: 0.50, item: 0.28, thinkMin: 14, thinkMax: 30, jumpEvade: 0.35, attackGap: 22 },
    hard:   { block: 0.74, sub: 0.72, chainMax: 5, chainSkill: 0.85, ult: 0.80, skill: 0.85, grab: 0.80, item: 0.45, thinkMin: 7,  thinkMax: 16, jumpEvade: 0.65, attackGap: 12 },
    god:    { block: 0.93, sub: 0.90, chainMax: 5, chainSkill: 0.96, ult: 0.95, skill: 0.96, grab: 0.94, item: 0.62, thinkMin: 4,  thinkMax: 9,  jumpEvade: 0.88, attackGap: 7 },
  };

  class AI {
    constructor(side, diff) {
      this.side = side;
      this.d = DIFF[diff] || DIFF.normal;
      this.nextThink = 0; this.blockUntil = 0; this.nextAttackAt = 0;
      this.oppSerial = -1; this.subTried = false; this.wantSkillEnd = false;
      this.lastLight = -99; this.evadeUntil = 0;
    }

    think(battle) {
      const me = battle.fighters[this.side], opp = battle.fighters[1 - this.side];
      const out = { left: false, right: false, up: false, down: false, light: false, skill: false, ult: false, sub: false, item: false, summon: false };
      if (!me || !opp) return out;
      const frame = battle.frame;
      const dx = opp.x - me.x, ad = Math.abs(dx), dir = dx >= 0 ? 1 : -1;
      const toward = dir > 0 ? 'right' : 'left', away = dir > 0 ? 'left' : 'right';
      const CC = D.CONST;
      const d = this.d;

      // 1) 被连：脱壳
      if (me.state === 'hitstun' || me.state === 'airhit') {
        if (!this.subTried) {
          this.subTried = true;
          if (me.subCd <= 0 && me.rules.noSub <= 0 && me.subBlocked <= 0 && me.protectFlash <= 0 && Math.random() < d.sub) out.sub = true;
        } else if (me.subCd <= 0 && me.rules.noSub <= 0 && me.subBlocked <= 0 && Math.random() < 0.06) {
          out.sub = true;
        }
        return out;
      }
      this.subTried = false;

      // 2) 对手出新招：防御 / 跳开
      if (opp.state === 'attack' && opp.move && opp.attackSerial !== this.oppSerial) {
        this.oppSerial = opp.attackSerial;
        const mv = opp.move;
        const first = mv.hits && mv.hits.length ? mv.hits[0] : null;
        let reach = 130;
        if (first) {
          const hb = first.hitbox;
          if (mv.isUlt) reach = hb.x > 150 ? 430 : 175;
          else if (mv.pose === 'shoot' || mv.pose === 'cast') reach = 100;
          else reach = Math.abs(hb.x) + hb.w * 0.5 + 46;
        }
        if (ad < reach + 30) {
          const unblockable = !!(first && (first.unblockable || first.grab));
          if (unblockable) {
            if (Math.random() < d.jumpEvade) this.evadeUntil = frame + 14;
            else if (first && !first.grab && Math.random() < d.block) this.blockUntil = frame + 22;
          } else if (Math.random() < d.block) {
            this.blockUntil = frame + (first ? first.start : 8) + 16;
          }
        }
      }

      // 3) 飞行道具 / 奶伴 / 跳跳糖
      for (let i = 0; i < battle.entities.length; i++) {
        const e = battle.entities[i];
        if (e.side === this.side) continue;
        if (e.type === 'proj' || e.type === 'pet' || e.type === 'candy') {
          const coming = (e.vx || 0) * (me.x - e.x) > -20;
          if ((coming || e.type === 'pet') && Math.abs(e.x - me.x) < 200 && Math.random() < d.block * 0.55) {
            this.blockUntil = Math.max(this.blockUntil, frame + 16);
          }
        }
      }

      // 4) 跳开
      if (frame < this.evadeUntil) {
        if (!me.onGround) out[away] = true;
        else { out.up = true; out[away] = true; }
        return out;
      }

      // 5) 防御：先转身面向攻击来源，再举盾（朝向与移动方向一致，背对挡不住）
      if (frame < this.blockUntil && me.onGround && me.state !== 'attack') {
        if (me.facing !== dir) { out[toward] = true; return out; }
        out.down = true; return out;
      }

      // 6) 连段中按普攻 / 取消技能
      if (me.state === 'attack' && me.move && me.move.isNormal) {
        const mv = me.move, gap = frame - this.lastLight;
        const canChain = mv.cancel.indexOf('chain') >= 0 && me.normalIndex < d.chainMax - 1 && me.normalIndex < 4;
        const canSkill = this.wantSkillEnd && battle.canSkillNow(me) && mv.cancel.indexOf('skill') >= 0 && me.normalIndex >= 1;
        if (gap >= 2 && mv.moveFrame >= mv.cancelFrom - 5) {
          if (canSkill && Math.random() < 0.55) { out.skill = true; this.lastLight = frame; this.wantSkillEnd = false; return out; }
          if (canChain) { out.light = true; this.lastLight = frame; return out; }
        }
        return out;
      }
      if (me.state !== 'idle' && me.state !== 'walk' && me.state !== 'block' && me.state !== 'jump' && me.state !== 'fall') return out;

      // 7) 中性思考：出手/放道具前必须面向对手；若背对则先朝对手迈一步转身
      const inMelee = ad < 104;
      const oppSafe = opp.state === 'ko' || opp.invuln > 0 || opp.state === 'down' || opp.state === 'getup';
      const ready = me.facing === dir;
      const turnFirst = function () { out[toward] = true; this.nextThink = frame + 4; return out; }.bind(this);
      if (frame >= this.nextThink && me.onGround && me.state !== 'jump' && me.state !== 'fall') {
        this.nextThink = frame + Math.floor(rand(d.thinkMin, d.thinkMax));
        if (!oppSafe) {
          // 奥义
          if (me.meter >= CC.ULT_COST) {
            const cid = me.ch.id;
            const ultReach = { wa: 500, dan: 560, shu: 480, fen: 560, gou: 580 }[cid] || 140;
            const reachOK = ad < ultReach;
            const vuln = opp.state !== 'block' && opp.state !== 'blockstun';
            if (reachOK && Math.random() < d.ult * (vuln ? 1 : 0.25)) {
              if (!ready) return turnFirst();
              out.ult = true; return out;
            }
          }
          // 技能
          const cid = me.ch.id;
          if (cid === 'fen') {
            if (ad > 260 && ad < 760 && me.skillCd <= 0 && Math.random() < d.skill) {
              if (!ready) return turnFirst();
              out.skill = true; return out;
            }
            if (ad < 190 && me.fieldCd <= 0 && Math.random() < d.skill * 0.45) {
              if (!ready) return turnFirst();
              out.skill = true; out[toward] = true; return out;
            }
          } else if (battle.canSkillNow(me)) {
            if (cid === 'wa') {
              if (me.marker) {
                if (Math.abs(opp.x - me.marker.x) < 150 && ad < 330 && Math.random() < 0.55) {
                  if (!ready) return turnFirst();
                  out.skill = true; return out;
                }
              } else if (ad > 150 && Math.random() < 0.4) {
                if (!ready) return turnFirst();
                out.skill = true; return out;
              } else if (ad < 150 && Math.random() < d.skill) {
                if (!ready) return turnFirst();
                out.skill = true; return out;
              }
            } else if (cid === 'dan') {
              if (ad < 230 && ad > 24 && Math.random() < d.skill) {
                if (!ready) return turnFirst();
                out.skill = true; return out;
              }
            } else if (cid === 'shu') {
              if (ad < 180 && ad > 16 && Math.random() < d.skill) {
                if (!ready) return turnFirst();
                out.skill = true; return out;
              }
            } else if (cid === 'gou') {
              if (ad < 112 && opp.onGround && Math.random() < d.grab) {
                if (!ready) return turnFirst();
                out.skill = true; return out;
              }
            }
          }
          // 添加剂 / 奶伴
          const it = D.ITEMS[me.itemId];
          if (me.itemCd <= 0 && Math.random() < d.item) {
            const self = it && it.kind === 'self';
            const useful = self ? !(it.id === 'espresso' && me.meter >= CC.METER_MAX - 0.4) : ad > 170;
            if (useful) {
              if (!ready) return turnFirst();
              out.item = true; return out;
            }
          }
          if (me.summonCd <= 0 && ad > 120 && Math.random() < d.item) {
            if (!ready) return turnFirst();
            out.summon = true; return out;
          }
        }
      }

      // 8) 近身普攻起手（同样先面向对手）
      if (inMelee && me.onGround && !oppSafe && frame >= this.nextAttackAt && (me.state === 'idle' || me.state === 'walk' || me.state === 'block')) {
        if (!ready) { out[toward] = true; return out; }
        const gap = frame - this.lastLight;
        if (gap >= 4) {
          out.light = true; this.lastLight = frame;
          this.nextAttackAt = frame + d.attackGap + Math.floor(rand(0, 12));
          this.wantSkillEnd = Math.random() < d.chainSkill;
          return out;
        }
      }

      // 9) 走位
      if (!me.onGround) { if (ad > 60) out[toward] = true; return out; }
      if (oppSafe) {
        if (ad < 110) out[away] = true;
        return out;
      }
      if (me.ch.id === 'fen') {
        if (ad < 215 && ad > 118) { out[Math.random() < 0.5 ? away : toward] = true; return out; }
        if (ad <= 118) { out[away] = true; return out; }
        if (ad > 560) { out[toward] = true; return out; }
        return out;
      }
      if (ad > 86) out[toward] = true;
      else if (!ready) out[toward] = true;
      else if (Math.random() < 0.08) out[away] = true;
      return out;
    }
  }

  global.NAIJIA_ENGINE = { Battle: Battle, Fighter: Fighter, AI: AI, DIFF: DIFF, zeroStartMove: zeroStartMove };
})(typeof window !== 'undefined' ? window : globalThis);
