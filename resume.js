/* Continue where you stopped, Back and Close buttons, and reading days for the reader's streak.
   Saves the reader's place (page and scroll position) on this device and in their account,
   and brings them back to it the next time they open the book on any phone or computer. */
(function () {
  'use strict';
  const me = document.currentScript, BOOK = me && me.dataset.book;
  if (!BOOK) return;
  const KEY = 'onni-pos-' + BOOK, SHOP = 'https://onnijoseph.github.io/';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
  const hashOf = () => (location.hash || '#home').slice(1);
  const isOpen = () => !document.body.classList.contains('locked');
  let saved = read(), cameWithHash = !!location.hash, openedAt = 0, moved = false, restoring = false;
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(ev => addEventListener(ev, () => { if (openedAt) moved = true; }, { passive: true, capture: true }));

  // 1. Before the book opens: go back to the last page read, unless a link asked for a page.
  if (!cameWithHash && saved && saved.h && saved.h !== 'home') history.replaceState(null, '', '#' + saved.h);

  // 2. When the book opens: return to the same spot on that page.
  function restore(p) {
    if (!p || p.h !== hashOf() || !(p.y > 40)) return;
    let n = 0; restoring = true;
    const go = () => {
      if (moved || p.h !== hashOf()) { restoring = false; return; }
      if (Math.abs(scrollY - p.y) > 30) scrollTo(0, p.y);
      if (++n < 26) setTimeout(go, 250); else restoring = false;
    };
    setTimeout(go, 200);
    hint();
  }
  function hint() {
    const t = document.createElement('div'); t.className = 'onni-hint'; t.setAttribute('role', 'status'); t.textContent = '📍 Welcome back. You are where you stopped.';
    document.body.appendChild(t); setTimeout(() => t.classList.add('on'), 50); setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 600); }, 3600);
  }
  const whenOpen = () => { shopLink(); if (isOpen()) { openedAt = Date.now(); restore(saved); return; } new MutationObserver((m, o) => { paintNav(); if (isOpen()) { o.disconnect(); openedAt = Date.now(); restore(saved); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); };
  if (document.body) queueMicrotask(whenOpen); else document.addEventListener('DOMContentLoaded', whenOpen);

  // 3. While reading: remember the place.
  const label = () => { const t = document.title.split(' · '); if (t.length > 1) return t[0].slice(0, 70); const h = document.querySelector('main h1, #main h1, h1'); return h ? h.textContent.trim().slice(0, 70) : ''; };
  let tm = null, cloudT = 0, cloudTm = null, newDay = null;
  function save() {
    if (!isOpen() || restoring) return;
    const p = { h: hashOf(), y: Math.round(scrollY), t: Date.now(), l: label() };
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
    saved = p; clearTimeout(cloudTm);
    const day = new Date().toISOString().slice(0, 10); let days = []; try { days = JSON.parse(localStorage.getItem('onni-days') || '[]'); } catch (e) {}
    if (!days.includes(day)) { days.push(day); try { localStorage.setItem('onni-days', JSON.stringify(days.slice(-400))); } catch (e) {} newDay = day; }
    const wait = Math.max(0, 12000 - (Date.now() - cloudT)); cloudTm = setTimeout(() => cloud(p), wait);
  }
  function fb() { const f = window.firebase; return f && f.apps && f.apps.length && f.auth().currentUser ? f : null; }
  function cloud(p) {
    const f = fb(); if (!f) return; cloudT = Date.now();
    f.firestore().collection('users').doc(f.auth().currentUser.uid)
      .set({ progress: Object.assign({ pos: { [BOOK]: p } }, newDay ? { days: { [newDay]: true } } : {}), updatedAt: f.firestore.FieldValue.serverTimestamp() }, { merge: true }).then(() => { newDay = null; }).catch(e => console.warn(e));
  }
  const later = () => { clearTimeout(tm); tm = setTimeout(save, 1200); };
  addEventListener('scroll', later, { passive: true });
  addEventListener('hashchange', () => { moved = true; later(); });
  const flush = () => { if (!isOpen() || restoring) return; clearTimeout(tm); save(); if (saved) cloud(saved); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // 4. Reading on another device: use the account's place if it is newer than this device's.
  (function waitFb(n) {
    const f = window.firebase;
    if (!(f && f.apps && f.apps.length)) { if (n < 150) setTimeout(() => waitFb(n + 1), 200); return; }
    const off = f.auth().onAuthStateChanged(async u => {
      if (!u) return; off();
      try {
        const d = (await f.firestore().collection('users').doc(u.uid).get()).data() || {};
        const c = d.progress && d.progress.pos && d.progress.pos[BOOK];
        if (!c || !c.h || (saved && (saved.t || 0) >= (c.t || 0)) || cameWithHash) return;
        try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {}
        saved = c;
        if (!isOpen()) { history.replaceState(null, '', '#' + c.h); return; }
        if (!moved && Date.now() - openedAt < 8000) { if (hashOf() !== c.h) location.hash = c.h; restore(c); }
      } catch (e) { console.warn(e); }
    });
  })(0);

  // 5. Back and Close. Back returns to the page read before inside this book, then the book's home page,
  //    then the library; it never leaves the book by surprise. Close saves the place and returns to the library.
  const SK = 'onni-trail-' + BOOK;
  let trail = []; try { trail = JSON.parse(sessionStorage.getItem(SK)) || []; } catch (e) {}
  const keep = () => { try { sessionStorage.setItem(SK, JSON.stringify(trail.slice(-60))); } catch (e) {} };
  const note = () => { const h = hashOf(); if (trail[trail.length - 1] === h) return; if (trail[trail.length - 2] === h) trail.pop(); else trail.push(h); keep(); paintNav(); };
  if (!trail.length || trail[trail.length - 1] !== hashOf()) note();
  addEventListener('hashchange', note);
  const nameOf = h => { if (h === 'home') return 'the start of the book'; const a = document.querySelector('nav a[href="#' + h + '"], a[href="#' + h + '"]'); const t = a && a.textContent.replace(/\s+/g, ' ').trim(); return t ? t.slice(0, 60) : 'the previous page'; };
  const backTo = () => trail.length > 1 ? trail[trail.length - 2] : (hashOf() !== 'home' ? 'home' : null);
  function goBack() {
    const t = backTo();
    if (t === null) { flush(); location.href = SHOP + '#' + BOOK; return; }
    if (trail.length > 1) { trail.pop(); trail.pop(); keep(); }
    location.hash = t;
  }
  function paintNav() {
    const b = document.querySelector('.onni-back'); if (!b) return;
    const t = backTo(), where = t === null ? 'The Living Library' : nameOf(t);
    b.hidden = !isOpen(); b.title = 'Back to ' + where; b.setAttribute('aria-label', 'Back to ' + where);
  }
  function shopLink() {
    if (document.querySelector('.onni-nav')) { paintNav(); return; }
    const n = document.createElement('div'); n.className = 'onni-nav'; n.setAttribute('role', 'navigation'); n.setAttribute('aria-label', 'Back or close');
    n.innerHTML = '<button type="button" class="onni-back">← Back</button><a class="onni-close" href="' + SHOP + '#' + BOOK + '" title="Close the book and go back to The Living Library" aria-label="Close the book and go back to The Living Library">✕ Close</a>';
    n.querySelector('.onni-back').onclick = goBack; n.querySelector('.onni-close').onclick = () => flush();
    document.body.appendChild(n); paintNav();
  }
  addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented || !isOpen()) return; if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (document.querySelector('[aria-modal="true"]:not([hidden]), dialog[open], .navopen, .ra-open')) return; goBack(); });
  const css = document.createElement('style');
  css.textContent = '.onni-nav{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:25;display:flex;gap:8px}'
    + '.onni-nav>*{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:999px;font:800 14.5px/1 Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.28);-webkit-tap-highlight-color:transparent}'
    + '.onni-back{background:#f3dc9a;color:#2a1a0c;border:0}.onni-back[hidden]{display:none}.onni-close{background:rgba(26,18,12,.88);color:#fff8ec;border:1px solid rgba(243,220,154,.4)}.onni-nav>*:hover{filter:brightness(1.08)}.onni-nav>*:focus-visible{outline:3px solid #c99a2e;outline-offset:2px}'
    + '@media(max-width:380px){.onni-nav>*{padding:0 12px;font-size:13.5px}}.ra-open .onni-nav{display:none}@media print{.onni-nav,.onni-hint{display:none!important}}'
    + '.onni-hint{position:fixed;left:50%;top:14px;transform:translate(-50%,-16px);z-index:61;padding:10px 16px;border-radius:14px;background:rgba(26,18,12,.92);color:#fff8ec;font:600 14px Inter,system-ui,sans-serif;opacity:0;transition:.45s;pointer-events:none;max-width:92vw;text-align:center}.onni-hint.on{opacity:1;transform:translate(-50%,0)}';
  document.head.appendChild(css);
})();
