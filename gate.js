/* Launch gate for the hosted study guide.
   Before launch: a "coming soon" page with a countdown.
   From launch: readers create a free account or sign in, then the book opens.
   The book (book.enc) and the printable edition (pdf.enc) are encrypted. The key is held in
   Firestore, and the database rules release it only to signed-in readers, and only from launch time. */
(function () {
  'use strict';
  const LAUNCH = 1798671600000;            // 31 December 2026, 00:00 West Africa Time
  const KEY_DOC = 'Boa1626rwBW0kEqUX73zCLrHFtE3';         // users/{this id} holds the release key
  const PDF_NAME = 'CCC-Constitution-Study-Guide.pdf';
  const ROLES = ['Member', 'Worker-in-Training', 'Evangelist / Leader', 'Shepherd', 'Teacher / Class Leader', 'Other'];
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const g = $('#gate');
  let skew = 0, auth, db, fbReady = null, tab = 'up', msg = '', bad = false, pending = null, key = null, opened = false, tick = null;

  const now = () => Date.now() + skew;
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); });
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  const head = badge => `<div class="g-top"><span class="g-badge">${badge}</span><span class="g-ed">First Edition · 2026</span></div>
    <h1>The Celestial Church of Christ Constitution</h1>
    <p class="g-sub">An Annotated Study Guide and Leadership Manual</p>
    <p class="g-by">Written by <b>Engr. (Dr.) Joseph Yusuf ONNI</b><br><span>With a Foreword by A/M/S/E Emmanuel Afolabi, Shepherd-in-Charge, CCC Rehoboth Parish, Gbogan, Osun State</span></p>`;
  const foot = `<p class="g-foot">An independent study guide by Engr. (Dr.) Joseph Yusuf ONNI. Not an official publication of Celestial Church of Christ Worldwide or any of its dioceses.</p>`;
  const paint = html => { g.innerHTML = `<div class="g-card">${html}</div>${foot}`; };
  const note = () => msg ? `<div class="g-msg${bad ? ' err' : ''}" role="status">${esc(msg)}</div>` : '';
  const say = (t, e) => { msg = t || ''; bad = !!e; };

  /* ---------- before launch ---------- */
  function soon() {
    const cell = (id, l) => `<div class="g-cd"><b id="${id}">00</b><span>${l}</span></div>`;
    paint(`${head('🎉 Coming soon')}
      <div class="g-count" aria-live="off">${cell('cdD', 'Days')}${cell('cdH', 'Hours')}${cell('cdM', 'Minutes')}${cell('cdS', 'Seconds')}</div>
      <div class="g-date"><span>📅 Save the date</span><b>Launching Thursday, 31 December 2026</b></div>
      <p>On launch day this page becomes the reading portal. Create a free account, sign in, and read the whole book on any phone, tablet or computer. You can track your progress, keep notes and download the printable edition. 📱</p>
      <ul class="g-list"><li>📖 Five volumes, thirty chapters</li><li>🎨 27 illustrations</li><li>⚖️ Fourfold Sorter game</li><li>✔️ Knowledge Check quiz</li><li>🗓️ Course planner for classes</li><li>🖨️ 135-page printable edition</li></ul>`);
    const two = n => String(n).padStart(2, '0');
    const upd = () => {
      const left = LAUNCH - now();
      if (left <= 0) { clearInterval(tick); start(); return; }
      const s = Math.floor(left / 1000);
      $('#cdD').textContent = Math.floor(s / 86400); $('#cdH').textContent = two(Math.floor(s / 3600) % 24);
      $('#cdM').textContent = two(Math.floor(s / 60) % 60); $('#cdS').textContent = two(s % 60);
    };
    upd(); tick = setInterval(upd, 1000);
  }

  /* ---------- Firebase ---------- */
  function firebaseUp() {
    if (fbReady) return fbReady;
    fbReady = (async () => {
      await load('firebase-config.js');
      const cfg = window.CCC_FIREBASE; if (!cfg || !cfg.apiKey) throw new Error('Sign-in is not set up yet.');
      await load('vendor/firebase-app-compat.js'); await load('vendor/firebase-auth-compat.js'); await load('vendor/firebase-firestore-compat.js');
      if (!firebase.apps.length) firebase.initializeApp(cfg);
      auth = firebase.auth(); db = firebase.firestore();
      if (cfg.emulator) { auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true }); db.useEmulator('127.0.0.1', 8080); }
    })();
    return fbReady;
  }

  function friendly(e) {
    const c = (e && e.code) || '';
    return ({
      'auth/invalid-credential': 'That email and password do not match an account.',
      'auth/wrong-password': 'That email and password do not match an account.',
      'auth/user-not-found': 'No account uses that email. Create one instead.',
      'auth/email-already-in-use': 'An account already uses that email. Sign in instead.',
      'auth/weak-password': 'Choose a password of at least 6 characters.',
      'auth/invalid-email': 'That email address does not look right.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      'auth/network-request-failed': 'No connection. Check your internet and try again.',
      'unavailable': 'No connection. Check your internet and try again.',
      'permission-denied': 'The book is not open yet. It opens on 31 December 2026.'
    })[c] || (e && e.message) || 'Something went wrong.';
  }

  /* ---------- from launch: sign in / create account ---------- */
  const field = (id, label, type, extra = '') => `<label for="${id}">${label}<input id="${id}" type="${type}" ${extra}></label>`;
  function door() {
    paint(`${head('📖 Now available')}
      <p class="g-lead">Create a free account or sign in to read the book.</p>
      <div class="g-tabs" role="tablist"><button role="tab" aria-selected="${tab === 'up'}" data-tab="up">Create account</button><button role="tab" aria-selected="${tab === 'in'}" data-tab="in">Sign in</button></div>
      ${note()}
      ${tab === 'in' ? `<form id="gIn" novalidate>
        ${field('gInEmail', 'Email', 'email', 'autocomplete="email" required')}
        ${field('gInPass', 'Password', 'password', 'autocomplete="current-password" required')}
        <button class="g-btn">Sign in and read</button>
        <button type="button" class="g-link" id="gForgot">Forgot your password?</button></form>`
      : `<form id="gUp" novalidate>
        ${field('gUpName', 'Full name', 'text', 'autocomplete="name" maxlength="80" required')}
        ${field('gUpEmail', 'Email', 'email', 'autocomplete="email" required')}
        ${field('gUpPass', 'Password (at least 6 characters)', 'password', 'autocomplete="new-password" minlength="6" required')}
        <div class="g-row">${field('gUpParish', 'Parish', 'text', 'maxlength="100" placeholder="e.g. Rehoboth Parish, Gbogan"')}
        <label for="gUpRole">Role<select id="gUpRole">${ROLES.map(r => `<option>${r}</option>`).join('')}</select></label></div>
        <label class="g-consent"><input type="checkbox" id="gUpOk"><span>I agree that my name, email, parish, role and study progress are stored so I can sign in and track my progress. I can delete my account at any time.</span></label>
        <button class="g-btn">Create account and read</button></form>`}`);
    g.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; say(''); door(); });
    const v = id => ($('#' + id) || {}).value || '';
    const keep = () => { const k = {}; g.querySelectorAll('input:not([type=password]),select').forEach(x => k[x.id] = x.type === 'checkbox' ? x.checked : x.value); return k; };
    const restore = k => { for (const id in k) { const x = $('#' + id); if (x) { if (x.type === 'checkbox') x.checked = k[id]; else x.value = k[id]; } } };
    const stop = t => { const k = keep(); say(t, true); door(); restore(k); };
    const go = async (form, fn, ok) => {
      const b = form.querySelector('.g-btn'), label = b.textContent, k = keep();
      b.disabled = true; b.textContent = 'Please wait…';
      try { await fn(); if (ok) { say(ok); door(); restore(k); } }
      catch (e) { pending = null; say(friendly(e), true); door(); restore(k); }
    };
    const fIn = $('#gIn'); if (fIn) fIn.onsubmit = e => { e.preventDefault(); const em = v('gInEmail').trim(), pw = v('gInPass');
      if (!em || !pw) return stop('Enter your email and password.');
      go(fIn, () => auth.signInWithEmailAndPassword(em, pw)); };
    const fg = $('#gForgot'); if (fg) fg.onclick = () => { const em = v('gInEmail').trim();
      if (!em) return stop('Type your email above first, then tap “Forgot your password?”.');
      go(fIn, () => auth.sendPasswordResetEmail(em), 'If an account uses that email, a reset link is on its way. Check your inbox and spam folder.'); };
    const fUp = $('#gUp'); if (fUp) fUp.onsubmit = e => { e.preventDefault();
      const name = v('gUpName').trim(), em = v('gUpEmail').trim(), pw = v('gUpPass');
      if (!name || !em || !pw) return stop('Fill in your name, email and password.');
      if (!$('#gUpOk').checked) return stop('Please tick the box to agree before creating your account.');
      pending = { name: name.slice(0, 80), parish: v('gUpParish').trim().slice(0, 100), role: v('gUpRole') || 'Member' };
      go(fUp, () => auth.createUserWithEmailAndPassword(em, pw)); };
  }

  function waiting(text) {
    paint(`${head('📖 Welcome')}<div class="g-wait"><span class="g-spin" aria-hidden="true"></span>${esc(text)}</div>`);
  }
  function blocked(user, e) {
    paint(`${head('📖 Welcome')}<div class="g-msg err" role="status">${esc(friendly(e))}</div>
      <p class="g-small">Signed in as ${esc(user.email)}.</p>
      <div class="g-actions"><button class="g-btn" id="gRetry">Try again</button><button class="g-btn ghost" id="gOut">Sign out</button></div>`);
    $('#gRetry').onclick = () => location.reload();
    $('#gOut').onclick = async () => { await auth.signOut(); location.reload(); };
  }

  async function profileFor(user) {
    if (!pending) return;
    const p = pending; pending = null;
    const ts = firebase.firestore.FieldValue.serverTimestamp();
    await db.collection('users').doc(user.uid).set({ name: p.name, parish: p.parish, role: p.role, email: user.email,
      progress: { done: {}, checks: {}, notes: {} }, createdAt: ts, updatedAt: ts }, { merge: true });
  }

  async function decrypt(url) {
    const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not download the book. Check your connection and try again.');
    const buf = new Uint8Array(await r.arrayBuffer());
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
  }

  async function open(user) {
    if (opened) return;
    waiting('Opening the book…');
    try {
      await profileFor(user);
      const snap = await db.collection('users').doc(KEY_DOC).get();
      const k = snap.exists && snap.data().progress && snap.data().progress.k;
      if (!k) throw Object.assign(new Error('The book is not open yet. It opens on 31 December 2026.'), { code: 'permission-denied' });
      key = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', false, ['decrypt']);
      // the reader's language: book.<lang>.enc holds the book with its translation; English if it is missing
      let code; const lang = (() => { try { return localStorage.getItem('onni-lang') || 'en'; } catch (e) { return 'en'; } })();
      try { code = new TextDecoder().decode(await decrypt(/^[a-z]{2,3}$/.test(lang) && lang !== 'en' ? 'book.' + lang + '.enc' : 'book.enc')); }
      catch (e) { code = new TextDecoder().decode(await decrypt('book.enc')); }
      if (opened) return; opened = true;
      window.CCC_GATED = true;
      g.remove(); document.body.classList.remove('locked');
      const s = document.createElement('script'); s.textContent = code; document.body.appendChild(s);
    } catch (e) { console.warn(e); blocked(user, e); }
  }

  // The printable edition is decrypted in the browser when a signed-in reader asks for it.
  document.addEventListener('click', async e => {
    const a = e.target.closest && e.target.closest('a[href="' + PDF_NAME + '"]');
    if (!a || !key) return;
    e.preventDefault();
    const label = a.textContent; a.textContent = '⏳ Preparing the PDF…';
    try {
      const url = URL.createObjectURL(new Blob([await decrypt('pdf.enc')], { type: 'application/pdf' }));
      const d = document.createElement('a'); d.href = url; d.download = PDF_NAME; document.body.appendChild(d); d.click(); d.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { alert('The PDF could not be prepared. ' + (err.message || '')); }
    a.textContent = label;
  }, true);

  async function start() {
    waiting('Loading…');
    try { await firebaseUp(); } catch (e) { paint(`${head('📖 Welcome')}<div class="g-msg err">${esc(friendly(e))}</div>`); return; }
    auth.onAuthStateChanged(u => { if (u) open(u); else if (!opened) door(); });
  }

  /* ---------- decide what to show ---------- */
  (async () => {
    // Use the web server's clock, so a phone set to the wrong date still sees the right page.
    try {
      const t0 = Date.now(), r = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }), d = Date.parse(r.headers.get('Date'));
      if (d) skew = d + (Date.now() - t0) / 2 - Date.now();
    } catch (e) { /* offline: use this device's clock */ }
    if (window.CCC_TEST_NOW) skew = window.CCC_TEST_NOW - Date.now();
    if (now() < LAUNCH) soon(); else start();
  })();
})();
