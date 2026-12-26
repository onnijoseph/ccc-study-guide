/* Continue where you stopped, a way back to The Living Library, and reading days for the reader's streak.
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
  const whenOpen = () => { if (isOpen()) { openedAt = Date.now(); shopLink(); restore(saved); return; } new MutationObserver((m, o) => { if (isOpen()) { o.disconnect(); openedAt = Date.now(); shopLink(); restore(saved); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); };
  if (document.body) whenOpen(); else document.addEventListener('DOMContentLoaded', whenOpen);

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

  // 5. The way back to the library.
  function shopLink() {
    if (document.querySelector('.onni-shop')) return;
    const a = document.createElement('a'); a.className = 'onni-shop'; a.href = SHOP + '#' + BOOK; a.innerHTML = '<span aria-hidden="true">📚</span><span>Living Library</span>'; a.title = 'Back to The Living Library';
    a.onclick = () => flush();
    document.body.appendChild(a);
  }
  const css = document.createElement('style');
  css.textContent = '.onni-shop{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:25;display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px 0 10px;border-radius:999px;background:rgba(26,18,12,.82);color:#f3dc9a;font:700 13px/1 Inter,system-ui,sans-serif;text-decoration:none;border:1px solid rgba(243,220,154,.35);box-shadow:0 6px 20px rgba(0,0,0,.25);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}.onni-shop:hover{background:#1a120c}@media print{.onni-shop,.onni-hint{display:none!important}}'
    + '.onni-hint{position:fixed;left:50%;top:14px;transform:translate(-50%,-16px);z-index:61;padding:10px 16px;border-radius:14px;background:rgba(26,18,12,.92);color:#fff8ec;font:600 14px Inter,system-ui,sans-serif;opacity:0;transition:.45s;pointer-events:none;max-width:92vw;text-align:center}.onni-hint.on{opacity:1;transform:translate(-50%,0)}';
  document.head.appendChild(css);
})();
