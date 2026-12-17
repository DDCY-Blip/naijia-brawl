/*
 * 奶家乱斗 · 音频层（WebAudio 合成，无外部音频文件）
 * 设计原则：打击音 + 笑声叠在一起——“被揍”这件事本身就要好笑。
 * 另外内置一首实时合成的 BGM《神经病之歌》（1 = D，112 BPM，全曲 55 小节循环）：
 *   主旋律 = 简谱逐音录入的方波 8-bit 主音；伴奏 = 贝斯 + 反拍和弦“啪” + 噪声音色鼓组。
 */
(function (global) {
  'use strict';

  let ctx = null, master = null;
  let muted = false;
  try { muted = global.localStorage.getItem('naijia_mute') === '1'; } catch (e) { /* ignore */ }
  let bgmOn = true;
  try { bgmOn = global.localStorage.getItem('naijia_bgm') !== '0'; } catch (e) { /* ignore */ }

  function unlock() {
    if (!ctx) {
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; return; }
    }
    if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
    if (ctx && bgmOn && !bgmTimer) ensureBgm(false);
    loadClips();
  }

  // ---------- 底层发声：可指定输出节点与绝对起始时间（BGM 调度用） ----------
  function toneAt(freq, dur, type, gain, opt, dest, t0) {
    if (!ctx) return;
    opt = opt || {};
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const a = opt.attack || 0.008;
    o.type = type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opt.to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(a, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = g;
    if (opt.lp) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(opt.lp, t0);
      g.connect(f); node = f;
    }
    o.connect(g); node.connect(dest || master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noiseAt(dur, gain, opt, dest, t0) {
    if (!ctx) return;
    opt = opt || {};
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = opt.type || 'bandpass';
    f.frequency.setValueAtTime(Math.max(30, opt.freq || 1200), t0);
    if (opt.to) f.frequency.exponentialRampToValueAtTime(Math.max(30, opt.to), t0 + dur);
    f.Q.value = opt.q || 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(dest || master);
    src.start(t0); src.stop(t0 + dur + 0.03);
  }

  function tone(freq, dur, type, gain, opt) {
    if (!ctx || muted) return;
    opt = opt || {};
    toneAt(freq, dur, type, gain, opt, master, ctx.currentTime + (opt.delay || 0));
  }

  function noise(dur, gain, opt) {
    if (!ctx || muted) return;
    opt = opt || {};
    noiseAt(dur, gain, opt, master, ctx.currentTime + (opt.delay || 0));
  }

  // 受击“哈哈哈”：带通噪声的“哈”+ 下滑三角波，按角色音高区分
  function giggle(pitch, heavy) {
    if (!ctx || muted) return;
    const n = heavy ? 4 : 2;
    const base = 520 * pitch;
    for (let i = 0; i < n; i++) {
      const d = i * 0.055;
      noise(0.06, heavy ? 0.15 : 0.085, { freq: 1050 * pitch, q: 2.2, delay: d });
      tone(base * (1 - i * 0.07), 0.07, 'triangle', heavy ? 0.11 : 0.065, { to: base * 0.58, delay: d });
    }
  }

  function laughBig() {
    if (!ctx || muted) return;
    const seq = [0, 0.1, 0.2, 0.29, 0.37, 0.44, 0.5, 0.55, 0.59];
    for (let i = 0; i < seq.length; i++) {
      const d = seq[i];
      const f = 560 * (1 - i * 0.035);
      noise(0.09, 0.19 - i * 0.008, { freq: 1150 * (1 - i * 0.025), q: 2, delay: d });
      tone(f, 0.1, 'triangle', 0.13, { to: f * 0.55, delay: d });
    }
  }

  // ============================== 角色语音片段（用户提供的 4 段 mp3） ==============================
  // 事件 → 角色 → 片段 key；片段数据在 js/clips.js（base64 内嵌，原始 mp3 同时保存在 audio/ 目录）
  //   victory  : 奶蛙 / 奶狗   每局胜利（KO 或时间到）时播放（clip1）
  //   ultStart : 奶鼠 clip2；奶蛋 / 奶粉 clip3；奶蛙 clip4（开奥义定格瞬间）
  //   sub      : 奶蛙 clip4（奶遁·脱壳成功时）
  const VOICE_CLIPS = {
    victory:  { wa: 'victory', gou: 'victory' },
    ultStart: { shu: 'ultShu', dan: 'ultDanFen', fen: 'ultDanFen', wa: 'waFlow' },
    sub:      { wa: 'waFlow' },
  };
  const CLIP_VOL = { victory: 1.0, ultShu: 1.0, ultDanFen: 1.0, waFlow: 1.0 };
  let clipBuf = {}, clipState = {}, clipPending = [], clipLast = null, voiceLaughMuteUntil = 0;

  function clipSource() {
    const c = global.NAIJIA_AUDIO_CLIPS;
    return (c && typeof c === 'object') ? c : {};
  }
  function ensureClip(key) {
    if (clipState[key] || !ctx) return;
    const src = clipSource()[key];
    if (!src) { clipState[key] = 3; return; }
    clipState[key] = 1;
    try {
      const b64 = String(src).replace(/^data:[^,]*,/, '');
      const bin = global.atob(b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const done = function (buf) {
        if (!buf) { clipState[key] = 3; return; }
        clipBuf[key] = buf; clipState[key] = 2;
        flushPendingClips();
      };
      const fail = function () { clipState[key] = 3; };
      const p = ctx.decodeAudioData(u8.buffer, done, fail);
      if (p && p.catch) p.catch(fail);
    } catch (e) { clipState[key] = 3; }
  }
  function loadClips() {
    if (!ctx) return;
    Object.keys(clipSource()).forEach(ensureClip);
  }
  function playClipBuffer(key) {
    if (!ctx || muted) return false;
    const buf = clipBuf[key];
    if (!buf) return false;
    try {
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = CLIP_VOL[key] == null ? 1 : CLIP_VOL[key];
      src.connect(g); g.connect(master); src.start(ctx.currentTime);
      return true;
    } catch (e) { return false; }
  }
  function flushPendingClips() {
    if (!ctx || !clipPending.length) return;
    const now = ctx.currentTime;
    const keep = [];
    for (let i = 0; i < clipPending.length; i++) {
      const p = clipPending[i];
      if (!clipBuf[p.key]) { if (p.t > now - 1.0) keep.push(p); continue; }
      if (p.t >= now - 0.5) playClipBuffer(p.key);
    }
    clipPending = keep;
  }
  function voiceClipFor(event, charId) {
    const m = VOICE_CLIPS[event];
    return (m && charId && m[charId]) || null;
  }
  function duckBgm(sec) {
    if (!ctx) return;
    bgmDuckUntil = Math.max(bgmDuckUntil, ctx.currentTime + sec);
    rampBgm();
    const token = ++duckToken;
    global.setTimeout(function () {
      if (!ctx || token !== duckToken) return;
      if (ctx.currentTime >= bgmDuckUntil - 0.03) bgmDuckUntil = 0;
      rampBgm();
    }, Math.ceil(sec * 1000) + 50);
  }
  function playVoiceClip(event, charId) {
    const key = voiceClipFor(event, charId);
    if (!key) return false;
    clipLast = { event: event, charId: charId || null, key: key, at: ctx ? ctx.currentTime : 0 };
    if (!ctx || muted) return true;
    if (!clipBuf[key]) {
      ensureClip(key);
      clipPending.push({ key: key, t: ctx.currentTime });
      if (clipPending.length > 8) clipPending.shift();
    } else {
      playClipBuffer(key);
    }
    const dur = clipBuf[key] ? clipBuf[key].duration : 1.2;
    duckBgm(Math.min(1.8, Math.max(0.6, dur * 0.8)));
    if (event === 'victory') voiceLaughMuteUntil = ctx.currentTime + Math.min(0.9, dur * 0.55);
    return true;
  }

  function sfx(key, o) {
    if (!ctx || muted) return;
    o = o || {};
    // 配了专属语音的事件：直接播录音片段（不再叠合成音）；victory 无片段时静默（合成音由 ko / laughBig / win 负责）
    if (key === 'victory') { playVoiceClip('victory', o.charId); return; }
    if ((key === 'ultStart' || key === 'sub') && voiceClipFor(key, o.charId)) { playVoiceClip(key, o.charId); return; }
    switch (key) {
      case 'hitLight':
        noise(0.07, 0.2, { freq: 900, to: 420 }); tone(180, 0.07, 'sine', 0.17, { to: 90 }); break;
      case 'hitMid':
        noise(0.1, 0.28, { freq: 760, to: 300 }); tone(150, 0.1, 'sine', 0.24, { to: 70 }); break;
      case 'hitHeavy':
        noise(0.16, 0.38, { freq: 620, to: 180, type: 'lowpass' }); tone(110, 0.16, 'sine', 0.32, { to: 48 });
        tone(240, 0.05, 'square', 0.07, { to: 100 }); break;
      case 'block':
        noise(0.05, 0.16, { freq: 2400, q: 3 }); tone(520, 0.05, 'triangle', 0.09, { to: 380 }); break;
      case 'jump': tone(300, 0.12, 'sine', 0.13, { to: 620 }); break;
      case 'jump2': tone(420, 0.12, 'sine', 0.12, { to: 840 }); noise(0.05, 0.05, { freq: 1800 }); break;
      case 'land': noise(0.07, 0.11, { freq: 240, type: 'lowpass' }); break;
      case 'down': noise(0.14, 0.2, { freq: 200, type: 'lowpass' }); tone(90, 0.14, 'sine', 0.18, { to: 50 }); break;
      case 'pop': tone(660, 0.08, 'sine', 0.15, { to: 990 }); break;
      case 'teleport': tone(400, 0.12, 'sine', 0.13, { to: 1400 }); noise(0.08, 0.09, { freq: 2200, to: 800 }); break;
      case 'crack': noise(0.12, 0.24, { freq: 1800, to: 600, q: 2 }); tone(220, 0.08, 'square', 0.07, { to: 120, delay: 0.02 }); break;
      case 'shoot': noise(0.14, 0.18, { freq: 600, to: 2400 }); tone(300, 0.14, 'sine', 0.11, { to: 740 }); break;
      case 'splat': noise(0.16, 0.2, { freq: 700, to: 220, type: 'lowpass' }); break;
      case 'pour': noise(0.3, 0.12, { freq: 900, to: 500 }); break;
      case 'rewrite':
        tone(520, 0.18, 'triangle', 0.15, { to: 780 }); tone(780, 0.22, 'triangle', 0.13, { to: 1040, delay: 0.1 });
        noise(0.25, 0.1, { freq: 1200, to: 2600 }); break;
      case 'ultStart':
        noise(0.3, 0.22, { freq: 300, to: 2200 }); tone(180, 0.35, 'sawtooth', 0.09, { to: 720, lp: 1400 }); break;
      case 'ult':
        tone(220, 0.16, 'square', 0.09, { to: 440, lp: 1600 }); tone(440, 0.2, 'triangle', 0.13, { to: 660, delay: 0.1 }); break;
      case 'ultHit':
        noise(0.22, 0.32, { freq: 520, to: 160, type: 'lowpass' }); tone(130, 0.22, 'sine', 0.28, { to: 44 });
        tone(660, 0.1, 'triangle', 0.11, { to: 330 }); break;
      case 'perfect':
        tone(660, 0.1, 'triangle', 0.18, { to: 990 }); tone(990, 0.16, 'triangle', 0.18, { to: 1480, delay: 0.06 });
        noise(0.12, 0.14, { freq: 2600 }); break;
      case 'sub':
        tone(700, 0.09, 'sine', 0.15, { to: 1300 }); tone(1300, 0.08, 'sine', 0.09, { to: 900, delay: 0.07 }); break;
      case 'ko':
        tone(520, 0.35, 'triangle', 0.18, { to: 120 }); noise(0.3, 0.22, { freq: 700, to: 180, type: 'lowpass' }); break;
      case 'laughBig':
        if (ctx.currentTime < voiceLaughMuteUntil) break; // 有胜利语音时让位给录音
        laughBig(); break;
      case 'giggle': giggle(o.pitch || 1, !!o.heavy); break;
      case 'protect':
        tone(680, 0.14, 'sine', 0.18, { to: 1020 }); tone(1020, 0.16, 'sine', 0.14, { to: 1360, delay: 0.08 }); break;
      case 'bark':
        noise(0.07, 0.26, { freq: 700, q: 2 }); tone(260, 0.07, 'square', 0.12, { to: 170, lp: 1200 });
        noise(0.07, 0.24, { freq: 640, q: 2, delay: 0.12 }); tone(240, 0.07, 'square', 0.1, { to: 150, lp: 1200, delay: 0.12 }); break;
      case 'door':
        noise(0.3, 0.14, { freq: 220, to: 140, q: 4 }); tone(150, 0.3, 'sawtooth', 0.06, { to: 200, lp: 600 }); break;
      case 'boom':
        noise(0.24, 0.34, { freq: 420, to: 90, type: 'lowpass' }); tone(120, 0.22, 'sine', 0.28, { to: 46 }); break;
      case 'toss': noise(0.08, 0.09, { freq: 1500, to: 900 }); break;
      case 'power':
        tone(392, 0.1, 'triangle', 0.14, { to: 523 }); tone(523, 0.12, 'triangle', 0.14, { to: 784, delay: 0.08 }); break;
      case 'meow': tone(880, 0.16, 'sine', 0.14, { to: 520 }); tone(920, 0.12, 'sine', 0.09, { to: 640, delay: 0.02 }); break;
      case 'zip': noise(0.1, 0.14, { freq: 1200, to: 3200 }); break;
      case 'chant':
        for (let i = 0; i < 5; i++) tone(520 + i * 60, 0.06, 'triangle', 0.12, { to: 620 + i * 60, delay: i * 0.055 }); break;
      case 'burst':
        noise(0.22, 0.32, { freq: 500, to: 120, type: 'lowpass' }); tone(140, 0.2, 'sine', 0.28, { to: 50 });
        tone(880, 0.14, 'triangle', 0.14, { to: 1320 }); break;
      case 'join':
        tone(523, 0.1, 'triangle', 0.14); tone(659, 0.1, 'triangle', 0.14, { delay: 0.09 }); tone(784, 0.16, 'triangle', 0.16, { delay: 0.18 }); break;
      case 'go':
        tone(784, 0.1, 'square', 0.07, { lp: 2000 }); tone(1046, 0.22, 'square', 0.07, { lp: 2400, delay: 0.08 }); break;
      case 'win':
        [523, 659, 784, 1046, 1318].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.16, { delay: i * 0.11 }); }); break;
      case 'bell': tone(988, 0.7, 'sine', 0.2); tone(1318, 0.5, 'sine', 0.1, { delay: 0.02 }); break;
      case 'ui': tone(620, 0.05, 'triangle', 0.09, { to: 760 }); break;
      case 'select': tone(520, 0.07, 'triangle', 0.11, { to: 780 }); break;
      case 'deny': tone(220, 0.1, 'square', 0.08, { to: 160, lp: 900 }); break;
      default: break;
    }
  }

  // ============================== BGM：神经病之歌 ==============================
  // 记谱约定：数字 1-7 为简谱音级（1 = D4），#/b 为升降，' 为高八度、, 为低八度；
  // 默认时值 0.5 拍（八分音符），"/拍数" 可逐音指定（如 7,/.375 表示附点十六分）。
  // 每小节 4 拍。主旋律按《神经病之歌》简谱逐小节录入；后半段双八度的高音跑动统一归到同一音区，更适合 8-bit 主音。
  const BGM = { name: '神经病之歌', bpm: 112, tonic: 62, barBeats: 4 };
  const BGM_LEAD = [
    // 主歌：有一天我闲着没事 就让言和讲个笑话……
    "6, 1 3 1 6, 1 3 1",
    "6, 1 3 1 7, 7,/.375 7,/.125 3, 3,",
    "6, 0 3, 0 6, 0 3, 0",
    "6, 0 3, 0 7, 7,/.375 7,/.125 #5, 0",
    "6 6 6 6 3' 6 6 6",
    "6 6 6 6 #5/.75 5/.25 3' 5",
    "6 6 6 6 6 6 6 6",
    "#5 5 5 5 6/1 0 6",
    "6' 5' 4' 3' 2' 1' 7 6",
    "5' 4' 3' 2' 1' 3' 0 6",
    "3' 3' 3' 3' 4' 3' 3' 3'",
    "2' 2' 2' 2' 4' 3' 3'/1",
    "2' 2' 1' 2' 3'/1 0 6",
    "3' 2' 1' 7 6 5 4 3",
    "2' 1' 7 6 5 7 0 6",
    "3' 2' 1' 7 6 5 4 3",
    "2' 1' 7 6 5/2",
    // 副歌：咿呀哈哈哈哈……
    "6 1' 3/1 #4 2 3'/1",
    "3' 4' #5' 6' 7' 5' 3'/1",
    "4' 3' 3' 2' 1' 2' 1' 7",
    "3' 2' 1' 7 6/1 0 6,",
    "3' 3' 3'/1 4' 3' 2'/1",
    "3' 1' 2' 3' 2' 1' 7/1",
    "6 7 1' 2' 3' 1' 4'/1",
    "3' 2' 1' 7 6/2",
    "0 1' 0 1' #2' 1' 1'/1",
    "0 7 0 7 1'/1 1' 7",
    // 快速“哈哈哈”段
    "6 6 6 6 1' 6/.25 6/.25 6 6",
    "6 6 6 6 #5/.75 5/.25 3' 5",
    "6 6 6 6 6 6 6 6",
    "#5/.75 5/.25 5 5 6/1 0 6",
    "7' 6' 5' 4' 3' 2' 1' 7",
    "6' 5' 4' 3' 2' 3' 6/1",
    "7' 6' 5' 4' 3' 2' 1' 7",
    "6' 5' 4' 3' 2'/2",
    "6 6 6 6 3' 6 6 6",
    "6 6 6 6 #5/.75 5/.25 3' 5",
    "6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25",
    "#5/.5 5/.25 5/.25 5/.5 5/.25 5/.25 6/.5 6/.25 0/.25 6 6",
    "#5/.5 5/.25 5/.25 5/.5 5/.25 5/.25 6/.5 6/.25 0/.25 6 6",
    "6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25",
    "#5/.5 5/.25 5/.25 5/.5 5/.25 5/.25 6/.5 6/.25 6/.25 5/.5 5/.25 5/.25",
    "6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25",
    "6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25 6/.5 6/.25 6/.25",
    "#5/.5 5/.25 5/.25 5/.5 5/.25 5/.25 6/.5 6/.25 0/.25 6 6",
    // 收尾
    "6 1' 3/1 4' 2' 3'/1",
    "3' 1' 2' 3' 2' 1' 7/1",
    "3' 4' 5' 6' 7' 5' 3'/1",
    "4' 3' 3' 2' 1' 2' 1' 7",
    "3' 2' 1' 7 6/1 0 6",
    "3' 3' 3'/1 4' 3' 2'/1",
    "3' 1' 2' 3' 2' 1' 7/1",
    "6 7 1' 2' 3' 1' 4'/1",
    "3' 2' 1' 7 6/2",
    "1' 1' 1' 1' 1' 1' 6 6",
  ];
  // 每小节和弦（相对 1 的级数）：Am=6m、C=1、Dm=2m、E=3M（#5 的副属）、F=4、G=5、D=2M（#4）
  const BGM_CHORDS = (
    "Am Am Am E Am Am Am E Am C C Dm E Am G Am G " +
    "D E Am Am C Am F Am C G Am " +
    "Am Am E Am Am Am Dm Am E Am Am E Am Am Am Am E D Am Am Dm Am C Am F Am Am"
  ).split(' ');
  const BGM_CHORD = { Am: [9, 3], C: [0, 4], Dm: [2, 3], E: [4, 4], F: [5, 4], G: [7, 4], D: [2, 4] };
  const BGM_DEG = [0, 2, 4, 5, 7, 9, 11];
  const BGM_FAST_FROM = 28 - 1, BGM_FAST_TO = 47 - 1; // 0 基小节号：第 28–47 小节为快速段

  function bgmMidi(tok) {
    let i = 0, acc = 0;
    if (tok.charAt(0) === '#') { acc = 1; i = 1; }
    else if (tok.charAt(0) === 'b') { acc = -1; i = 1; }
    const deg = parseInt(tok.charAt(i), 10); i++;
    let oct = 0;
    while (i < tok.length) {
      const c = tok.charAt(i);
      if (c === "'") { oct++; i++; } else if (c === ',') { oct--; i++; } else break;
    }
    if (deg === 0) return { rest: true, midi: 0 };
    return { rest: false, midi: BGM.tonic + BGM_DEG[deg - 1] + acc + oct * 12 };
  }

  function buildBgm() {
    const events = [], errors = [];
    let beat = 0;
    for (let b = 0; b < BGM_LEAD.length; b++) {
      const toks = BGM_LEAD[b].trim().split(/\s+/);
      let off = 0;
      for (let i = 0; i < toks.length; i++) {
        const parts = toks[i].split('/');
        const dur = parts.length > 1 ? parseFloat(parts[1]) : 0.5;
        if (!(dur > 0)) { errors.push('bar ' + (b + 1) + ' bad dur ' + toks[i]); continue; }
        const m = bgmMidi(parts[0]);
        if (!m.rest) events.push({ beat: beat + off, voice: 'lead', midi: m.midi, dur: dur });
        off += dur;
      }
      if (Math.abs(off - BGM.barBeats) > 1e-6) errors.push('bar ' + (b + 1) + ' beats=' + off);
      beat += BGM.barBeats;
    }
    const totalBeats = beat;
    if (BGM_CHORDS.length !== BGM_LEAD.length) errors.push('chords=' + BGM_CHORDS.length + ' bars=' + BGM_LEAD.length);
    for (let b = 0; b < BGM_LEAD.length; b++) {
      const ch = BGM_CHORD[BGM_CHORDS[b]] || BGM_CHORD.Am;
      const fast = b >= BGM_FAST_FROM && b <= BGM_FAST_TO;
      const base = b * BGM.barBeats;
      const bassRoot = BGM.tonic + ch[0] - 24;
      // 贝斯：普通段“嘭-嚓”跳音，快速段八分音符推进
      if (!fast) {
        [[0, 0, .45], [1, 7, .3], [2, 0, .45], [3, 7, .3], [3.5, 12, .26]].forEach(function (p) {
          events.push({ beat: base + p[0], voice: 'bass', midi: bassRoot + p[1], dur: p[2] });
        });
      } else {
        for (let s = 0; s < 8; s++) {
          events.push({ beat: base + s * 0.5, voice: 'bass', midi: bassRoot + (s % 2 ? (s === 7 ? 12 : 7) : 0), dur: .32 });
        }
      }
      // 反拍和弦“啪”
      const pr = bassRoot + 24;
      [0.5, 1.5, 2.5, 3.5].forEach(function (o) {
        events.push({ beat: base + o, voice: 'pah', midi: pr, dur: .14 });
        events.push({ beat: base + o, voice: 'pah', midi: pr + ch[1], dur: .14 });
        events.push({ beat: base + o, voice: 'pah', midi: pr + 7, dur: .14 });
        events.push({ beat: base + o, voice: 'pah', midi: pr + 12, dur: .14, soft: true });
      });
      // 鼓组
      [0, 2].forEach(function (o) { events.push({ beat: base + o, voice: 'kick', vel: 1 }); });
      if (fast) events.push({ beat: base + 1.5, voice: 'kick', vel: 0.7 });
      [1, 3].forEach(function (o) { events.push({ beat: base + o, voice: 'snare', vel: 1 }); });
      for (let s = 0; s < 8; s++) events.push({ beat: base + s * 0.5, voice: 'hat', vel: s % 2 === 0 ? 0.9 : 0.55 });
      if (fast) {
        events.push({ beat: base + 3.25, voice: 'hat', vel: 0.5 });
        events.push({ beat: base + 3.75, voice: 'hat', vel: 0.5 });
      }
      // 段落收尾小加花 + 段落起点镲片
      if (b === 7 || b === 16 || b === 26 || b === 34 || b === 46 || b === 54) {
        events.push({ beat: base + 3.5, voice: 'snare', vel: 0.5 });
        events.push({ beat: base + 3.75, voice: 'snare', vel: 0.7 });
      }
      if (b === 0 || b === 17 || b === 27 || b === 47) events.push({ beat: base, voice: 'crash', vel: 0.9 });
    }
    events.sort(function (a, b2) { return a.beat - b2.beat; });
    BGM.events = events;
    BGM.bars = BGM_LEAD.length;
    BGM.totalBeats = totalBeats;
    BGM.errors = errors;
  }
  buildBgm();

  let bgmGain = null, bgmTimer = null, bgmScene = 'title', bgmIdx = 0, bgmLoop = 0, bgmLoopStart = 0, bgmRendering = false;
  let bgmDuckUntil = 0, duckToken = 0;
  const BGM_BEAT_SEC = 60 / BGM.bpm;
  const BGM_VOL = { title: 0.85, select: 0.7, battle: 0.5, pause: 0.25, result: 0.75 };

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function rampBgm() {
    if (!ctx || !bgmGain) return;
    const base = bgmOn ? (BGM_VOL[bgmScene] || 0.6) : 0.0001;
    const target = ctx.currentTime < bgmDuckUntil ? Math.max(0.0001, base * 0.32) : base;
    const t = ctx.currentTime;
    try {
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setTargetAtTime(Math.max(0.0001, target), t, 0.07);
    } catch (e) { bgmGain.gain.value = Math.max(0.0001, target); }
  }

  function stopBgmTimer() {
    if (bgmTimer) { try { global.clearInterval(bgmTimer); } catch (e) { /* ignore */ } bgmTimer = null; }
  }

  function ensureBgm(restart) {
    if (!ctx || !bgmOn) return;
    if (!bgmGain) {
      bgmGain = ctx.createGain();
      bgmGain.gain.value = 0.0001;
      bgmGain.connect(master);
    }
    if (restart || !bgmTimer) {
      bgmIdx = 0; bgmLoop = 0; bgmLoopStart = ctx.currentTime + 0.08;
    }
    if (!bgmTimer) {
      bgmTimer = global.setInterval(bgmTick, 25);
      if (bgmTimer && bgmTimer.unref) bgmTimer.unref();
    }
    rampBgm();
  }

  function scheduleBgm(ev, t) {
    const t0 = Math.max(ctx.currentTime + 0.001, t);
    switch (ev.voice) {
      case 'lead': {
        const f = mtof(ev.midi);
        const dur = Math.max(0.06, ev.dur * BGM_BEAT_SEC * 0.92);
        toneAt(f, dur, 'square', 0.1, { lp: 2400, attack: 0.005 }, bgmGain, t0);
        toneAt(f, dur, 'triangle', 0.115, { attack: 0.004 }, bgmGain, t0);
        break;
      }
      case 'bass': {
        const f = mtof(ev.midi);
        const dur = Math.max(0.08, ev.dur * BGM_BEAT_SEC * 0.85);
        toneAt(f, dur, 'triangle', 0.3, { lp: 750 }, bgmGain, t0);
        toneAt(f, dur, 'square', 0.06, { lp: 380 }, bgmGain, t0);
        break;
      }
      case 'pah': {
        const f = mtof(ev.midi);
        toneAt(f, 0.085, 'triangle', ev.soft ? 0.034 : 0.062, { lp: 2200 }, bgmGain, t0);
        if (!ev.soft) toneAt(f, 0.085, 'square', 0.022, { lp: 1800 }, bgmGain, t0);
        break;
      }
      case 'kick':
        toneAt(150, 0.13, 'sine', 0.42 * ev.vel, { to: 45 }, bgmGain, t0); break;
      case 'snare':
        noiseAt(0.08, 0.19 * ev.vel, { freq: 1700, q: 1.0 }, bgmGain, t0);
        toneAt(190, 0.05, 'triangle', 0.09 * ev.vel, { to: 120 }, bgmGain, t0); break;
      case 'hat':
        noiseAt(0.028, 0.08 * ev.vel, { freq: 8200, q: 0.7, type: 'highpass' }, bgmGain, t0); break;
      case 'crash':
        noiseAt(0.45, 0.11 * ev.vel, { freq: 5200, q: 0.6, type: 'highpass' }, bgmGain, t0); break;
      default: break;
    }
  }

  // 前瞻调度：每 25ms 检查一次，把未来 0.2 秒内的音符按绝对时间排进 WebAudio 时间轴
  function bgmTick() {
    if (!ctx || !bgmOn || !bgmGain || !BGM.events || bgmRendering) return;
    const now = ctx.currentTime;
    if (bgmLoopStart < now - 1.0) { bgmIdx = 0; bgmLoop = 0; bgmLoopStart = now + 0.06; }
    let guard = 0;
    while (guard++ < 160) {
      const ev = BGM.events[bgmIdx];
      const t = bgmLoopStart + ev.beat * BGM_BEAT_SEC;
      if (t > now + 0.2) break;
      if (t >= now - 0.04) scheduleBgm(ev, t);
      bgmIdx++;
      if (bgmIdx >= BGM.events.length) {
        bgmIdx = 0; bgmLoop++;
        bgmLoopStart += BGM.totalBeats * BGM_BEAT_SEC;
      }
    }
  }

  function bgm(scene) {
    if (!scene) return;
    bgmScene = scene;
    if (!ctx) return;
    if (bgmOn) { if (!bgmTimer) ensureBgm(false); else rampBgm(); }
    else rampBgm();
  }

  function setBgmEnabled(on) {
    bgmOn = !!on;
    try { global.localStorage.setItem('naijia_bgm', bgmOn ? '1' : '0'); } catch (e) { /* ignore */ }
    if (!ctx) return;
    if (bgmOn) ensureBgm(true);
    else { stopBgmTimer(); rampBgm(); }
  }

  // 离线渲染自检：不依赖声卡，把 BGM 从 fromBeat 起渲染 seconds 秒，返回峰值/响度/静音占比（Node 无 OfflineAudioContext 时返回 null）
  function renderBgmOffline(seconds, fromBeat) {
    return new Promise(function (resolve, reject) {
      const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
      if (!OAC) { resolve(null); return; }
      seconds = Math.max(1, Math.min(30, seconds || 8)); fromBeat = fromBeat || 0;
      const rate = 22050;
      const savedCtx = ctx, savedMaster = master, savedGain = bgmGain, savedOn = bgmOn, savedTimer = bgmTimer;
      const restore = function () { ctx = savedCtx; master = savedMaster; bgmGain = savedGain; bgmOn = savedOn; bgmTimer = savedTimer; bgmRendering = false; };
      try {
        bgmRendering = true;
        const oc = new OAC(1, Math.ceil(rate * seconds), rate);
        ctx = oc; bgmOn = true; bgmTimer = null;
        master = oc.createGain(); master.gain.value = 0.55; master.connect(oc.destination);
        bgmGain = oc.createGain(); bgmGain.gain.value = BGM_VOL[bgmScene] || 0.6; bgmGain.connect(master);
        for (let i = 0; i < BGM.events.length; i++) {
          const ev = BGM.events[i];
          if (ev.beat < fromBeat) continue;
          const t = 0.08 + (ev.beat - fromBeat) * BGM_BEAT_SEC;
          if (t > seconds - 0.05) break;
          scheduleBgm(ev, t);
        }
        const done = function (buf) {
          restore();
          const d = buf.getChannelData(0);
          let peak = 0, sum = 0, n = 0, quiet = 0;
          for (let i = 0; i < d.length; i++) {
            const a = d[i] < 0 ? -d[i] : d[i];
            if (a > peak) peak = a;
            if (i > rate * 0.1) { sum += d[i] * d[i]; n++; if (a < 0.002) quiet++; }
          }
          resolve({ peak: +peak.toFixed(4), rms: +Math.sqrt(sum / Math.max(1, n)).toFixed(4), seconds: seconds, fromBeat: fromBeat, silentRatio: +(quiet / Math.max(1, n)).toFixed(3) });
        };
        const p = oc.startRendering();
        if (p && p.then) p.then(done, function (e) { restore(); reject(e); });
        else oc.oncomplete = function () { done(oc.buffer); };
      } catch (e) { restore(); reject(e); }
    });
  }

  function bgmInfo() {
    return {
      name: BGM.name, on: bgmOn, scene: bgmScene,
      ctxState: ctx ? ctx.state : null, timer: !!bgmTimer,
      idx: bgmIdx, loop: bgmLoop, bars: BGM.bars, totalBeats: BGM.totalBeats,
      bpm: BGM.bpm, notes: BGM.events ? BGM.events.length : 0,
      pos: bgmLoopStart, elapsed: ctx ? ctx.currentTime : 0,
    };
  }

  global.NAIJIA_AUDIO = {
    unlock: unlock, sfx: sfx,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      try { global.localStorage.setItem('naijia_mute', muted ? '1' : '0'); } catch (e) { /* ignore */ }
    },
    bgm: bgm,
    isBgmOn: function () { return bgmOn; },
    setBgmEnabled: setBgmEnabled,
    bgmInfo: bgmInfo,
    renderBgmOffline: renderBgmOffline,
    bgmSong: BGM,
    voiceClipFor: voiceClipFor,
    isClipReady: function (key) { return clipState[key] === 2; },
    clipsDecoded: function () {
      const ks = Object.keys(clipSource());
      return ks.length > 0 && ks.every(function (k) { return clipState[k] === 2; });
    },
    clipInfo: function () {
      const ks = Object.keys(clipSource()), state = {}, durations = {};
      ks.forEach(function (k) { state[k] = clipState[k] || 0; if (clipBuf[k]) durations[k] = +clipBuf[k].duration.toFixed(3); });
      return { keys: ks, state: state, durations: durations, pending: clipPending.length, lastPlayed: clipLast };
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
