/* Account & progress sync for the hosted study guide.
   Free tier: Firebase Authentication (email + password) and Cloud Firestore (Spark plan).
   Loaded only on the hosted site (not inside claude.ai, not from file://).
   Needs firebase-config.js to define window.CCC_FIREBASE; until then this file does nothing. */
(function () {
  'use strict';
  const C = window.CCC;
  if (!C) return;
  const esc = C.esc;
  const $ = (s, r = document) => r.querySelector(s);
  const ROLES = ['Member', 'Worker-in-Training', 'Evangelist / Leader', 'Shepherd', 'Teacher / Class Leader', 'Other'];
  let auth, db, user = null, profile = null, ready = false, tab = 'in', msg = '', bad = false, editing = false, delAsk = false, loading = false, timer = null, lastSync = null;

  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); });

  const css = document.createElement('style');
  css.textContent = `
  .acc{max-width:720px}
  .acc .tabs{display:flex;gap:6px;margin:18px 0 6px}
  .acc .tabs button{flex:1;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font:600 15px var(--sans);min-height:44px}
  .acc .tabs button[aria-selected=true]{background:var(--navy);color:var(--bg);border-color:var(--navy)}
  .acc form{display:grid;gap:14px}
  .acc label{display:grid;gap:6px;font:600 14px var(--sans)}
  .acc input,.acc select{font:16px var(--sans);padding:11px 13px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);min-height:44px;width:100%}
  .acc input:focus,.acc select:focus{outline:3px solid color-mix(in srgb,var(--gold) 55%,transparent);outline-offset:1px}
  .acc .row2{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
  .acc .consent{display:flex;gap:10px;align-items:flex-start;font-weight:500}
  .acc .consent input{width:20px;min-height:20px;margin-top:3px}
  .acc .msg{padding:10px 14px;border-radius:12px;font:500 14px var(--sans);background:color-mix(in srgb,var(--gold2) 35%,var(--paper));border:1px solid var(--gold)}
  .acc .msg.err{background:color-mix(in srgb,#e11d48 14%,var(--paper));border-color:#e11d48}
  .acc .big{font:800 44px/1 var(--sans);color:var(--navy)}
  .acc .stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}
  @media(max-width:520px){.acc .stat{padding:12px}.acc .stat b{font-size:24px}}
  .acc .stat{background:var(--sky);border-radius:14px;padding:14px 16px}
  .acc .stat b{display:block;font:800 30px/1.1 var(--sans);color:var(--navy)}
  .acc .stat span{font:500 13px var(--sans);color:var(--muted)}
  .acc .vbar{display:grid;grid-template-columns:minmax(0,9em) minmax(0,1fr) 3.2em;gap:10px;align-items:center;margin:8px 0;font:500 14px var(--sans)}
  .acc .vbar i{display:block;height:12px;border-radius:99px;background:var(--line);overflow:hidden}
  .acc .vbar i s{display:block;height:100%;border-radius:99px}
  .acc .who{display:flex;gap:16px;align-items:center}
  .acc .av{flex:none;width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:var(--navy);color:var(--bg);font:800 24px var(--sans)}
  .acc .muted{color:var(--muted);font-size:14px}
  .acc .btn{min-height:44px}
  .acc .danger{color:#e11d48;border-color:#e11d48}
  .acc .linkbtn{background:none;border:0;color:var(--navy);text-decoration:underline;font:500 14px var(--sans);padding:6px 0;justify-self:start;min-height:44px}`;
  document.head.appendChild(css);

  const initials = n => (n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
  const btn = () => $('#acctBtn');
  function paintBtn() {
    const b = btn(); if (!b) return;
    b.hidden = !ready;
    if (user) { b.textContent = initials(profile && profile.name || user.email); b.classList.add('in'); b.title = 'My account'; }
    else { b.textContent = 'Sign in'; b.classList.remove('in'); b.title = 'Sign in to save your progress'; }
  }
  const rerender = () => { if (location.hash === '#account') C.route(); };

  const progress = () => { const s = C.state; return { done: s.done || {}, checks: s.checks || {}, notes: s.notes || {} }; };
  // Remote copy wins for anything it already holds; work done on this device before signing in is added on top.
  function merge(remote, local) {
    const out = {};
    for (const k of ['done', 'checks', 'notes']) {
      const r = (remote && remote[k]) || {}, l = local[k] || {};
      out[k] = Object.assign({}, r);
      for (const key in l) if (!(key in r) && l[key]) out[k][key] = l[key];
    }
    return out;
  }
  const ref = () => db.collection('users').doc(user.uid);

  async function push() {
    if (!user) return;
    try {
      await ref().set({ progress: progress(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      lastSync = new Date(); const el = $('#accSync'); if (el) el.textContent = 'Saved to your account at ' + lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) { console.warn('sync failed', e); }
  }
  window.CCC_onSave = () => { if (!user) return; clearTimeout(timer); timer = setTimeout(push, 1200); };

  async function onUser(u) {
    user = u; profile = null;
    if (u) {
      loading = true; rerender();
      try {
        const snap = await ref().get();
        const d = snap.exists ? snap.data() : {};
        const pending = window.__accPending; window.__accPending = null;
        profile = { name: d.name || (pending && pending.name) || '', parish: d.parish || (pending && pending.parish) || '', role: d.role || (pending && pending.role) || 'Member' };
        const merged = merge(d.progress, progress());
        const doc = { name: profile.name, parish: profile.parish, role: profile.role, email: u.email, progress: merged, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
        if (!snap.exists) doc.createdAt = firebase.firestore.FieldValue.serverTimestamp();
        await ref().set(doc, { merge: true });
        lastSync = new Date();
        const late = merge(merged, progress()); // keep anything done on this page while the account was loading
        C.replace(late);
        if (JSON.stringify(late) !== JSON.stringify(merged)) push();
      } catch (e) { say('Signed in, but your progress could not be loaded: ' + friendly(e), true); }
      loading = false;
    }
    ready = true; paintBtn(); rerender();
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
      'auth/requires-recent-login': 'For your security, sign out, sign in again, then retry.',
      'permission-denied': 'The server refused the request (check the database rules).'
    })[c] || (e && e.message) || 'Something went wrong.';
  }

  const field = (id, label, type, extra = '') => `<label for="${id}">${label}<input id="${id}" name="${id}" type="${type}" ${extra}></label>`;
  const roleSel = (id, cur) => `<label for="${id}">Role<select id="${id}">${ROLES.map(r => `<option${r === cur ? ' selected' : ''}>${r}</option>`).join('')}</select></label>`;
  const note = () => msg ? `<div class="msg${bad ? ' err' : ''}" role="status">${esc(msg)}</div>` : '';
  const say = (t, isErr) => { msg = t; bad = !!isErr; };

  function viewOut() {
    return `<div class="matter acc"><div class="kicker" style="color:var(--gold)">My account</div><h1>Save your progress</h1>
    <p>Create a free account to keep your completed chapters, ticked checklists and notes, and pick up where you left off on any phone or computer.</p>
    <div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === 'in'}" data-tab="in">Sign in</button><button role="tab" aria-selected="${tab === 'up'}" data-tab="up">Create account</button></div>
    <div class="card">${note()}
    ${tab === 'in' ? `<form id="fIn" novalidate>
      ${field('inEmail', 'Email', 'email', 'autocomplete="email" required')}
      ${field('inPass', 'Password', 'password', 'autocomplete="current-password" required')}
      <button class="btn primary">Sign in</button>
      <button type="button" class="linkbtn" id="forgot">Forgot your password?</button></form>`
    : `<form id="fUp" novalidate>
      ${field('upName', 'Full name', 'text', 'autocomplete="name" maxlength="80" required')}
      ${field('upEmail', 'Email', 'email', 'autocomplete="email" required')}
      ${field('upPass', 'Password (at least 6 characters)', 'password', 'autocomplete="new-password" minlength="6" required')}
      <div class="row2">${field('upParish', 'Parish', 'text', 'maxlength="100" placeholder="e.g. Rehoboth Parish, Gbogan"')}${roleSel('upRole', 'Member')}</div>
      <label class="consent"><input type="checkbox" id="upOk" required><span>I agree that my name, email, parish, role and study progress are stored so I can sign in and track my progress. I can delete my account at any time.</span></label>
      <button class="btn primary">Create account</button></form>`}
    </div><p class="muted">Without an account, your progress is still kept in this browser on this device.</p></div>`;
  }

  function viewIn() {
    const s = C.state, chs = C.chapters(), vols = C.volumes();
    const done = chs.filter(c => s.done && s.done[c.n]).length;
    const ticks = Object.values(s.checks || {}).filter(Boolean).length;
    const notes = Object.values(s.notes || {}).filter(v => v && String(v).trim()).length;
    const next = chs.find(c => !(s.done && s.done[c.n]));
    const p = profile || {};
    return `<div class="matter acc"><div class="kicker" style="color:var(--gold)">My account</div>
    <div class="who"><div class="av" aria-hidden="true">${esc(initials(p.name || user.email))}</div><div><h1 style="margin:0">${esc(p.name || 'Welcome')}</h1>
    <div class="muted">${esc([p.role, p.parish].filter(Boolean).join(' · '))}</div><div class="muted">${esc(user.email)}</div></div></div>
    ${note()}
    <div class="card"><h2 style="margin-top:0">Your progress</h2>
      <div class="stats"><div class="stat"><b>${done}<small style="font-size:16px"> / ${chs.length}</small></b><span>chapters completed</span></div>
      <div class="stat"><b>${ticks}</b><span>practical steps ticked</span></div><div class="stat"><b>${notes}</b><span>notes written</span></div></div>
      ${vols.map(v => { const t = v.range[1] - v.range[0] + 1, d = chs.filter(c => c.n >= v.range[0] && c.n <= v.range[1] && s.done && s.done[c.n]).length;
        return `<div class="vbar"><span>Vol. ${v.n} ${esc(v.name)}</span><i><s style="width:${Math.round(d / t * 100)}%;background:${v.color}"></s></i><span>${d}/${t}</span></div>`; }).join('')}
      <div class="toolbar">${next ? `<a class="btn primary" href="#ch-${next.n}" style="text-decoration:none">Continue: Chapter ${next.n}</a>` : '<span class="msg">All thirty chapters completed. Well done!</span>'}</div>
      <p class="muted" id="accSync">${lastSync ? 'Saved to your account at ' + lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</p></div>
    <div class="card"><h2 style="margin-top:0">Your details</h2>
    ${editing ? `<form id="fEd">${field('edName', 'Full name', 'text', `maxlength="80" required value="${esc(p.name || '')}"`)}
      <div class="row2">${field('edParish', 'Parish', 'text', `maxlength="100" value="${esc(p.parish || '')}"`)}${roleSel('edRole', p.role)}</div>
      <div class="toolbar"><button class="btn primary">Save details</button><button type="button" class="btn" id="edCancel">Cancel</button></div></form>`
    : delAsk ? `<form id="fDel"><p>This permanently deletes your account and all saved progress. Enter your password to confirm.</p>${field('delPass', 'Password', 'password', 'autocomplete="current-password" required')}
      <div class="toolbar"><button class="btn danger">Delete permanently</button><button type="button" class="btn" id="delCancel">Keep my account</button></div></form>`
    : `<div class="toolbar"><button class="btn" id="edOpen">Edit details</button><button class="btn" id="out">Sign out</button><button class="btn danger" id="del">Delete my account</button></div>`}
    </div></div>`;
  }

  C.EXT.account = {
    view: () => (ready && !loading) ? (user ? viewIn() : viewOut()) : '<div class="matter acc"><p>Loading your account…</p></div>',
    init() {
      const m = $('#main');
      const v = id => ($('#' + id) || {}).value || '';
      m.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; say(''); C.route(); });
      // Run an action; keep what was typed (except passwords) if it fails.
      const go = async (form, fn, ok) => {
        const b = form && form.querySelector('.btn.primary, .btn.danger'); const label = b && b.textContent;
        if (b) { b.disabled = true; b.textContent = 'Please wait…'; }
        const kept = {}; if (form) form.querySelectorAll('input:not([type=password]),select').forEach(x => kept[x.id] = x.type === 'checkbox' ? x.checked : x.value);
        try { await fn(); say(ok || ''); } catch (e) { say(friendly(e), true); }
        C.route();
        for (const id in kept) { const x = $('#' + id); if (x) { if (x.type === 'checkbox') x.checked = kept[id]; else x.value = kept[id]; } }
        if (b && b.isConnected) { b.disabled = false; b.textContent = label; }
      };
      const stop = t => { const kept = {}; m.querySelectorAll('form input:not([type=password]),form select').forEach(x => kept[x.id] = x.type === 'checkbox' ? x.checked : x.value);
        say(t, true); C.route();
        for (const id in kept) { const x = $('#' + id); if (x) { if (x.type === 'checkbox') x.checked = kept[id]; else x.value = kept[id]; } } };
      const fIn = $('#fIn'); if (fIn) fIn.onsubmit = e => { e.preventDefault(); const em = v('inEmail').trim(), pw = v('inPass');
        if (!em || !pw) return stop('Enter your email and password.');
        go(fIn, () => auth.signInWithEmailAndPassword(em, pw)); };
      const fg = $('#forgot'); if (fg) fg.onclick = () => { const em = v('inEmail').trim();
        if (!em) return stop('Type your email above first, then tap “Forgot your password?”.');
        go(fIn, () => auth.sendPasswordResetEmail(em), 'If an account uses that email, a reset link is on its way. Check your inbox and spam folder.'); };
      const fUp = $('#fUp'); if (fUp) fUp.onsubmit = e => { e.preventDefault();
        const name = v('upName').trim(), em = v('upEmail').trim(), pw = v('upPass');
        if (!name || !em || !pw) return stop('Fill in your name, email and password.');
        if (!$('#upOk').checked) return stop('Please tick the box to agree before creating your account.');
        window.__accPending = { name: name.slice(0, 80), parish: v('upParish').trim().slice(0, 100), role: v('upRole') || 'Member' };
        go(fUp, async () => { await auth.createUserWithEmailAndPassword(em, pw); tab = 'in'; }); };
      const eo = $('#edOpen'); if (eo) eo.onclick = () => { editing = true; say(''); C.route(); };
      const ec = $('#edCancel'); if (ec) ec.onclick = () => { editing = false; C.route(); };
      const fEd = $('#fEd'); if (fEd) fEd.onsubmit = e => { e.preventDefault();
        const n = { name: v('edName').trim().slice(0, 80), parish: v('edParish').trim().slice(0, 100), role: v('edRole') };
        if (!n.name) return stop('Your name cannot be empty.');
        go(fEd, async () => { await ref().set(n, { merge: true }); profile = n; editing = false; paintBtn(); }, 'Details saved.'); };
      const out = $('#out'); if (out) out.onclick = () => go(null, async () => {
        clearTimeout(timer); await push(); await auth.signOut(); tab = 'in';
        C.replace({ done: {}, checks: {}, notes: {} }); // so the next person on this device starts clean
        if (window.CCC_GATED) location.reload(); // back to the sign-in page
      }, 'You are signed out. Your progress is safe in your account.');
      const del = $('#del'); if (del) del.onclick = () => { delAsk = true; say(''); C.route(); };
      const dc = $('#delCancel'); if (dc) dc.onclick = () => { delAsk = false; C.route(); };
      const fDel = $('#fDel'); if (fDel) fDel.onsubmit = e => { e.preventDefault(); const pw = v('delPass');
        if (!pw) return stop('Enter your password to confirm.');
        go(fDel, async () => {
          const u = auth.currentUser;
          await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, pw));
          await ref().delete(); await u.delete(); delAsk = false;
          C.replace({ done: {}, checks: {}, notes: {} });
          if (window.CCC_GATED) location.reload();
        }, 'Your account and saved progress have been deleted.'); };
    }
  };

  (async () => {
    try {
      await load('firebase-config.js');
      const cfg = window.CCC_FIREBASE; if (!cfg || !cfg.apiKey) return; // not set up yet: stay hidden
      if (!window.firebase) { await load('vendor/firebase-app-compat.js'); await load('vendor/firebase-auth-compat.js'); await load('vendor/firebase-firestore-compat.js'); }
      const fresh = !firebase.apps.length; // the launch gate may have started Firebase already
      if (fresh) firebase.initializeApp(cfg);
      auth = firebase.auth(); db = firebase.firestore();
      if (cfg.emulator && fresh) { auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true }); db.useEmulator('127.0.0.1', 8080); }
      auth.onAuthStateChanged(onUser);
    } catch (e) { console.warn('Account features unavailable:', e); }
  })();
})();
