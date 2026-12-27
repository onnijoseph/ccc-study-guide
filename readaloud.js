/* Read aloud for the books of The Living Library.
   Reads the page with the device's own voice and follows along on screen, word by word where the device allows.
   Each kind of passage has its own sound and light: a temple bell for Scripture, an organ for prayer,
   a heartbeat for scenarios, a music box for questions, and a soft bed of music in the key of the book.
   Everything is made live in the browser: no audio files, nothing sent anywhere. */
(function () {
  'use strict';
  const HAS_TTS = 'speechSynthesis' in window && !!window.SpeechSynthesisUtterance;
  const CAN_CLIP = !!(window.crypto && crypto.subtle && window.TextEncoder);
  if (!HAS_TTS && !CAN_CLIP) return;
  const me = document.currentScript, BOOK = (me && me.dataset.book) || 'book', HOOK = window.ONNI_RA || {};
  const bookKey = () => HOOK.book ? HOOK.book() : BOOK;
  const SS = HAS_TTS ? window.speechSynthesis : { speak() { }, cancel() { }, getVoices() { return []; }, set onvoiceschanged(f) { } }, $ = (s, r = document) => r.querySelector(s);
  const PREF_KEY = 'onni-ra', LS = (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; } })();
  const pref = Object.assign({ rate: 1, fx: true, vol: 0.7, two: true, auto: true, voice: '', author: true }, LS);
  const savePref = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) { } };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- the kinds of passage ---------------- */
  const CAT = {
    title:      { e: '✨', n: 'Title',        c: '#f3dc9a', rate: 0.95, pitch: 1 },
    prose:      { e: '📜', n: 'Reading',      c: '#e9d9b8', rate: 1, pitch: 1 },
    scripture:  { e: '📖', n: 'Scripture',    c: '#ffd27a', rate: 0.88, pitch: 0.95, alt: true },
    vision:     { e: '👁️', n: 'Vision',       c: '#b48aff', rate: 0.9, pitch: 0.97 },
    testimony:  { e: '🕊️', n: 'Testimony',    c: '#9fd8ff', rate: 0.95, pitch: 1 },
    prayer:     { e: '🔥', n: 'Prayer',       c: '#ff8a4a', rate: 0.88, pitch: 0.96 },
    practice:   { e: '🕯️', n: 'Practice',     c: '#ffc66a', rate: 0.97, pitch: 1 },
    reflection: { e: '🤔', n: 'Think',        c: '#7fd0ff', rate: 0.93, pitch: 1.02 },
    act:        { e: '✅', n: 'Act',          c: '#5fd38a', rate: 1, pitch: 1.03 },
    apps:       { e: '🛠️', n: 'Apply',        c: '#ffb347', rate: 1, pitch: 1.02 },
    paths:      { e: '⚖️', n: 'Two paths',    c: '#f3dc9a', rate: 0.97, pitch: 1 },
    story:      { e: '🌍', n: 'Real life',    c: '#8fe0b0', rate: 1.02, pitch: 1.02 },
    scenario:   { e: '🎯', n: 'Scenario',     c: '#ff6b8a', rate: 1.02, pitch: 1 },
    figure:     { e: '📐', n: 'Diagram',      c: '#cfe2ff', rate: 1, pitch: 1 },
    verdict:    { e: '🏁', n: 'Outcome',      c: '#ffe08a', rate: 0.97, pitch: 1 },
    bible:      { e: '📜', n: 'Holy Bible',   c: '#ffd27a', rate: 0.93, pitch: 0.97 },
    hymn:       { e: '🎶', n: 'Hymn',         c: '#c9b6ff', rate: 0.92, pitch: 0.98 }
  };
  const RULES = [
    ['bible', '.bible-text'], ['hymn', '.hymn-text'], ['scenario', '.scn-opt'], ['verdict', '.scn-out'], ['reflection', '.scn-you'], ['act', '.scn-week'], ['scenario', '.scn'],
    ['scripture', '.verse, blockquote, .epi, .ref, .refs, .story > .box, .pkey'],
    ['prayer', '.ppw, .prayer, .box.prayer'], ['testimony', '.circlebox'], ['vision', '.vision'],
    ['reflection', '.think, .box.reflection, .box.questions, .qz'], ['act', '.chk, .box.takeaways'],
    ['apps', '.apps, .box.application'], ['paths', '.paths'], ['practice', '.cele, .hw, .box.howto, .case > h3 + .hw'],
    ['story', '.case, .c3'], ['figure', 'figure, .fig'],
    ['title', '.chhead, .phead, .hero, .partop, .pfull, .cover']
  ];
  const KEYWORDS = [
    [/prayer|pray\b/i, 'prayer'], [/think|reflect|question|knowledge check/i, 'reflection'], [/\bact\b|takeaway|commitment/i, 'act'],
    [/application|apply/i, 'apps'], [/scenario|simulator/i, 'scenario'], [/real life/i, 'story'], [/two paths/i, 'paths'],
    [/circle|testimony/i, 'testimony'], [/what this|exposition|blueprint|shows|introduction/i, 'prose'], [/vision/i, 'vision'],
    [/keeping the watch|step by step|practice|how to/i, 'practice'], [/glance|story|scripture|the psalm|see it/i, 'scripture']
  ];
  const CANDS = 'h1,h2,h3,h4,p,li,blockquote,.epi,.ref,.refs,.tag,.role,.c3>div,.story>.box,.paths>.ph,.paths>.c,.scn-opt,.chk>span,.scn-step>span,.scn-verdict,.scn-key,.qz button,.k,.kicker,.sub,.by,.num,.tk>div,details.q>summary';
  const SKIP = 'nav,#nav,#topbar,.pager,.donebar,.toolbar,.chips,.pmark,.big,.psn,.scn-who,.scn-all,.scn-again,.scn-tag,textarea,.hint,svg,#gate,.ra-ui,figure.dia,figure.viz,.legend,.field,.stats,.strip,.plist,.parts,.symrow,select,.ctas,.muted,.ra-skip,.lines,.box.questions>p';

  /* ---------------- sound: made live with the Web Audio API ---------------- */
  const ROOT = { ccc: 62, kp: 58, si: 67, bw: 63, sw: 65, inc: 57, bible: 60, hymns: 62 }[BOOK] || 60;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  let ac = null, master = null, wet = null, bed = null;
  function audio() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ac = new AC(); master = ac.createGain(); master.gain.value = pref.fx ? pref.vol : 0; master.connect(ac.destination);
    const len = ac.sampleRate * 2.6, buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); }
    const conv = ac.createConvolver(); conv.buffer = buf; wet = ac.createGain(); wet.gain.value = 1; const wg = ac.createGain(); wg.gain.value = 0.32;
    wet.connect(conv); conv.connect(wg); wg.connect(master);
    return ac;
  }
  const setVol = () => { if (master) master.gain.setTargetAtTime(pref.fx ? pref.vol : 0, ac.currentTime, 0.1); };
  function tone(f, { t = 0, d = 0.6, type = 'sine', g = 0.2, a = 0.005, cut = 0, rv = 0.5, det = 0 } = {}) {
    if (!ac || !pref.fx) return; const t0 = ac.currentTime + t, o = ac.createOscillator(), v = ac.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = det; v.gain.setValueAtTime(0.0001, t0); v.gain.exponentialRampToValueAtTime(g, t0 + a); v.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    let n = o; if (cut) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cut; o.connect(fl); n = fl; }
    n.connect(v); v.connect(master); if (rv) { const s = ac.createGain(); s.gain.value = rv; v.connect(s); s.connect(wet); }
    o.start(t0); o.stop(t0 + d + 0.05);
  }
  function noise({ t = 0, d = 0.5, g = 0.12, f1 = 400, f2 = 3000, q = 1.2 } = {}) {
    if (!ac || !pref.fx) return; const t0 = ac.currentTime + t, len = Math.ceil(ac.sampleRate * d), b = ac.createBuffer(1, len, ac.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < len; i++) x[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(); s.buffer = b;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q; bp.frequency.setValueAtTime(f1, t0); bp.frequency.exponentialRampToValueAtTime(f2, t0 + d);
    const v = ac.createGain(); v.gain.setValueAtTime(0.0001, t0); v.gain.exponentialRampToValueAtTime(g, t0 + d * 0.3); v.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    s.connect(bp); bp.connect(v); v.connect(master); const r = ac.createGain(); r.gain.value = 0.4; v.connect(r); r.connect(wet); s.start(t0);
  }
  const bell = (m, t = 0, g = 0.16, d = 4) => [1, 2.01, 2.76, 4.07, 5.43].forEach((k, i) => tone(hz(m) * k, { t, d: d / (1 + i * 0.6), g: g / (1 + i * 1.3), rv: 0.9 }));
  const pluck = (m, t = 0, g = 0.14) => { tone(hz(m), { t, d: 0.9, type: 'triangle', g, cut: 2400, rv: 0.4 }); tone(hz(m) * 2, { t, d: 0.4, g: g * 0.3, rv: 0.3 }); };
  const ping = (m, t = 0, g = 0.12) => { tone(hz(m), { t, d: 1.4, g, rv: 0.8 }); tone(hz(m) * 3, { t, d: 0.5, g: g * 0.25, rv: 0.6 }); };
  const tick = (t = 0) => { tone(1800, { t, d: 0.05, type: 'square', g: 0.04, cut: 3000, rv: 0.1 }); tone(1200, { t: t + 0.06, d: 0.06, type: 'square', g: 0.03, cut: 3000, rv: 0.1 }); };
  const wood = (m, t = 0) => tone(hz(m), { t, d: 0.25, type: 'triangle', g: 0.12, cut: 1600, rv: 0.2 });
  const thump = (t = 0, g = 0.26) => { tone(58, { t, d: 0.22, g, rv: 0 }); tone(52, { t: t + 0.24, d: 0.2, g: g * 0.7, rv: 0 }); };
  const chord = (ms, o) => ms.forEach((m, i) => tone(hz(m), Object.assign({ det: (i % 2 ? 4 : -4) }, o)));
  const sparkle = (t = 0) => [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => ping(ROOT + 12 + s, t + i * 0.07, 0.07));
  const amen = (t = 0) => { chord([ROOT - 7, ROOT - 3, ROOT], { t, d: 1.3, type: 'sawtooth', g: 0.035, a: 0.25, cut: 1100, rv: 0.8 }); chord([ROOT - 12, ROOT - 8, ROOT - 5, ROOT], { t: t + 1.1, d: 2.6, type: 'sawtooth', g: 0.035, a: 0.3, cut: 1100, rv: 0.9 }); };
  const bird = (t = 0) => { if (!ac || !pref.fx) return; const t0 = ac.currentTime + t; for (let k = 0; k < 3; k++) { const o = ac.createOscillator(), v = ac.createGain(), s = t0 + k * 0.13; o.frequency.setValueAtTime(3200, s); o.frequency.exponentialRampToValueAtTime(4800, s + 0.06); o.frequency.exponentialRampToValueAtTime(2600, s + 0.1); v.gain.setValueAtTime(0.0001, s); v.gain.exponentialRampToValueAtTime(0.025, s + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, s + 0.11); o.connect(v); v.connect(master); const r = ac.createGain(); r.gain.value = 0.5; v.connect(r); r.connect(wet); o.start(s); o.stop(s + 0.13); } };

  // the bed: a soft chord under the voice, in the key of the book, coloured by the kind of passage
  const BEDS = {
    title:      { n: [0, 7, 12, 16], w: 'sine', cut: 0, g: 0.022, o: 0 },
    prose:      { n: [0, 7, 16], w: 'sine', cut: 0, g: 0.016, o: -12 },
    scripture:  { n: [12, 19, 24, 28], w: 'triangle', cut: 3200, g: 0.016, o: 0, shimmer: true },
    vision:     { n: [0, 2, 7, 14], w: 'sine', cut: 0, g: 0.022, o: -12, trem: 0.18, extra: 'vision' },
    testimony:  { n: [0, 4, 11, 16], w: 'triangle', cut: 1400, g: 0.018, o: -12 },
    prayer:     { n: [0, 4, 7, 12], w: 'sawtooth', cut: 900, g: 0.012, o: -12 },
    practice:   { n: [0, 5, 9, 14], w: 'sine', cut: 0, g: 0.015, o: -12 },
    reflection: { n: [0, 7], w: 'sine', cut: 0, g: 0.01, o: 0 },
    act:        { n: [0, 4, 7], w: 'sine', cut: 0, g: 0.012, o: 0 },
    apps:       { n: [0, 4, 9], w: 'sine', cut: 0, g: 0.013, o: 0 },
    paths:      { n: [0, 7, 15], w: 'sine', cut: 0, g: 0.014, o: -12 },
    story:      { n: [0, 4, 7], w: 'triangle', cut: 1800, g: 0.012, o: -12, extra: 'arp' },
    scenario:   { n: [0, 1, 7], w: 'sine', cut: 0, g: 0.014, o: -24, extra: 'heart' },
    figure:     { n: [0, 7, 14], w: 'sine', cut: 0, g: 0.014, o: 0 },
    verdict:    { n: [0, 4, 7, 12], w: 'sine', cut: 0, g: 0.016, o: 0 },
    bible:      { n: [0, 7, 12, 16, 19], w: 'triangle', cut: 1600, g: 0.014, o: -12, trem: 0.07 },
    hymn:       { n: [0, 4, 7, 12], w: 'sawtooth', cut: 900, g: 0.01, o: -12 }
  };
  function setBed(cat) {
    if (!ac) return; const key = pref.fx ? cat : 'off'; if (bed && bed.key === key) return;
    const old = bed; bed = null;
    if (old) { old.v.gain.setTargetAtTime(0.0001, ac.currentTime, 0.5); clearInterval(old.iv); setTimeout(() => old.os.forEach(o => { try { o.stop(); } catch (e) { } }), 2500); }
    if (!pref.fx) { bed = { key, v: ac.createGain(), os: [], iv: 0 }; return; }
    const r = BEDS[cat] || BEDS.prose, v = ac.createGain(); v.gain.value = 0.0001; v.connect(master); const sv = ac.createGain(); sv.gain.value = 0.6; v.connect(sv); sv.connect(wet);
    let out = v; if (r.cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = r.cut; f.connect(v); out = f; }
    const os = [];
    r.n.forEach((s, i) => { const o = ac.createOscillator(); o.type = r.w; o.frequency.value = hz(ROOT + r.o + s); o.detune.value = (i % 2 ? 5 : -5); const g = ac.createGain(); g.gain.value = 1 / r.n.length; o.connect(g); g.connect(out); o.start(); os.push(o); });
    if (r.trem || r.shimmer) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = r.trem || 0.6; lg.gain.value = r.g * 0.6; l.connect(lg); lg.connect(v.gain); l.start(); os.push(l); }
    v.gain.setTargetAtTime(r.g, ac.currentTime + 0.05, 0.8);
    let iv = 0, k = 0;
    const extra = r.extra || (BOOK === 'si' && (cat === 'prose' || cat === 'story') ? 'birds' : BOOK === 'inc' && cat === 'title' ? 'vision' : '');
    if (extra === 'heart') iv = setInterval(() => { if (playing()) thump(0, 0.2); }, 1050);
    else if (extra === 'vision') iv = setInterval(() => { if (playing()) bell(ROOT - 12, 0, 0.05, 6); }, 9000);
    else if (extra === 'arp') iv = setInterval(() => { if (playing()) pluck(ROOT + [0, 4, 7, 12, 7, 4][k++ % 6], 0, 0.035); }, 700);
    else if (extra === 'birds') iv = setInterval(() => { if (playing() && Math.random() < 0.5) bird(); }, 4200);
    bed = { key, v, os, iv };
  }
  function stopBed() { if (bed && ac) { bed.v.gain.setTargetAtTime(0.0001, ac.currentTime, 0.4); clearInterval(bed.iv); const b = bed; setTimeout(() => b.os.forEach(o => { try { o.stop(); } catch (e) { } }), 2000); } bed = null; }

  // the sound that announces each kind of passage
  function enterCue(cat) {
    switch (cat) {
      case 'title': noise({ d: 0.7, g: 0.08, f1: 300, f2: 4000 }); [0, 7, 12, 19].forEach((s, i) => ping(ROOT + 12 + s, 0.15 + i * 0.09, 0.06)); if (BOOK === 'kp') { tone(hz(ROOT - 24), { d: 0.8, g: 0.18, rv: 0.5 }); } return 0.75;
      case 'scripture': bell(ROOT + 12, 0, 0.14); return 0.7;
      case 'hymn': chord([ROOT - 12, ROOT - 5, ROOT, ROOT + 4], { d: 2.4, type: 'sawtooth', g: 0.028, a: 0.3, cut: 1100, rv: 0.9 }); return 1;
      case 'bible': bell(ROOT, 0, 0.12, 5); noise({ d: 0.9, g: 0.05, f1: 300, f2: 4000 }); return 0.9;
      case 'vision': noise({ d: 1.4, g: 0.05, f1: 200, f2: 1800, q: 0.7 }); [0, 7, 14].forEach((s, i) => ping(ROOT + 12 + s, i * 0.25, 0.05)); return 0.9;
      case 'testimony': [0, 4, 7].forEach((s, i) => pluck(ROOT + s, i * 0.12, 0.08)); return 0.55;
      case 'prayer': chord([ROOT - 12, ROOT - 5, ROOT, ROOT + 4], { d: 2.2, type: 'sawtooth', g: 0.03, a: 0.4, cut: 1000, rv: 0.9 }); return 0.9;
      case 'practice': wood(ROOT + 12); wood(ROOT + 19, 0.12); return 0.4;
      case 'reflection': ping(ROOT + 24, 0, 0.08); ping(ROOT + 31, 0.18, 0.06); return 0.5;
      case 'act': tick(); tone(hz(ROOT + 16), { t: 0.12, d: 0.5, g: 0.06 }); return 0.4;
      case 'apps': [0, 4, 7].forEach((s, i) => wood(ROOT + 12 + s, i * 0.1)); return 0.45;
      case 'paths': ping(ROOT + 19, 0, 0.07); tone(hz(ROOT - 12), { t: 0.2, d: 0.6, g: 0.12 }); return 0.6;
      case 'story': [0, 4, 7, 12].forEach((s, i) => pluck(ROOT + s, i * 0.08, 0.07)); return 0.5;
      case 'scenario': thump(0, 0.3); noise({ t: 0.1, d: 0.5, g: 0.05, f1: 1500, f2: 300 }); return 0.6;
      case 'figure': noise({ d: 0.45, g: 0.06, f1: 600, f2: 3500 }); return 0.35;
      default: noise({ d: 0.4, g: 0.04, f1: 500, f2: 2500 }); return 0.3;
    }
  }

  /* ---------------- voices ---------------- */
  let voices = [], vMain = null, vAlt = null;
  const FEMALE = /female|zira|aria|jenny|sonia|libby|samantha|karen|moira|tessa|serena|ezinne|leah|natasha|hazel|susan|victoria|fiona|kate|emma|ava|allison|joanna|salli/i;
  const MALE = /male|abeo|ryan|guy|daniel|thomas|arthur|george|christopher|eric|davis|tony|alex|fred|oliver|william|james|liam|brian/i;
  function rank(v) { const l = (v.lang || '').toLowerCase().replace('_', '-'); if (/^(yo|ha|ig)/.test(l)) return 0; if (!l.startsWith('en')) return -1;
    let s = l === 'en-ng' ? 60 : l === 'en-gb' ? 30 : l === 'en-us' ? 22 : l.startsWith('en-za') || l.startsWith('en-ke') || l.startsWith('en-gh') ? 26 : 12;
    if (/natural|neural|online|premium|enhanced/i.test(v.name)) s += 40; if (/google/i.test(v.name)) s += 14; if (MALE.test(v.name) && !FEMALE.test(v.name)) s += 6; return s; }
  const textLang = () => { try { const l = (window.ONNI_RA && window.ONNI_RA.lang && window.ONNI_RA.lang()) || (document.documentElement.lang || 'en').slice(0, 2); return /^(yo|ha|ig)$/.test(l) ? l : 'en'; } catch (e) { return 'en'; } };
  function loadVoices() {
    voices = SS.getVoices().filter(v => rank(v) >= 0).sort((a, b) => rank(b) - rank(a));
    const en = voices.filter(v => !/^(yo|ha|ig)/i.test(v.lang)); vMain = en.find(v => v.name === pref.voice) || en[0] || null;
    const g = v => FEMALE.test(v.name) ? 'f' : MALE.test(v.name) ? 'm' : '?';
    vAlt = vMain ? (en.find(v => v !== vMain && g(v) !== g(vMain) && g(v) !== '?') || en.find(v => v !== vMain) || null) : null;
    paintSettings();
  }

  /* ---------------- the author's voice: recorded clips, one per passage ---------------- */
  // Each clip is named by a fingerprint of the book and the words it speaks, so only someone who has the text can find it.
  const AU = new Audio(); AU.preload = 'auto'; AU.setAttribute('playsinline', ''); let auSrcNode = null, auDry = null, auWet = null, auUnlocked = false;
  const SILENT = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//OEwAAAAAAAAAAAAEluZm8AAAAPAAAABgAAAwAAYGBgYGBgYGBgYGBgYGBgYICAgICAgICAgICAgICAgICAoKCgoKCgoKCgoKCgoKCgoMDAwMDAwMDAwMDAwMDAwMDA4ODg4ODg4ODg4ODg4ODg4OD/////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQDwAAAAAAAAAMArPq/AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//NExAAAAANIAAAAAExBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMu//NExFMAAANIAAAAADEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMu//NExKYAAANIAAAAADEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMu//NExKwAAANIAAAAADEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NExKwAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NExKwAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV';
  const hashes = new Map(), have = new Map(); let clipHits = 0, clipMiss = 0;
  let authorBook, authorOn = false;
  const checkAuthor = () => { authorBook = CAN_CLIP ? (HOOK.ready ? HOOK.ready() : fetch('voice/on.txt', { cache: 'no-cache' }).then(r => r.ok)).catch(() => false) : Promise.resolve(false); have.clear(); authorBook.then(v => { authorOn = !!v; paintSettings(); paintVoice(); }); };
  checkAuthor();
  async function clipName(text) {
    const hk = bookKey() + '|' + text; if (hashes.has(hk)) return hashes.get(hk);
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bookKey() + '|' + text));
    const hx = [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24); hashes.set(hk, hx); return hx;
  }
  const clipUrl = hx => HOOK.url ? HOOK.url(hx) : 'voice/' + hx + '.mp3';
  function probe(text) { // warm the next clip and learn whether it exists
    if (!CAN_CLIP || !pref.author || !authorOn) return Promise.resolve(false); const hk = bookKey() + '|' + text; if (have.has(hk)) return have.get(hk);
    const pr = clipName(text).then(hx => fetch(clipUrl(hx), { cache: 'force-cache' }).then(r => r.ok ? r.blob().then(() => true) : false)).catch(() => false);
    have.set(hk, pr); return pr;
  }
  function unlockAudio() { if (auUnlocked) return; auUnlocked = true; try { AU.src = SILENT; const p = AU.play(); if (p) p.catch(() => { }); } catch (e) { } }
  function routeVoice() { // the voice goes through the sound desk so Scripture can sound like it is read in a great hall
    if (auSrcNode || !ac || ac.state !== 'running') return;
    try { auSrcNode = ac.createMediaElementSource(AU); auDry = ac.createGain(); auWet = ac.createGain(); auWet.gain.value = 0; auSrcNode.connect(auDry); auDry.connect(ac.destination); auSrcNode.connect(auWet); auWet.connect(wet); } catch (e) { auSrcNode = null; }
  }
  const HALL = { hymn: 0.35, bible: 0.3, scripture: 0.55, vision: 0.45, prayer: 0.35, title: 0.25, testimony: 0.15 };
  function playClip(text, cat, onWord, onEnd, onMiss, myRun) {
    if (!CAN_CLIP || !pref.author) return onMiss();
    authorBook.then(() => probe(text)).then(ok => {
      if (myRun !== run) return; if (!ok) { clipMiss++; return onMiss(); }
      clipName(text).then(hx => {
        if (myRun !== run) return; clipHits++; paintVoice();
        routeVoice(); if (auWet && ac) auWet.gain.setTargetAtTime(pref.fx ? (HALL[cat] || 0) : 0, ac.currentTime, 0.05);
        AU.onended = null; AU.onerror = null; AU.src = clipUrl(hx); AU.playbackRate = Math.max(0.6, Math.min(2, pref.rate * (CAT[cat] ? Math.max(0.92, CAT[cat].rate) : 1)));
        try { AU.preservesPitch = true; AU.webkitPreservesPitch = true; } catch (e) { }
        let done = false, raf = 0; const end = () => { if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(guard); if (myRun === run) onEnd(); };
        const tickHL = () => { if (done || myRun !== run) return; if (AU.duration && isFinite(AU.duration)) onWord(Math.min(text.length - 1, Math.floor(text.length * Math.max(0, AU.currentTime - 0.12) / Math.max(0.1, AU.duration - 0.25)))); raf = requestAnimationFrame(tickHL); };
        AU.onended = end; AU.onerror = () => { if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(guard); if (myRun === run) onMiss(); };
        const guard = setTimeout(end, 60000);
        const p = AU.play(); if (p) p.then(() => { raf = requestAnimationFrame(tickHL); }).catch(() => { if (!done) { done = true; clearTimeout(guard); if (myRun === run) onMiss(); } });
      });
    });
  }
  function stopClip() { try { AU.onended = null; AU.onerror = null; AU.pause(); } catch (e) { } }

  /* ---------------- turning a page into a reading ---------------- */
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;
  function sayToken(w) {
    let s = w.replace(EMOJI, '');
    if (/^\(?KJV\)?[.,;]?$/.test(s)) return '';
    s = s.replace(/^Engr\.$/, 'Engineer').replace(/^\(Dr\.\)$/, 'Doctor').replace(/^Dr\.$/, 'Doctor').replace(/^Mr\.?$/, 'Mister').replace(/^Mrs\.?$/, 'Missus')
      .replace(/^C\/E\/B$/, 'Cape Elder Brother').replace(/^C\/E\/S$/, 'Cape Elder Sister').replace(/^A\/M\/S\/E$/, 'Assistant Most Senior Evangelist')
      .replace(/(\d+):(\d+)\s*[-–]\s*(\d+)/, '$1, verses $2 to $3').replace(/(\d+):(\d+)/, '$1, verse $2').replace(/^(\d+)-(\d+)([.,;:)]?)$/, '$1 to $2$3')
      .replace(/^·$/, ',').replace(/^→$|^←$|^↔️?$/, '').replace(/[“”"*_]/g, '');
    return s;
  }
  const blockish = e => { try { return !/^inline$/.test(getComputedStyle(e).display); } catch (x) { return false; } };
  function textOf(el) { // text nodes of an element, with their offsets in one string
    const nodes = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('svg,textarea,script,style,.ra-skip,.secno,summary>.n,summary>.st,.scn-verdict small') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let s = '', n, lastP = null; while ((n = w.nextNode())) { if (lastP && n.parentElement !== lastP && /\S$/.test(s) && /^\S/.test(n.data) && (blockish(n.parentElement) || blockish(lastP) || /^(CITE|SMALL)$/.test(n.parentElement.tagName)) && !/[(“‘"]$/.test(s)) s += blockish(n.parentElement) && blockish(lastP) && !/[.!?:;,]$/.test(s) ? ' · ' : ' '; nodes.push([n, s.length]); s += n.data; lastP = n.parentElement; if (/^(BR)$/.test((n.nextSibling || {}).nodeName || '')) s += ' '; }
    return { s, nodes };
  }
  function build(item) { // spoken text, chunks, and a map from spoken offsets back to the words on the page
    const { s, nodes } = textOf(item.tel); const toks = []; const re = /[^\s]+/g; let m;
    while ((m = re.exec(s))) { // split "fruit.Break" style joins
      const parts = m[0].split(/(?<=[.!?])(?=[A-Z“"])/); let off = m.index; for (const p of parts) { toks.push([off, off + p.length, p]); off += p.length; } }
    let spoken = item.pre ? item.pre + ' ' : '', map = [];
    for (const [a, b, w] of toks) { const t = sayToken(w); if (!t) continue; if (/^[,;.]$/.test(t)) { spoken = spoken.trimEnd() + t + ' '; continue; } map.push([spoken.length, a, b]); spoken += t + ' '; }
    spoken = spoken.trim(); if (item.post) spoken += ' ' + item.post;
    const chunks = []; let start = 0;
    const sents = []; for (const x of (spoken.match(/[^.!?;:]+[.!?;:]*["’”)]*\s*/g) || [spoken])) { if (x.length <= 200) { sents.push(x); continue; } let part = ''; for (const piece of x.split(/(?<=,\s)/)) { if ((part + piece).length > 200 && part) { sents.push(part); part = ''; } part += piece; } if (part) sents.push(part); }
    let cur = '';
    for (const x of sents) { if ((cur + x).length > 190 && cur) { chunks.push([start, cur]); start += cur.length; cur = ''; } cur += x; }
    if (cur.trim()) chunks.push([start, cur]);
    item.spoken = spoken; item.chunks = chunks; item.map = map; item.nodes = nodes; item.raw = s;
    return item;
  }
  function resolve(el) {
    if (el.matches('.scn-opt')) { const b = el.querySelector('b'), sp = el.querySelector('span') || el; return { el, tel: sp, pre: 'Option ' + (b ? b.textContent.trim() : '') + '.' }; }
    if (el.matches('p.scn-ask')) { const b = el.querySelector('b'); return b ? { el, tel: b } : null; }
    if (el.matches('.chk>span, .scn-step>span')) return { el: el.parentElement, tel: el };
    if (el.matches('summary')) { const t = el.querySelector('span:not(.n):not(.st)'); return { el, tel: t || el }; }
    if (el.matches('.qz button')) return { el, tel: el };
    return { el, tel: el };
  }
  function category(el, secCat) {
    if (el.matches('h1')) return 'title';
    if (secCat && el.closest('.story > .box')) return secCat;
    for (const [c, sel] of RULES) if (el.closest(sel)) { if (c === 'title' && secCat && secCat !== 'prose') return secCat; return c; }
    return secCat || 'prose';
  }
  function headingCat(el) { const t = el.textContent; for (const [re, c] of KEYWORDS) if (re.test(t)) return c; return 'prose'; }
  function queue() {
    const main = $('#main'); if (!main) return [];
    const all = [...main.querySelectorAll(CANDS)].filter(el => !el.closest(SKIP) && el.getClientRects().length && !(el.closest('details:not([open])') && !el.matches('summary')));
    const set = new Set(all), out = []; let secCat = null, top = null;
    for (const el of all) {
      let p = el.parentElement, inner = false; while (p && p !== main) { if (set.has(p)) { inner = true; break; } p = p.parentElement; } if (inner) continue;
      let t = main; for (let q = el; q && q !== main; q = q.parentElement) t = q; if (t !== top) { top = t; secCat = null; }
      const r = resolve(el); if (!r || !r.tel.textContent.trim()) continue;
      const heading = /^H[2-4]$/.test(el.tagName);
      if (heading) { const kw = headingCat(el), own = category(el, null); secCat = el.closest('.scn, .ppw, .think, .circlebox') ? own : kw !== 'prose' ? kw : own !== 'title' ? own : 'prose'; }
      r.cat = heading ? secCat : category(el, secCat); r.heading = heading; r.i = out.length;
      if (/[A-Za-z0-9]/.test(r.tel.textContent)) out.push(r);
    }
    return out;
  }

  /* ---------------- the player ---------------- */
  let Q = [], qi = 0, ci = 0, state = 'idle', run = 0, lastCat = null, follow = true, autoNext = false, route = location.hash, waitScn = null;
  const playing = () => state === 'playing';
  function hl(item, a, b) { // highlight the word being spoken
    if (!window.CSS || !CSS.highlights || !window.Highlight) return;
    if (!item) { CSS.highlights.delete('ra-word'); return; }
    const pos = x => { let k = 0; while (k + 1 < item.nodes.length && item.nodes[k + 1][1] <= x) k++; const [n, o] = item.nodes[k]; return [n, Math.min(n.data.length, x - o)]; };
    try { const r = new Range(), s = pos(a), e = pos(b); r.setStart(s[0], s[1]); r.setEnd(e[0], e[1]); CSS.highlights.set('ra-word', new Highlight(r)); } catch (e) { }
  }
  function mark(item) {
    document.querySelectorAll('.ra-cur').forEach(x => x.classList.remove('ra-cur'));
    hl(null); if (!item) return;
    item.el.classList.add('ra-cur'); item.el.style.setProperty('--ra-c', CAT[item.cat].c);
    document.documentElement.style.setProperty('--ra-glow', CAT[item.cat].c);
    if (follow) { const r = item.el.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 120) { autoScrolling = Date.now(); item.el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' }); } }
  }
  let autoScrolling = 0;
  function itemCue(item, prev) { // small sounds within a passage
    const el = item.el, idx = prev && prev.cat === item.cat ? 1 : 0; let d = 0;
    if (item.cat === 'scenario' && el.matches('.scn-opt')) { const k = [...el.parentElement.children].indexOf(el); pluck(ROOT + [0, 4, 7, 12][k % 4], 0, 0.1); d = 0.25; }
    else if (item.cat === 'verdict' && el.matches('.scn-verdict')) { const o = el.closest('.scn-out'); if (o && o.matches('.v-best')) { sparkle(); d = 0.7; } else if (o && o.matches('.v-poor')) { tone(hz(ROOT - 12), { d: 1, g: 0.16, type: 'triangle', cut: 800 }); tone(hz(ROOT - 13), { t: 0.25, d: 1, g: 0.12, type: 'triangle', cut: 800 }); d = 0.8; } else { ping(ROOT + 12, 0, 0.08); ping(ROOT + 17, 0.15, 0.06); d = 0.5; } }
    else if (!idx) return 0;
    else if (item.cat === 'reflection' && !item.heading) { ping(ROOT + 24 + [0, 4, 7, 12][item.i % 4], 0, 0.06); d = 0.25; }
    else if (item.cat === 'act' && !item.heading) { tick(); d = 0.2; }
    else if (item.cat === 'practice' && el.matches('li')) { wood(ROOT + 12 + [0, 2, 4, 7, 9][item.i % 5]); d = 0.15; }
    else if (item.cat === 'apps') { wood(ROOT + 12 + [0, 4, 7][item.i % 3]); d = 0.15; }
    else if (item.cat === 'paths') { if (el.matches('.w, .w *')) ping(ROOT + 19, 0, 0.05); else tone(hz(ROOT - 12), { d: 0.5, g: 0.08 }); d = 0.15; }
    else if (item.cat === 'prayer' && el.matches('li')) { chord([ROOT, ROOT + 7], { d: 1.4, g: 0.02, a: 0.3, rv: 0.9 }); }
    else if (item.cat === 'scripture' && !item.heading) { bell(ROOT + 19, 0, 0.05, 2.5); d = 0.2; }
    return d;
  }
  function pauseAfter(item, next) {
    if (!next) return 600; if (item.heading) return 420;
    if (item.cat === 'reflection' && !item.heading && item.el.matches('li, summary, .qz p, .scn-you p')) return 1600;
    if (next.cat !== item.cat) return 650; if (item.cat === 'scripture' || item.cat === 'prayer') return 450; return 220;
  }
  function voiceFor(item) { return CAT[item.cat].alt && pref.two && vAlt ? vAlt : vMain; }
  function speakChunk(myRun) {
    if (myRun !== run || state !== 'playing') return;
    const item = Q[qi]; if (!item) return finish(myRun);
    if (!item.chunks) build(item);
    if (ci >= item.chunks.length) return nextItem(myRun);
    const [base, raw] = item.chunks[ci], text = raw.trim();
    const nx = item.chunks[ci + 1] || (Q[qi + 1] && (Q[qi + 1].chunks || build(Q[qi + 1]).chunks)[0]); if (nx) probe(nx[1].trim());
    const wordAt = at => { let k = -1; for (let j = 0; j < item.map.length; j++) { if (item.map[j][0] <= base + at) k = j; else break; } if (k >= 0) hl(item, item.map[k][1], item.map[k][2]); };
    playClip(text, item.cat, wordAt, () => { ci++; speakChunk(myRun); }, () => ttsChunk(myRun, item, base, raw), myRun);
  }
  function ttsChunk(myRun, item, base, text) {
    if (myRun !== run || state !== 'playing') return;
    if (!HAS_TTS) { ci++; return speakChunk(myRun); }
    paintVoice(true);
    const u = new SpeechSynthesisUtterance(text), cat = CAT[item.cat], lg = textLang(), v = lg !== 'en' ? voices.find(x => (x.lang || '').toLowerCase().startsWith(lg)) || voiceFor(item) : voiceFor(item);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lg !== 'en' ? lg + '-NG' : 'en-GB';
    u.rate = Math.max(0.5, Math.min(2, pref.rate * cat.rate)); u.pitch = v === vAlt && !pref.two ? cat.pitch : cat.pitch * (v === vAlt ? 1 : 1); u.volume = 1;
    u.onboundary = e => { if (myRun !== run || e.name === 'sentence') return; const at = base + e.charIndex; let k = -1; for (let j = 0; j < item.map.length; j++) { if (item.map[j][0] <= at) k = j; else break; } if (k >= 0) hl(item, item.map[k][1], item.map[k][2]); };
    let done = false; const end = () => { if (done) return; done = true; clearTimeout(guard); if (myRun !== run) return; ci++; speakChunk(myRun); };
    u.onend = end; u.onerror = e => { if (e.error === 'interrupted' || e.error === 'canceled') return; end(); };
    const guard = setTimeout(end, 4000 + text.length * 140 / u.rate); // some devices never fire onend
    SS.speak(u);
  }
  function startItem(myRun) {
    if (myRun !== run || state !== 'playing') return;
    const item = Q[qi]; if (!item) return finish(myRun);
    if (!item.chunks) build(item);
    const prev = Q[qi - 1]; let d = 0;
    if (item.cat !== lastCat) { setBed(item.cat); d = enterCue(item.cat); lastCat = item.cat; paintCat(item.cat); }
    d += itemCue(item, prev);
    mark(item); paintProgress(); ci = 0;
    setTimeout(() => speakChunk(myRun), pref.fx ? d * 1000 : 0);
  }
  function nextItem(myRun) {
    const item = Q[qi], next = Q[qi + 1]; hl(null);
    if (item && item.cat === 'prayer' && item.el.matches('.inj, p:last-child') && (!next || next.cat !== 'prayer')) amen();
    // a scenario waits for the reader's choice
    if (item && item.el.matches('.scn-opt') && (!next || !next.el.matches('.scn-opt'))) {
      const scn = item.el.closest('.scn'); if (scn && !scn.querySelector('.scn-out')) { waitScn = scn.id || true; state = 'waiting'; paint(); chord([ROOT, ROOT + 4, ROOT + 7], { d: 1.2, g: 0.04, rv: 0.7 }); say('Tap A, B or C to make your choice.'); return; }
    }
    const gap = pauseAfter(item, next); qi++;
    setTimeout(() => startItem(myRun), gap);
  }
  function say(t) { const r = run; playClip(t, 'scenario', () => { }, () => { }, () => { if (!HAS_TTS || r !== run) return; const u = new SpeechSynthesisUtterance(t); if (vMain) { u.voice = vMain; u.lang = vMain.lang; } u.rate = pref.rate; SS.speak(u); }, r); }
  function finish(myRun) {
    if (myRun !== run) return; mark(null);
    const nx = [...document.querySelectorAll('.pager a')].find(a => /→/.test(a.textContent) || a.classList.contains('next'));
    if (pref.auto && nx && /^#/.test(nx.getAttribute('href') || '')) {
      noise({ d: 0.9, g: 0.08, f1: 400, f2: 5000 }); autoNext = true; state = 'playing'; paint();
      setTimeout(() => { if (autoNext) location.hash = nx.getAttribute('href'); }, 900); return;
    }
    state = 'idle'; stopBed(); lastCat = null; qi = 0; paint(); amen();
  }
  function play(from) {
    audio(); if (!Q.length) Q = queue(); if (!Q.length) return;
    if (from != null) qi = Math.max(0, Math.min(Q.length - 1, from));
    run++; SS.cancel(); stopClip(); unlockAudio(); if (HAS_TTS) try { const w = new SpeechSynthesisUtterance(' '); w.volume = 0; SS.speak(w); } catch (e) { } // iPhones only start speech from a tap
    state = 'playing'; waitScn = null; lastCat = null; paint(); startItem(run);
  }
  function pause() { run++; SS.cancel(); stopClip(); state = 'paused'; hl(null); if (bed && ac) bed.v.gain.setTargetAtTime(0.0001, ac.currentTime, 0.3); bed = null; lastCat = null; paint(); }
  function stop() { run++; SS.cancel(); stopClip(); state = 'idle'; autoNext = false; mark(null); stopBed(); lastCat = null; document.body.classList.remove('ra-open'); paint(); }
  function skip(d) {
    if (!Q.length) Q = queue(); let k = qi + d;
    if (d > 0) { const c = Q[qi] && Q[qi].cat; while (k < Q.length - 1 && Q[k].cat === c && !Q[k].heading && false) k++; }
    play(Math.max(0, Math.min(Q.length - 1, k)));
  }
  function sig(item) { return item ? item.cat + '|' + item.tel.textContent.trim().slice(0, 60) : ''; }
  let mo = null, deb = 0;
  function onDom() {
    if ($('#main') && location.hash === '#pdf') { stop(); return; }
    const navigated = location.hash !== route; route = location.hash;
    const cur = Q[qi], s = sig(cur); Q = queue();
    if (navigated) {
      if (autoNext) { autoNext = false; qi = 0; follow = true; scrollTo(0, 0); setTimeout(() => play(0), 500); return; }
      if (state !== 'idle') { run++; SS.cancel(); stopClip(); mark(null); state = 'paused'; stopBed(); lastCat = null; }
      qi = 0; paint(); return;
    }
    if (state === 'waiting') { const k = Q.findIndex(x => x.el.matches('.scn-verdict')); if (k >= 0) { play(k); return; } }
    const k = s ? Q.findIndex(x => sig(x) === s) : -1; if (k >= 0) { qi = k; if (state === 'playing') { Q[k].el.classList.add('ra-cur'); } }
    paintProgress();
  }

  /* ---------------- on screen ---------------- */
  const css = document.createElement('style');
  css.textContent = `
.ra-fab{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));z-index:26;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 16px 0 12px;border-radius:999px;background:linear-gradient(135deg,#2a1e5c,#1a120c);color:#f3dc9a;font:700 14px/1 Inter,system-ui,sans-serif;border:1px solid rgba(243,220,154,.45);box-shadow:0 8px 24px rgba(0,0,0,.3);cursor:pointer}
.ra-fab b{font-size:18px}.ra-fab:hover{transform:translateY(-1px)}
.ra-open .ra-fab,.ra-open .onni-shop{display:none}
body.ra-open{padding-bottom:150px}
.ra-bar{position:fixed;left:50%;transform:translateX(-50%);bottom:max(10px,env(safe-area-inset-bottom));z-index:27;width:min(640px,calc(100% - 20px));display:none;flex-direction:column;gap:8px;padding:10px 12px;border-radius:20px;background:rgba(20,14,30,.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:#fff;font:600 13px/1.3 Inter,system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 40px rgba(0,0,0,.4)}
.ra-open .ra-bar{display:flex}
.ra-row{display:flex;align-items:center;gap:6px}
.ra-cat{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:color-mix(in srgb,var(--ra-glow,#f3dc9a) 22%,transparent);color:var(--ra-glow,#f3dc9a);font-weight:800;white-space:nowrap;transition:background .5s,color .5s}
.ra-who{font-size:11px;font-weight:700;color:rgba(255,255,255,.7);white-space:nowrap;padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.18)}.ra-who:empty{display:none}
.ra-msg{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:rgba(255,255,255,.75);font-weight:500}
.ra-b{min-width:40px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:#fff;font:700 15px Inter,system-ui,sans-serif;cursor:pointer;display:grid;place-items:center;padding:0 8px}
.ra-b.main{min-width:52px;background:#f3dc9a;color:#1a120c;border-color:#f3dc9a;font-size:18px}
.ra-b[aria-pressed=false]{opacity:.5}
.ra-sp{flex:1}
.ra-prog{height:3px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}.ra-prog i{display:block;height:100%;width:0;background:var(--ra-glow,#f3dc9a);transition:width .4s,background .5s}
.ra-set{display:none;flex-direction:column;gap:8px;padding:8px 2px 2px;border-top:1px solid rgba(255,255,255,.1)}.ra-set.on{display:flex}
.ra-set label{display:flex;align-items:center;gap:8px;font-weight:500}.ra-set select{flex:1;min-width:0;height:34px;border-radius:9px;background:#2a2238;color:#fff;border:1px solid rgba(255,255,255,.2);font:13px Inter,system-ui,sans-serif}
.ra-set input[type=range]{flex:1}.ra-note{color:rgba(255,255,255,.6);font-weight:500;font-size:12px}
.ra-cur{background:color-mix(in srgb,var(--ra-c,#f3dc9a) 16%,transparent)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--ra-c,#f3dc9a) 55%,transparent),0 0 28px color-mix(in srgb,var(--ra-c,#f3dc9a) 45%,transparent)!important;border-radius:10px;transition:background .3s,box-shadow .3s}
::highlight(ra-word){background-color:#ffd27a;color:#1a120c}
.ra-glow{position:fixed;inset:0;pointer-events:none;z-index:24;opacity:0;transition:opacity .8s,box-shadow .8s;box-shadow:inset 0 0 90px 10px color-mix(in srgb,var(--ra-glow,#f3dc9a) 55%,transparent)}
.ra-playing .ra-glow{opacity:.55}
.ra-playing.ra-c-scenario .ra-glow,.ra-playing.ra-c-prayer .ra-glow{animation:ra-pulse 1.05s ease-in-out infinite}
@keyframes ra-pulse{0%,100%{opacity:.35}18%{opacity:.75}30%{opacity:.45}45%{opacity:.65}}
@media(prefers-reduced-motion:reduce){.ra-glow{animation:none!important}}
@media(max-width:520px){.ra-msg{display:none}.ra-b{min-width:38px;height:38px}.ra-cat{font-size:12px;padding:5px 8px}}
body.locked .ra-fab,body.pdf .ra-fab,body.pdf .ra-bar,body.locked .ra-bar{display:none!important}
@media print{.ra-fab,.ra-bar,.ra-glow{display:none!important}}`;
  document.head.appendChild(css);
  const ui = document.createElement('div'); ui.className = 'ra-ui';
  ui.innerHTML = `<div class="ra-glow" aria-hidden="true"></div>
  <button class="ra-fab" type="button" aria-label="Read this page aloud"><b aria-hidden="true">🔊</b><span>Listen</span></button>
  <div class="ra-bar" role="region" aria-label="Read aloud">
    <div class="ra-row"><span class="ra-cat" aria-live="polite">🔊 Ready</span><span class="ra-who" title="Who is reading"></span><span class="ra-msg"></span><span class="ra-sp"></span>
      <button class="ra-b" data-ra="follow" title="Follow the reading on screen" aria-pressed="true">📍</button>
      <button class="ra-b" data-ra="set" title="Voice and sound settings" aria-expanded="false">⚙️</button>
      <button class="ra-b" data-ra="close" title="Close read aloud" aria-label="Close read aloud">✕</button></div>
    <div class="ra-row"><button class="ra-b" data-ra="prev" aria-label="Previous passage">⏮</button><button class="ra-b main" data-ra="play" aria-label="Play">▶</button><button class="ra-b" data-ra="next" aria-label="Next passage">⏭</button>
      <span class="ra-sp"></span><button class="ra-b" data-ra="rate" title="Reading speed">1×</button><button class="ra-b" data-ra="fx" title="Sound effects and music" aria-pressed="true">🎵</button></div>
    <div class="ra-prog"><i></i></div>
    <div class="ra-set">
      <label><input type="checkbox" data-ra="author"> 🎙️ Read in the author’s voice</label>
      <label>🗣️ Device voice <select data-ra="voice"></select></label>
      <label><input type="checkbox" data-ra="two"> A second voice reads the Scripture</label>
      <label>🎵 Effects <input type="range" min="0" max="1" step="0.05" data-ra="vol"></label>
      <label><input type="checkbox" data-ra="auto"> Carry on to the next chapter</label>
      <div class="ra-note">The author’s voice is recreated with AI from the author’s own recordings, with the author’s permission. Any passage not yet recorded is read by your device’s voice. Tap any paragraph to read from there. More natural voices: Microsoft Edge offers Nigerian English voices, and Chrome offers Google voices.</div>
    </div>
  </div>`;
  const mount = () => { if (!document.body) return setTimeout(mount, 50); document.body.appendChild(ui); boot(); };
  const q = s => ui.querySelector(s);
  function paintCat(cat) { const c = CAT[cat]; q('.ra-cat').textContent = c.e + ' ' + c.n; document.documentElement.style.setProperty('--ra-glow', c.c); document.body.className = document.body.className.replace(/\bra-c-\w+/g, '').trim() + ' ra-c-' + cat; }
  function paintProgress() { const n = Q.length || 1; q('.ra-prog i').style.width = Math.round((qi + (state === 'idle' ? 0 : 1)) / n * 100) + '%'; const it = Q[qi]; q('.ra-msg').textContent = it ? it.tel.textContent.trim().replace(EMOJI, '').slice(0, 80) : ''; }
  function paint() {
    const b = q('[data-ra=play]'); b.textContent = state === 'playing' ? '⏸' : '▶'; b.setAttribute('aria-label', state === 'playing' ? 'Pause' : 'Play');
    document.body.classList.toggle('ra-playing', state === 'playing');
    if (state === 'waiting') { q('.ra-cat').textContent = '🎯 Your choice'; q('.ra-msg').textContent = 'Tap A, B or C in the scenario'; }
    if (state === 'idle' && !document.body.classList.contains('ra-open')) q('.ra-cat').textContent = '🔊 Ready';
    q('[data-ra=rate]').textContent = pref.rate + '×'; q('[data-ra=fx]').setAttribute('aria-pressed', String(pref.fx)); q('[data-ra=follow]').setAttribute('aria-pressed', String(follow));
    paintProgress();
  }
  function paintVoice(device) { const w = ui.isConnected && q('.ra-who'); if (!w) return; w.textContent = device || !pref.author ? '🗣️ Device voice' : clipHits ? '🎙️ Author’s voice' : ''; }
  function paintSettings() {
    if (!ui.isConnected) return; const s = q('[data-ra=voice]');
    s.innerHTML = voices.length ? voices.filter(v => !/^(yo|ha|ig)/i.test(v.lang)).map(v => `<option value="${v.name.replace(/"/g, '&quot;')}"${v === vMain ? ' selected' : ''}>${v.name.replace(/</g, '&lt;')} (${v.lang})</option>`).join('') : '<option>Your device’s default voice</option>';
    q('[data-ra=author]').checked = pref.author; q('[data-ra=author]').disabled = !CAN_CLIP || !authorOn; q('[data-ra=author]').parentElement.lastChild.textContent = authorOn ? ' 🎙️ Read in the author’s voice' : ' 🎙️ The author’s voice for this book is coming soon';
    q('[data-ra=two]').checked = pref.two; q('[data-ra=two]').disabled = !vAlt; q('[data-ra=vol]').value = pref.vol; q('[data-ra=auto]').checked = pref.auto;
  }
  function boot() {
    SS.onvoiceschanged = loadVoices; loadVoices(); paint();
    q('.ra-fab').onclick = () => { audio(); document.body.classList.add('ra-open'); Q = queue(); const at = firstVisible(); play(at); };
    ui.addEventListener('click', e => { const b = e.target.closest('[data-ra]'); if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return; const k = b.dataset.ra;
      if (k === 'play') { if (state === 'playing') pause(); else if (state === 'waiting') { const s = Q.findIndex((x, i) => i > qi && !x.el.matches('.scn-opt')); play(s >= 0 ? s : qi); } else play(); }
      else if (k === 'prev') skip(-1); else if (k === 'next') skip(state === 'waiting' ? 1 : 1);
      else if (k === 'close') stop();
      else if (k === 'rate') { const R = [0.8, 0.9, 1, 1.15, 1.3, 1.5]; pref.rate = R[(R.indexOf(pref.rate) + 1) % R.length] || 1; savePref(); paint(); if (state === 'playing') play(qi); }
      else if (k === 'fx') { pref.fx = !pref.fx; savePref(); audio(); setVol(); if (!pref.fx) stopBed(); else if (state === 'playing' && Q[qi]) { lastCat = null; setBed(Q[qi].cat); } paint(); }
      else if (k === 'follow') { follow = !follow; paint(); if (follow && Q[qi]) Q[qi].el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      else if (k === 'set') { const s = q('.ra-set'), on = !s.classList.contains('on'); s.classList.toggle('on', on); b.setAttribute('aria-expanded', String(on)); }
    });
    q('[data-ra=voice]').onchange = e => { pref.voice = e.target.value; savePref(); loadVoices(); if (state === 'playing') play(qi); };
    q('[data-ra=two]').onchange = e => { pref.two = e.target.checked; savePref(); };
    q('[data-ra=author]').onchange = e => { pref.author = e.target.checked; savePref(); have.clear(); paintVoice(); if (state === 'playing') play(qi); };
    q('[data-ra=vol]').oninput = e => { pref.vol = +e.target.value; savePref(); audio(); setVol(); };
    q('[data-ra=auto]').onchange = e => { pref.auto = e.target.checked; savePref(); };
    // tap a paragraph to read from there
    document.addEventListener('click', e => {
      if (!document.body.classList.contains('ra-open') || e.target.closest('a,button,input,textarea,select,label,summary,.ra-ui')) return;
      const main = $('#main'); if (!main || !main.contains(e.target)) return; if (!Q.length) Q = queue();
      const k = Q.findIndex(x => x.el.contains(e.target)); if (k >= 0) { follow = true; play(k); }
    });
    // a reader who scrolls away takes over the page; 📍 brings the reading back into view
    ['wheel', 'touchmove'].forEach(ev => addEventListener(ev, () => { if (state === 'playing' && follow && Date.now() - autoScrolling > 1200) { follow = false; paint(); } }, { passive: true }));
    // a reader's choice in a scenario continues the reading
    const watch = () => { const m = $('#main'); if (!m) return setTimeout(watch, 400); mo = new MutationObserver(() => { clearTimeout(deb); deb = setTimeout(onDom, 80); }); mo.observe(m, { childList: true }); };
    watch();
    addEventListener('hashchange', () => { clearTimeout(deb); deb = setTimeout(onDom, 120); });
    addEventListener('pagehide', () => { SS.cancel(); stopClip(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing' && /iPhone|iPad/.test(navigator.userAgent)) pause(); });
  }
  function firstVisible() { const k = Q.findIndex(x => { const r = x.el.getBoundingClientRect(); return r.bottom > 80 && r.top < innerHeight; }); return Math.max(0, k); }
  mount();
  window.ONNI_READ = { recheck: checkAuthor, from: el => { audio(); document.body.classList.add('ra-open'); Q = queue(); const k = Q.findIndex(x => x.el === el || x.el.contains(el)); follow = true; play(Math.max(0, k)); }, scan: () => queue().map(x => [x.cat, x.tel.textContent.trim()]), chunks: () => queue().map(x => build(x).chunks.map(c => c[1].trim())), play: () => play(), pause, stop, get state() { return state; }, get queue() { return Q.map(x => [x.cat, x.heading ? 'H' : '', x.tel.textContent.trim().slice(0, 60)]); }, get item() { return qi; } };
})();
