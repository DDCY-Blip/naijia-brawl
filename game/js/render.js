/*
 * 奶家乱斗 · 渲染层（Canvas 2D，1280x720）
 * 角色全部程序化绘制：被揍＝大笑、血越少脸越红、倒地＝笑瘫，核心符号是“荒诞的狂笑”。
 */
(function (global) {
  'use strict';

  const D = global.NAIJIA_DATA, C = D.CONST;
  const W = C.W, H = C.H, GY = C.GROUND_Y;
  const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC","Source Han Sans SC","Segoe UI",sans-serif';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }
  function easeOutBack(t) { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  function pr(seed) { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // ---------- 路径 / 文字助手 ----------
  function rrPath(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ellPath(ctx, x, y, rx, ry) {
    ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  }
  function fillEll(ctx, x, y, rx, ry, fill, stroke, lw) {
    ellPath(ctx, x, y, rx, ry);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  function fillRR(ctx, x, y, w, h, r, fill, stroke, lw) {
    rrPath(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  function txt(ctx, text, x, y, font, fill, align, baseline, stroke, lw) {
    ctx.font = font; ctx.textAlign = align || 'center'; ctx.textBaseline = baseline || 'middle';
    if (stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.lineWidth = lw || 4; ctx.strokeText(text, x, y); }
    if (fill) { ctx.fillStyle = fill; ctx.fillText(text, x, y); }
  }
  function limb(ctx, x1, y1, x2, y2, w, color, outline) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = outline; ctx.lineWidth = w + 5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function leafShape(ctx, x, y, rx, ry, rot, fill, stroke) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ellPath(ctx, 0, 0, rx, ry); ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();
  }
  function cloud(ctx, x, y, s, color) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(-46, 6, 26, 0, 7); ctx.arc(-14, -10, 32, 0, 7); ctx.arc(26, -2, 27, 0, 7); ctx.arc(56, 10, 20, 0, 7);
    ctx.rect(-46, 6, 104, 22);
    ctx.fill(); ctx.restore();
  }
  function starPath(ctx, x, y, spikes, outer, inner, rot) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = rot + i * Math.PI / spikes;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  // ---------- 角色美术：写实渲染序列帧（assets/sprites，由《单帧素材》清洗生成） ----------
  // 每个角色 6 组关键帧：idle / run / jump / attack / hit / ultimate；战斗中的中间帧与缺失状态（防御、落地、
  // 眩晕、胜利大笑、技能演出等）由「关键帧 + 程序化补间 / 派生姿态」补全，见 drawFighterSprite。
  const SP = (typeof window !== 'undefined' ? window.NAIJIA_SPRITES : null) || (typeof globalThis !== 'undefined' ? globalThis.NAIJIA_SPRITES : null);

  const TARGET_H = { wa: 122, dan: 122, shu: 100, fen: 126, gou: 112 };
  const ART = {
    wa:  { H: 130, scale: 1 }, dan: { H: 130, scale: 1 }, shu: { H: 106, scale: 1 },
    fen: { H: 134, scale: 1 }, gou: { H: 118, scale: 1 },
  };

  function spiralPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = i * 0.6, rr = r * 0.2 * (i * 0.35);
      const px = cx + Math.cos(a) * rr * 1.5, py = cy + Math.sin(a) * rr * 1.5;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // 绘制单帧精灵：以 (x, y) 为脚底锚点，自动按角色 targetH 归一化缩放
  // o: { facing, scale, sx, sy, rot, pivot(0~1 以身高比例), alpha, jx, bob, glow }
  function drawSpriteFrame(ctx, cid, act, fi, x, y, o) {
    o = o || {};
    const n = SP ? SP.count(cid, act) : 0;
    if (!n) return false;
    const idx = ((fi | 0) % n + n) % n;
    const img = SP.get(cid, act, idx);
    const fr = SP.frame(cid, act, idx);
    if (!img || !fr) return false;
    const k = (o.scale == null ? 1 : o.scale) * (SP.targetH[cid] / SP.idleH[cid]);
    const sxf = o.sx == null ? 1 : o.sx, syf = o.sy == null ? 1 : o.sy;
    const facing = o.facing === -1 ? -1 : 1;
    ctx.save();
    ctx.translate(x + (o.jx || 0), y + (o.bob || 0));
    if (o.alpha != null && o.alpha < 1) ctx.globalAlpha *= o.alpha;
    const rot = o.rot || 0;
    if (rot) {
      const pv = (o.pivot == null ? 0.42 : o.pivot) * SP.targetH[cid] * (o.scale == null ? 1 : o.scale) * syf;
      ctx.translate(0, -pv); ctx.rotate(rot); ctx.translate(0, pv);
    }
    ctx.scale(facing * k * sxf, k * syf);
    ctx.drawImage(img, -fr.ox, -fr.oy, fr.w, fr.h);
    ctx.restore();
    return true;
  }

  // 兼容旧调用（cut-in 残影 / 立绘 / 外部工具）：把姿态参数粗略映射到素材帧
  function drawCharArt(ctx, ch, o) {
    o = o || {};
    const cid = ch.id;
    let act = o.act, fi = o.fi;
    if (!act) {
      if (o.rolling) { act = 'idle'; fi = 0; }
      else if (o.lying) { act = 'hit'; fi = 2; }
      else if (o.tumble) { act = 'hit'; fi = 1; }
      else if (o.air) { act = 'jump'; fi = 2; }
      else if (o.expr === 'shock') { act = 'hit'; fi = 0; }
      else if (o.expr === 'happy' || o.expr === 'laugh') { act = 'idle'; fi = 1; }
      else { act = 'idle'; fi = Math.floor((o.t || 0) * 0.06) % 4; }
    }
    let rot = o.rot || 0, pivot = 0.42;
    if (o.rolling) { rot = (o.facing || 1) * (o.spinAngle || 0); pivot = 0.48; }
    else if (o.tumble || o.air) { pivot = 0.48; }
    if (o.lying) { pivot = 0.28; }
    return drawSpriteFrame(ctx, cid, act, fi, o.x || 0, o.y || 0, {
      facing: o.facing || 1, scale: o.scale == null ? 1 : o.scale, sx: o.sx, sy: o.sy,
      rot: rot, pivot: pivot, alpha: o.alpha, bob: o.bob, jx: o.jx,
    });
  }

  // 防御姿态外挂：半透明守护弧 + 闪光（素材里没有防御单帧，用待机帧前倾 + 护盾光弧补全）
  function drawGuardFx(ctx, f, battle) {
    const t = battle.frame, Hh = ART[f.ch.id].H;
    const cx = f.x + f.facing * 30, cy = f.y - Hh * 0.5;
    const pulse = 0.72 + 0.28 * Math.sin(t * 0.35);
    ctx.save();
    ctx.globalAlpha = 0.8;
    // 护盾扇形光弧
    const a0 = f.facing > 0 ? -0.95 : Math.PI - 0.95, a1 = f.facing > 0 ? 0.95 : Math.PI + 0.95;
    const grd = ctx.createRadialGradient(cx, cy, 12, cx, cy, 58);
    grd.addColorStop(0, 'rgba(190,235,255,0.05)'); grd.addColorStop(0.75, 'rgba(150,220,255,0.3)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, 56, a0, a1); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(205,242,255,' + (0.7 * pulse).toFixed(2) + ')'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, 40 + pulse * 5, a0 * 0.82, a1 * 0.82); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, 48 + pulse * 5, a0 * 0.7, a1 * 0.7); ctx.stroke();
    // 小星屑
    for (let i = 0; i < 3; i++) {
      const a = (f.facing > 0 ? -0.5 : Math.PI + 0.5) + i * 0.5 * f.facing + Math.sin(t * 0.2 + i) * 0.15;
      fillEll(ctx, cx + Math.cos(a) * (34 + i * 6), cy + Math.sin(a) * (34 + i * 6) + Math.sin(t * 0.3 + i) * 3, 2.4, 2.4, 'rgba(255,255,255,0.9)');
    }
    ctx.restore();
  }

  // 奔跑 / 落地脚下扬尘（程序化补间小细节）
  function drawFootDust(ctx, f, battle, amount) {
    const t = battle.frame;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const ph = ((t * 0.09 + i * 0.33) % 1);
      const dir = f.facing > 0 ? -1 : 1;
      const px = f.x + dir * (10 + ph * 26), py = f.y - 2 - ph * 7;
      ctx.globalAlpha = (1 - ph) * 0.34 * amount;
      fillEll(ctx, px, py, 4 + ph * 5, 3 + ph * 3, i % 2 ? '#fff4e0' : '#f3e4cf');
    }
    ctx.restore();
  }

  // 奥义时序分界（按 js/data.js 的招式帧事件对齐）：a=蓄力结束 / b=释放起点 / burst=释放定格帧数
  const ULT_PHASES = {
    dan: { a: 10, b: 26, burst: 8 },
    wa:  { a: 8,  b: 22, burst: 26 },
    shu: { a: 8,  b: 22, burst: 25 },
    fen: { a: 12, b: 34, burst: 8 },
    gou: { a: 8,  b: 24, burst: 8 },
  };

  // 战斗角色绘制：根据格斗状态挑选素材动作 + 补间变换（呼吸、前倾、冲刺拉伸、受击抖动、腾空翻转等）
  function drawFighterSprite(ctx, f, battle) {
    const cid = f.ch.id, t = battle.frame;
    const phase = f.side * 2.7 + cid.charCodeAt(0) * 0.7;
    let act = 'idle', fi = 0;
    const o = { facing: f.facing, scale: 1, sx: 1, sy: 1, rot: 0, pivot: 0.42, bob: 0, jx: 0 };
    let guard = false, dust = 0;

    switch (f.state) {
      case 'idle': {
        if (f.landT > 0) {
          act = 'jump'; fi = 3;
          const k = clamp(f.landT / 7, 0, 1);
          o.sy = 0.90 + 0.10 * (1 - k); o.sx = 1.05 - 0.05 * (1 - k);
        } else {
          act = 'idle';
          fi = Math.floor(t * 0.115 + phase) % 4;
          const br = Math.sin(t * 0.075 + phase);
          o.bob = br * 1.6; o.sy = 1 + br * 0.012; o.sx = 1 - br * 0.009;
          o.rot = Math.sin(t * 0.045 + phase) * 0.012;
        }
        break;
      }
      case 'intro': {
        act = 'idle'; fi = Math.floor(t * 0.11 + phase) % 4;
        o.bob = Math.sin(t * 0.1 + phase) * 1.8;
        break;
      }
      case 'walk': {
        act = 'run';
        const sp = (f.ch.stats.speed || 5) / 5.2;
        const cyc = t * 0.19 * Math.sqrt(sp) + phase;
        fi = Math.floor(cyc) % 4;
        o.bob = -Math.abs(Math.sin(cyc * Math.PI)) * 2.6;
        o.rot = f.facing * 0.045;
        o.sx = 1.02; o.sy = 0.99;
        dust = 0.9;
        break;
      }
      case 'jump': {
        act = 'jump';
        fi = f.vy < -5.5 ? 1 : 2;
        o.rot = f.facing * clamp(-f.vy * 0.006, -0.08, 0.05);
        o.sy = 1.03; o.sx = 0.97; o.pivot = 0.5;
        break;
      }
      case 'fall': {
        act = 'jump'; fi = 2;
        o.pivot = 0.5;
        o.rot = f.facing * clamp(-f.vy * 0.004, -0.05, 0.1);
        o.sy = 0.99; o.sx = 1.02;
        break;
      }
      case 'block': {
        act = 'idle'; fi = 0;
        o.sx = 0.96; o.sy = 0.94; o.rot = -f.facing * 0.035; o.jx = Math.sin(t * 1.6) * 0.6; o.pivot = 0.3;
        o.bob = 1.5;
        guard = true;
        break;
      }
      case 'blockstun': {
        act = 'idle'; fi = 0;
        o.sx = 0.94; o.sy = 0.92; o.rot = -f.facing * 0.07; o.jx = Math.sin(t * 2.4) * 2.2; o.pivot = 0.3;
        guard = true;
        break;
      }
      case 'hitstun': {
        act = 'hit';
        const prog = 1 - (f.stateTimer / Math.max(1, f.stateMax || 20));
        fi = prog < 0.38 ? 0 : 1;
        o.jx = Math.sin(t * 2.1) * 2.0;
        o.rot = f.facing * (prog < 0.38 ? -0.05 : -0.10);
        if (prog < 0.2) { o.sx = 1.05; o.sy = 0.95; }
        break;
      }
      case 'airhit': {
        act = 'hit'; fi = 1;
        o.pivot = 0.5;
        o.rot = clamp(-f.vy * 0.02, -0.5, 0.6) * (f.vx >= 0 ? 1 : -1) + Math.sin(t * 0.7) * 0.1;
        break;
      }
      case 'down': {
        act = 'hit'; fi = 2;
        o.pivot = 0.3;
        o.jx = Math.sin(t * 3) * 0.9;
        break;
      }
      case 'getup': {
        act = 'jump'; fi = 0;
        const k = clamp((f.stateTimer || 0) / Math.max(1, f.stateMax || 20), 0, 1);
        o.sy = 0.86 + 0.14 * k; o.sx = 1.06 - 0.06 * k; o.pivot = 0.28;
        break;
      }
      case 'ko': {
        if (f.onGround) { act = 'hit'; fi = 2; o.pivot = 0.3; }
        else {
          act = 'hit'; fi = 1; o.pivot = 0.5;
          o.rot = clamp(-f.vy * 0.025, -0.6, 0.8) * (f.vx >= 0 ? 1 : -1) + Math.sin(t * 0.6) * 0.12;
        }
        break;
      }
      case 'win': {
        const wt = (battle.ko && battle.ko.startFrame != null) ? Math.max(0, battle.frame - battle.ko.startFrame) : (f.stateTimer || 0);
        if (wt < 18) {
          const p = wt / 18, jump = Math.sin(p * Math.PI);
          act = 'jump'; fi = 2;
          o.bob = -jump * 20;
          o.rot = -0.04 * jump; o.sy = 1 + jump * 0.03; o.sx = 1 - jump * 0.02;
        } else {
          const k = ((wt - 18) % 44) / 44;
          const bounce = Math.abs(Math.sin(k * Math.PI * 2));
          const sway = Math.sin(k * Math.PI * 4);
          act = 'idle'; fi = Math.floor((wt - 18) * 0.11 + phase) % 4;
          o.bob = -bounce * 9;
          o.rot = -0.05 + sway * 0.04;
          o.jx = Math.sin(wt * 0.9) * 1.4;
          o.sy = 1 + (0.5 - bounce) * 0.05; o.sx = 1 - (0.5 - bounce) * 0.04;
        }
        break;
      }
      case 'attack': {
        const m = f.move; if (!m) break;
        const at = f.moveFrame;
        const hits = m.hits || [];
        const first = hits[0], last = hits[hits.length - 1];
        if (m.isUlt) {
          const ph = ULT_PHASES[cid] || { a: 8, b: 24, burst: 8 };
          act = 'ultimate';
          if (at < ph.a) {
            fi = 0; const k = at / Math.max(1, ph.a);
            o.sx = 0.99 - 0.03 * Math.sin(k * Math.PI); o.sy = 1 + 0.03 * Math.sin(k * Math.PI);
            o.jx = Math.sin(t * 2.6) * 0.8 * k;
          } else if (at < ph.b) {
            fi = 1; const k = (at - ph.a) / Math.max(1, ph.b - ph.a);
            const p = 0.5 + 0.5 * Math.sin(k * Math.PI);
            o.sx = 1 + 0.035 * p; o.sy = 1 + 0.035 * p; o.jx = Math.sin(t * 3.1) * 1.3;
          } else if (at < ph.b + ph.burst) {
            fi = 2; o.sx = 1.03; o.sy = 1.02;
            if (ph.burst > 12) { o.rot = f.facing * 0.03; }
          } else {
            fi = 3; const k = clamp((at - ph.b - ph.burst) / 12, 0, 1);
            o.sy = 1 - 0.02 * (1 - k); o.sx = 1 + 0.015 * (1 - k);
          }
          // 冲刺型奥义（奶蛙滚烫奶球 / 奶鼠旋风钻）：素材帧本身有速度线，再叠一点前倾和影子偏移
          if (m.moveX && at >= ph.b && at < ph.b + ph.burst) { o.rot = f.facing * 0.04; o.pivot = 0.47; }
          break;
        }
        if (m.id === 'dan_roll') {
          act = 'idle'; fi = 0;
          o.pivot = 0.46;
          o.rot = f.facing * (at * 0.44);
          o.sx = 1.05; o.sy = 0.95;
          dust = 1;
          break;
        }
        if (m.id === 'wa_swap') {
          act = 'jump'; fi = 2; o.pivot = 0.46; o.rot = f.facing * 0.12; o.alpha = 0.92;
          break;
        }
        if (m.id === 'wa_place') {
          act = 'attack'; fi = 1; o.rot = f.facing * 0.05;
          break;
        }
        if (m.pose === 'dash') {
          act = 'run'; fi = Math.floor(t * 0.36) % 4; o.rot = f.facing * 0.11; o.sx = 1.04; o.sy = 0.97; dust = 1;
          break;
        }
        const start = first ? first.start : Math.max(6, Math.round((m.total || 30) * 0.4));
        const end = last ? Math.max(last.end, start + 3) : start + 5;
        act = 'attack';
        if (at < start * 0.55) { fi = 0; }
        else if (at < start) {
          fi = 1; const k = clamp((at - start * 0.55) / Math.max(1, start * 0.45), 0, 1);
          o.rot = -f.facing * 0.05 * k; o.sx = 1 - 0.02 * k; o.sy = 1 - 0.015 * k;
        } else if (at <= end) {
          fi = 2;
          const k = clamp((at - start) / Math.max(1, end - start + 1), 0, 1);
          o.bob = -Math.sin(k * Math.PI) * 5;
          o.sx = 1.03; o.sy = 1.0;
          if (m.total <= 34 && m.isNormal) o.jx = f.facing * 3;
        } else {
          fi = 3; const k = clamp((at - end) / 8, 0, 1);
          o.rot = -f.facing * 0.02 * (1 - k);
        }
        break;
      }
      default: act = 'idle'; fi = 0; break;
    }

    // 未知动作回退到待机，保证永远有画面
    if (!SP || !SP.count(cid, act)) { act = 'idle'; fi = 0; }

    if (dust) drawFootDust(ctx, f, battle, dust);
    drawSpriteFrame(ctx, cid, act, fi, f.x, f.y, o);
    if (guard) drawGuardFx(ctx, f, battle);
  }

  // ---------- 姿态（状态 → 视觉参数） ----------
  function fighterVisual(f, battle) {
    const t = battle.frame;
    const v = {
      expr: 'normal', mouth: 0.3, armF: 0.05, armB: 0.02, legPhase: null, rot: 0, sx: 1, sy: 1,
      tumble: false, lying: false, rolling: false, spinAngle: 0, air: false, kick: 0, bob: 0, jx: 0,
      blush: clamp((1 - f.hp / f.maxHp) * 0.95, 0, 1),
    };
    switch (f.state) {
      case 'idle':
        v.bob = Math.sin(t * 0.08 + f.side * 2.1) * 2.4;
        v.armF = 0.05 + Math.sin(t * 0.08) * 0.04;
        v.armB = 0.02;
        if (f.ch.id === 'shu') {
          // 奶鼠招牌动作：举着一只小手打招呼
          v.armF = -0.62 + Math.sin(t * 0.14) * 0.1; v.armB = 0.02;
          v.bob = Math.sin(t * 0.09 + f.side * 2.1) * 2.2;
        }
        break;
      case 'walk':
        v.legPhase = t * 0.34; v.bob = -Math.abs(Math.sin(t * 0.34)) * 2.6;
        v.armF = 0.14 * Math.sin(t * 0.34); v.armB = -0.1 * Math.sin(t * 0.34);
        break;
      case 'jump': case 'fall':
        v.air = true; v.armF = -0.55; v.armB = -0.45; v.mouth = 0.35;
        v.sy = f.state === 'jump' ? 1.05 : 0.98;
        break;
      case 'block':
        v.armF = -0.12; v.armB = -0.18; v.sx = 0.95; v.sy = 0.93;
        v.expr = 'angry'; v.mouth = 0.16; v.jx = Math.sin(t * 1.6) * 0.6; v.bob = 2;
        break;
      case 'hitstun':
        v.expr = 'happy'; v.mouth = 1; v.blush = 1;
        v.jx = Math.sin(t * 2.1) * 2.6;
        v.armF = Math.sin(t * 1.7) * 0.75; v.armB = -Math.sin(t * 1.7) * 0.75;
        v.rot = Math.sin(t * 1.3) * 0.06; v.sx = 1.05; v.sy = 0.93;
        break;
      case 'airhit':
        v.expr = 'happy'; v.mouth = 1; v.blush = 1; v.tumble = true; v.air = true;
        v.armF = 0.6 + Math.sin(t * 1.6) * 0.3; v.armB = -0.5 - Math.sin(t * 1.4) * 0.25;
        v.rot = clamp(-f.vy * 0.022, -0.7, 0.8) * (f.vx >= 0 ? 1 : -1) * -1 + Math.sin(t * 0.7) * 0.1;
        break;
      case 'down':
        v.expr = 'dizzy'; v.mouth = 0.92; v.lying = true; v.blush = 1; v.jx = Math.sin(t * 3) * 1.4;
        break;
      case 'getup':
        v.expr = 'normal'; v.mouth = 0.22; v.sx = 0.92; v.sy = 0.82; v.armF = 0.25; v.armB = 0.2;
        break;
      case 'ko':
        if (f.onGround) { v.expr = 'x'; v.mouth = 0.86; v.lying = true; v.blush = 0.85; }
        else {
          v.expr = 'happy'; v.mouth = 1; v.tumble = true; v.air = true; v.blush = 1;
          v.armF = 0.75; v.armB = -0.6; v.rot = clamp(-f.vy * 0.025, -0.7, 0.9) * (f.vx >= 0 ? 1 : -1) * -1;
        }
        break;
      case 'win': {
        // 胜利动作「大笑」：先原地蹦一下，接着仰着头一直哈哈哈地抖
        const wt = (battle.ko && battle.ko.startFrame != null)
          ? Math.max(0, battle.frame - battle.ko.startFrame)
          : (f.stateTimer || 0);
        v.blush = 0.95;
        if (wt < 18) {
          const p = wt / 18, jump = Math.sin(p * Math.PI);
          v.bob = -jump * 28; v.air = jump > 0.22;
          v.expr = 'happy'; v.mouth = 0.72 + 0.24 * p;
          v.armF = -0.95 - jump * 0.08; v.armB = -0.9 + jump * 0.08;
          v.rot = -0.05 - jump * 0.05; v.sx = 1 + jump * 0.04; v.sy = 1 + jump * 0.06;
        } else {
          const k = ((wt - 18) % 48) / 48;            // 48 帧一轮：肚子一鼓一鼓地大笑
          const bounce = Math.abs(Math.sin(k * Math.PI * 2));
          const shake = Math.sin(k * Math.PI * 4);
          v.expr = 'happy'; v.mouth = 0.8 + 0.2 * bounce;
          v.bob = -bounce * 11; v.rot = -0.08 + shake * 0.045; v.jx = Math.sin(wt * 0.9) * 1.6;
          v.sx = 1 - (0.5 - bounce) * 0.05; v.sy = 1 + (0.5 - bounce) * 0.06;
          if (f.ch.id === 'gou') {
            // 奶狗：抬起前爪一下一下拍地，头跟着点
            v.armF = 0.55 + bounce * 0.35; v.armB = 0.4;
            v.rot = -0.05 + shake * 0.04;
          } else {
            // 其余角色：双手高举着笑得直抖
            v.armF = -0.82 + shake * 0.2; v.armB = -0.86 - shake * 0.2;
          }
        }
        break;
      }
      case 'intro':
        v.bob = Math.sin(t * 0.1 + f.side) * 2; v.mouth = 0.4;
        break;
      case 'attack':
        applyAttackVisual(f, v);
        break;
      default: break;
    }
    if (f.lowProfile) { v.sy *= 0.72; v.sx *= 1.08; }
    return v;
  }

  function applyAttackVisual(f, v) {
    const m = f.move; if (!m) return;
    const t = f.atkT != null ? f.atkT : f.moveFrame;
    const pose = m.pose || 'punch';
    const first = m.hits[0], last = m.hits[m.hits.length - 1];
    const start = first ? first.start : Math.round(m.total * 0.35);
    const end = last ? last.end : Math.round(m.total * 0.65);
    const wind = t < start, hit = t >= start && t < end;
    const prog = hit ? clamp((t - start) / Math.max(1, end - start), 0, 1) : 0;
    v.expr = 'angry'; v.mouth = 0.68;
    switch (pose) {
      case 'punch': v.armF = wind ? -0.15 : hit ? 1 : 0.55; v.armB = -0.25; v.rot = wind ? -0.04 : hit ? 0.07 : 0.02; break;
      case 'punchB': v.armF = -0.2; v.armB = wind ? -0.2 : hit ? 1 : 0.5; v.rot = hit ? -0.08 : 0.02; break;
      case 'kick':
        v.armF = -0.25; v.armB = 0.35; v.rot = wind ? -0.1 : hit ? 0.16 : 0.05;
        v.kick = wind ? 0.2 : hit ? 1 : 0.4;
        break;
      case 'spin':
        v.armF = hit ? 1 : -0.35; v.armB = -0.6; v.rot = hit ? prog * Math.PI * 2 : 0; v.mouth = 0.9;
        v.air = hit; break;
      case 'slam':
        v.armF = wind ? -0.9 : hit ? 0.95 : 0.5; v.armB = wind ? -0.9 : hit ? 0.9 : 0.4;
        v.sy = wind ? 1.08 : hit ? 0.86 : 0.96; v.sx = wind ? 0.95 : hit ? 1.09 : 1; v.mouth = 0.86;
        break;
      case 'roll':
        v.rolling = true; v.spinAngle = (t / m.total) * Math.PI * 2 * 2.2; v.rolling = true;
        v.expr = 'happy'; v.mouth = 0.66; break;
      case 'dash':
        v.sx = 1.15; v.sy = 0.82; v.rot = 0.34; v.armF = -0.3; v.armB = -0.7; v.mouth = 0.6; break;
      case 'shoot':
        v.armF = wind ? -0.25 : hit ? 1 : 0.6; v.armB = 0.35; v.rot = -0.05; break;
      case 'swing':
        v.armF = wind ? -0.4 : hit ? 1 : 0.5; v.armB = 0.2; v.rot = wind ? -0.1 : hit ? 0.1 : 0.02; break;
      case 'scoop':
        v.armF = wind ? -0.35 : hit ? 0.95 : 0.45; v.armB = wind ? -0.3 : hit ? 0.9 : 0.3;
        v.rot = wind ? -0.14 : hit ? 0.12 : 0.02; v.kick = hit ? 0.85 : 0.2; break;
      case 'cast':
        v.armF = wind ? -0.35 : hit ? -0.85 : -0.2; v.armB = wind ? -0.35 : hit ? -0.85 : -0.2;
        v.sy = hit ? 1.06 : 1; v.mouth = 0.82; break;
      case 'grab':
        v.armF = wind ? 0.1 : hit ? 1 : 0.7; v.armB = wind ? 0.1 : hit ? 0.95 : 0.6;
        v.rot = wind ? -0.06 : hit ? 0.17 : 0.05; v.mouth = 0.9; break;
      case 'rush':
        v.armF = 0.55 + Math.sin(t * 2.0) * 0.5; v.armB = 0.45 - Math.sin(t * 2.0) * 0.42;
        v.rot = 0.12; v.mouth = 0.96; v.expr = 'happy'; break;
      case 'place':
        v.armF = wind ? -0.2 : hit ? 0.8 : 0.5; v.armB = 0.1; v.rot = 0.08; break;
      case 'paw':
        v.armF = wind ? -0.1 : hit ? 0.95 : 0.5; v.armB = -0.1; v.rot = hit ? 0.08 : 0; break;
      case 'bite':
        v.armF = 0.2; v.armB = 0.2; v.rot = wind ? -0.1 : hit ? 0.2 : 0.05; v.mouth = 1; break;
      case 'headbutt':
        v.armF = -0.2; v.armB = -0.2; v.rot = wind ? -0.16 : hit ? 0.28 : 0.05; v.sy = hit ? 0.9 : 1; break;
      case 'scratch':
        v.armF = wind ? -0.15 : hit ? 1 : 0.45; v.armB = wind ? 0.1 : hit ? 0.85 : 0.35; v.rot = hit ? 0.08 : 0; break;
      case 'item':
        v.armF = wind ? -0.4 : hit ? 0.9 : 0.5; v.armB = 0.1; break;
      case 'summon':
        v.armF = wind ? -0.3 : hit ? 0.65 : 0.2; v.armB = wind ? -0.3 : hit ? 0.65 : 0.2; v.rot = 0.05; break;
      case 'fireball':
        if (hit && t <= 48) {
          v.rolling = true; v.fireball = true; v.spinAngle = (t - 22) * 0.62 + 1;
          v.expr = 'angry'; v.mouth = 0.72; v.armF = 0.2; v.armB = 0.2; v.rot = 0;
        } else if (wind) {
          v.expr = 'angry'; v.mouth = 0.55; v.armF = -0.35; v.armB = -0.3; v.rot = -0.08; v.sy = 0.94; v.sx = 1.06;
        } else { v.armF = 0.2; v.armB = 0.1; v.rot = 0.04; }
        break;
      case 'drill':
        if (hit && t <= 46) {
          v.rolling = true; v.vortex = true; v.spinAngle = t * 0.9;
          v.expr = 'angry'; v.mouth = 0.7; v.armF = 0.5; v.armB = 0.5; v.rot = 0;
        } else if (wind) {
          v.expr = 'angry'; v.mouth = 0.6; v.armF = -0.2; v.armB = -0.2; v.rot = -0.06; v.sx = 1.05; v.sy = 0.93;
        } else { v.armF = 0.2; v.armB = 0.15; }
        break;
      case 'breathe':
        if (wind) {
          v.expr = 'angry'; v.mouth = 0.46; v.armF = -0.3; v.armB = -0.3; v.rot = -0.1; v.sy = 1.04;
        } else if (hit && t < 46) {
          v.expr = 'angry'; v.mouth = 1; v.armF = 0.15; v.armB = 0.1; v.rot = 0.1 + Math.sin(t * 1.4) * 0.015; v.sx = 1.05;
        } else { v.expr = 'happy'; v.mouth = 0.8; v.armF = 0.1; v.armB = 0.1; }
        break;
      default: break;
    }
    // 奥义专属姿态覆盖（奶蛋聚光推球 / 奶粉聚气推掌）
    if (m.id === 'dan_ult') {
      if (t < 24) { v.expr = 'angry'; v.mouth = 0.5; v.armF = -0.9; v.armB = -0.9; v.rot = -0.05; v.sy = 1.05; v.sx = 0.97; }
      else { v.expr = 'angry'; v.mouth = 0.9; v.armF = 1; v.armB = 0.86; v.rot = 0.1; v.sx = 1.06; v.sy = 0.97; }
    } else if (m.id === 'fen_ult') {
      if (t < 30) { v.expr = 'angry'; v.mouth = 0.55; v.armF = -0.92; v.armB = -0.92; v.rot = -0.06; v.sy = 1.05; }
      else if (t < 52) { v.expr = 'angry'; v.mouth = 0.95; v.armF = 1; v.armB = 0.9; v.rot = 0.12; v.sx = 1.06; }
      else { v.expr = 'normal'; v.mouth = 0.35; v.armF = 0.2; v.armB = 0.15; v.rot = 0; }
    }
    v.armF = clamp(v.armF, -1, 1); v.armB = clamp(v.armB, -1, 1);
  }

  // ---------- 预警 ----------
  function drawWarn(ctx, f, battle) {
    const w = f.warn;
    const prog = clamp((battle.frame - w.start) / w.dur, 0, 1);
    const sc = ART[f.ch.id].scale;
    const cy = f.y - ART[f.ch.id].H * sc - 52;
    const pulse = 1 + Math.sin(battle.frame * 0.75) * 0.09;
    ctx.save();
    const rr = 22 * pulse;
    fillEll(ctx, f.x, cy, rr, rr, '#e63946', '#ffffff', 4);
    fillRR(ctx, f.x - 3.5, cy - 11, 7, 14, 3, '#ffffff');
    fillEll(ctx, f.x, cy + 9, 3.8, 3.8, '#ffffff');
    const label = w.label + ' · 不可防御 / 不可脱壳';
    ctx.font = '700 15px ' + FONT;
    const tw = ctx.measureText(label).width + 24;
    fillRR(ctx, f.x - tw / 2, cy + 28, tw, 25, 12, 'rgba(230,57,70,0.94)', '#ffffff', 2);
    txt(ctx, label, f.x, cy + 41, '700 15px ' + FONT, '#ffffff', 'center', 'middle');
    fillRR(ctx, f.x - 36, cy - 36, 72, 8, 4, 'rgba(60,30,30,0.55)');
    fillRR(ctx, f.x - 34, cy - 34, 68 * (1 - prog), 4, 2, '#ffd166');
    ctx.restore();
  }

  // 奶蛙奥义·滚烫奶球：火焰光环 + 拖尾
  function drawFireHalo(ctx, f, battle, sc, Hh) {
    const t = battle.frame, cx = f.x, cy = f.y - Hh * 0.48, dir = f.facing;
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const yy = cy - 26 + i * 13 + Math.sin(t * 0.9 + i) * 3;
      ctx.globalAlpha = 0.45; ctx.strokeStyle = i % 2 ? '#ffd166' : '#ff9d3a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - dir * (30 + i * 5), yy); ctx.lineTo(cx - dir * (92 + i * 10 + Math.sin(t + i) * 8), yy); ctx.stroke();
    }
    const R = 56 * sc;
    const g = ctx.createRadialGradient(cx, cy, R * 0.25, cx, cy, R * 1.35);
    g.addColorStop(0, 'rgba(255,246,190,0.95)'); g.addColorStop(0.55, 'rgba(255,180,60,0.85)'); g.addColorStop(0.8, 'rgba(255,110,30,0.55)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.35, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = t * 0.25 + i * Math.PI / 4;
      const rr = R * (0.92 + Math.sin(t * 0.5 + i * 2.1) * 0.12);
      const fx2 = cx + Math.cos(a) * rr, fy2 = cy + Math.sin(a) * rr * 0.9;
      const fl = 16 + Math.sin(t * 0.8 + i) * 6;
      const fg = ctx.createRadialGradient(fx2, fy2, 1, fx2, fy2, fl);
      fg.addColorStop(0, 'rgba(255,240,160,0.9)'); fg.addColorStop(0.6, 'rgba(255,150,40,0.7)'); fg.addColorStop(1, 'rgba(255,100,20,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(fx2, fy2, fl, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // 奶蛙奥义：角色外的半透明烈焰外罩（叠在角色上，形成“滚烫奶球”）
  function drawFireShell(ctx, f, battle, sc, Hh) {
    const t = battle.frame, cx = f.x, cy = f.y - Hh * 0.48, R = 46 * sc;
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, R * 0.35, cx, cy, R * 1.28);
    g.addColorStop(0, 'rgba(255,240,170,0)'); g.addColorStop(0.62, 'rgba(255,196,70,0.62)'); g.addColorStop(0.85, 'rgba(255,120,35,0.72)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.28, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const a = t * 0.35 + i * Math.PI * 2 / 9;
      const bx = cx + Math.cos(a) * R * 0.94, by = cy + Math.sin(a) * R * 0.94;
      const tx = cx + Math.cos(a + 0.35) * R * 1.28, ty = cy + Math.sin(a + 0.35) * R * 1.22;
      ctx.strokeStyle = i % 2 ? 'rgba(255,224,120,0.85)' : 'rgba(255,140,50,0.8)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx + Math.cos(a - 0.2) * R * 1.3, cy + Math.sin(a - 0.2) * R * 1.25, tx, ty); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,250,220,0.7)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, -2.5, -1.1); ctx.stroke();
    ctx.restore();
  }
  // 奶鼠奥义·奶鼠旋风钻：金色旋风环 + 风切线
  function drawVortexFx(ctx, f, battle, sc, Hh) {
    const t = battle.frame, cx = f.x, cy = f.y - Hh * 0.46, dir = f.facing;
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const yy = cy - 30 + i * 20 + Math.sin(t * 0.9 + i * 1.4) * 4;
      const rx = (60 + i * 10) * sc, ry = 15 * sc;
      ctx.globalAlpha = 0.75 - i * 0.1;
      ctx.strokeStyle = i % 2 ? '#fff3b0' : '#ffcf4a'; ctx.lineWidth = 4 - i * 0.5; ctx.lineCap = 'round';
      const off = t * 0.45 + i;
      ctx.beginPath(); ctx.ellipse(cx + Math.sin(t * 0.5 + i) * 4, yy, rx, ry, 0.12 * Math.sin(off), off, off + Math.PI * 1.25); ctx.stroke();
    }
    for (let i = 0; i < 4; i++) {
      const yy = cy - 30 + i * 22;
      ctx.globalAlpha = 0.4; ctx.strokeStyle = '#fffbe0'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cx - dir * 34, yy); ctx.lineTo(cx - dir * (78 + i * 8 + (t * 5 % 24)), yy + 2); ctx.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const a = t * 0.5 + i * 1.3;
      fillEll(ctx, cx + Math.cos(a) * (40 + i * 4) * sc, cy + Math.sin(a * 1.4) * 28 * sc, 3.5, 3.5, 'rgba(255,230,130,0.9)');
    }
    ctx.restore();
  }

  // ---------- 单个斗士 ----------
  function drawFighter(ctx, f, battle) {
    const ch = f.ch;
    const sc = ART[ch.id].scale;
    const Hh = ART[ch.id].H * sc;
    const airH = Math.max(0, GY - f.y);
    // 影子
    ctx.save();
    ctx.fillStyle = 'rgba(110,70,50,' + Math.max(0.06, 0.2 - airH * 0.0007).toFixed(3) + ')';
    ellPath(ctx, f.x, GY + 7, Math.max(13, 31 * sc - airH * 0.035), 8 * sc); ctx.fill();
    ctx.restore();

    // 保护罩
    if (f.protectFlash > 0) {
      ctx.save();
      const k = Math.min(1, f.protectFlash / 20);
      ctx.globalAlpha = 0.4 + 0.5 * k;
      ellPath(ctx, f.x, f.y - Hh * 0.5, 62 * sc, Hh * 0.64);
      ctx.fillStyle = 'rgba(255,236,150,0.22)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,214,90,0.92)'; ctx.lineWidth = 4; ctx.stroke();
      ellPath(ctx, f.x, f.y - Hh * 0.5, 54 * sc, Hh * 0.57);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    // 发酵粉光环
    if (f.buffs.yeast > 0) {
      const t = battle.frame;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,196,60,0.78)'; ctx.lineWidth = 3.5;
      ellPath(ctx, f.x, GY + 6, 40 * sc + Math.sin(t * 0.2) * 4, 11); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const a = t * 0.06 + i * 2.1;
        fillEll(ctx, f.x + Math.cos(a) * 38 * sc, GY - 16 - ((t * 1.2 + i * 40) % 72), 3.5, 3.5, '#ffd166');
      }
      ctx.restore();
    }
    // 奶鼠 5 层光环
    if (ch.id === 'shu' && f.stacks >= 5) {
      const t = battle.frame;
      ctx.save();
      const pr2 = 1 + Math.sin(t * 0.3) * 0.06;
      ctx.strokeStyle = 'rgba(255,110,160,' + (0.55 + Math.sin(t * 0.35) * 0.25).toFixed(2) + ')';
      ctx.lineWidth = 4;
      ellPath(ctx, f.x, f.y - Hh * 0.42, 46 * sc * pr2, 60 * sc * pr2); ctx.stroke();
      ellPath(ctx, f.x, GY + 6, 40 * sc, 10); ctx.stroke();
      ctx.globalAlpha = 0.65;
      for (let i = 0; i < 3; i++) {
        fillEll(ctx, f.x + (i - 1) * 24 * sc, f.y - Hh - 12 - ((t * 1.4 + i * 17) % 26), 5, 9, '#ff8fb3');
      }
      ctx.restore();
    }

    // 角色：写实序列帧素材 + 程序化补间（idle/run/jump/attack/hit/ultimate + 派生防御/落地/胜利等）
    drawFighterSprite(ctx, f, battle);

    // 奶盖护盾泡
    if (f.shield > 0) {
      const t = battle.frame;
      ctx.save();
      const cy = f.y - Hh * 0.48, rx = 45 * sc + 4, ry = Hh * 0.6 + 6;
      const sg = ctx.createRadialGradient(f.x, cy, 8, f.x, cy, ry);
      sg.addColorStop(0, 'rgba(170,240,225,0.04)'); sg.addColorStop(0.72, 'rgba(130,225,208,0.18)'); sg.addColorStop(1, 'rgba(215,252,246,0.58)');
      ctx.globalAlpha = 0.82 + 0.14 * Math.sin(t * 0.22 + f.side * 2);
      ellPath(ctx, f.x, cy, rx + Math.sin(t * 0.16 + f.side) * 2, ry); ctx.fillStyle = sg; ctx.fill();
      ctx.strokeStyle = 'rgba(225,253,248,0.92)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.globalAlpha = 0.6; ctx.strokeStyle = '#8fe3d2'; ctx.lineWidth = 1.6;
      ellPath(ctx, f.x, cy, rx - 5, ry - 6); ctx.stroke();
      ctx.restore();
      txt(ctx, '奶盖盾 ' + Math.ceil(f.shield), f.x, f.y - Hh - 14, '900 14px ' + FONT, '#17806f', 'center', 'middle', '#ffffff', 4.5);
    }
    // 辣椒奶火辣特效
    if (f.buffs.spicy > 0) {
      const t = battle.frame;
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const a = t * 0.08 + i * 1.26;
        const fx2 = f.x + Math.cos(a) * 32 * sc, fy2 = f.y - 24 - ((t * 1.5 + i * 31) % (Hh * 0.85));
        fillEll(ctx, fx2, fy2, 4.2 + (i % 2) * 2, 7 + (i % 3) * 2.2, i % 2 ? 'rgba(255,107,74,0.85)' : 'rgba(255,186,84,0.85)');
        fillEll(ctx, fx2, fy2 + 2, 2.2, 3.6, 'rgba(255,236,170,0.9)');
      }
      ctx.restore();
    }

    // 头顶层数泡
    if (ch.id === 'shu' && f.stacks > 0) {
      for (let i = 0; i < 5; i++) {
        const px = f.x - 28 + i * 14, py = f.y - Hh - 26 + Math.sin(battle.frame * 0.1 + i) * 2;
        fillEll(ctx, px, py, 5, 5, i < f.stacks ? '#ff6f98' : 'rgba(255,255,255,0.55)', '#ffffff', 2);
      }
    }
    // 规则改写标记
    if (f.rules.noSub > 0) {
      const label = '规则改写 · 禁奶遁 ' + Math.ceil(f.rules.noSub / 60) + 's';
      ctx.save();
      ctx.font = '700 15px ' + FONT;
      const tw = ctx.measureText(label).width + 22;
      fillRR(ctx, f.x - tw / 2, f.y - Hh - 56, tw, 24, 12, 'rgba(50,120,160,0.9)', 'rgba(255,255,255,0.85)', 2);
      txt(ctx, label, f.x, f.y - Hh - 44, '700 15px ' + FONT, '#ffffff', 'center', 'middle');
      ctx.restore();
    }
    // 蛋壳计时
    if (ch.id === 'dan' && !f.hasShell) {
      ctx.save();
      fillRR(ctx, f.x - 28, f.y - Hh - 32, 56, 10, 5, 'rgba(60,40,30,0.5)');
      fillRR(ctx, f.x - 26, f.y - Hh - 30, 52 * clamp(f.shellTimer / 360, 0, 1), 6, 3, '#f5d98a');
      ctx.restore();
    }
    if (f.warn) drawWarn(ctx, f, battle);
  }

  // ---------- 胜利方「大笑」特效 ----------
  function drawWinLaughFx(ctx, f, battle) {
    const t = battle.frame;
    const sc = ART[f.ch.id].scale, Hh = ART[f.ch.id].H * sc;
    ctx.save();
    // 笑气光环
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.22);
    ctx.globalAlpha = 0.22 + pulse * 0.12;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 5;
    ellPath(ctx, f.x, f.y - Hh * 0.5, 58 * sc + pulse * 6, Hh * 0.68 + pulse * 5); ctx.stroke();
    ctx.globalAlpha = 1;
    // 三个「哈哈哈」错开往上飘
    for (let i = 0; i < 3; i++) {
      const k = ((t * 0.85 + i * 17) % 51) / 51;
      const a = Math.sin(Math.min(1, k * 1.15) * Math.PI);
      if (a <= 0.03) continue;
      const off = i === 0 ? f.facing * 44 : (i === 1 ? -f.facing * 50 : 0);
      const px = f.x + off + Math.sin((t + i * 23) * 0.17) * 7;
      const py = f.y - Hh - 24 - k * 50 - i * 5;
      ctx.globalAlpha = Math.min(1, a * 1.25);
      txt(ctx, '哈哈哈', px, py, '900 ' + (21 + i * 2) + 'px ' + FONT, i === 1 ? '#c95578' : '#e0533c', 'center', 'middle', '#ffffff', 5);
    }
    // 笑出来的泪花
    for (let i = 0; i < 2; i++) {
      const k = ((t + i * 13) % 30) / 30;
      const sx = f.x + f.facing * 10, sy = f.y - Hh * 0.74;
      const dx = (i === 0 ? 1 : -1) * f.facing * (12 + k * 42);
      const dy = -Math.sin(k * Math.PI) * 20 + k * k * 30;
      ctx.globalAlpha = (1 - k) * 0.95;
      fillEll(ctx, sx + dx, sy + dy, 4.3, 5.4, '#8fd8f2', '#ffffff', 2.2);
    }
    ctx.restore();
  }

  // ---------- 立牌 / 领域 / 实体 ----------
  function drawMarkers(ctx, battle) {
    for (let s = 0; s < 2; s++) {
      const f = battle.fighters[s];
      if (!f || !f.marker) continue;
      const t = battle.frame;
      const x = f.marker.x, wob = Math.sin(t * 0.07 + s) * 0.05;
      ctx.save();
      ctx.translate(x, GY + 4);
      ctx.rotate(wob);
      fillEll(ctx, 0, 0, 24, 6, 'rgba(110,70,50,0.16)');
      fillRR(ctx, -4, -62, 8, 62, 4, '#c9a06a', '#8a6a3a', 2.5);
      // 牌面
      fillRR(ctx, -25, -112, 50, 52, 10, '#fffbee', '#b8963f', 3.2);
      // 小奶蛙脸（奶黄色圆脸 + 黑豆眼）
      fillEll(ctx, 0, -88, 15, 14, '#ffe066', '#b5892a', 2.4);
      fillEll(ctx, -5.5, -91, 2.8, 3, '#2a2018');
      fillEll(ctx, 5.5, -91, 2.8, 3, '#2a2018');
      ctx.strokeStyle = '#8a6a22'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, -85, 5.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.restore();
    }
  }

  function drawFields(ctx, battle) {
    for (let i = 0; i < battle.entities.length; i++) {
      const e = battle.entities[i];
      if (e.type !== 'field') continue;
      const x = e.x, hw = e.w / 2;
      const k = clamp(e.life / 30, 0, 1);
      const t = battle.frame;
      ctx.save();
      ctx.globalAlpha = 0.9 * k;
      if (e.kind === 'brew') {
        ctx.fillStyle = 'rgba(207,238,255,0.88)';
        ctx.beginPath(); ctx.moveTo(x - hw, GY + 10);
        for (let px = -hw; px <= hw; px += 16) ctx.lineTo(x + px, GY + 4 + Math.sin(px * 0.045 + t * 0.09) * 3);
        ctx.quadraticCurveTo(x + hw, GY + 22, x + hw * 0.9, GY + 15);
        ctx.quadraticCurveTo(x, GY + 26, x - hw * 0.9, GY + 15);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(140,200,235,0.85)'; ctx.lineWidth = 2.5; ctx.stroke();
        // 泡泡
        for (let b = 0; b < 4; b++) {
          const bx = x + ((pr(b * 3.1 + 1) - 0.5) * e.w * 0.8);
          const life = ((t * 0.03 + b * 0.37) % 1);
          ctx.globalAlpha = (1 - life) * 0.8 * k;
          fillEll(ctx, bx, GY - 2 - life * 36, 5 + (b % 2) * 2, 5 + (b % 2) * 2, 'rgba(255,255,255,0.75)', 'rgba(150,205,235,0.9)', 2);
        }
      } else {
        ctx.fillStyle = 'rgba(214,176,116,0.92)';
        ctx.beginPath(); ctx.ellipse(x, GY + 12, hw, 20, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(150,110,56,0.9)'; ctx.lineWidth = 3.2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,246,224,0.55)';
        ctx.beginPath(); ctx.ellipse(x - hw * 0.25, GY + 6, hw * 0.4, 6, -0.05, 0, Math.PI * 2); ctx.fill();
        // 黏稠拉丝与小气泡
        for (let b = 0; b < 5; b++) {
          const bx = x + ((pr(b * 2.3 + 4) - 0.5) * e.w * 0.84);
          const kk = ((t * 0.018 + b * 0.27) % 1);
          ctx.globalAlpha = (1 - kk) * 0.7 * k;
          fillEll(ctx, bx, GY + 2 - kk * 22, 4 + (b % 2) * 2, 4.5 + (b % 2) * 2, 'rgba(255,243,214,0.85)', 'rgba(160,118,58,0.8)', 1.8);
        }
        ctx.globalAlpha = 0.86 * k;
        txt(ctx, '黏稠奶渍 · 减速 55%', x, GY - 14, '800 13px ' + FONT, '#7a551f', 'center', 'middle', '#fff8e8', 3.5);
      }
      ctx.restore();
    }
  }

  // 奶蛋奥义·大光球
  function drawSunProj(ctx, e) {
    const t = e.t, R = e.w * 0.5, dir = e.vx >= 0 ? 1 : -1;
    ctx.save();
    let g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.55);
    g.addColorStop(0, 'rgba(255,247,200,0.95)'); g.addColorStop(0.5, 'rgba(255,210,74,0.55)'); g.addColorStop(1, 'rgba(255,190,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.55, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.rotate(t * 0.06);
    ctx.fillStyle = 'rgba(255,236,150,0.75)';
    for (let i = 0; i < 10; i++) {
      ctx.rotate(Math.PI / 5);
      ctx.beginPath(); ctx.moveTo(R * 0.8, -4); ctx.lineTo(R * (1.42 + Math.sin(t * 0.4 + i) * 0.08), 0); ctx.lineTo(R * 0.8, 4); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    for (let k = 1; k <= 4; k++) { ctx.globalAlpha = 0.3 - k * 0.06; fillEll(ctx, -k * 24 * dir, Math.sin(t * 0.4 + k) * 4, R * (0.8 - k * 0.13), R * (0.8 - k * 0.13), '#ffd24a'); }
    ctx.globalAlpha = 1;
    g = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R * 0.95);
    g.addColorStop(0, '#fffdf0'); g.addColorStop(0.35, '#ffe27a'); g.addColorStop(0.8, '#ffc233'); g.addColorStop(1, '#e89a1a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.86, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3; ctx.stroke();
    fillEll(ctx, -R * 0.28, -R * 0.3, R * 0.22, R * 0.16, 'rgba(255,255,255,0.85)');
    ctx.restore();
  }
  // 奶狗奥义·烈火奶弹
  function drawFireballProj(ctx, e) {
    const t = e.t, dir = e.vx >= 0 ? 1 : -1, R = e.h * 0.46;
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const k = i / 9;
      const fx = -dir * (R * 0.5 + i * 15 + Math.sin(t * 0.5 + i) * 4);
      const fy = Math.sin(t * 0.7 + i * 1.3) * (4 + i * 1.6);
      const rr = R * (1.02 - k * 0.72) * (0.9 + Math.sin(t * 0.9 + i) * 0.12);
      const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, rr * 1.5);
      g.addColorStop(0, i < 3 ? 'rgba(255,240,170,0.95)' : 'rgba(255,170,60,0.9)');
      g.addColorStop(0.55, i < 4 ? 'rgba(255,160,50,0.8)' : 'rgba(235,90,25,0.7)');
      g.addColorStop(1, 'rgba(220,70,20,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, fy, rr * 1.5, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 6; i++) {
      const a = -0.9 + i * 0.36 + Math.sin(t * 0.5 + i) * 0.08;
      const bx = Math.cos(a) * R * 1.02 * dir - dir * R * 0.1, by = Math.sin(a) * R * 0.95;
      const tx = bx - dir * (18 + Math.sin(t * 0.8 + i) * 7), ty = by - Math.sin(a) * 10;
      ctx.strokeStyle = i % 2 ? 'rgba(255,215,100,0.85)' : 'rgba(255,140,40,0.8)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo((bx + tx) / 2, (by + ty) / 2 - 6, tx, ty); ctx.stroke();
    }
    const g = ctx.createRadialGradient(-R * 0.25 * dir, -R * 0.25, R * 0.08, 0, 0, R);
    g.addColorStop(0, '#fffce8'); g.addColorStop(0.3, '#ffe27a'); g.addColorStop(0.62, '#ffa63a'); g.addColorStop(1, '#e2541c');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,190,0.8)'; ctx.lineWidth = 3; ctx.stroke();
    fillEll(ctx, -R * 0.3, -R * 0.32, R * 0.2, R * 0.15, 'rgba(255,255,255,0.9)');
    for (let i = 0; i < 5; i++) { const a = t * 0.4 + i * 1.25; fillEll(ctx, Math.cos(a) * R * 1.25 - dir * 12, Math.sin(a) * R * 0.9, 3, 3, 'rgba(255,220,120,0.85)'); }
    ctx.restore();
  }
  // 奶粉奥义·奶油巨掌
  function drawPalmProj(ctx, e) {
    const t = e.t, dir = e.vx >= 0 ? 1 : -1;
    const sc = Math.min(1.12, 0.6 + Math.min(1, t / 7) * 0.52);
    ctx.save(); ctx.scale(dir, 1);
    for (let k = 0; k < 3; k++) {
      const kk = ((t * 0.09 + k * 0.33) % 1);
      ctx.globalAlpha = (1 - kk) * 0.6;
      ctx.strokeStyle = '#ffc2d8'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.ellipse(-70 - kk * 44, 0, 20, 66 * (1 - kk * 0.3), 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const halo = ctx.createRadialGradient(0, 0, 20, 0, 0, 112);
    halo.addColorStop(0, 'rgba(255,220,235,0.85)'); halo.addColorStop(0.55, 'rgba(255,160,200,0.45)'); halo.addColorStop(1, 'rgba(255,140,190,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, 112, 0, Math.PI * 2); ctx.fill();
    ctx.scale(sc, sc);
    const palmG = ctx.createLinearGradient(-40, -50, 30, 50);
    palmG.addColorStop(0, '#fff4f8'); palmG.addColorStop(0.4, '#ffc6da'); palmG.addColorStop(0.8, '#ff93bd'); palmG.addColorStop(1, '#e4689a');
    ctx.fillStyle = palmG; ctx.strokeStyle = '#d95f91'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    const fingers = [[-10, -46, 15, 34, 0.1], [10, -52, 15, 38, 0.03], [30, -44, 15, 36, -0.06], [48, -26, 14, 32, -0.2]];
    for (let fi = 0; fi < fingers.length; fi++) {
      const fp = fingers[fi];
      ctx.save(); ctx.translate(fp[0] + 6, fp[1]); ctx.rotate(fp[4]);
      ctx.beginPath(); ctx.ellipse(0, -fp[3] * 0.35, fp[2], fp[3] * 0.72, 0, 0, Math.PI * 2); ctx.fillStyle = palmG; ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.ellipse(0, 4, 46, 44, 0.12, 0, Math.PI * 2); ctx.fillStyle = palmG; ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(14, 44); ctx.rotate(-0.55);
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 26, 0, 0, Math.PI * 2); ctx.fillStyle = palmG; ctx.fill(); ctx.stroke();
    ctx.restore();
    const pg = ctx.createRadialGradient(-8, -6, 2, 0, 4, 26);
    pg.addColorStop(0, 'rgba(255,255,250,0.95)'); pg.addColorStop(1, 'rgba(255,236,244,0.35)');
    ctx.fillStyle = pg; ctx.beginPath(); ctx.ellipse(0, 4, 23, 21, 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(-16, -18, 14, 7, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // ---------- 奶伴绘制（奶猫 / 小奶狗 / 奶燕 / 奶熊） ----------
  function drawPet(ctx, e, battle) {
    const kind = e.kind || 'cat';
    const dir = e.face || (e.vx >= 0 ? 1 : -1);
    const t = e.t || 0;
    if (kind === 'pup') {
      // 小奶狗：奶黄小狗一路狂奔，咬人
      ctx.save(); ctx.translate(e.x, GY);
      fillEll(ctx, 0, 4, 21, 5, 'rgba(110,70,50,0.16)');
      ctx.scale(dir, 1);
      const bob = Math.abs(Math.sin(t * 0.85)) * 4;
      ctx.translate(0, -bob);
      // 尾巴
      ctx.strokeStyle = '#a9772f'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-16, -24); ctx.quadraticCurveTo(-30, -32 + Math.sin(t * 1.2) * 4, -27, -40); ctx.stroke();
      ctx.strokeStyle = '#f5c866'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-16, -24); ctx.quadraticCurveTo(-30, -32 + Math.sin(t * 1.2) * 4, -27, -40); ctx.stroke();
      // 身体
      fillEll(ctx, -2, -22, 18, 12, '#f5c866', '#a9772f', 3);
      fillEll(ctx, -1, -18, 10, 7, 'rgba(255,246,220,0.7)');
      // 奔跑的腿
      for (let i = 0; i < 2; i++) {
        const sw = Math.sin(t * 1.15 + i * Math.PI) * 4;
        fillEll(ctx, -10 + i * 17 + sw, -8, 4.5, 7, '#eeb64e', '#a9772f', 2.4);
      }
      // 头
      fillEll(ctx, 13, -34, 12, 11, '#f5c866', '#a9772f', 3);
      // 垂耳
      ctx.save(); ctx.translate(6, -38); ctx.rotate(-0.5 + Math.sin(t * 0.9) * 0.12);
      fillEll(ctx, 0, 5, 5, 9, '#c98f3f', '#8f6426', 2.2); ctx.restore();
      // 嘴 / 鼻 / 眼
      fillEll(ctx, 24, -32, 4.5, 3.4, '#fff3d6', '#a9772f', 1.8);
      fillEll(ctx, 27.5, -33, 2.2, 2, '#3a2a20');
      fillEll(ctx, 17, -37, 2.4, 2.6, '#2a2018');
      fillEll(ctx, 18.2, -38.2, 0.9, 0.9, '#ffffff');
      // 张嘴咬
      ctx.strokeStyle = '#c0503a'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(24, -29); ctx.lineTo(28, -27); ctx.stroke();
      ctx.restore();
    } else if (kind === 'bird') {
      // 奶燕：贴着地面疾飞、左右折返啄击
      ctx.save(); ctx.translate(e.x, e.y);
      fillEll(ctx, 0, GY - e.y + 8, 18, 4, 'rgba(110,70,50,0.12)');
      // 身后速度线
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const ly = -10 + i * 9, lx = -dir * (22 + ((t * 4 + i * 11) % 18));
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx - dir * 14, ly); ctx.stroke();
      }
      ctx.scale(dir, 1);
      // 翅膀（上下扑扇）
      const flap = Math.sin(t * 1.15) * 0.55;
      for (let i = 0; i < 2; i++) {
        ctx.save(); ctx.translate(-2, -3); ctx.rotate((i === 0 ? -0.65 - flap : -0.15 + flap * 0.6));
        ellPath(ctx, 0, -12, 7.5, 17); ctx.fillStyle = i === 0 ? 'rgba(170,224,250,0.95)' : '#6fb8e8'; ctx.fill();
        ctx.strokeStyle = '#3f88b5'; ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();
      }
      // 尾羽（分叉）
      ctx.fillStyle = '#6fb8e8'; ctx.strokeStyle = '#3f88b5'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-27, -7); ctx.lineTo(-19, 2); ctx.lineTo(-27, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      // 身体 + 白肚皮
      fillEll(ctx, 0, 0, 17, 10.5, '#7fc4ee', '#3f88b5', 2.6);
      fillEll(ctx, 3, 4, 11, 6, 'rgba(255,255,255,0.85)');
      fillEll(ctx, 13, -4, 9, 8.5, '#8fd0f5', '#3f88b5', 2.4);
      // 喙 + 眼
      ctx.fillStyle = '#ffb347'; ctx.strokeStyle = '#c9801f'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(21, -4); ctx.lineTo(31, -2); ctx.lineTo(21, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
      fillEll(ctx, 15, -6, 2.3, 2.5, '#22303a');
      fillEll(ctx, 16, -7.2, 0.9, 0.9, '#ffffff');
      // 脸颊红晕
      fillEll(ctx, 11, -1, 2.6, 1.8, 'rgba(255,150,170,0.7)');
      ctx.restore();
    } else if (kind === 'bear') {
      // 奶熊：圆滚滚的小熊，慢悠悠走上前一掌拍下
      ctx.save(); ctx.translate(e.x, GY);
      fillEll(ctx, 0, 5, 28, 7, 'rgba(110,70,50,0.18)');
      ctx.scale(dir, 1);
      const slam = e.slamT > 0;
      const wob = Math.sin(t * 0.4) * 2;
      const bob = Math.abs(Math.sin(t * 0.4)) * 2.5;
      ctx.translate(0, -bob);
      // 后腿
      fillEll(ctx, -11, -6, 8, 6, '#a9774f', '#744c2c', 2.6);
      fillEll(ctx, 11, -6, 8, 6, '#a9774f', '#744c2c', 2.6);
      // 身体
      fillEll(ctx, 0, -30, 24, 27, '#c9976b', '#744c2c', 3.2);
      fillEll(ctx, 0, -24, 14, 16, 'rgba(255,236,204,0.72)');
      // 手臂：拍下时前伸下压
      const armY = slam ? -24 : -34 + Math.sin(t * 0.4) * 3;
      const armX = slam ? 26 : 20;
      fillEll(ctx, armX, armY, 9, 12, '#b9855a', '#744c2c', 2.8);
      fillEll(ctx, -19, -32 - wob, 8, 11, '#a9774f', '#744c2c', 2.8);
      // 头 + 耳朵
      fillEll(ctx, -13, -66, 7.5, 7.5, '#b9855a', '#744c2c', 2.6);
      fillEll(ctx, 13, -66, 7.5, 7.5, '#b9855a', '#744c2c', 2.6);
      fillEll(ctx, 0, -56, 17, 15.5, '#c9976b', '#744c2c', 3);
      fillEll(ctx, 3, -52, 9.5, 7.5, '#f5e2c4', '#a9774f', 2);
      fillEll(ctx, 5, -55, 3, 2.4, '#3a2a20');
      ctx.strokeStyle = '#6b4a2c'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(5, -52); ctx.lineTo(5, -49.5); ctx.moveTo(1.5, -48.5); ctx.quadraticCurveTo(5, -45.5, 8.5, -48.5); ctx.stroke();
      fillEll(ctx, -6, -59, 2.4, 2.7, '#2a2018'); fillEll(ctx, 12, -59, 2.4, 2.7, '#2a2018');
      fillEll(ctx, -5.2, -60, 0.9, 0.9, '#ffffff'); fillEll(ctx, 12.8, -60, 0.9, 0.9, '#ffffff');
      fillEll(ctx, -4, -54, 3, 2, 'rgba(255,150,150,0.55)'); fillEll(ctx, 14, -54, 3, 2, 'rgba(255,150,150,0.55)');
      // 拍击尘土（拍下瞬间）
      if (slam) {
        ctx.strokeStyle = 'rgba(255,240,210,0.9)'; ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) { const a = -0.5 + i * 0.5; ctx.beginPath(); ctx.arc(30, -4, 12 + i * 5, -Math.PI * 0.75, -Math.PI * 0.2); ctx.stroke(); }
      }
      ctx.restore();
    } else {
      // 奶猫：奶黄色坐姿小猫（尖耳、黑豆眼、小短尾），追上对手连抓
      const bodyC = '#f0dd96', shade = '#d6bf72', ol = '#9a8342';
      ctx.save(); ctx.translate(e.x, GY);
      fillEll(ctx, 0, 4, 21, 5, 'rgba(110,70,50,0.16)');
      ctx.scale(dir, 1);
      const bob = Math.abs(Math.sin(t * 0.65)) * 4;
      const hop = Math.abs(Math.sin(t * 0.65)) * 5;
      ctx.translate(0, -hop);
      // 小短尾
      const tw = Math.sin(t * 0.65) * 4;
      ctx.strokeStyle = ol; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-15, -7 - hop * 0.3); ctx.quadraticCurveTo(-32, -4, -29 + tw, -21); ctx.stroke();
      ctx.strokeStyle = shade; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(-15, -7 - hop * 0.3); ctx.quadraticCurveTo(-32, -4, -29 + tw, -21); ctx.stroke();
      // 身体（坐姿梨形）
      ctx.beginPath();
      ctx.moveTo(0, -42);
      ctx.bezierCurveTo(16, -42, 21, -26, 19, -8);
      ctx.bezierCurveTo(17, -1, -15, -1, -18, -9);
      ctx.bezierCurveTo(-22, -26, -15, -42, 0, -42);
      ctx.closePath();
      ctx.fillStyle = bodyC; ctx.fill(); ctx.strokeStyle = ol; ctx.lineWidth = 3; ctx.stroke();
      fillEll(ctx, 2, -16, 10, 11, 'rgba(255,250,225,0.6)');
      // 尖耳朵
      ctx.fillStyle = bodyC; ctx.strokeStyle = ol; ctx.lineWidth = 2.8; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-15, -40); ctx.lineTo(-13, -54); ctx.lineTo(-3, -44); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, -44); ctx.lineTo(14, -54); ctx.lineTo(16, -39); ctx.closePath(); ctx.fill(); ctx.stroke();
      // 黑豆眼 + 小嘴
      fillEll(ctx, -4, -31, 2.6, 2.8, '#2a2018'); fillEll(ctx, 8, -31, 2.6, 2.8, '#2a2018');
      ctx.strokeStyle = '#6b5a2a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(2, -25, 3, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      // 前爪（交替挥爪）
      const paw = Math.sin(t * 1.1) * 3;
      fillEll(ctx, -6, -3 + paw * 0.4, 5, 3.5, shade, ol, 2);
      fillEll(ctx, 8, -5 - paw * 0.5, 5, 3.5, shade, ol, 2);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawEntitiesFront(ctx, battle) {
    for (let i = 0; i < battle.entities.length; i++) {
      const e = battle.entities[i];
      if (e.type === 'proj') {
        const dir = e.vx >= 0 ? 1 : -1;
        ctx.save(); ctx.translate(e.x, e.y + ((!e.kind || e.kind === 'wave') ? Math.sin(e.t * 0.5) * 2 : 0));
        if (e.kind === 'sun') { drawSunProj(ctx, e); ctx.restore(); continue; }
        if (e.kind === 'fireball') { drawFireballProj(ctx, e); ctx.restore(); continue; }
        if (e.kind === 'palm') { drawPalmProj(ctx, e); ctx.restore(); continue; }
        // 拖尾
        for (let k = 1; k <= 3; k++) {
          ctx.globalAlpha = 0.22 - k * 0.05;
          fillEll(ctx, -dir * k * 16, 2, 22 - k * 4, 16 - k * 3, e.color || '#8fd8f2');
        }
        ctx.globalAlpha = 1;
        const g = ctx.createLinearGradient(0, -24, 0, 24);
        g.addColorStop(0, '#f2fcff'); g.addColorStop(1, e.color || '#8fd8f2');
        // 浪头
        ctx.beginPath(); ctx.moveTo(-26 * dir, 6);
        ctx.quadraticCurveTo(-10 * dir, -26, 20 * dir, -16);
        ctx.quadraticCurveTo(6 * dir, -4, 24 * dir, 10);
        ctx.quadraticCurveTo(4 * dir, 26, -26 * dir, 6);
        ctx.closePath(); ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = '#5fb4d6'; ctx.lineWidth = 3; ctx.stroke();
        fillEll(ctx, -6 * dir, -12, 5, 4, 'rgba(255,255,255,0.85)');
        fillEll(ctx, 8 * dir, 2, 3, 3, 'rgba(255,255,255,0.7)');
        ctx.restore();
      } else if (e.type === 'candy') {
        const big = e.kind === 'bomb';
        ctx.save(); ctx.translate(e.x, e.y);
        if (big) {
          // 炼乳炸弹：金棕色大糖球 + 引信火花
          fillEll(ctx, 0, 0, 13, 12, 'rgba(120,70,20,0.18)');
          ctx.save(); ctx.rotate((e.spin || 0) * 0.5);
          fillEll(ctx, 0, 0, 17, 16, '#e8a33c', '#9a5a1a', 3.2);
          ctx.strokeStyle = 'rgba(255,246,214,0.95)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(0, 0, 8.5, 0.2, 2.6); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 8.5, 3.4, 5.8); ctx.stroke();
          fillEll(ctx, -5, -6, 4, 3, 'rgba(255,255,255,0.65)');
          ctx.restore();
          const fl = 4 + Math.abs(Math.sin((e.t || 0) * 0.9)) * 4;
          ctx.strokeStyle = '#7a4a1a'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(6, -15); ctx.quadraticCurveTo(12, -22, 9, -26); ctx.stroke();
          fillEll(ctx, 9, -28, fl * 0.6, fl * 0.8, '#ffd166'); fillEll(ctx, 9, -28, fl * 0.3, fl * 0.4, '#fff7d6');
        } else {
          ctx.rotate(e.spin || 0);
          fillEll(ctx, 0, 0, 14, 13, '#ff8fb3', '#d6407a', 3);
          ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(0, 0, 7, 0.2, 2.6); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 7, 3.4, 5.8); ctx.stroke();
          // 糖粒闪光
          for (let i = 0; i < 2; i++) fillEll(ctx, -13 + i * 26, -13 + i * 5, 2.2, 2.2, 'rgba(255,236,140,0.9)');
        }
        ctx.restore();
      } else if (e.type === 'pet' || e.type === 'cat') {
        drawPet(ctx, e, battle);
      } else if (e.type === 'shell') {
        const blink = e.timer < 15 ? (Math.sin(battle.frame * 0.9) * 0.3 + 0.7) : 1;
        ctx.save(); ctx.globalAlpha = blink; ctx.translate(e.x, e.y);
        fillEll(ctx, 0, 4, 22, 6, 'rgba(110,70,50,0.16)');
        ctx.beginPath(); ctx.moveTo(-21, 0); ctx.bezierCurveTo(-25, -36, 25, -36, 21, 0); ctx.closePath();
        ctx.fillStyle = '#fff6e0'; ctx.fill(); ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-21, 0);
        ctx.lineTo(-14, -8); ctx.lineTo(-7, -2); ctx.lineTo(0, -9); ctx.lineTo(7, -2); ctx.lineTo(14, -8); ctx.lineTo(21, 0);
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fill();
        ctx.strokeStyle = '#d9b877'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-8, -24); ctx.lineTo(-2, -18); ctx.lineTo(-6, -12); ctx.stroke();
        // 即将爆炸的引信闪光
        if (e.timer < 16) fillEll(ctx, 0, -34, 4, 4, '#ffd166', '#ffffff', 2);
        ctx.restore();
      }
    }
  }

  // ---------- 特效 ----------
  function drawVfx(ctx, battle) {
    const list = battle.vfx;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      const k = clamp(v.life / v.max, 0, 1);
      switch (v.type) {
        case 'spark': {
          const n = 7;
          ctx.save();
          for (let j = 0; j < n; j++) {
            const a = pr(v.seed + j * 3.3) * Math.PI * 2;
            const r0 = v.size * 0.25, r1 = v.size * (0.6 + 0.7 * k);
            ctx.strokeStyle = v.color || '#fff0a0'; ctx.globalAlpha = Math.min(1, k * 1.4); ctx.lineWidth = 2 + 3.5 * k; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(v.x + Math.cos(a) * r0, v.y + Math.sin(a) * r0); ctx.lineTo(v.x + Math.cos(a) * r1, v.y + Math.sin(a) * r1); ctx.stroke();
          }
          ctx.restore();
          break;
        }
        case 'ring': {
          const r = (v.max || 80) * (1 - k * 0.85);
          ctx.save(); ctx.globalAlpha = k * 0.9;
          ctx.strokeStyle = v.color || '#ffffff'; ctx.lineWidth = (v.lw || 4) * (0.4 + 0.6 * k);
          ellPath(ctx, v.x, v.y, r, v.flat ? r * 0.3 : r); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'burst': {
          const r = (v.max || 100) * (0.55 + 0.55 * (1 - k));
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.3);
          starPath(ctx, v.x, v.y, 10, r, r * 0.46, (v.seed || 0) * 0.4);
          ctx.fillStyle = v.color || '#ffe066'; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke();
          starPath(ctx, v.x, v.y, 6, r * 0.58, r * 0.24, (v.seed || 0) * 0.9 + 0.4);
          ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
          ctx.restore();
          break;
        }
        case 'dmg': {
          ctx.save();
          ctx.globalAlpha = Math.min(1, v.life / 12);
          txt(ctx, v.text, v.x, v.y, '900 ' + v.size + 'px ' + FONT, v.color || '#fff', 'center', 'middle', v.outline || '#3a2a20', 5);
          ctx.restore();
          break;
        }
        case 'text': {
          ctx.save();
          ctx.globalAlpha = Math.min(1, v.life / 10);
          txt(ctx, v.text, v.x, v.y, (v.bold ? '900 ' : '700 ') + v.size + 'px ' + FONT, v.color || '#3a2a2a', 'center', 'middle', v.outline || '#ffffff', Math.max(4, v.size * 0.24));
          ctx.restore();
          break;
        }
        case 'block': {
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.5);
          ctx.strokeStyle = '#bfe9ff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(v.x, v.y, 18 + (1 - k) * 16, -0.9, 0.9); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(v.x, v.y, 10 + (1 - k) * 10, -0.7, 0.7); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'slash': {
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.5);
          ctx.strokeStyle = v.color || '#ffffff'; ctx.lineWidth = 5 * k + 2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(v.x - 34 * v.dir, v.y + 26); ctx.quadraticCurveTo(v.x, v.y - 34, v.x + 38 * v.dir, v.y - 30); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(v.x - 30 * v.dir, v.y - 22); ctx.quadraticCurveTo(v.x, v.y + 6, v.x + 30 * v.dir, v.y + 28); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'puff': {
          ctx.save();
          const s = (v.size || 12) * (0.7 + (1 - k) * 0.8);
          ctx.globalAlpha = k * 0.6;
          fillEll(ctx, v.x - s * 0.7, v.y, s * 0.8, s * 0.7, v.color || '#ffffff');
          fillEll(ctx, v.x + s * 0.6, v.y - s * 0.2, s * 0.9, s * 0.8, v.color || '#ffffff');
          fillEll(ctx, v.x, v.y - s * 0.55, s * 0.75, s * 0.65, v.color || '#ffffff');
          ctx.restore();
          break;
        }
        case 'drop': {
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.6);
          fillEll(ctx, v.x, v.y, v.size || 6, (v.size || 6) * 1.15, v.color || '#cdeeff', 'rgba(255,255,255,0.8)', 1.5);
          ctx.restore();
          break;
        }
        case 'heal': {
          ctx.save(); ctx.globalAlpha = k;
          for (let j = 0; j < 4; j++) {
            const a = (1 - k) * 40 + j * 14;
            const px = v.x + (j - 1.5) * 16, py = v.y - 16 - a;
            fillRR(ctx, px - 2.5, py - 8, 5, 16, 2.5, '#7fd86a');
            fillRR(ctx, px - 8, py - 2.5, 16, 5, 2.5, '#7fd86a');
          }
          ctx.restore();
          break;
        }
        case 'fieldpop': {
          const r = (1 - k) * 130 + 20;
          ctx.save(); ctx.globalAlpha = k * 0.8;
          ctx.strokeStyle = v.color || '#cfeeff'; ctx.lineWidth = 6 * k + 2;
          ellPath(ctx, v.x, v.y + 6, r, r * 0.24); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'milkwave': {
          const d = v.dir;
          const span = (1 - k) * 460 + 120;
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.4) * 0.85;
          ctx.fillStyle = '#cdeeff'; ctx.strokeStyle = '#8fd8f2'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(v.x, v.y + 6);
          for (let px = 0; px <= span; px += 26) {
            const hgt = Math.sin((px / span) * Math.PI) * 150 * (0.5 + 0.5 * (1 - k));
            ctx.quadraticCurveTo(v.x + d * (px + 13), v.y - hgt, v.x + d * (px + 26), v.y + 4);
          }
          ctx.lineTo(v.x + d * span, v.y + 22); ctx.lineTo(v.x, v.y + 22); ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'subburst': {
          // 奶遁·脱壳：原地残影淡出 + 替身奶油烟雾团 + 放射速度线 + 地面冲击环 + 飞溅奶滴
          const sage = 1 - k;
          if (v.charId && D.CHARS[v.charId]) {
            const gch = D.CHARS[v.charId];
            ctx.save();
            ctx.globalAlpha = k * 0.35;
            drawCharArt(ctx, gch, {
              x: v.x, y: GY, facing: v.facing || 1, scale: ART[v.charId].scale * (1 + sage * 0.06),
              expr: 'shock', mouth: 0.6, armF: -0.55, armB: -0.4, blush: 0.2, t: v.seed || 0,
              hasShell: gch.id === 'dan', stacks: 0, bob: 0, sx: 1, sy: 1,
            });
            ctx.restore();
          }
          ctx.save();
          ctx.globalAlpha = k * 0.85;
          ctx.strokeStyle = '#fff6dc'; ctx.lineWidth = 6 * k + 2;
          ellPath(ctx, v.x, GY + 3, 24 + sage * 56, (24 + sage * 56) * 0.28); ctx.stroke();
          ctx.strokeStyle = 'rgba(191,233,255,0.9)'; ctx.lineWidth = 3 * k + 1;
          ellPath(ctx, v.x, GY + 3, 10 + sage * 36, (10 + sage * 36) * 0.26); ctx.stroke();
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = k * 0.75; ctx.strokeStyle = '#ffffff'; ctx.lineCap = 'round';
          for (let j = 0; j < 10; j++) {
            const a = pr((v.seed || 0) + j * 2.7) * Math.PI * 2;
            const r0 = 16 + sage * 18 + pr(j + 1) * 6, r1 = r0 + 16 + sage * 22;
            ctx.lineWidth = 3 * k + 1.2;
            ctx.beginPath(); ctx.moveTo(v.x + Math.cos(a) * r0, v.y + Math.sin(a) * r0 * 0.9);
            ctx.lineTo(v.x + Math.cos(a) * r1, v.y + Math.sin(a) * r1 * 0.9); ctx.stroke();
          }
          ctx.restore();
          const puffs = [[0, 2, 24, 20], [-22, -6, 17, 16], [22, -4, 18, 16], [-10, -24, 16, 14], [14, -26, 15, 14], [-32, 10, 15, 12], [32, 12, 16, 13]];
          for (let j = 0; j < puffs.length; j++) {
            const p = puffs[j];
            const grow = 0.55 + sage * 0.85;
            const px = v.x + p[0] * (0.7 + sage * 0.7);
            const py = v.y + p[1] * (0.7 + sage * 0.55) - sage * 8;
            ctx.save();
            ctx.globalAlpha = Math.min(1, k * 1.45) * (0.9 - j * 0.06);
            fillEll(ctx, px, py, p[2] * grow, p[3] * grow, ['#fff4d8', '#ffffff', '#ffe9c2'][j % 3]);
            ctx.restore();
          }
          for (let j = 0; j < 9; j++) {
            const a = -Math.PI * (0.15 + pr((v.seed || 0) + j * 1.7) * 0.7);
            const sp = 30 + pr(j * 3.1 + 2) * 34;
            const px = v.x + Math.cos(a) * sp * sage * 1.5;
            const py = v.y + Math.sin(a) * sp * sage * 1.35 + 65 * sage * sage;
            ctx.save();
            ctx.globalAlpha = Math.min(1, k * 1.5);
            fillEll(ctx, px, py, 4.2 + (j % 3), 5.4 + (j % 3), j % 2 ? '#fff4d6' : '#cdeeff', '#ffffff', 1.8);
            ctx.restore();
          }
          break;
        }
        case 'subtrail': {
          // 奶遁位移轨迹：从原地到落点的弧形奶白虚线拖尾
          const sx1 = v.x, sx2 = v.x2, mx = (sx1 + sx2) / 2, cy = v.y - 64, sage2 = 1 - k;
          ctx.save();
          ctx.globalAlpha = k * 0.9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.setLineDash([20, 12]); ctx.lineDashOffset = -sage2 * 70;
          ctx.strokeStyle = '#7fc8e8'; ctx.lineWidth = 15 * k + 4;
          ctx.beginPath(); ctx.moveTo(sx1, v.y + 6); ctx.quadraticCurveTo(mx, cy, sx2, v.y + 6); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8 * k + 2;
          ctx.beginPath(); ctx.moveTo(sx1, v.y + 6); ctx.quadraticCurveTo(mx, cy, sx2, v.y + 6); ctx.stroke();
          ctx.setLineDash([10, 16]); ctx.lineDashOffset = -sage2 * 90;
          ctx.strokeStyle = '#eaf8ff'; ctx.lineWidth = 4 * k + 1.2;
          ctx.beginPath(); ctx.moveTo(sx1, v.y + 6); ctx.quadraticCurveTo(mx, cy, sx2, v.y + 6); ctx.stroke();
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = k * 0.95;
          fillEll(ctx, sx2, v.y + 2, 7 + sage2 * 6, 7 + sage2 * 6, 'rgba(255,255,255,0.92)', '#7fc8e8', 2.6);
          starPath(ctx, sx2, v.y - 6 - sage2 * 6, 4, 8 + sage2 * 5, 3 + sage2 * 2, sage2 * 1.4);
          ctx.fillStyle = '#fff3b0'; ctx.fill();
          ctx.restore();
          break;
        }
        case 'subappear': {
          // 奶遁落点：轻微白闪 + 双层扩散环 + 奶油烟团 + 四角星闪
          const sage3 = 1 - k;
          ctx.save();
          ctx.globalAlpha = k * k * 0.16;
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = k * 0.95;
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5 * k + 1.5;
          ellPath(ctx, v.x, v.y, 16 + sage3 * 46, 16 + sage3 * 46); ctx.stroke();
          ctx.strokeStyle = 'rgba(191,233,255,0.9)'; ctx.lineWidth = 3 * k + 1;
          ellPath(ctx, v.x, v.y, 8 + sage3 * 30, 8 + sage3 * 30); ctx.stroke();
          ctx.restore();
          for (let j = 0; j < 5; j++) {
            const a = j * 1.26 + (v.seed || 0);
            const px = v.x + Math.cos(a) * (10 + sage3 * 26);
            const py = v.y + 18 + Math.sin(a) * 5 - sage3 * 6;
            ctx.save(); ctx.globalAlpha = k * 0.62;
            fillEll(ctx, px, py, 8 + sage3 * 9, 7 + sage3 * 7, j % 2 ? '#fff8e8' : '#e6f6ff');
            ctx.restore();
          }
          for (let j = 0; j < 6; j++) {
            const a = j * 1.05 + (v.seed || 0) * 0.7;
            const rad = 22 + sage3 * 34 + (j % 2) * 10;
            const px = v.x + Math.cos(a) * rad, py = v.y + Math.sin(a) * rad * 0.8;
            ctx.save(); ctx.globalAlpha = k * (0.78 + 0.22 * Math.sin(v.life * 0.8 + j));
            starPath(ctx, px, py, 4, 5 + (j % 2) * 3, 2 + (j % 2) * 1.2, a); ctx.fillStyle = j % 2 ? '#ffd166' : '#8fd8f2'; ctx.fill();
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
            ctx.restore();
          }
          break;
        }
        case 'rule': {
          const age = v.max - v.life;
          const inK = clamp(age / 8, 0, 1), outK = clamp(v.life / 10, 0, 1);
          ctx.save(); ctx.globalAlpha = Math.min(inK, outK);
          ctx.font = '900 26px ' + FONT; const tw = ctx.measureText(v.text).width + 56;
          const yy = 168 - (1 - easeOut(inK)) * 20;
          fillRR(ctx, W / 2 - tw / 2, yy - 24, tw, 48, 24, 'rgba(38,88,120,0.88)', '#bfe9ff', 3);
          txt(ctx, v.text, W / 2, yy + 1, '900 26px ' + FONT, '#ffffff', 'center', 'middle');
          ctx.restore();
          break;
        }
        case 'door': {
          const age = v.max - v.life;
          const pop = age < 8 ? easeOutBack(age / 8) : 1;
          const out = clamp(v.life / 10, 0, 1);
          const openK = clamp((age - v.openAt) / 4, 0, 1);
          const cols = ['#d9a066', '#e2b07a', '#c98f55'];
          ctx.save();
          ctx.globalAlpha = out;
          ctx.translate(v.x, v.y);
          ctx.scale(pop, pop);
          fillEll(ctx, 0, 4, 36, 8, 'rgba(110,70,50,0.18)');
          // 门框
          fillRR(ctx, -34, -112, 68, 114, 12, '#8a5a2e', '#6b4420', 3);
          // 门内（打开后露出亮光）
          fillRR(ctx, -28, -106, 56, 104, 8, openK > 0.1 ? '#fff3c4' : '#f1e3c6');
          // 门板（打开时绕右侧铰链转开）
          ctx.save();
          ctx.translate(28, 0);
          ctx.scale(1 - openK * 0.82, 1);
          ctx.translate(-28, 0);
          fillRR(ctx, -28, -106, 56, 104, 8, cols[v.seed % 3], '#a86f3e', 3);
          fillRR(ctx, -20, -96, 40, 38, 6, 'rgba(255,255,255,0.18)', 'rgba(138,90,46,0.6)', 2);
          fillRR(ctx, -20, -50, 40, 38, 6, 'rgba(255,255,255,0.18)', 'rgba(138,90,46,0.6)', 2);
          // 门牌 ?
          fillEll(ctx, 0, -70, 17, 17, '#ffffff', '#8a5a2e', 3);
          txt(ctx, '?', 0, -69, '900 24px ' + FONT, v.seed === 1 ? '#2f9e44' : '#e63946', 'center', 'middle');
          ctx.restore();
          ctx.restore();
          break;
        }
        case 'crescent': {
          const dir = v.dir || 1;
          const kk = easeOut(1 - k);
          ctx.save(); ctx.translate(v.x, v.y); ctx.scale(dir, 1);
          ctx.globalAlpha = Math.min(1, k * 1.6);
          ctx.lineCap = 'round';
          const R = (v.size || 60) * (0.72 + 0.28 * kk);
          ctx.strokeStyle = v.color || '#fff3b0'; ctx.lineWidth = 15 * k + 4;
          ctx.beginPath(); ctx.arc(-R * 0.5, 0, R, -1.05, 1.05); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6 * k + 2;
          ctx.beginPath(); ctx.arc(-R * 0.5, 0, R, -0.92, 0.92); ctx.stroke();
          ctx.globalAlpha = 0.6 * k; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(-R * 0.32, 0, R * 0.8, -0.78, 0.78); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'aura': {
          const age = v.max - v.life;
          const kk = clamp(age / Math.max(1, v.max), 0, 1);
          const grow = easeOut(kk);
          const col = v.color || '#ffd166';
          ctx.save(); ctx.translate(v.x, v.y);
          ctx.globalAlpha = (1 - kk) * 0.85;
          const ag = ctx.createRadialGradient(0, 0, 4, 0, 0, 34 + grow * 48);
          ag.addColorStop(0, 'rgba(255,255,255,0.75)'); ag.addColorStop(0.45, col); ag.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(0, 0, 34 + grow * 48, 0, Math.PI * 2); ctx.fill();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = col; ctx.lineWidth = 4 * (1 - kk) + 1.5;
          ctx.beginPath(); ctx.arc(0, 0, 26 + grow * 62, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = (1 - kk) * 0.6; ctx.lineWidth = 2.5;
          for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3 + (v.seed || 0) * 0.4 + age * 0.12;
            ctx.beginPath(); ctx.moveTo(Math.cos(a) * (30 + grow * 30), Math.sin(a) * (30 + grow * 30) * 0.85);
            ctx.lineTo(Math.cos(a) * (52 + grow * 48), Math.sin(a) * (52 + grow * 48) * 0.85); ctx.stroke();
          }
          ctx.restore();
          break;
        }
        default: break;
      }
    }
  }

  // ---------- 背景 ----------
  // 决斗场景图（assets/stages/stage_1..5.png，由 js/data.js 的 STAGES 描述；每轮随机切换）
  const STAGE_IMG = { imgs: [], _loading: null };
  function loadStages() {
    if (STAGE_IMG._loading) return STAGE_IMG._loading;
    if (typeof Image === 'undefined' || !D.STAGES) { STAGE_IMG._loading = Promise.resolve(0); return STAGE_IMG._loading; }
    const jobs = D.STAGES.map(function (st, i) {
      return new Promise(function (res) {
        const im = new Image();
        im.onload = function () { STAGE_IMG.imgs[i] = im; res(true); };
        im.onerror = function () { res(false); };
        im.src = 'assets/stages/' + st.file;
      });
    });
    STAGE_IMG._loading = Promise.all(jobs).then(function (r) { return r.filter(Boolean).length; });
    return STAGE_IMG._loading;
  }
  function stageImgOf(battle) {
    const idx = battle && battle.stage != null ? battle.stage : 0;
    return STAGE_IMG.imgs[idx] || null;
  }

  let bgCanvas = null;
  function makeBg() {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    // 天空
    let g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#ffe7ee'); g.addColorStop(0.34, '#e6f5ff'); g.addColorStop(0.68, '#f2fbef'); g.addColorStop(1, '#fff2d9');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // 太阳
    g = c.createRadialGradient(1020, 116, 12, 1020, 116, 170);
    g.addColorStop(0, 'rgba(255,236,170,0.95)'); g.addColorStop(0.5, 'rgba(255,236,170,0.4)'); g.addColorStop(1, 'rgba(255,236,170,0)');
    c.fillStyle = g; c.beginPath(); c.arc(1020, 116, 170, 0, 7); c.fill();
    fillEll(c, 1020, 116, 54, 54, '#fff0b8');
    // 云
    cloud(c, 170, 118, 1.15, 'rgba(255,255,255,0.85)');
    cloud(c, 520, 76, 0.8, 'rgba(255,255,255,0.7)');
    cloud(c, 760, 150, 0.9, 'rgba(255,255,255,0.62)');
    cloud(c, 1170, 226, 0.72, 'rgba(255,255,255,0.6)');
    // 奶盒小城
    drawTown(c);
    // 彩旗
    c.strokeStyle = 'rgba(170,130,115,0.55)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 48); c.quadraticCurveTo(W / 2, 104, W, 40); c.stroke();
    const cols = ['#ff9fb8', '#ffd166', '#8fd8f2', '#a6e58a', '#c9b6f5'];
    for (let i = 0; i < 26; i++) {
      const x = 18 + i * 50, yy = 48 + Math.sin((i / 25) * Math.PI) * 27 + 2;
      c.save(); c.translate(x, yy); c.rotate(0.06 + Math.sin(i * 1.7) * 0.1);
      c.fillStyle = cols[i % cols.length]; c.beginPath(); c.moveTo(-11, 0); c.lineTo(11, 0); c.lineTo(0, 22); c.closePath(); c.fill();
      c.restore();
    }
    // 舞台
    g = c.createLinearGradient(0, 596, 0, H); g.addColorStop(0, '#fffaf0'); g.addColorStop(0.45, '#ffefd4'); g.addColorStop(1, '#f6d9b4');
    c.fillStyle = g; c.fillRect(0, 596, W, H - 596);
    // 舞台前沿
    fillRR(c, -30, 588, W + 60, 36, 18, '#fffdf7', 'rgba(212,166,116,0.6)', 5);
    // 地板透视浅线
    c.strokeStyle = 'rgba(206,160,110,0.22)'; c.lineWidth = 3;
    for (let i = 0; i <= 8; i++) {
      const x0 = 640 + (i - 4) * 150, x1 = 640 + (i - 4) * 240;
      c.beginPath(); c.moveTo(x0, 626); c.lineTo(x1, 700); c.stroke();
    }
    for (let i = 0; i < 3; i++) {
      c.beginPath(); c.moveTo(0, 640 + i * 20); c.lineTo(W, 640 + i * 20); c.stroke();
    }
    // 前景牛奶带
    c.save();
    c.beginPath(); c.moveTo(0, 682);
    for (let x = 0; x <= W; x += 24) c.lineTo(x, 682 + Math.sin(x * 0.022) * 7);
    c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.92)'; c.fill();
    c.strokeStyle = 'rgba(190,230,250,0.9)'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, 682);
    for (let x = 0; x <= W; x += 24) c.lineTo(x, 682 + Math.sin(x * 0.022) * 7);
    c.stroke();
    c.restore();
    // 气泡装饰
    for (let i = 0; i < 8; i++) {
      const bx = 60 + i * 168 + (i % 3) * 22, by = H - 14 - (i % 2) * 12;
      fillEll(c, bx, by, 9 + (i % 3) * 3, 9 + (i % 3) * 3, 'rgba(255,255,255,0.7)', 'rgba(190,228,248,0.9)', 2.5);
    }
    // 暗角
    g = c.createRadialGradient(640, 340, 280, 640, 340, 800);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(120,80,60,0.16)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    return cv;
  }

  function drawTown(c) {
    // 远景柔和建筑
    function carton(x, base, w, h, body, roof, text) {
      c.save();
      fillRR(c, x, base - h, w, h, 8, body, 'rgba(120,90,70,0.22)', 3);
      // 屋顶小尖
      c.fillStyle = roof;
      c.beginPath(); c.moveTo(x - 2, base - h); c.lineTo(x + w / 2, base - h - w * 0.35); c.lineTo(x + w + 2, base - h); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(120,90,70,0.22)'; c.lineWidth = 3; c.stroke();
      // 窗
      c.fillStyle = 'rgba(255,255,255,0.55)';
      for (let r = 0; r < Math.floor(h / 46); r++) for (let q = 0; q < Math.floor(w / 36); q++) {
        fillRR(c, x + 12 + q * 34, base - h + 18 + r * 42, 20, 24, 5, 'rgba(255,255,255,0.55)');
      }
      if (text) txt(c, text, x + w / 2, base - h * 0.36, '900 ' + Math.round(w * 0.42) + 'px ' + FONT, 'rgba(255,255,255,0.7)', 'center', 'middle');
      c.restore();
    }
    c.save(); c.globalAlpha = 0.55;
    carton(52, 598, 92, 150, '#ffd6e0', '#ff9fb8', '奶');
    carton(156, 598, 70, 112, '#d9efff', '#8fd8f2', '');
    carton(1108, 598, 84, 138, '#e3f5d5', '#a6e58a', '');
    carton(1196, 598, 74, 168, '#fff0c2', '#ffd166', '奶');
    carton(1010, 598, 74, 100, '#ecdcff', '#c9b6f5', '');
    carton(268, 598, 64, 92, '#ffe6ea', '#ff9fb8', '');
    carton(930, 598, 60, 82, '#d9efff', '#8fd8f2', '');
    c.restore();
  }

  function drawAmbient(ctx, t) {
    // 背景漂浮气泡
    for (let i = 0; i < 14; i++) {
      const bt = (t * 0.014 + i * 0.137) % 1;
      const bx = 40 + ((i * 149) % (W - 80)) + Math.sin(t * 0.016 + i * 1.3) * 22;
      const by = H - 60 - bt * (H - 130);
      const r = 4 + (i % 4) * 2.2;
      ctx.save();
      ctx.globalAlpha = (1 - bt) * 0.5;
      fillEll(ctx, bx, by, r, r, 'rgba(255,255,255,0.6)', 'rgba(185,225,246,0.75)', 2);
      ctx.restore();
    }
  }

  // ---------- HUD ----------
  const hud = { battleRef: null, disp: [100, 100], fRef: [null, null] };

  function drawHud(ctx, battle, ui) {
    const f0 = battle.fighters[0], f1 = battle.fighters[1];
    if (hud.battleRef !== battle) { hud.battleRef = battle; hud.disp[0] = f0.hp; hud.disp[1] = f1.hp; hud.fRef[0] = f0; hud.fRef[1] = f1; }
    for (let s = 0; s < 2; s++) {
      const f = battle.fighters[s];
      if (hud.fRef[s] !== f) { hud.fRef[s] = f; hud.disp[s] = f.hp; }
      else if (hud.disp[s] > f.hp) { hud.disp[s] = Math.max(f.hp, hud.disp[s] - Math.max(0.25, (hud.disp[s] - f.hp) * 0.05)); }
      else hud.disp[s] = f.hp;
    }
    drawSideHud(ctx, battle, 0, f0, ui);
    drawSideHud(ctx, battle, 1, f1, ui);

    // 计时器
    const sec = Math.max(0, Math.ceil(battle.timer / 60));
    const cx = W / 2, cy = 54;
    ctx.save();
    fillEll(ctx, cx, cy, 43, 43, 'rgba(62,42,52,0.78)', 'rgba(255,255,255,0.9)', 4.5);
    if (sec <= 10) {
      ctx.strokeStyle = 'rgba(255,120,120,' + (0.5 + Math.sin(battle.frame * 0.35) * 0.35).toFixed(2) + ')';
      ctx.lineWidth = 6; ellPath(ctx, cx, cy, 49, 49); ctx.stroke();
    }
    txt(ctx, String(sec).padStart(2, '0'), cx, cy + 2, '900 37px ' + FONT, sec <= 10 ? '#ffb0a8' : '#ffffff', 'center', 'middle');
    const sname = battle.stageInfo ? battle.stageInfo().name : '';
    const tagTxt = '第 ' + battle.duelNo + ' 场' + (sname ? ' · ' + sname : '');
    ctx.font = '700 15px ' + FONT;
    const tagW = Math.max(108, ctx.measureText(tagTxt).width + 28);
    fillRR(ctx, cx - tagW / 2, cy + 49, tagW, 24, 12, 'rgba(62,42,52,0.72)', 'rgba(255,255,255,0.75)', 2);
    txt(ctx, tagTxt, cx, cy + 62, '700 15px ' + FONT, '#fff6e8', 'center', 'middle');
    ctx.restore();

    drawHints(ctx, battle, ui);
  }

  function drawSideHud(ctx, battle, s, f, ui) {
    const left = s === 0;
    const px = left ? 64 : W - 64, py = 58;
    const bx = left ? 116 : W - 116;
    const dir = left ? 1 : -1;
    const panelX = left ? 22 : W - 562;
    ctx.save();
    fillRR(ctx, panelX, 16, 540, 96, 28, 'rgba(255,255,255,0.52)', 'rgba(255,255,255,0.85)', 2.5);
    // 头像
    fillEll(ctx, px, py, 43, 43, 'rgba(255,255,255,0.95)');
    ctx.save(); ctx.beginPath(); ctx.arc(px, py, 39, 0, 7); ctx.clip();
    const pv = getPortrait(f.ch.id);
    if (pv) ctx.drawImage(pv, px - 42, py - 42, 84, 84);
    ctx.restore();
    ctx.strokeStyle = f.ch.color2; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.arc(px, py, 41, 0, 7); ctx.stroke();

    // 名字 + 称号
    ctx.font = '900 22px ' + FONT; ctx.textBaseline = 'alphabetic';
    const nameW = ctx.measureText(f.ch.name).width;
    ctx.font = '700 13px ' + FONT;
    const titleW = ctx.measureText(f.ch.title).width;
    if (left) {
      txt(ctx, f.ch.name, bx, 42, '900 22px ' + FONT, '#3a2a2a', 'left', 'alphabetic');
      txt(ctx, f.ch.title, bx + nameW + 10, 41, '700 13px ' + FONT, f.ch.color2, 'left', 'alphabetic');
    } else {
      txt(ctx, f.ch.name, bx, 42, '900 22px ' + FONT, '#3a2a2a', 'right', 'alphabetic');
      txt(ctx, f.ch.title, bx - nameW - 10, 41, '700 13px ' + FONT, f.ch.color2, 'right', 'alphabetic');
    }
    // 队伍三人圆点（面板内侧上方）
    const lineups = battle.lineups[s];
    const dotsX = left ? panelX + 540 - 16 - 72 : panelX + 16 + 72;
    for (let i = 0; i < lineups.length; i++) {
      const dx = left ? dotsX + i * 24 : dotsX - i * 24;
      const ch = D.CHARS[lineups[i].charId];
      const cur = i === f.slot;
      const dead = i < f.slot;
      if (cur) {
        fillEll(ctx, dx, 36, 9.5, 9.5, ch.color, '#ffffff', 3);
      } else if (dead) {
        fillEll(ctx, dx, 36, 7, 7, 'rgba(120,100,100,0.35)', 'rgba(255,255,255,0.6)', 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2.2; ctx.beginPath();
        ctx.moveTo(dx - 3.5, 32.5); ctx.lineTo(dx + 3.5, 39.5); ctx.moveTo(dx + 3.5, 32.5); ctx.lineTo(dx - 3.5, 39.5); ctx.stroke();
      } else {
        fillEll(ctx, dx, 36, 7.5, 7.5, 'rgba(255,255,255,0.85)', ch.color2, 2.5);
      }
    }

    // 血条
    const bw = 320, bh = 20, barY = 50;
    const barX = left ? bx : bx - bw;
    fillRR(ctx, barX, barY, bw, bh, 10, 'rgba(52,38,44,0.82)');
    const ratio = clamp(f.hp / f.maxHp, 0, 1);
    const dispR = clamp(hud.disp[s] / f.maxHp, 0, 1);
    ctx.save(); rrPath(ctx, barX, barY, bw, bh, 10); ctx.clip();
    if (dispR > 0.001) {
      ctx.fillStyle = 'rgba(255,236,200,0.92)';
      ctx.fillRect(left ? barX : barX + bw - bw * dispR, barY, bw * dispR, bh);
    }
    if (ratio > 0.001) {
      const g = ctx.createLinearGradient(barX, 0, barX + bw, 0);
      if (ratio > 0.5) { g.addColorStop(0, '#6fd65e'); g.addColorStop(1, '#b9ef7e'); }
      else if (ratio > 0.25) { g.addColorStop(0, '#f0a93a'); g.addColorStop(1, '#ffd166'); }
      else { g.addColorStop(0, '#e84f52'); g.addColorStop(1, '#ff8a7a'); }
      ctx.fillStyle = g;
      ctx.fillRect(left ? barX : barX + bw - bw * ratio, barY, bw * ratio, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillRect(left ? barX : barX + bw - bw * ratio, barY + 2, bw * ratio, 5);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 2.6; rrPath(ctx, barX, barY, bw, bh, 10); ctx.stroke();
    if (ratio < 0.28) {
      ctx.strokeStyle = 'rgba(255,90,90,' + (0.45 + Math.sin(battle.frame * 0.3) * 0.35).toFixed(2) + ')';
      ctx.lineWidth = 3.5; rrPath(ctx, barX - 3, barY - 3, bw + 6, bh + 6, 12); ctx.stroke();
    }

    // 血条上的具体血量数值（当前 / 上限）
    const hpTxt = Math.max(0, Math.ceil(f.hp)) + ' / ' + f.maxHp;
    txt(ctx, hpTxt, barX + bw / 2, barY + bh / 2 + 1.5, '900 14px ' + FONT, '#ffffff', 'center', 'middle', 'rgba(46,30,34,0.9)', 4.5);
    txt(ctx, hpTxt, barX + bw / 2, barY + bh / 2 + 1.5, '900 14px ' + FONT, '#ffffff', 'center', 'middle', null, 0);
    if (f.shield > 0) {
      txt(ctx, '盾 ' + Math.ceil(f.shield), left ? barX + 10 : barX + bw - 10, barY + bh / 2 + 1.5, '900 13px ' + FONT, '#e8fff9', left ? 'left' : 'right', 'middle', '#1c6f65', 3.6);
    }

    // 奶量 4 格
    const mX = left ? bx : bx - 132;
    for (let i = 0; i < C.METER_MAX; i++) {
      const sx = mX + i * 34, sy = 76;
      const fill = clamp(f.meter - i, 0, 1);
      fillRR(ctx, sx, sy, 30, 11, 5.5, 'rgba(70,48,54,0.5)', 'rgba(255,255,255,0.55)', 1.5);
      if (fill > 0) {
        ctx.save(); rrPath(ctx, sx, sy, 30, 11, 5.5); ctx.clip();
        const g = ctx.createLinearGradient(sx, 0, sx + 30, 0);
        g.addColorStop(0, '#ffd166'); g.addColorStop(1, '#ffb703');
        ctx.fillStyle = g; ctx.fillRect(sx, sy, 30 * fill, 11);
        ctx.restore();
      }
    }
    if (f.meter >= C.ULT_COST) {
      const glow = 0.6 + Math.sin(battle.frame * 0.25) * 0.35;
      const tx = left ? mX + 142 : mX - 10;
      ctx.save(); ctx.globalAlpha = glow;
      txt(ctx, left ? '奥义就绪 L' : 'L 奥义就绪', tx, 82, '900 13px ' + FONT, '#d97a00', left ? 'left' : 'right', 'middle', 'rgba(255,255,255,0.9)', 3.5);
      ctx.restore();
    }

    // 层数泡 / 冷却 chips
    let cursor = left ? bx + 136 : bx - 136;
    if (f.ch.id === 'shu') {
      // 5 层 pips
      for (let i = 0; i < 5; i++) {
        const cxp = left ? cursor + 7 + i * 13 : cursor - 7 - i * 13;
        fillEll(ctx, cxp, 88, 5.2, 5.2, i < f.stacks ? '#ff6f98' : 'rgba(255,255,255,0.55)', f.stacks >= 5 ? '#ff2f6e' : '#8fa2bb', 2);
      }
      cursor += dir * 72;
    }
    const chips = [
      { key: 'K', cd: f.ch.id === 'dan' ? (f.hasShell ? f.skillCd : f.smashCd) : f.skillCd, col: f.ch.color2, ban: false },
      { key: 'U', cd: f.subCd, col: '#4b8fb5', ban: f.rules.noSub > 0 },
      { key: 'I', cd: f.itemCd, col: '#b0803a', ban: false },
      { key: 'O', cd: f.summonCd, col: '#a05a8a', ban: false },
    ];
    for (let i = 0; i < chips.length; i++) {
      const c = chips[i];
      const cx0 = left ? cursor + i * 38 : cursor - (i + 1) * 38 + 4;
      const cy0 = 77;
      const ready = c.cd <= 0 && !c.ban;
      fillRR(ctx, cx0, cy0, 34, 24, 8, ready ? c.col : 'rgba(90,72,78,0.55)', 'rgba(255,255,255,0.85)', 2);
      txt(ctx, c.key, cx0 + 17, cy0 + 13, '900 15px ' + FONT, ready ? '#ffffff' : 'rgba(255,255,255,0.75)', 'center', 'middle');
      if (c.ban) {
        txt(ctx, '禁', cx0 + 17, cy0 + 13, '900 15px ' + FONT, '#ffd0d0', 'center', 'middle');
      } else if (c.cd > 0) {
        const frac = 1 - clamp(c.cd / 240, 0, 1);
        ctx.save(); rrPath(ctx, cx0, cy0, 34, 24, 8); ctx.clip();
        ctx.fillStyle = 'rgba(30,20,24,0.55)'; ctx.fillRect(cx0 + 34 * frac, cy0, 34 * (1 - frac), 24);
        ctx.restore();
        txt(ctx, String(Math.ceil(c.cd / 60)), cx0 + 28, cy0 + 20, '700 11px ' + FONT, '#ffe9b0', 'center', 'middle');
      }
    }
    ctx.restore();
  }

  // ---------- 底部键位提示（键帽 + 动作；按每名玩家最近使用的设备切换键盘 / 手柄提示） ----------
  const HINT_CAP = {
    kb: { bg: '#fff6ea', line: '#e2c6ab', fg: '#8a5a2e' },
    dir: { bg: '#6f5b61', line: '#4d3d42', fg: '#ffffff' },
    a: { bg: '#4eaa62', line: '#2f7f45', fg: '#ffffff' },
    b: { bg: '#df5f68', line: '#b23b44', fg: '#ffffff' },
    x: { bg: '#4a97dd', line: '#2f73b3', fg: '#ffffff' },
    y: { bg: '#dfa332', line: '#b6801c', fg: '#ffffff' },
    lb: { bg: '#7d93a8', line: '#5b7187', fg: '#ffffff' },
    rb: { bg: '#7d93a8', line: '#5b7187', fg: '#ffffff' },
    start: { bg: '#57444b', line: '#392b30', fg: '#ffffff' },
  };
  function hintTokens(side, device) {
    if (device === 'pad') {
      return [
        { key: '摇杆/十字键', label: '移动', tone: 'dir' },
        { key: '↑', label: '跳', tone: 'dir' },
        { key: '↓', label: '防御', tone: 'dir' },
        { key: 'A', label: '普攻', tone: 'a' },
        { key: 'B', label: '技能', tone: 'b' },
        { key: 'Y/RT', label: '奥义', tone: 'y' },
        { key: 'X/LT', label: '奶遁', tone: 'x' },
        { key: 'LB', label: '添加剂', tone: 'lb' },
        { key: 'RB', label: '奶伴', tone: 'rb' },
        { key: 'Start', label: '暂停', tone: 'start' },
      ];
    }
    const p2 = side === 1;
    return [
      { key: p2 ? '←/→' : 'A/D', label: '移动' },
      { key: p2 ? '↑' : 'W', label: '跳' },
      { key: p2 ? '↓' : 'S', label: '防御' },
      { key: p2 ? '1' : 'J', label: '普攻' },
      { key: p2 ? '2' : 'K', label: '技能' },
      { key: p2 ? '3' : 'L', label: '奥义' },
      { key: p2 ? '4' : 'U', label: '奶遁' },
      { key: p2 ? '5' : 'I', label: '添加剂' },
      { key: p2 ? '6' : 'O', label: '奶伴' },
      { key: 'Esc', label: '暂停' },
    ];
  }

  function drawHintRow(ctx, cy, prefix, side, tokens) {
    const preFont = '900 12.5px ' + FONT;
    const capFont = '800 11.5px ' + FONT;
    const labFont = '700 13px ' + FONT;
    const capH = 19, rowH = 28, padX = 7, capPad = 6, capGap = 4, tokGap = 9, preGap = 10;
    ctx.save();
    ctx.font = preFont;
    const preW = Math.ceil(ctx.measureText(prefix).width) + 16;
    const capWs = [], labWs = [];
    let total = padX * 2 + preW + preGap;
    for (let i = 0; i < tokens.length; i++) {
      ctx.font = capFont;
      const cw = Math.ceil(ctx.measureText(tokens[i].key).width) + capPad * 2;
      ctx.font = labFont;
      const lw = Math.ceil(ctx.measureText(tokens[i].label).width);
      capWs.push(cw); labWs.push(lw);
      total += cw + capGap + lw + (i > 0 ? tokGap : 0);
    }
    const maxW = W - 28;
    if (total > maxW) {
      ctx.translate(W / 2, cy);
      ctx.scale(maxW / total, maxW / total);
      ctx.translate(-W / 2, -cy);
    }
    const x0 = W / 2 - total / 2, y0 = cy - rowH / 2;
    fillRR(ctx, x0, y0 + 2, total, rowH, rowH / 2, 'rgba(54,36,40,0.16)');
    fillRR(ctx, x0, y0, total, rowH, rowH / 2, 'rgba(255,255,255,0.8)', 'rgba(255,255,255,0.92)', 1.5);
    // 玩家标识
    let x = x0 + padX;
    fillRR(ctx, x, cy - 10, preW, 20, 10, side === 0 ? '#ff7da2' : '#4aa9d3', '#ffffff', 1.5);
    txt(ctx, prefix, x + preW / 2, cy + 0.5, preFont, '#ffffff', 'center', 'middle');
    x += preW + preGap;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i], cw = capWs[i], tone = HINT_CAP[t.tone] || HINT_CAP.kb;
      if (i > 0) x += tokGap;
      fillRR(ctx, x, cy - capH / 2 + 1.5, cw, capH, 6, tone.line);
      fillRR(ctx, x, cy - capH / 2, cw, capH, 6, tone.bg, 'rgba(255,255,255,0.9)', 1.2);
      txt(ctx, t.key, x + cw / 2, cy + 0.5, capFont, tone.fg, 'center', 'middle');
      x += cw + capGap;
      txt(ctx, t.label, x, cy + 0.5, labFont, '#5a4048', 'left', 'middle');
      x += labWs[i];
    }
    ctx.restore();
  }

  function drawHints(ctx, battle, ui) {
    const two = ui && ui.mode === '2p';
    const dev = (ui && ui.device) || ['kb', 'kb'];
    const sides = two ? [0, 1] : [0];
    const rows = [];
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      const d = dev[s] === 'pad' ? 'pad' : 'kb';
      rows.push({ prefix: 'P' + (s + 1) + (d === 'pad' ? ' 手柄' : ' 键盘'), side: s, tokens: hintTokens(s, d) });
    }
    const n = rows.length;
    for (let i = 0; i < n; i++) {
      const cy = H - 24 - (n - 1 - i) * 34;
      drawHintRow(ctx, cy, rows[i].prefix, rows[i].side, rows[i].tokens);
    }
  }

  // ---------- 横幅 ----------
  function drawBanner(ctx, b, battle) {
    const appear = clamp(b.t / 8, 0, 1);
    const outro = clamp((b.dur - b.t) / 10, 0, 1);
    const alpha = Math.min(appear, outro);
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (b.kind === 'go') {
      const sc = 1.5 - 0.5 * easeOut(appear);
      ctx.translate(W / 2, 296); ctx.scale(sc, sc);
      txt(ctx, b.text, 0, 0, '900 122px ' + FONT, b.color || '#ff7fa5', 'center', 'middle', '#ffffff', 20);
      txt(ctx, b.text, 0, 0, '900 122px ' + FONT, b.color || '#ff7fa5', 'center', 'middle', '#ffffff', 8);
    } else if (b.kind === 'intro') {
      const sc = 0.8 + 0.2 * easeOutBack(appear);
      ctx.translate(W / 2, 292); ctx.scale(sc, sc);
      fillRR(ctx, -330, -74, 660, 148, 42, 'rgba(255,255,255,0.78)', 'rgba(255,255,255,0.95)', 4);
      txt(ctx, b.text, 0, -14, '900 82px ' + FONT, b.color || '#ff7fa5', 'center', 'middle', '#ffffff', 14);
      if (b.sub) txt(ctx, b.sub, 0, 50, '800 28px ' + FONT, '#5a4046', 'center', 'middle', '#ffffff', 6);
    } else if (b.kind === 'ko') {
      const sc = 0.7 + 0.3 * easeOutBack(appear);
      ctx.save();
      ctx.translate(W / 2, 290);
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.beginPath(); ctx.moveTo(-W, -58); ctx.lineTo(W, -82); ctx.lineTo(W, 52); ctx.lineTo(-W, 78); ctx.closePath(); ctx.fill();
      ctx.rotate(-0.025);
      ctx.scale(sc, sc);
      txt(ctx, b.text, 0, -8, '900 112px ' + FONT, b.color || '#e63946', 'center', 'middle', '#ffffff', 18);
      txt(ctx, b.text, 0, -8, '900 112px ' + FONT, b.color || '#e63946', 'center', 'middle', '#ffffff', 7);
      if (b.sub) txt(ctx, b.sub, 0, 68, '800 30px ' + FONT, '#4a3438', 'center', 'middle', '#ffffff', 6);
      ctx.restore();
    } else if (b.kind === 'join') {
      const slide = (1 - easeOut(appear)) * (W / 2 + 200);
      ctx.save();
      ctx.translate(W / 2, 298);
      const g = ctx.createLinearGradient(-W, 0, W, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.18, b.color); g.addColorStop(0.82, b.color); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(-W, -52, W * 2, 104);
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(-W, -52, W * 2, 8); ctx.fillRect(-W, 44, W * 2, 8);
      txt(ctx, b.text, slide, -6, '900 66px ' + FONT, '#ffffff', 'center', 'middle', 'rgba(60,40,30,0.35)', 12);
      if (b.sub) txt(ctx, b.sub, -slide, 34, '700 22px ' + FONT, '#fffbe8', 'center', 'middle', 'rgba(60,40,30,0.35)', 6);
      ctx.restore();
    } else if (b.kind === 'win') {
      const sc = 0.8 + 0.2 * easeOutBack(appear);
      ctx.translate(W / 2, 280); ctx.scale(sc, sc);
      txt(ctx, b.text, 0, 0, '900 128px ' + FONT, b.color || '#f5a623', 'center', 'middle', '#ffffff', 20);
      if (b.sub) txt(ctx, b.sub, 0, 86, '800 30px ' + FONT, '#4a3438', 'center', 'middle', '#ffffff', 6);
    }
    ctx.restore();
  }

  // ---------- 奥义 cut-in ----------
  function drawCutin(ctx, battle) {
    const sf = battle.superflash;
    const p = clamp(sf.t / sf.dur, 0, 1);
    const ch = D.CHARS[sf.charId], mv = sf.move;
    const dir = sf.side === 0 ? 1 : -1;
    const slide = (1 - easeOut(clamp(p * 3, 0, 1))) * (sf.side === 0 ? -760 : 760);
    const fade = p > 0.82 ? clamp(1 - (p - 0.82) / 0.18, 0, 1) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(26,17,28,' + (0.66 * fade).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    // 斜带
    ctx.save();
    ctx.translate(W / 2 + slide * 0.35, H / 2);
    ctx.rotate(-0.10 * dir);
    const bw = 1380, bh = 252;
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; rrPath(ctx, -bw / 2 - 22, -bh / 2 - 16, bw + 44, bh + 32, 22); ctx.fill();
    const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
    g.addColorStop(0, ch.color2); g.addColorStop(0.55, ch.color); g.addColorStop(1, '#fff7e6');
    rrPath(ctx, -bw / 2, -bh / 2, bw, bh, 14); ctx.fillStyle = g; ctx.fill();
    ctx.save(); rrPath(ctx, -bw / 2, -bh / 2, bw, bh, 14); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let i = 0; i < 10; i++) {
      ctx.save(); ctx.translate(-bw / 2 + 120 + i * 150, 0); ctx.rotate(0.5); ctx.fillRect(-18, -bh * 1.5, 36, bh * 3); ctx.restore();
    }
    ctx.restore();
    ctx.restore();
    // 角色大立绘
    ctx.save();
    ctx.translate(W / 2 + slide + dir * 340, 476);
    ctx.rotate(dir * 0.055);
    if (ch.id === 'shu' || ch.id === 'gou') {
      // 光照底
      fillEll(ctx, dir * -20, -150, 160, 160, 'rgba(255,255,255,0.16)');
    }
    drawSpriteFrame(ctx, ch.id, 'ultimate', (sf.t / Math.max(1, sf.dur)) > 0.5 ? 1 : 0, 0, 0, { facing: -dir, scale: 3.9, pivot: 0.5 });
    ctx.restore();
    // 文字
    ctx.save();
    ctx.translate(W / 2 + slide * 0.8, H / 2);
    ctx.rotate(-0.085 * dir);
    const tx = dir === 1 ? -440 : 440;
    const align = dir === 1 ? 'left' : 'right';
    txt(ctx, '奥 义', tx, -78, '900 32px ' + FONT, '#ffffff', align, 'middle', ch.color2, 8);
    txt(ctx, mv.label, tx, 4, '900 62px ' + FONT, '#ffffff', align, 'middle', ch.color2, 12);
    txt(ctx, mv.label, tx, 4, '900 62px ' + FONT, '#fff8e6', align, 'middle', null, 0);
    txt(ctx, ch.name + ' · ' + ch.quote, tx, 72, '800 22px ' + FONT, '#fff3cf', align, 'middle', 'rgba(60,40,50,0.65)', 6);
    ctx.restore();
    ctx.restore();
  }

  // ---------- 帧数调试层 ----------
  function drawDebug(ctx, battle) {
    ctx.save();
    // 受击框 / 判定框
    for (let s = 0; s < 2; s++) {
      const f = battle.fighters[s];
      const hb = f.lowProfile ? { w: f.ch.stats.hurtW, h: f.ch.stats.hurtH * 0.66 } : { w: f.ch.stats.hurtW, h: f.ch.stats.hurtH };
      ctx.strokeStyle = 'rgba(0,160,255,0.9)'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(f.x - hb.w / 2, f.y - hb.h, hb.w, hb.h);
      ctx.setLineDash([]);
      if (f.state === 'attack' && f.move && f.atkT != null) {
        const t = f.atkT, m = f.move;
        for (let i = 0; i < m.hits.length; i++) {
          const w = m.hits[i];
          if (t >= w.start && t < w.end) {
            const box = { x: f.x + f.facing * w.hitbox.x - w.hitbox.w / 2, y: f.y - w.hitbox.y - w.hitbox.h / 2, w: w.hitbox.w, h: w.hitbox.h };
            ctx.fillStyle = 'rgba(255,60,60,0.28)'; ctx.fillRect(box.x, box.y, box.w, box.h);
            ctx.strokeStyle = 'rgba(255,50,50,0.95)'; ctx.lineWidth = 2.5; ctx.strokeRect(box.x, box.y, box.w, box.h);
          }
        }
      }
    }
    // 当前实体框
    ctx.strokeStyle = 'rgba(255,140,0,0.85)'; ctx.lineWidth = 2;
    for (let i = 0; i < battle.entities.length; i++) {
      const e = battle.entities[i];
      if (e.type === 'proj') ctx.strokeRect(e.x - e.w / 2, e.y - e.h / 2, e.w, e.h);
      else if (e.type === 'field') ctx.strokeRect(e.x - e.w / 2, GY - 40, e.w, 50);
    }
    // 数值面板
    const lines = [];
    for (let s = 0; s < 2; s++) {
      const f = battle.fighters[s];
      let ln = f.ch.name + ' [' + f.state + '] hp=' + f.hp.toFixed(1) + ' 奶量=' + f.meter.toFixed(2) + ' x=' + Math.round(f.x);
      if (f.state === 'attack' && f.move) {
        ln += ' | ' + f.move.label + ' t=' + f.atkT + '/' + f.move.total + ' 取消窗口≥' + f.move.cancelFrom;
      }
      lines.push(ln);
    }
    if (battle.debugHit) {
      const dh = battle.debugHit;
      lines.push('最近命中: ' + dh.label + ' 发生 ' + dh.startup + 'F / 持续 ' + dh.active + 'F / 收招 ' + dh.recovery + 'F → 命中有利 +' + dh.advHit + 'F, 防御有利 +' + dh.advBlock + 'F, 伤害 ' + dh.dmg.toFixed(1));
    } else {
      lines.push('最近命中: -（出手后显示 发生/持续/收招/有利帧）');
    }
    ctx.fillStyle = 'rgba(30,22,26,0.78)';
    fillRR(ctx, 24, H - 122 - (lines.length - 1) * 0, 760, 24 * lines.length + 18, 12, 'rgba(30,22,26,0.78)');
    for (let i = 0; i < lines.length; i++) {
      txt(ctx, lines[i], 38, H - 104 + i * 24, '600 15px ' + FONT, '#d8f6ff', 'left', 'middle');
    }
    ctx.restore();
  }

  // ---------- 主绘制 ----------
  function drawBattle(ctx, battle, ui) {
    ui = ui || {};
    if (!bgCanvas) bgCanvas = makeBg();
    ctx.clearRect(0, 0, W, H);
    const simg = stageImgOf(battle);
    if (simg) {
      ctx.drawImage(simg, 0, 0, W, H);
      // 舞台底边轻压暗 + 顶栏柔光，保证角色与 HUD 在浅色场景上也清晰
      let sg = ctx.createLinearGradient(0, H - 96, 0, H);
      sg.addColorStop(0, 'rgba(54,36,40,0)'); sg.addColorStop(1, 'rgba(54,36,40,0.22)');
      ctx.fillStyle = sg; ctx.fillRect(0, H - 96, W, 96);
      sg = ctx.createLinearGradient(0, 0, 0, 180);
      sg.addColorStop(0, 'rgba(40,26,36,0.20)'); sg.addColorStop(1, 'rgba(40,26,36,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, 180);
    } else {
      ctx.drawImage(bgCanvas, 0, 0, W, H);
    }
    drawAmbient(ctx, battle.frame);
    const sh = battle.shake || 0;
    const ox = sh ? (pr(battle.frame * 3.7) * 2 - 1) * sh : 0;
    const oy = sh ? (pr(battle.frame * 7.1 + 5) * 2 - 1) * sh * 0.55 : 0;
    ctx.save();
    ctx.translate(ox, oy);
    drawFields(ctx, battle);
    drawMarkers(ctx, battle);
    // 按照站位前后排序
    const order = battle.fighters.slice().sort(function (a, b) { return a.y - b.y || a.side - b.side; });
    for (let i = 0; i < order.length; i++) drawFighter(ctx, order[i], battle);
    for (let i = 0; i < battle.fighters.length; i++) {
      const wf = battle.fighters[i];
      if (wf && wf.state === 'win') drawWinLaughFx(ctx, wf, battle);
    }
    drawEntitiesFront(ctx, battle);
    drawVfx(ctx, battle);
    ctx.restore();
    if (ui.debug) drawDebug(ctx, battle);
    if (battle.superfreeze > 0 && battle.superflash) drawCutin(ctx, battle);
    drawHud(ctx, battle, ui);
    if (battle.banner) drawBanner(ctx, battle.banner, battle);
  }

  // ---------- 头像 ----------
  const portraits = {};
  function getPortrait(charId) {
    if (portraits[charId]) return portraits[charId];
    if (typeof document === 'undefined' || !SP) return null;
    const ch = D.CHARS[charId];
    const size = 128;
    const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
    const c = cv.getContext('2d');
    const g = c.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, ch.light); g.addColorStop(1, ch.color);
    c.fillStyle = g; c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 1, 0, 7); c.fill();
    c.save(); c.beginPath(); c.arc(size / 2, size / 2, size / 2 - 3, 0, 7); c.clip();
    // 头像用最高清的待机第 2 帧（写实渲染素材）
    drawSpriteFrame(c, charId, 'idle', 1, size * 0.5, size * 1.0, { facing: 1, scale: (size * 1.12) / ART[charId].H });
    c.restore();
    // 素材尚未加载完时先返回空底不缓存，加载完成后自动重画并缓存
    if (SP.get(charId, 'idle', 1)) portraits[charId] = cv;
    return cv;
  }

  // ---------- 标题页主角动画 ----------
  function drawTitleHero(ctx, t) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    rrPath(ctx, 4, 4, w - 8, h - 8, 36); ctx.clip();
    let g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ffeef3'); g.addColorStop(0.5, '#e6f6ff'); g.addColorStop(1, '#fff4dd');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 太阳
    g = ctx.createRadialGradient(w - 112, 100, 10, w - 112, 100, 150);
    g.addColorStop(0, 'rgba(255,236,170,0.95)'); g.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = g; ctx.fillRect(w - 280, 0, 280, 280);
    fillEll(ctx, w - 112, 100, 46, 46, '#fff0b0');
    // 云
    cloud(ctx, 116 + Math.sin(t * 0.2) * 14, 88, 0.9, 'rgba(255,255,255,0.85)');
    cloud(ctx, 478 + Math.cos(t * 0.17) * 12, 158, 0.7, 'rgba(255,255,255,0.7)');
    // 彩旗
    ctx.strokeStyle = 'rgba(180,140,120,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 42); ctx.quadraticCurveTo(w / 2, 86, w, 36); ctx.stroke();
    const cols = ['#ff9fb8', '#ffd166', '#8fd8f2', '#a6e58a', '#c9b6f5'];
    for (let i = 0; i < 11; i++) {
      const x = 26 + i * 58, yy = 42 + Math.sin((i / 10) * Math.PI) * 14 + 2;
      ctx.save(); ctx.translate(x, yy); ctx.rotate(0.08 + Math.sin(i) * 0.06);
      ctx.fillStyle = cols[i % cols.length]; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(12, 0); ctx.lineTo(0, 24); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // 舞台
    fillEll(ctx, w / 2, 468, 300, 52, '#fffdf6', 'rgba(210,165,115,0.5)', 4);
    fillEll(ctx, w / 2, 474, 232, 34, 'rgba(255,240,214,0.9)');
    // 前景牛奶
    ctx.save();
    ctx.beginPath(); ctx.moveTo(0, h - 40);
    for (let x = 0; x <= w; x += 20) ctx.lineTo(x, h - 40 + Math.sin(x * 0.03 + t * 1.6) * 6);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    ctx.restore();
    // 五个角色
    const ids = ['wa', 'dan', 'shu', 'fen', 'gou'];
    const xs = [84, 196, 324, 446, 552];
    const ys = [452, 474, 498, 474, 452];
    const scales = [1.36, 1.5, 1.75, 1.5, 1.36];
    for (let i = 0; i < 5; i++) {
      const cid = ids[i];
      const bob = Math.abs(Math.sin(t * 2.1 + i * 1.15)) * 11;
      fillEll(ctx, xs[i], ys[i] + 8, 34 * scales[i] * 0.56, 7 * scales[i] * 0.5, 'rgba(110,70,50,0.14)');
      let facing = i < 2 ? 1 : (i > 2 ? -1 : (Math.sin(t * 1.1) > 0 ? 1 : -1));
      const hop = Math.max(0, Math.sin(t * 2.1 + i * 0.9));
      if (hop > 0.84) {
        drawSpriteFrame(ctx, cid, 'jump', 2, xs[i], ys[i] - bob * 0.9, { facing: facing, scale: scales[i], pivot: 0.5 });
      } else {
        drawSpriteFrame(ctx, cid, 'idle', Math.floor(t * 6 + i * 1.3) % 4, xs[i], ys[i] - bob * 0.35, { facing: facing, scale: scales[i] });
      }
    }
    // 气泡装饰
    for (let i = 0; i < 9; i++) {
      const bt = (t * 0.22 + i * 0.137) % 1;
      const bx = 30 + ((i * 97) % (w - 60)) + Math.sin(t + i) * 8;
      const by = h - 18 - bt * (h * 0.7);
      ctx.save(); ctx.globalAlpha = (1 - bt) * 0.62;
      const r = 5 + (i % 3) * 2;
      fillEll(ctx, bx, by, r, r, 'rgba(255,255,255,0.75)', 'rgba(190,225,245,0.9)', 2);
      ctx.restore();
    }
    // 台词气泡
    const lines = [
      { i: 0, text: '哦啦！', color: '#2f9e44', off: 0 },
      { i: 1, text: '大光球！', color: '#a87a35', off: 0.34 },
      { i: 3, text: '冲！', color: '#3f8fb5', off: 0.62 },
    ];
    for (let j = 0; j < lines.length; j++) {
      const ln = lines[j];
      const phase = (t * 0.4 + ln.off) % 1;
      if (phase > 0.7) continue;
      const k = Math.min(1, Math.min(phase / 0.12, (0.7 - phase) / 0.12));
      const bx = xs[ln.i] + 10, by = ys[ln.i] - ART[ids[ln.i]].H * scales[ln.i] - 62;
      ctx.save(); ctx.globalAlpha = k;
      ctx.font = '900 19px ' + FONT;
      const tw = ctx.measureText(ln.text).width + 26;
      fillRR(ctx, bx - tw / 2, by - 16, tw, 32, 14, '#ffffff', ln.color, 3);
      ctx.beginPath(); ctx.moveTo(bx - 8, by + 14); ctx.lineTo(bx + 1, by + 27); ctx.lineTo(bx + 8, by + 14); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill();
      txt(ctx, ln.text, bx, by + 1, '900 19px ' + FONT, ln.color, 'center', 'middle');
      ctx.restore();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 8; rrPath(ctx, 4, 4, w - 8, h - 8, 36); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,160,185,0.5)'; ctx.lineWidth = 3; rrPath(ctx, 10, 10, w - 20, h - 20, 32); ctx.stroke();
  }

  // 头像绘制到外部 canvas（选人卡片用）
  function paintPortrait(canvas, charId, size) {
    const pv = getPortrait(charId);
    if (!pv) return;
    const c = canvas.getContext('2d');
    canvas.width = size; canvas.height = size;
    c.clearRect(0, 0, size, size);
    c.drawImage(pv, 0, 0, 128, 128, 0, 0, size, size);
  }

  if (typeof Image !== 'undefined') loadStages();
  global.NAIJIA_RENDER = {
    drawBattle: drawBattle, drawTitleHero: drawTitleHero, getPortrait: getPortrait, paintPortrait: paintPortrait,
    drawCharArt: drawCharArt, drawSpriteFrame: drawSpriteFrame, ART: ART,
    loadStages: loadStages, stageReady: function () { return STAGE_IMG.imgs.filter(Boolean).length; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
