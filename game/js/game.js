/*
 * 奶家乱斗 · 界面与主循环
 * 负责：标题页（难度/段位/记录）、选人组队、对战主循环（固定 60FPS 步进）、
 * 暂停、结算（战绩/排位分）、玩法说明与帧数表弹窗。
 * 引擎与渲染都在各自文件里，这里只做接线。
 */
(function () {
  'use strict';

  const D = window.NAIJIA_DATA, C = D.CONST, E = window.NAIJIA_ENGINE, R = window.NAIJIA_RENDER, A = window.NAIJIA_AUDIO;
  const $ = function (id) { return document.getElementById(id); };
  const FPS = 60, STEP = 1000 / FPS;

  // ============================== 本地存档 ==============================
  const SAVE_KEY = 'naijia_rank_v1';
  const DIFF = {
    easy: { name: '简单', win: 16, lose: -6, hint: 'AI 反应慢、很少防御，适合熟悉手感' },
    normal: { name: '普通', win: 28, lose: -14, hint: 'AI 会防御、会脱壳、会接技能' },
    hard: { name: '困难', win: 42, lose: -22, hint: 'AI 反应快、连段稳，奥义不吝啬' },
    god: { name: '直面奶神', win: 60, lose: -30, hint: 'AI 近乎读招：极快切入、几乎必防必脱壳，连段与奥义毫不留情' },
  };
  const save = { pts: 0, wins: 0, losses: 0, diff: 'normal' };
  try { Object.assign(save, JSON.parse(window.localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* ignore */ }
  if (!DIFF[save.diff]) save.diff = 'normal';
  if (!isFinite(save.pts) || save.pts < 0) save.pts = 0;
  function persist() { try { window.localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }

  // ============================== 全局状态 ==============================
  const G = {
    screen: 'title', mode: 'solo', diff: save.diff,
    battle: null, ui: { mode: 'solo', paused: false, debug: false },
    ended: false, endDelay: 0, matchLog: [[], []], prevF: [null, null], lastResult: null,
    frameTab: 'wa',
  };
  const sel = { p1: [], p2: [], itemId: 'candy', itemId2: 'candy', summonId: 'cat', summonId2: 'cat', pick: 0, infoId: 'wa', aiCount: 3 };

  function sfx(key, o) { try { A.sfx(key, o); } catch (e) { /* ignore */ } }

  // ============================== 段位 ==============================
  function rankOf(pts) {
    const list = D.RANKS;
    let idx = 0;
    for (let i = 0; i < list.length; i++) if (pts >= list[i].min) idx = i;
    const r = list[idx], next = list[idx + 1] || null;
    const pct = next ? Math.min(100, Math.max(0, (pts - r.min) / (next.min - r.min) * 100)) : 100;
    return { rank: r, idx: idx, next: next, pct: pct };
  }
  function rankText(pts) {
    const rk = rankOf(pts);
    const sub = rk.next
      ? ('排位分 ' + pts + ' · 距 ' + rk.next.name + ' 还差 ' + (rk.next.min - pts))
      : ('排位分 ' + pts + ' · 已是最高段位');
    return { badge: rk.rank.name, color: rk.rank.color, name: rk.rank.name, sub: sub, pct: rk.pct };
  }

  // ============================== 界面切换 ==============================
  function showScreen(name) {
    G.screen = name;
    padFocusEl = null;
    padFocusKey = '';
    padAutoFocus = false;
    clearPadFocusRing();
    document.querySelectorAll('.screen').forEach(function (el) { el.classList.toggle('active', el.id === 'screen-' + name); });
    if (name !== 'battle') {
      if (G.ui.paused) { G.ui.paused = false; }
      $('overlay-pause').classList.add('hidden');
    }
    // BGM 随界面切换音量：标题最响、对战压低让位给打击音、暂停变闷
    if (name === 'title' || name === 'select' || name === 'battle' || name === 'result') A.bgm(name);
  }

  // ============================== 标题页 ==============================
  function refreshTitle() {
    const info = rankText(save.pts);
    const badge = $('rank-badge');
    badge.textContent = info.badge; badge.style.background = info.color;
    $('rank-name').textContent = info.name + (info.badge === '奶皇' ? ' · 最高段位' : '');
    $('rank-sub').textContent = info.sub + ' · 本地战绩 ' + save.wins + ' 胜 ' + save.losses + ' 负';
    $('rank-bar-fill').style.width = info.pct.toFixed(1) + '%';
    document.querySelectorAll('#diff-row .chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-diff') === G.diff); });
    $('btn-sound').textContent = '音效：' + (A.isMuted() ? '关' : '开');
    const bgmOn = A.isBgmOn();
    $('btn-bgm').textContent = 'BGM：' + (bgmOn ? '开' : '关');
    const now = $('bgm-now');
    now.textContent = '♪ BGM：神经病之歌 · ' + (bgmOn ? '播放中（点击后出声）' : '已关闭');
    now.classList.toggle('off', !bgmOn);
    $('proto-note').innerHTML = '原型声明：本作是本地学习用玩法原型，角色与设定均为原创玩笑，不联网、不发布、无内购。' +
      '帧数据集中在 js/data.js，改数值后刷新即生效。当前 AI 难度：<b>' + DIFF[G.diff].name + '</b>——' + DIFF[G.diff].hint + '。';
  }

  function bindTitle() {
    $('btn-solo').addEventListener('click', function () { A.unlock(); sfx('select'); openSelect('solo'); });
    $('btn-2p').addEventListener('click', function () { A.unlock(); sfx('select'); openSelect('2p'); });
    $('btn-howto').addEventListener('click', function () { openModal('modal-howto'); });
    $('btn-frames').addEventListener('click', function () { openFrames(G.frameTab); });
    $('btn-sound').addEventListener('click', function () {
      A.unlock(); A.setMuted(!A.isMuted());
      if (!A.isMuted()) sfx('ui');
      refreshTitle();
    });
    $('btn-bgm').addEventListener('click', function () {
      A.unlock(); A.setBgmEnabled(!A.isBgmOn());
      if (A.isBgmOn()) sfx('ui');
      refreshTitle();
    });
    document.querySelectorAll('#diff-row .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        const d = b.getAttribute('data-diff');
        if (!DIFF[d]) return;
        G.diff = d; save.diff = d; persist();
        sfx('ui'); refreshTitle();
      });
    });
  }

  // ============================== 选人页 ==============================
  const cardEls = {};
  function barPct(v, a, b) { return Math.round(Math.max(0, Math.min(1, (v - a) / (b - a))) * 100); }

  function buildRoster() {
    const roster = $('roster'); roster.innerHTML = '';
    D.CHAR_LIST.forEach(function (cid) {
      const ch = D.CHARS[cid], st = ch.stats;
      const card = document.createElement('div');
      card.className = 'char-card'; card.setAttribute('data-cid', cid); card.style.setProperty('--cc', ch.color);
      card.innerHTML =
        '<div class="pick-tag t1" style="display:none">P1</div>' +
        '<div class="pick-tag t2" style="display:none">P2</div>' +
        '<canvas class="portrait" width="128" height="128"></canvas>' +
        '<h3>' + ch.name + '</h3>' +
        '<span class="role">' + ch.role + ' · ' + ch.title + '</span>' +
        '<div class="blurb">' + ch.desc + '</div>' +
        '<div class="stat-row">血量<i><b style="width:' + barPct(st.hp, 240, 400) + '%"></b></i>' + st.hp + '</div>' +
        '<div class="stat-row">移速<i><b style="width:' + barPct(st.speed, 3.6, 6.4) + '%"></b></i>' + st.speed.toFixed(1) + '</div>' +
        '<div class="stat-row">跳跃<i><b style="width:' + barPct(st.jump, 13, 18) + '%"></b></i>' + st.jump.toFixed(1) + '</div>';
      tagPortrait(card.querySelector('canvas.portrait'), cid, 128);
      card.addEventListener('click', function () { onCardClick(cid); });
      card.addEventListener('mouseenter', function () { if (sel.infoId !== cid) { sel.infoId = cid; renderInfo(); } });
      roster.appendChild(card);
      cardEls[cid] = card;
    });
  }

  function randTeam(avoid, count) {
    avoid = avoid || [];
    const want = count || 3;
    const pool = D.CHAR_LIST.slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const pref = pool.filter(function (c) { return avoid.indexOf(c) < 0; });
    const rest = pool.filter(function (c) { return avoid.indexOf(c) >= 0; });
    return pref.concat(rest).slice(0, want).map(function (c) { return { charId: c, itemId: D.CHARS[c].defaultItem, summonId: D.CHARS[c].defaultSummon || 'cat' }; });
  }

  function is2P() { return G.mode === '2p'; }
  // 直面奶神（单人最高难度）：挑战者可派全部 5 位角色，AI 阵容 1~3 人可选
  function godSolo() { return G.diff === 'god' && !is2P(); }
  function p1TeamCap() { return godSolo() ? 5 : 3; }
  function pickSide() { return is2P() ? sel.pick : 0; }
  function teamOf(side) { return side === 0 ? sel.p1 : sel.p2; }
  function itemOf(side) { return side === 0 ? sel.itemId : sel.itemId2; }
  function summonOf(side) { return side === 0 ? sel.summonId : sel.summonId2; }
  function hintDefault(side) {
    if (godSolo()) {
      if (side === 0) return '可派全部 5 位角色 · 点角色卡加入 / 移出（先发在前）';
      return 'AI · 直面奶神 · ' + sel.p2.length + ' 人';
    }
    if (!is2P()) return side === 0 ? '点角色卡加入 / 移出（先发在前）' : ('AI · ' + DIFF[G.diff].name);
    return 'P' + (side + 1) + ' 选人 · 点卡片加入 / 移出（先发在前）';
  }
  function pickNoteText() {
    if (!is2P()) return '';
    const n1 = sel.p1.length, n2 = sel.p2.length;
    if (n1 === 3 && n2 === 3) return '双方阵容已就绪，可以开始双人对战';
    const side = sel.pick, mine = teamOf(side);
    if (mine.length === 3) return 'P' + (side + 1) + ' 阵容已满（3/3），可继续调整，或点上方 P' + (2 - side) + ' 让另一位选人';
    return '轮到 P' + (side + 1) + ' 选人：点角色卡加入 P' + (side + 1) + ' 阵容（' + mine.length + '/3）';
  }

  let hintTimer = 0;
  function flashHint(side, text) {
    const el = $(side === 0 ? 'p1-hint' : 'p2-hint');
    el.textContent = text; el.style.color = '#d64545';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { el.style.color = ''; el.textContent = hintDefault(side); }, 1600);
  }

  function openSelect(mode, keepP2) {
    G.mode = mode;
    const two = mode === '2p';
    if (!sel.infoId) sel.infoId = 'wa';
    if (!D.ITEMS[sel.itemId]) sel.itemId = 'candy';
    if (!D.ITEMS[sel.itemId2]) sel.itemId2 = 'candy';
    if (!D.SUMMONS[sel.summonId]) sel.summonId = 'cat';
    if (!D.SUMMONS[sel.summonId2]) sel.summonId2 = 'cat';
    const god = !two && G.diff === 'god';
    sel.p1 = sel.p1.filter(function (e) { return D.CHARS[e.charId]; }).slice(0, god ? 5 : 3);
    sel.p1.forEach(function (e) { e.itemId = sel.itemId; e.summonId = sel.summonId; });
    if (two) {
      // 双人模式：双方各自选 3 人，P2 阵容不再随机
      sel.p2 = keepP2 ? sel.p2.filter(function (e) { return D.CHARS[e.charId]; }).slice(0, 3) : [];
      sel.p2.forEach(function (e) {
        if (!D.ITEMS[e.itemId]) e.itemId = D.CHARS[e.charId].defaultItem;
        if (!D.SUMMONS[e.summonId]) e.summonId = D.CHARS[e.charId].defaultSummon || 'cat';
      });
    } else if (god) {
      // 直面奶神：AI 阵容 1~3 人可选，挑战者最多可派全部 5 位角色
      if (!(sel.aiCount >= 1 && sel.aiCount <= 3)) sel.aiCount = 3;
      if (!keepP2 || sel.p2.length !== sel.aiCount) {
        sel.p2 = randTeam(sel.p1.map(function (e) { return e.charId; }), sel.aiCount);
      }
    } else if (!keepP2 || sel.p2.length !== 3) {
      sel.p2 = randTeam(sel.p1.map(function (e) { return e.charId; }));
    }
    sel.pick = 0;
    // 双人模式若 P1 沿用上次已选满的阵容、而 P2 还是空的，直接把选人方切到 P2
    if (two && sel.p1.length === 3 && sel.p2.length === 0) sel.pick = 1;
    $('sel-diff-tag').textContent = '难度 · ' + DIFF[G.diff].name + (two ? ' · P2 由玩家操控' : ' · 对手为 AI');
    $('sel-desc').textContent = god
      ? '直面奶神 · 挑战赛：AI 血量 / 伤害 / 移速 ×2，所有招式 0 帧起手。挑战者可派出全部 5 位角色（先发在前，1~5 人），并在右侧自选奶神阵容 1~3 人。点角色卡加入或移出，再挑选添加剂与奶伴。'
      : (two
        ? '双人本地对战：P1 和 P2 轮流从下面选 3 位角色（第 1 位先发，倒下后第 2 位接力，最后是第 3 位），每人再选一种添加剂和一只奶伴。点角色卡加入或移出，点卡片上方的小 × 或槽位上的 × 也能移出。'
        : '按顺序选出 3 位角色：第 1 位先发，倒下后第 2 位接力，最后是第 3 位；再从下面挑选整场携带的添加剂（I 键）与奶伴（O 键）。点角色卡加入或移出，点卡片上方的小 × 也能移出。');
    $('btn-start-battle').textContent = god ? '挑战奶神' : (two ? '开始双人对战' : '开始对战');
    refreshSelect();
    showScreen('select');
  }

  function onCardClick(cid) {
    sel.infoId = cid;
    const two = is2P();
    const side = pickSide(), arr = teamOf(side), other = teamOf(1 - side);
    const cap = (side === 0 && godSolo()) ? 5 : 3;
    const idx = arr.findIndex(function (e) { return e.charId === cid; });
    let flash = '';
    if (idx >= 0) {
      arr.splice(idx, 1); sfx('deny');
    } else if (arr.length >= cap) {
      sfx('deny'); flash = 'P' + (side + 1) + ' 阵容已满 ' + cap + ' 人' + (cap === 5 ? '（已派全部角色）' : '') + '，先点 × 移出一位';
    } else {
      arr.push({ charId: cid, itemId: itemOf(side), summonId: summonOf(side) }); sfx('select');
      // 双人模式：一方刚选满 3 人且另一方还是空的时候，自动把选人方交给另一位
      if (two && arr.length === 3 && other.length === 0) sel.pick = 1 - side;
    }
    refreshSelect();
    if (flash) flashHint(side, flash);
  }

  function renderInfo() {
    const box = $('info-card'), ch = D.CHARS[sel.infoId];
    if (!ch) { box.innerHTML = '<div class="info-placeholder">点上面的角色卡查看招式与被动</div>'; return; }
    const kit = ch.kit, def = D.ITEMS[ch.defaultItem], defSm = D.SUMMONS[ch.defaultSummon || 'cat'] || D.SUMMONS.cat;
    const two = is2P();
    const itemTxt = two
      ? ('P1「' + D.ITEMS[sel.itemId].name + '」/ P2「' + D.ITEMS[sel.itemId2].name + '」')
      : ('「' + D.ITEMS[sel.itemId].name + '」');
    const smTxt = two
      ? ('P1「' + (D.SUMMONS[sel.summonId] || D.SUMMONS.cat).name + '」/ P2「' + (D.SUMMONS[sel.summonId2] || D.SUMMONS.cat).name + '」')
      : ('「' + (D.SUMMONS[sel.summonId] || D.SUMMONS.cat).name + '」');
    const carry = '当前携带添加剂：' + itemTxt + '；奶伴：' + smTxt + '。';
    box.innerHTML =
      '<h3>' + ch.name +
        ' <span class="role" style="font-size:12px;font-weight:800;color:#fff;background:' + ch.color + ';border-radius:999px;padding:3px 11px">' + ch.role + ' · ' + ch.title + '</span>' +
        '<span class="quote">“' + ch.quote + '”</span></h3>' +
      '<p class="desc">' + ch.desc + '</p>' +
      '<div class="kit-item"><b>被动</b><span>' + kit.passive + '</span></div>' +
      '<div class="kit-item"><b>技能</b><span>' + kit.skill + '</span></div>' +
      '<div class="kit-item"><b>奥义</b><span>' + kit.ult + '</span></div>' +
      '<div class="kit-item"><b>添加剂</b><span>默认「' + def.name + '」：' + def.desc + ' ' + carry + '</span></div>' +
      '<div class="kit-item"><b>奶伴</b><span>默认「' + defSm.name + '」：' + defSm.desc + '</span></div>';
  }

  function renderSlots() {
    const ordTxt = ['先发', '第2位', '第3位', '第4位', '第5位'];
    const two = is2P(), god = godSolo();
    const caps = [god ? 5 : 3, two ? 3 : (god ? sel.aiCount : 3)];
    for (let side = 0; side < 2; side++) {
      const box = $(side === 0 ? 'slots-p1' : 'slots-p2');
      const arr = teamOf(side);
      const interactive = side === 0 || two;
      const n = Math.max(1, Math.min(5, caps[side] || 3));
      box.innerHTML = '';
      box.classList.toggle('five', n === 5);
      box.classList.toggle('few', n < 3);
      for (let i = 0; i < n; i++) {
        const e = arr[i], d = document.createElement('div');
        if (e) {
          const ch = D.CHARS[e.charId];
          d.className = 'slot filled' + (interactive ? '' : ' static');
          d.dataset.gpKey = 'slot:' + side + ':' + i;
          d.title = interactive ? '点击查看详情，点 × 移出' : '点击查看详情';
          d.innerHTML = '<span class="ord">' + ordTxt[i] + '</span>' + (interactive ? '<span class="rm" title="移出">×</span>' : '') +
            '<canvas width="64" height="64"></canvas><span class="nm">' + ch.name + '</span>';
          tagPortrait(d.querySelector('canvas'), e.charId, 64);
          (function (idx, cid, list) {
            d.addEventListener('click', function (ev) {
              if (interactive && ev.target && ev.target.classList && ev.target.classList.contains('rm')) {
                list.splice(idx, 1); sfx('deny'); refreshSelect(); return;
              }
              sel.infoId = cid; renderInfo(); sfx('ui');
            });
          })(i, e.charId, arr);
        } else if (!interactive) {
          d.className = 'slot empty static';
        } else {
          d.className = 'slot empty';
          d.innerHTML = '<span class="ord">' + ordTxt[i] + '</span><span class="q">?</span><span class="hint">' + (n === 5 ? '点卡片加入' : '点上方角色卡加入') + '</span>';
        }
        box.appendChild(d);
      }
    }
  }

  function renderItems() {
    const box = $('item-list'); box.innerHTML = '';
    const side = pickSide(), curId = itemOf(side);
    Object.keys(D.ITEMS).forEach(function (id) {
      const it = D.ITEMS[id];
      const b = document.createElement('button');
      b.className = 'item-btn' + (curId === id ? ' on' : '');
      b.dataset.gpKey = 'item:' + id;
      b.innerHTML = '<span class="dot" style="background:' + it.color + '"></span><span><b>' + it.name + '</b><span>' + it.desc + '</span></span>';
      b.addEventListener('click', function () {
        const sd = pickSide();
        if (sd === 0) sel.itemId = id; else sel.itemId2 = id;
        teamOf(sd).forEach(function (e) { e.itemId = id; });
        sfx('ui'); refreshSelect();
      });
      box.appendChild(b);
    });
  }

  function renderSummons() {
    const box = $('summon-list'); box.innerHTML = '';
    const side = pickSide(), curId = summonOf(side);
    Object.keys(D.SUMMONS).forEach(function (id) {
      const sm = D.SUMMONS[id];
      const b = document.createElement('button');
      b.className = 'item-btn summon-btn' + (curId === id ? ' on' : '');
      b.dataset.gpKey = 'summon:' + id;
      b.innerHTML = '<span class="dot" style="background:' + sm.color + '"></span><span><b>' + sm.name + '</b><span>' + sm.desc + '</span></span>';
      b.addEventListener('click', function () {
        const sd = pickSide();
        if (sd === 0) sel.summonId = id; else sel.summonId2 = id;
        teamOf(sd).forEach(function (e) { e.summonId = id; });
        sfx('ui'); refreshSelect();
      });
      box.appendChild(b);
    });
  }

  function refreshSelect() {
    const two = is2P(), active = pickSide(), god = godSolo();
    D.CHAR_LIST.forEach(function (cid) {
      const i1 = sel.p1.findIndex(function (e) { return e.charId === cid; });
      const i2 = sel.p2.findIndex(function (e) { return e.charId === cid; });
      const card = cardEls[cid];
      card.classList.toggle('picked1', i1 >= 0);
      card.classList.toggle('picked2', i2 >= 0);
      const t1 = card.querySelector('.pick-tag.t1'), t2 = card.querySelector('.pick-tag.t2');
      t1.style.display = i1 >= 0 ? 'flex' : 'none';
      t1.textContent = i1 >= 0 ? ('P1 ' + (i1 + 1)) : 'P1';
      t2.style.display = (two && i2 >= 0) ? 'flex' : 'none';
      t2.textContent = i2 >= 0 ? ('P2 ' + (i2 + 1)) : 'P2';
    });
    $('t1-name').textContent = two ? 'P1 阵容' : (god ? '我方阵容（可上 5 人）' : '我方阵容');
    $('t2-name').textContent = two ? 'P2 阵容' : (god ? '奶神阵容' : '对手阵容');
    $('p1-hint').textContent = hintDefault(0); $('p1-hint').style.color = '';
    $('p2-hint').textContent = hintDefault(1); $('p2-hint').style.color = '';
    $('item-who').textContent = two ? ('P' + (active + 1) + ' 添加剂') : '添加剂';
    $('summon-who').textContent = two ? ('P' + (active + 1) + ' 奶伴') : '奶伴';
    $('pick-row').style.display = two ? '' : 'none';
    $('pick-p1').classList.toggle('on', active === 0);
    $('pick-p2').classList.toggle('on', active === 1);
    $('pick-note').textContent = pickNoteText();
    $('team-p1').classList.toggle('picking', two && active === 0);
    $('team-p2').classList.toggle('picking', two && active === 1);
    $('btn-reroll').style.display = two ? 'none' : '';
    const gc = $('god-count');
    if (gc) {
      gc.classList.toggle('on', god && !two);
      gc.querySelectorAll('.chip').forEach(function (b) { b.classList.toggle('on', Number(b.getAttribute('data-n')) === (sel.aiCount || 3)); });
    }
    renderSlots(); renderItems(); renderSummons(); renderInfo();
    const ready = god
      ? (sel.p1.length >= 1 && sel.p1.length <= 5 && sel.p2.length === sel.aiCount)
      : (sel.p1.length === 3 && (!two || sel.p2.length === 3));
    $('btn-start-battle').textContent = god ? '挑战奶神' : (two ? '开始双人对战' : '开始对战');
    $('btn-start-battle').disabled = !ready;
    $('btn-start-battle').style.opacity = ready ? '1' : '0.5';
    $('btn-start-battle').style.cursor = ready ? 'pointer' : 'not-allowed';
    if (G.screen === 'select') syncPadFocus();
  }

  function bindSelect() {
    $('pick-p1').addEventListener('click', function () { sel.pick = 0; sfx('ui'); refreshSelect(); });
    $('pick-p2').addEventListener('click', function () { sel.pick = 1; sfx('ui'); refreshSelect(); });
    $('btn-reroll').addEventListener('click', function () {
      if (is2P()) return;
      sel.p2 = randTeam(sel.p1.map(function (e) { return e.charId; }), godSolo() ? sel.aiCount : 3);
      sfx('select'); refreshSelect();
    });
    $('btn-start-battle').addEventListener('click', function () {
      const two = is2P();
      if (godSolo()) {
        if (sel.p1.length < 1) { sel.pick = 0; sfx('deny'); refreshSelect(); flashHint(0, '至少选择 1 位角色出战，挑战奶神'); return; }
        if (sel.p2.length !== sel.aiCount) {
          sel.p2 = randTeam(sel.p1.map(function (e) { return e.charId; }), sel.aiCount);
          refreshSelect();
        }
        A.unlock(); sfx('select'); startBattle();
        return;
      }
      let side = -1;
      if (sel.p1.length !== 3) side = 0;
      else if (two && sel.p2.length !== 3) side = 1;
      if (side >= 0) {
        const need = 3 - teamOf(side).length;
        sel.pick = side; sfx('deny'); refreshSelect();
        flashHint(side, 'P' + (side + 1) + ' 还差 ' + need + ' 位角色');
        return;
      }
      A.unlock(); sfx('select'); startBattle();
    });
    $('btn-back-title').addEventListener('click', function () { sfx('ui'); refreshTitle(); showScreen('title'); });
    document.querySelectorAll('#god-count .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        const n = parseInt(b.getAttribute('data-n'), 10);
        if (!(n >= 1 && n <= 3)) return;
        sel.aiCount = n;
        sel.p2 = randTeam(sel.p1.map(function (e) { return e.charId; }), n);
        sfx('select'); refreshSelect();
      });
    });
  }

  // ============================== 对战 ==============================
  const gameCanvas = $('game-canvas'), gctx = gameCanvas.getContext('2d');
  const titleCanvas = $('title-canvas'), tctx = titleCanvas.getContext('2d');

  let held = {}, press = [{}, {}];
  const KEYMAP = {};
  function regKey(code, side, act) { KEYMAP[code] = { side: side, act: act }; }
  (function initKeys() {
    const p1 = { KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down', KeyJ: 'light', KeyK: 'skill', KeyL: 'ult', KeyU: 'sub', KeyI: 'item', KeyO: 'summon' };
    Object.keys(p1).forEach(function (c) { regKey(c, 0, p1[c]); });
    const p2 = {
      ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
      Digit1: 'light', Numpad1: 'light', Digit2: 'skill', Numpad2: 'skill', Digit3: 'ult', Numpad3: 'ult',
      Digit4: 'sub', Numpad4: 'sub', Digit5: 'item', Numpad5: 'item', Digit6: 'summon', Numpad6: 'summon',
    };
    Object.keys(p2).forEach(function (c) { regKey(c, 1, p2[c]); });
  })();

  function buildCtrl(side) {
    if (side === 1 && G.ui.mode !== '2p') return null;
    const res = { left: false, right: false, up: false, down: false, light: false, skill: false, ult: false, sub: false, item: false, summon: false };
    for (const code in KEYMAP) {
      const m = KEYMAP[code];
      if (m.side !== side) continue;
      const dir = m.act === 'left' || m.act === 'right' || m.act === 'up' || m.act === 'down';
      if (dir) { if (held[code]) res[m.act] = true; }
      else if (press[side][m.act]) res[m.act] = true;
    }
    // 手柄：方向持续按住；按键取最近一次轮询到的新按下（边沿），与键盘可同时使用
    const ps = padForSide(side);
    if (ps) {
      if (ps.held.left) res.left = true;
      if (ps.held.right) res.right = true;
      if (ps.held.up) res.up = true;
      if (ps.held.down) res.down = true;
    }
    const pp = padPress[side];
    if (pp) {
      for (const act in pp) if (pp[act]) res[act] = true;
    }
    return res;
  }

  function startBattle() {
    const two = G.mode === '2p';
    const god = !two && G.diff === 'god';
    if (god) {
      if (sel.p1.length < 1 || sel.p1.length > 5 || sel.p2.length !== sel.aiCount) return;
    } else if (sel.p1.length !== 3 || (two && sel.p2.length !== 3)) return;
    const smOf = function (e) { return (D.SUMMONS[e.summonId] ? e.summonId : (D.CHARS[e.charId].defaultSummon || 'cat')); };
    const lineups = [
      sel.p1.map(function (e) {
        return { charId: e.charId, itemId: D.ITEMS[sel.itemId] ? sel.itemId : (e.itemId || D.CHARS[e.charId].defaultItem), summonId: D.SUMMONS[sel.summonId] ? sel.summonId : smOf(e) };
      }),
      sel.p2.map(function (e) {
        const it = two ? (D.ITEMS[sel.itemId2] ? sel.itemId2 : (e.itemId || D.CHARS[e.charId].defaultItem)) : (e.itemId || D.CHARS[e.charId].defaultItem);
        const sm = two ? (D.SUMMONS[sel.summonId2] ? sel.summonId2 : smOf(e)) : smOf(e);
        return { charId: e.charId, itemId: it, summonId: sm };
      }),
    ];
    const mode = G.mode === '2p' ? '2p' : 'solo';
    G.ui = { mode: mode, paused: false, debug: !!(G.ui && G.ui.debug) };
    G.ui.device = [padForSide(0) ? 'pad' : 'kb', (mode === '2p' && padForSide(1)) ? 'pad' : 'kb'];
    G.battle = new E.Battle({ lineups: lineups, ai: [false, mode !== '2p'], difficulty: G.diff });
    G.ended = false; G.endDelay = 0; G.matchLog = [[], []];
    G.prevF = [G.battle.fighters[0], G.battle.fighters[1]];
    held = {}; press = [{}, {}];
    padPress = [{}, {}];
    padFocusEl = null; padFocusKey = '';
    padAutoFocus = false;
    clearPadFocusRing();
    lastTs = 0; acc = 0;
    $('overlay-pause').classList.add('hidden');
    showScreen('battle');
    A.unlock();
  }

  function togglePause(force) {
    if (G.screen !== 'battle') return;
    const next = force != null ? !!force : !G.ui.paused;
    G.ui.paused = next;
    $('overlay-pause').classList.toggle('hidden', !next);
    press = [{}, {}];
    padPress = [{}, {}];
    padFocusEl = null;
    clearPadFocusRing();
    padAutoFocus = next && lastDevice === 'pad';
    if (next) { held = {}; padFocusKey = ''; }
    A.bgm(next ? 'pause' : 'battle');
    sfx(next ? 'ui' : 'select');
  }
  function toggleDebug() { G.ui.debug = !G.ui.debug; sfx('ui'); }

  function logMember(side, f, down) {
    if (!f) return;
    G.matchLog[side].push({
      charId: f.charId, name: f.ch.name,
      dmg: Math.round(f.totalDamageDealt || 0), hits: f.totalHits || 0,
      down: !!down, hp: Math.max(0, Math.round(f.hp)), maxHp: f.maxHp,
    });
  }

  function stepBattle() {
    const b = G.battle;
    if (!b) return;
    const inArr = [buildCtrl(0), buildCtrl(1)];
    press = [{}, {}];
    padPress = [{}, {}];
    if (b.phase === 'end') b.step(null); else b.step(inArr);
    // 音效
    const list = b.takeSfx();
    for (let i = 0; i < list.length; i++) sfx(list[i].key, list[i]);
    // 记录已倒下的成员
    for (let s = 0; s < 2; s++) {
      if (G.prevF[s] !== b.fighters[s]) {
        logMember(s, G.prevF[s], true);
        G.prevF[s] = b.fighters[s];
      }
    }
    if (b.phase === 'end' && !G.ended) { G.ended = true; G.endDelay = 0; }
    if (G.ended) {
      G.endDelay++;
      if (G.endDelay === 104) finishMatch();
    }
  }

  function finishMatch() {
    const b = G.battle;
    if (!b || !b.result) return;
    for (let s = 0; s < 2; s++) logMember(s, b.fighters[s], b.fighters[s].hp <= 0);
    const ws = b.result.winnerSide, ls = b.result.loserSide;
    const res = { ws: ws, ls: ls, log: G.matchLog, lineups: b.lineups, duelNo: b.duelNo, diff: G.diff, mode: G.ui.mode, rank: null };
    if (G.ui.mode === 'solo') {
      const won = ws === 0, d = DIFF[G.diff];
      const before = save.pts;
      const after = Math.max(0, before + (won ? d.win : d.lose));
      save.pts = after;
      if (won) save.wins++; else save.losses++;
      persist();
      const rk0 = rankOf(before), rk1 = rankOf(after);
      res.rank = {
        before: before, after: after, delta: after - before,
        beforeRank: rk0.rank.name, afterRank: rk1.rank.name,
        promoted: rk0.idx < rk1.idx, demoted: rk0.idx > rk1.idx,
        info: rankText(after),
      };
    }
    G.lastResult = res;
    renderResult(res);
    refreshTitle();
    showScreen('result');
  }

  // ============================== 结算页 ==============================
  function sumDmg(log) { return log.reduce(function (a, m) { return a + m.dmg; }, 0); }

  function renderResult(res) {
    const solo = res.mode === 'solo';
    const p1won = res.ws === 0;
    const big = $('res-big');
    if (solo) big.textContent = p1won ? '你赢了！' : '惜败……';
    else big.textContent = p1won ? 'P1 胜利！' : 'P2 胜利！';
    big.classList.toggle('lose', !p1won);
    $('res-sub').textContent = (solo
      ? (p1won ? '整队把对手逗笑了' : '对手把你整队逗笑了')
      : (p1won ? '左侧玩家笑到了最后' : '右侧玩家笑到了最后')) +
      ' · 共 ' + res.duelNo + ' 场 · 总伤害 ' + sumDmg(res.log[0]) + ' 对 ' + sumDmg(res.log[1]) +
      ' · 难度 ' + DIFF[res.diff].name;

    for (let s = 0; s < 2; s++) {
      const won = s === res.ws;
      const card = $('res-team' + s);
      card.classList.toggle('win', won); card.classList.toggle('lose', !won);
      card.querySelector('.t-name').textContent = s === 0 ? (solo ? '我方' : 'P1') : (solo ? '对手（AI）' : 'P2');
      card.querySelector('.t-flag').textContent = won ? '胜' : '负';
      const box = $('res-mem' + s); box.innerHTML = '';
      // 按实际阵容人数展示（普通 3 人 / 直面奶神我方最多 5 人、奶神 1~3 人）：上过场的按战报显示，没轮到上场的标「未上场」
      const lineup = (res.lineups && res.lineups[s]) || [];
      const shown = Math.min(5, Math.max(3, lineup.length));
      for (let i = 0; i < shown; i++) {
        let m = res.log[s][i];
        if (!m) {
          const e = lineup[i];
          if (!e) continue;
          m = { charId: e.charId, name: D.CHARS[e.charId].name, dmg: 0, hits: 0, down: false, unused: true };
        }
        const d = document.createElement('div');
        d.className = 'rm-card' + (m.down || m.unused ? ' down' : '');
        const tag = m.unused ? '未上场' : (m.down ? '笑倒' : '存活');
        const stats = m.unused ? '在场下加油' : ('伤害 ' + m.dmg + ' · 命中 ' + m.hits);
        d.innerHTML = '<span class="st">' + tag + '</span><canvas width="64" height="64"></canvas><b>' + m.name + '</b><span>' + stats + '</span>';
        tagPortrait(d.querySelector('canvas'), m.charId, 64);
        box.appendChild(d);
      }
    }

    const rr = $('res-rank');
    if (solo && res.rank) {
      rr.style.display = '';
      const rk = res.rank;
      const badge = $('res-badge');
      badge.textContent = rk.info.badge; badge.style.background = rk.info.color;
      $('res-rank-name').textContent = rk.info.name + (rk.promoted ? ' ↑ 晋级！' : rk.demoted ? ' ↓ 掉段' : '');
      const dl = $('res-delta');
      dl.textContent = (rk.delta >= 0 ? '+' : '') + rk.delta + ' 分';
      dl.className = 'delta ' + (rk.delta >= 0 ? 'up' : 'down');
      $('res-rank-sub').textContent = rk.info.sub + (rk.afterRank !== rk.beforeRank ? '（' + rk.beforeRank + ' → ' + rk.afterRank + '）' : '');
      $('res-bar').style.width = rk.info.pct.toFixed(1) + '%';
    } else {
      rr.style.display = 'none';
    }
  }

  function bindResult() {
    $('btn-again').addEventListener('click', function () { A.unlock(); sfx('select'); startBattle(); });
    $('btn-change').addEventListener('click', function () { sfx('select'); openSelect(G.mode, true); });
    $('btn-res-title').addEventListener('click', function () { sfx('ui'); refreshTitle(); showScreen('title'); });
  }

  // ============================== 弹窗 ==============================
  function openModal(id) { $(id).classList.remove('hidden'); sfx('ui'); }
  function closeModal(id) { $(id).classList.add('hidden'); }
  function closeTopModal() {
    let closed = false;
    document.querySelectorAll('.modal').forEach(function (m) { if (!m.classList.contains('hidden')) { m.classList.add('hidden'); closed = true; } });
    return closed;
  }
  function bindModals() {
    document.querySelectorAll('.modal').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) closeModal(m.id); });
    });
    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeModal(b.getAttribute('data-close')); sfx('ui'); });
    });
  }

  // ============================== 帧数表 ==============================
  const NOTE = {
    wa_place: '放下立牌标记；场上已有立牌时再按 K 变为「立牌·换位」',
    wa_swap: '瞬移到立牌位置并震开周围',
    wa_ult: '起手 0–14F 无敌；22–48F 化身火球向前滚撞（3.4×6 + 12 终结）',
    dan_roll: '4–36F 滚动，可追地；36F 掉壳，6 秒无壳：移速 -15%、受伤 -25%',
    dan_smash: '仅无壳时可用',
    dan_ult: '0–14F 无敌；8F 聚光，26F 放出大光球（26 伤害，飞行道具）',
    shu_dash: '3–17F 低身位突进；3F 叠 1 层「奶鼠奶鼠～」',
    shu_ult: '22–46F 旋风钻突进（2.6×6 + 11 终结）；5 层时技能/奥义命中额外 +12 并清空层数',
    fen_wave: '12F 放出温水冲击（飞行道具 8 伤害）',
    fen_field: '需要按住“前 + K”；10F 在身前铺 5 秒冲泡领域（对手移速 ×0.6）',
    fen_ult: '0–14F 无敌；10F 聚气，34F 推出奶油巨掌（24 伤害，大型飞行道具，强击退）',
    gou_grab: '0–20F 起手预警（喊“叼走！”），20F 出爪',
    gou_ult: '0–14F 无敌；8F 蓄火，24F 喷出烈火奶弹（28 伤害，飞行道具）',
    item_candy: '添加剂·跳跳糖：抛物线丢出，落地或碰到对手爆炸 12 伤害并炸飞（范围 122×100，冷却 8 秒）',
    item_thick: '添加剂·增稠剂：身前铺 5 秒黏稠奶渍（宽 300），踩到的对手移速 -55%、跳跃 -25%（冷却 12 秒）',
    item_yeast: '添加剂·发酵粉：8 秒内自身移速 +35%、伤害 +30%、跳跃 +10%（冷却 14 秒）',
    item_lid: '添加剂·奶盖护盾：8 秒内吸收 25 点伤害（冷却 12 秒）',
    item_spicy: '添加剂·辣椒奶：6 秒内每次命中额外 +3 灼烧伤害（冷却 14 秒）',
    item_espresso: '添加剂·浓缩奶精：立刻补充 1.5 格奶量（冷却 18 秒）',
    item_bomb: '添加剂·炼乳炸弹：抛物线丢出，落地或碰到对手爆炸 18 伤害并大范围炸飞（范围 150×122，冷却 14 秒）',
    summon_cat: '奶伴·奶猫：10F 放出，自动追着对手连抓（每下 6 伤害，冷却 10 秒）',
    summon_pup: '奶伴·小奶狗：10F 放出，直线猛冲咬一口 14 伤害并扑倒（冷却 12 秒）',
    summon_bird: '奶伴·奶燕：10F 放出，贴地前飞折返啄击（每下 6 伤害，冷却 11 秒）',
    summon_bear: '奶伴·奶熊：13F 放出，慢步上前一掌范围震飞 18 伤害（冷却 15 秒）',
  };

  function fmtNum(n) { return (Math.round(n * 10) / 10).toString(); }
  function signedCell(n) {
    if (n == null) return '<span>—</span>';
    const v = Math.round(n);
    return '<span class="' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '') + '">' + (v > 0 ? '+' : '') + v + '</span>';
  }
  function cdStr(frames) { return frames % 60 === 0 ? String(frames / 60) : (frames / 60).toFixed(2); }

  function buildFrameTabs() {
    const box = $('ft-tabs'); box.innerHTML = '';
    D.CHAR_LIST.forEach(function (cid) {
      const b = document.createElement('button');
      b.className = 'ft-tab'; b.textContent = D.CHARS[cid].name; b.setAttribute('data-cid', cid);
      b.addEventListener('click', function () { G.frameTab = cid; renderFrames(cid); sfx('ui'); });
      box.appendChild(b);
    });
  }

  function renderFrames(cid) {
    if (!D.CHARS[cid]) cid = D.CHAR_LIST[0];
    G.frameTab = cid;
    const ch = D.CHARS[cid], st = ch.stats;
    document.querySelectorAll('.ft-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-cid') === cid); });
    $('ft-meta').innerHTML = '<b>' + ch.name + ' · ' + ch.title + '</b>（' + ch.role + '）　血量 ' + st.hp + ' · 移速 ' + st.speed + ' · 跳跃 ' + st.jump +
      ' · 体重 ' + st.weight + ' · 奶遁冷却 ' + cdStr(st.subCd) + ' 秒' + (st.doubleJump ? ' · 可二段跳' : '');
    const ms = ch.moves;
    const ids = ms.normals.concat([ms.skill, ms.skillF, ms.skillAlt, ms.ult]).filter(Boolean);
    const body = $('ft-body'); body.innerHTML = '';
    ids.forEach(function (id) {
      const mv = D.MOVES[id]; if (!mv) return;
      const hits = mv.hits || [];
      let startup = '—', active = '—', recovery = '—', dmg = '—', hs = '—', advH = '—', advB = '—';
      if (hits.length) {
        const lastEnd = Math.max.apply(null, hits.map(function (h) { return h.end; }));
        const hl = hits[hits.length - 1];
        let total = 0, cnt = 0;
        hits.forEach(function (h) {
          const n = h.rehit ? Math.ceil((h.end - h.start) / h.rehit) : 1;
          total += h.damage * n; cnt += n;
        });
        startup = hits[0].start;
        active = lastEnd - hits[0].start;
        recovery = Math.max(0, mv.total - lastEnd);
        dmg = fmtNum(total) + (cnt > 1 ? ' <small>(' + cnt + '段)</small>' : '');
        hs = hl.hitstun + 'F';
        const rem = mv.total - (hl.end - 1);
        advH = signedCell(hl.hitstun - rem);
        advB = hl.unblockable ? '<span>不可防</span>' : signedCell((hl.blockstun || 0) - rem);
      }
      const notes = [];
      if (NOTE[id]) notes.push(NOTE[id]);
      if (mv.isUlt) notes.push('奥义 · 消耗 2 格奶量' + (mv.superflash ? ' · 起手定格 ' + mv.superflash + 'F' : ''));
      if (mv.cd && !mv.isUlt) notes.push('冷却 ' + cdStr(mv.cd) + ' 秒');
      if (hits.length) {
        const f = hits[0];
        const joined = notes.join('');
        if (f.unblockable && !/不可防/.test(joined)) notes.push('不可防御');
        if (f.grab) notes.push('抓取 · 不可脱壳');
        if (f.otg && !/可追地/.test(joined)) notes.push('可追地');
        if (f.heal && !/回复/.test(joined)) notes.push('命中回复 ' + f.heal + ' 血');
      }
      if (mv.armor) notes.push('霸体 ' + mv.armorHits + ' 次（' + mv.armor[0] + '–' + mv.armor[1] + 'F）');
      if (mv.invuln) notes.push('无敌帧 ' + mv.invuln[0] + '–' + mv.invuln[1] + 'F');
      if (mv.lowProfile) notes.push('低身位（' + mv.lowProfile[0] + '–' + mv.lowProfile[1] + 'F）');
      if (mv.cancel && mv.cancel.length) {
        const map = { chain: '连锁', skill: '技能', ult: '奥义' };
        notes.push('收招取消：' + mv.cancel.map(function (c) { return map[c] || c; }).join(' / ') + '（' + mv.cancelFrom + 'F 起）');
      }
      const tr = document.createElement('tr');
      if (mv.isUlt) tr.className = 'ult';
      tr.innerHTML = '<td class="nm">' + mv.label + '</td><td>' + startup + '</td><td>' + active + '</td><td>' + recovery + '</td><td>' + mv.total + '</td><td>' + dmg + '</td><td>' + hs + '</td><td>' + advH + '</td><td>' + advB + '</td><td class="note">' + notes.join('；') + '</td>';
      body.appendChild(tr);
    });
  }

  function openFrames(cid) {
    G.frameTab = cid || 'wa';
    renderFrames(G.frameTab);
    openModal('modal-frames');
  }

  function buildHowtoRoster() {
    const t = $('howto-roster'); t.innerHTML = '';
    D.CHAR_LIST.forEach(function (cid) {
      const ch = D.CHARS[cid];
      const tr = document.createElement('tr');
      tr.innerHTML = '<td>' + ch.name + '</td><td>' + ch.role + ' · ' + ch.title + '：' + ch.desc + ' <span style="color:#c95578;font-weight:800">默认添加剂：' + D.ITEMS[ch.defaultItem].name + '</span></td>';
      t.appendChild(tr);
    });
  }

  // ============================== 键盘 ==============================
  function onKeyDown(e) {
    const code = e.code || e.key;
    lastDevice = 'kb';
    if (code === 'F1') {
      e.preventDefault();
      if (G.screen === 'battle') toggleDebug();
      else openFrames(G.frameTab);
      return;
    }
    if (code === 'Escape') {
      if (G.screen === 'battle') { e.preventDefault(); togglePause(); return; }
      closeTopModal();
      return;
    }
    const m = KEYMAP[code];
    if (!m) return;
    if (G.screen === 'battle') e.preventDefault();
    if (e.repeat) return;
    held[code] = true;
    if (G.screen === 'battle' && G.ui.device) G.ui.device[m.side] = 'kb';
    if (G.screen === 'battle' && !G.ui.paused) press[m.side][m.act] = true;
  }
  function onKeyUp(e) {
    const code = e.code || e.key;
    if (KEYMAP[code]) { delete held[code]; if (G.screen === 'battle') e.preventDefault(); }
  }

  // ============================== 手柄（Gamepad API） ==============================
  // 对战：标准布局手柄直接映射为 10 个动作（见 js/gamepad.js 与玩法说明）。
  // 菜单：十字键 / 左摇杆移动光标（长按连发），A 确认当前光标，Start 执行主操作
  //      （标题=开始对战 / 选人=开始对战 / 结算=再来一场 / 暂停=继续），B 返回。
  // 第一个接入的手柄 = P1，第二个 = P2；单人模式只有 P2 槽位有手柄时也能控 P1。
  const GP = window.NAIJIA_GAMEPAD || null;
  const padTracker = GP ? GP.createTracker() : null;
  let padState = { pads: [], slots: [null, null], connected: 0 };
  let padPress = [{}, {}];
  let padMenuScreen = '';
  let padFocusEl = null, padFocusKey = '';
  let padAudioTried = false;
  let padAutoFocus = false;
  let padHintSig = '';
  let lastDevice = 'kb';

  function padForSide(side) {
    if (!padState || !padState.slots) return null;
    if (side === 1) return G.ui.mode === '2p' ? padState.slots[1] : null;
    return padState.slots[0] || (G.ui.mode === '2p' ? null : padState.slots[1]);
  }

  function updatePadStatus() {
    const el = $('gp-status');
    const sl = padState && padState.slots ? padState.slots : [null, null];
    const two = (G.screen === 'select' ? G.mode : G.ui.mode) === '2p';
    let a = !!sl[0], b = !!sl[1];
    if (!two && !a && b) { a = true; b = false; } // 单人模式 P2 槽位的手柄接管 P1
    const who = [];
    if (a) who.push('P1');
    if (b) who.push('P2');
    if (el) {
      const txt = who.length ? ('手柄已连接：' + who.join(' / ')) : '手柄：未连接（按下手柄任意键唤醒）';
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('on', who.length > 0);
    }
    if (document.body) document.body.classList.toggle('has-pad', who.length > 0);
    if (!who.length && (padFocusEl || padFocusKey)) { padFocusEl = null; padFocusKey = ''; clearPadFocusRing(); padAutoFocus = false; }
  }

  function padModalEl() {
    const list = document.querySelectorAll('.modal');
    for (let i = 0; i < list.length; i++) if (!list[i].classList.contains('hidden')) return list[i];
    return null;
  }

  // 各界面底部的手柄键位提示（键帽 + 说明）
  const PAD_HINTS = {
    title: [['摇杆/十字键', '选择', 'dir'], ['A', '确认', 'a'], ['Start', '开始对战', 'start']],
    select: [['摇杆/十字键', '移动光标', 'dir'], ['A', '选人 / 确认', 'a'], ['B', '返回', 'b'], ['Start', '开始对战', 'start']],
    result: [['摇杆/十字键', '选择', 'dir'], ['A', '确认', 'a'], ['B', '返回', 'b'], ['Start', '再来一场', 'start']],
  };
  function updatePadHints() {
    const el = $('pad-hints'); if (!el) return;
    const connected = !!(padState && padState.connected);
    const list = PAD_HINTS[G.screen];
    const modal = connected ? padModalEl() : null;
    const show = !!(connected && list && G.screen !== 'battle' && !modal);
    const sig = show ? G.screen : '';
    if (sig === padHintSig) return;
    padHintSig = sig;
    if (!show) { el.classList.remove('on'); el.innerHTML = ''; return; }
    let html = '';
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      html += '<span class="ph-item"><i class="ph-key tone-' + it[2] + '">' + it[0] + '</i>' + it[1] + '</span>';
    }
    el.innerHTML = html;
    el.classList.add('on');
  }

  function clearPadFocusRing() {
    const list = document.querySelectorAll('.gp-focus');
    for (let i = 0; i < list.length; i++) list[i].classList.remove('gp-focus');
  }

  function padVisible(el) {
    if (!el || el.disabled) return false;
    if (el.closest && el.closest('.hidden')) return false;
    const cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (r && (r.width <= 0 || r.height <= 0)) return false;
    return true;
  }

  function padMenuItems() {
    let list;
    if (G.screen === 'title') list = document.querySelectorAll('#screen-title button:not([disabled])');
    else if (G.screen === 'select') list = document.querySelectorAll('#screen-select .char-card, #screen-select button:not([disabled]), #screen-select .slot.filled:not(.static)');
    else if (G.screen === 'result') list = document.querySelectorAll('#screen-result button:not([disabled])');
    else if (G.screen === 'battle') list = G.ui.paused ? document.querySelectorAll('#overlay-pause button:not([disabled])') : [];
    else list = [];
    const out = [];
    for (let i = 0; i < list.length; i++) if (padVisible(list[i])) out.push(list[i]);
    return out;
  }

  function padFocusKeyOf(el) {
    if (!el) return '';
    if (el.id) return 'id:' + el.id;
    const ds = el.dataset || {};
    if (ds.gpKey) return ds.gpKey;
    if (ds.cid) return 'card:' + ds.cid;
    if (ds.diff) return 'diff:' + ds.diff;
    return '';
  }

  function applyPadFocus(items, idx) {
    clearPadFocusRing();
    if (!items || !items[idx]) { padFocusEl = null; return null; }
    padFocusEl = items[idx];
    padFocusEl.classList.add('gp-focus');
    padFocusKey = padFocusKeyOf(padFocusEl);
    if (padFocusEl.scrollIntoView) {
      try { padFocusEl.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* ignore */ }
    }
    // 选人页：光标落到角色卡时同步右侧详情
    if (G.screen === 'select' && padFocusEl.classList.contains('char-card')) {
      const cid = padFocusEl.getAttribute('data-cid');
      if (cid && sel.infoId !== cid) { sel.infoId = cid; renderInfo(); }
    }
    return padFocusEl;
  }

  function ensurePadFocus() {
    const items = padMenuItems();
    if (!items.length) { clearPadFocusRing(); padFocusEl = null; return null; }
    if (padFocusEl && items.indexOf(padFocusEl) >= 0) {
      padFocusEl.classList.add('gp-focus');
      return padFocusEl;
    }
    let idx = -1;
    if (padFocusKey) {
      for (let i = 0; i < items.length; i++) if (padFocusKeyOf(items[i]) === padFocusKey) { idx = i; break; }
    }
    if (idx < 0) idx = 0;
    return applyPadFocus(items, idx);
  }

  // 选人页 DOM 重绘（槽位 / 添加剂 / 奶伴列表）后，把光标环找回来
  function syncPadFocus() {
    if (!padFocusKey) return;
    const items = padMenuItems();
    if (!items.length) return;
    let found = null;
    for (let i = 0; i < items.length; i++) if (padFocusKeyOf(items[i]) === padFocusKey) { found = items[i]; break; }
    if (!found) found = items[0];
    clearPadFocusRing();
    padFocusEl = found;
    found.classList.add('gp-focus');
    padFocusKey = padFocusKeyOf(found);
  }

  function rectOverlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }

  // 按屏幕几何位置移动光标：先取沿方向最近的一层（边缘间隙最小），
  // 再在同层内按垂直于方向的距离选最近；左右只在同一行内移动，不会从整行按钮跳到下一行。
  function movePadFocus(dir) {
    const items = padMenuItems();
    if (!items.length) return;
    let cur = padFocusEl && items.indexOf(padFocusEl) >= 0 ? padFocusEl : null;
    if (!cur) cur = ensurePadFocus();
    if (!cur) return;
    const cr = cur.getBoundingClientRect();
    const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
    const horiz = dir === 'left' || dir === 'right';
    const alignedList = [], fallbackList = [];
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const dxc = (r.left + r.width / 2) - cx, dyc = (r.top + r.height / 2) - cy;
      let primary, perp;
      if (dir === 'left') { if (dxc > -8) continue; primary = Math.max(0, cr.left - r.right); perp = Math.abs(dyc); }
      else if (dir === 'right') { if (dxc < 8) continue; primary = Math.max(0, r.left - cr.right); perp = Math.abs(dyc); }
      else if (dir === 'up') { if (dyc > -8) continue; primary = Math.max(0, cr.top - r.bottom); perp = Math.abs(dxc); }
      else { if (dyc < 8) continue; primary = Math.max(0, r.top - cr.bottom); perp = Math.abs(dxc); }
      let aligned;
      if (horiz) {
        const ov = rectOverlap(cr.top, cr.bottom, r.top, r.bottom);
        aligned = ov >= Math.min(14, Math.min(cr.height, r.height) * 0.4);
      } else {
        const ov = rectOverlap(cr.left, cr.right, r.left, r.right);
        aligned = ov >= Math.min(16, Math.min(cr.width, r.width) * 0.35);
      }
      const cand = { i: i, primary: primary, perp: perp };
      if (aligned) alignedList.push(cand);
      else if (!horiz && perp <= primary * 1.2 + 120) fallbackList.push(cand);
    }
    const pool = alignedList.length ? alignedList : fallbackList;
    if (!pool.length) return;
    let minP = Infinity;
    for (let i = 0; i < pool.length; i++) if (pool[i].primary < minP) minP = pool[i].primary;
    let best = null;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (c.primary > minP + 20) continue;
      if (!best || c.perp < best.perp - 0.5 || (Math.abs(c.perp - best.perp) <= 0.5 && c.primary < best.primary)) best = c;
    }
    if (best) applyPadFocus(items, best.i);
  }

  function activatePadFocus() {
    const el = ensurePadFocus();
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }

  // Start 键的主操作：各界面直接执行最主要的动作，不再依赖当前光标位置
  function padPrimaryAction() {
    if (G.screen === 'title') {
      const el = $('btn-solo');
      if (el && !el.disabled) { el.click(); return true; }
    } else if (G.screen === 'select') {
      const el = $('btn-start-battle');
      if (el && !el.disabled) { el.click(); return true; }
      if (godSolo()) {
        sel.pick = 0; sfx('deny'); refreshSelect();
        flashHint(0, '至少选择 1 位角色出战，再挑战奶神');
        return true;
      }
      const two = is2P();
      let side = 0;
      if (sel.p1.length === 3 && two) side = 1;
      const need = Math.max(0, 3 - teamOf(side).length);
      sel.pick = side; sfx('deny'); refreshSelect();
      if (need > 0) flashHint(side, 'P' + (side + 1) + ' 还差 ' + need + ' 位角色，选满 3 人才能开战');
      return true;
    } else if (G.screen === 'result') {
      const el = $('btn-again');
      if (el && !el.disabled) { el.click(); return true; }
    } else if (G.screen === 'battle' && G.ui.paused) {
      togglePause(false); return true;
    }
    return false;
  }

  function padGoBack() {
    if (G.screen === 'select') {
      const el = $('btn-back-title');
      if (el) { el.click(); return true; }
    }
    if (G.screen === 'result') {
      const el = $('btn-res-title');
      if (el) { el.click(); return true; }
    }
    if (G.screen === 'battle' && G.ui.paused) { togglePause(false); return true; }
    return false;
  }

  function padScrollModal(modal, dy) {
    const body = modal.querySelector('.modal-body');
    if (body) body.scrollTop += dy;
  }

  function padSwitchFrameTab(modal, delta) {
    if (modal.id !== 'modal-frames' || !D.CHAR_LIST || !D.CHAR_LIST.length) return;
    let i = D.CHAR_LIST.indexOf(G.frameTab);
    i = ((i + delta) % D.CHAR_LIST.length + D.CHAR_LIST.length) % D.CHAR_LIST.length;
    G.frameTab = D.CHAR_LIST[i];
    renderFrames(G.frameTab);
    sfx('ui');
  }

  function handleModalPad(st, modal) {
    clearPadFocusRing();
    for (let s = 0; s < 2; s++) {
      const ps = st.slots[s]; if (!ps) continue;
      const e = ps.edge, rp = ps.repeat;
      if (e.light || e.skill || e.pause) {
        closeModal(modal.id); sfx('ui');
        if (lastDevice === 'pad') padAutoFocus = true;
        return;
      }
      if (e.up || rp.up) { padScrollModal(modal, -90); return; }
      if (e.down || rp.down) { padScrollModal(modal, 90); return; }
      if (e.left || rp.left) { padSwitchFrameTab(modal, -1); return; }
      if (e.right || rp.right) { padSwitchFrameTab(modal, 1); return; }
    }
  }

  function handleMenuPad(st) {
    for (let s = 0; s < 2; s++) {
      const ps = st.slots[s]; if (!ps) continue;
      const e = ps.edge, rp = ps.repeat;
      if (G.screen === 'title' && e.debug) { openFrames(G.frameTab); return; }
      if (e.skill) { if (padGoBack()) return; continue; }
      if (e.pause) { if (padPrimaryAction()) return; continue; }
      if (e.light) { if (activatePadFocus()) return; continue; }
      if (e.up || rp.up) { movePadFocus('up'); return; }
      if (e.down || rp.down) { movePadFocus('down'); return; }
      if (e.left || rp.left) { movePadFocus('left'); return; }
      if (e.right || rp.right) { movePadFocus('right'); return; }
    }
  }

  function handleBattlePad(st) {
    for (let s = 0; s < 2; s++) {
      const ps = st.slots[s]; if (!ps) continue;
      if (ps.edge.debug) { toggleDebug(); return; }
      if (ps.edge.pause) { togglePause(true); return; }
    }
    for (let side = 0; side < 2; side++) {
      const ps = padForSide(side); if (!ps) continue;
      const e = ps.edge, dst = padPress[side];
      let active = false;
      for (const d in ps.held) if (ps.held[d]) { active = true; break; }
      if (!active) for (const k in e) if (e[k]) { active = true; break; }
      if (active && G.ui.device) G.ui.device[side] = 'pad';
      if (e.light) dst.light = true;
      if (e.skill) dst.skill = true;
      if (e.ult) dst.ult = true;
      if (e.sub) dst.sub = true;
      if (e.item) dst.item = true;
      if (e.summon) dst.summon = true;
    }
  }

  function pollGamepad(ts) {
    if (!padTracker) return;
    let raw = [];
    try { if (navigator.getGamepads) raw = navigator.getGamepads() || []; } catch (e) { raw = []; }
    padState = padTracker.update(raw, ts);
    let padActivity = false;
    for (let s = 0; s < 2 && !padActivity; s++) {
      const ps = padState.slots[s]; if (!ps) continue;
      for (const d in ps.held) if (ps.held[d]) { padActivity = true; break; }
      if (!padActivity) for (const k in ps.edge) if (ps.edge[k]) { padActivity = true; break; }
    }
    if (padActivity) lastDevice = 'pad';
    updatePadStatus();
    // 手柄操作也尝试解锁音频（Electron 桌面版允许免手势自动播放；网页版仍受浏览器手势策略限制）
    if (!padAudioTried) {
      for (let s = 0; s < 2 && !padAudioTried; s++) {
        const ps = padState.slots[s]; if (!ps) continue;
        for (const k in ps.edge) if (ps.edge[k]) { padAudioTried = true; try { A.unlock(); } catch (e) { /* ignore */ } break; }
      }
    }
    if (G.screen !== padMenuScreen) {
      padMenuScreen = G.screen;
      padFocusEl = null; padFocusKey = '';
      clearPadFocusRing();
      if (lastDevice === 'pad') padAutoFocus = true;
    }
    const modal = padModalEl();
    if (modal) {
      handleModalPad(padState, modal);
    } else if (G.screen === 'battle' && G.battle) {
      if (G.ui.paused) {
        if (padAutoFocus && lastDevice === 'pad') ensurePadFocus();
        padAutoFocus = false;
        handleMenuPad(padState);
      } else {
        padAutoFocus = false;
        handleBattlePad(padState);
      }
    } else if (G.screen === 'title' || G.screen === 'select' || G.screen === 'result') {
      if (padAutoFocus && lastDevice === 'pad') ensurePadFocus();
      padAutoFocus = false;
      handleMenuPad(padState);
    }
    updatePadHints();
  }

  // ============================== 主循环 ==============================
  let lastTs = 0, acc = 0, titleT = 0;

  function frameLoop(ts) {
    window.requestAnimationFrame(frameLoop);
    pollGamepad(ts);
    if (G.screen === 'title') {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(64, ts - lastTs); lastTs = ts;
      titleT += dt / 1000;
      R.drawTitleHero(tctx, titleT);
      return;
    }
    if (G.screen === 'battle' && G.battle) {
      if (!lastTs) { lastTs = ts; acc = 0; }
      // 低帧率补偿：单帧最多补 180ms / 10 步，机器卡顿或切回前台时仍尽量保持 60FPS 的模拟节奏
      const dt = Math.min(180, ts - lastTs); lastTs = ts;
      if (G.ui.paused) {
        acc = 0; press = [{}, {}];
      } else {
        acc += dt;
        let steps = 0;
        while (acc >= STEP && steps < 10) { stepBattle(); acc -= STEP; steps++; if (G.screen !== 'battle') break; }
        if (acc > STEP * 10) acc = 0;
      }
      if (G.screen === 'battle' && G.battle) R.drawBattle(gctx, G.battle, G.ui);
      return;
    }
    lastTs = 0; acc = 0;
  }

  // ============================== 演示直达（验收 / 截图用，不影响正常游玩） ==============================
  // 地址栏参数：?demo=select|battle|pause|result|howto|frames
  //   demo=battle 可加 &t=帧数 预演 N 帧、&debug=1 打开帧数调试层、&p1=wa,dan,shu、&team=fen,gou,wa、&item=candy、&mode=2p
  function runDemo() {
    let q;
    try { q = new URLSearchParams(window.location.search); } catch (e) { return false; }
    const demo = q.get('demo'); if (!demo) return false;
    const qd = q.get('diff');
    if (qd && DIFF[qd]) { G.diff = qd; refreshTitle(); }
    if (demo === 'howto') { openModal('modal-howto'); return true; }
    if (demo === 'frames') { openFrames(q.get('cid') || 'wa'); return true; }
    if (demo !== 'select' && demo !== 'battle' && demo !== 'pause' && demo !== 'result') return false;

    const demoMode = q.get('mode') === '2p' ? '2p' : 'solo';
    const demoGod = demoMode !== '2p' && G.diff === 'god';
    const p1ids = (q.get('p1') || 'wa,dan,shu').split(',').filter(function (c) { return D.CHARS[c]; });
    while (p1ids.length < 3) p1ids.push(D.CHAR_LIST[p1ids.length]);
    sel.itemId = D.ITEMS[q.get('item')] ? q.get('item') : 'candy';
    sel.itemId2 = D.ITEMS[q.get('item2')] ? q.get('item2') : sel.itemId;
    sel.summonId = D.SUMMONS[q.get('summon')] ? q.get('summon') : (D.CHARS[p1ids[0] || 'wa'].defaultSummon || 'cat');
    sel.summonId2 = D.SUMMONS[q.get('summon2')] ? q.get('summon2') : sel.summonId;
    sel.p1 = p1ids.slice(0, demoGod ? 5 : 3).map(function (c) { return { charId: c, itemId: sel.itemId, summonId: sel.summonId }; });
    sel.infoId = D.CHARS[q.get('info')] ? q.get('info') : sel.p1[0].charId;
    if (demoGod && q.get('ai')) {
      const an = parseInt(q.get('ai'), 10);
      sel.aiCount = (an >= 1 && an <= 3) ? an : 3;
    }
    openSelect(demoMode);
    const tids = (q.get('team') || (demoMode === '2p' ? 'fen,gou,wa' : '')).split(',').filter(function (c) { return D.CHARS[c]; });
    if (tids.length === 3 || (demoGod && tids.length >= 1 && tids.length <= 3)) {
      sel.p2 = tids.slice(0, 3).map(function (e) { return { charId: e, itemId: (demoMode === '2p' ? sel.itemId2 : D.CHARS[e].defaultItem), summonId: (demoMode === '2p' ? sel.summonId2 : (D.CHARS[e].defaultSummon || 'cat')) }; });
      if (demoMode === '2p') {
        // 给 P2 的 3 位都带上 P2 选定的添加剂与奶伴
        sel.p2.forEach(function (e) { e.itemId = sel.itemId2; e.summonId = sel.summonId2; });
        sel.pick = q.get('pick') === '1' ? 1 : (q.get('pick') === '0' ? 0 : sel.pick);
      }
      if (demoGod) sel.aiCount = sel.p2.length;
      refreshSelect();
    }
    if (demo === 'select') return true;

    startBattle();
    const b = G.battle;
    if (demo === 'result') {
      // 直接构造一份 2-0 的战报用于看结算页
      const mkF = function (side, slot) {
        const e = b.lineups[side][slot];
        const f = new E.Fighter(side, slot, e.charId, e.itemId, e.summonId);
        f.x = side === 0 ? 400 : C.W - 400; f.facing = side === 0 ? 1 : -1; f.state = 'idle';
        return f;
      };
      b.active[0] = 0; b.active[1] = Math.min(1, b.lineups[1].length - 1);
      b.fighters[0] = mkF(0, 0); b.fighters[0].totalDamageDealt = 52; b.fighters[0].totalHits = 14; b.fighters[0].hp = Math.round(b.fighters[0].maxHp * 0.42);
      b.fighters[1] = mkF(1, b.active[1]); b.fighters[1].totalDamageDealt = 31; b.fighters[1].totalHits = 8; b.fighters[1].hp = 0; b.fighters[1].state = 'ko';
      const c0 = b.lineups[1][0].charId;
      G.matchLog[0] = [];
      G.matchLog[1] = [{ charId: c0, name: D.CHARS[c0].name, dmg: 24, hits: 6, down: true, hp: 0, maxHp: D.CHARS[c0].stats.hp }];
      b.phase = 'end'; b.result = { winnerSide: 0, loserSide: 1 }; b.duelNo = 2;
      finishMatch();
      return true;
    }

    // 预演：P1 由脚本按键驱动（走近 → 普攻 → 再普攻），P2 交给 AI
    const n = Math.max(0, parseInt(q.get('t') || '0', 10) || 0);
    for (let i = 0; i < n; i++) {
      let ctrl = {};
      if (b.phase === 'fight') {
        const me = b.fighters[0], opp = b.fighters[1], ad = Math.abs(opp.x - me.x);
        const dir = opp.x > me.x ? 'right' : 'left';
        const k = i % 44;
        if (k === 6 && ad <= 132) ctrl.light = true;
        else if (k === 13 && ad <= 120) ctrl.light = true;
        else if (k === 20 && ad <= 112) { ctrl.light = true; }
        else if (ad > 104) ctrl[dir] = true;
      }
      b.step([ctrl, null]);
      b.takeSfx();
    }
    for (let s = 0; s < 2; s++) if (b.fighters[s]) G.prevF[s] = b.fighters[s];
    G.ui.debug = q.get('debug') === '1';
    if (demo === 'pause') { togglePause(true); }
    return true;
  }

  // ============================== 启动 ==============================
  // 头像画到 canvas 并打上 data-cid（素材异步加载完成后可一键重画所有 DOM 头像）
  function tagPortrait(cv, cid, size) {
    if (!cv) return;
    cv.dataset.cid = cid;
    R.paintPortrait(cv, cid, size);
  }
  function repaintPortraits() {
    document.querySelectorAll('canvas[data-cid]').forEach(function (cv) {
      R.paintPortrait(cv, cv.dataset.cid, cv.width);
    });
  }

  function init() {
    buildRoster();
    buildFrameTabs();
    buildHowtoRoster();
    bindTitle();
    bindSelect();
    bindResult();
    bindModals();

    $('btn-resume').addEventListener('click', function () { togglePause(false); });
    $('btn-restart').addEventListener('click', function () { held = {}; startBattle(); });
    $('btn-to-select').addEventListener('click', function () {
      togglePause(false); openSelect(G.mode, true);
    });
    $('btn-to-title').addEventListener('click', function () { togglePause(false); refreshTitle(); showScreen('title'); });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', function () { held = {}; });
    document.addEventListener('pointerdown', function () { A.unlock(); }, { once: true });
    // 鼠标 / 触摸一介入就收起手柄光标环
    document.addEventListener('pointerdown', function () {
      lastDevice = 'kb'; padAutoFocus = false;
      padFocusEl = null; padFocusKey = '';
      clearPadFocusRing();
    });

    // 默认演示阵容（对局前选人页每次也都会随机对手）
    sel.p2 = randTeam([]);
    refreshTitle();
    refreshSelect();
    showScreen('title');
    runDemo();
    window.requestAnimationFrame(frameLoop);
    // 写实序列帧素材是异步解码的：加载完后把选人卡 / 槽位 / 结算卡上的头像统一重画
    if (window.NAIJIA_SPRITES && window.NAIJIA_SPRITES.loadAll) {
      window.NAIJIA_SPRITES.loadAll().then(function () { repaintPortraits(); }, function () { });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // 便于在控制台/自动化验收里查看状态
  window.NAIJIA_GAME = {
    state: G, sel: sel, save: save,
    startBattle: startBattle, openSelect: openSelect, openFrames: openFrames, openModal: openModal, closeModal: closeModal,
    togglePause: togglePause, toggleDebug: toggleDebug, finishMatch: finishMatch, refreshTitle: refreshTitle,
    getPadState: function () { return padState; },
    getPadFocus: function () { return padFocusKey; },
  };
})();
