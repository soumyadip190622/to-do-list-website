(function () {
  'use strict';

  const KEY = 'inkdays.v1';
  const INKS = ['#1d3fa8', '#22252b', '#1f7a4d', '#6b3fa0', '#b3262e', '#b45a0b'];
  const FONTS = ['Caveat', 'Indie Flower', 'Shadows Into Light', 'Patrick Hand', 'Kalam'];
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;

  const safeHex = (c, fb) => (typeof c === 'string' && HEX_RE.test(c) ? c : fb || INKS[0]);
  const safeFont = f => (FONTS.includes(f) ? f : FONTS[0]);
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
  const longDate = s => parse(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const shortDate = s => parse(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function rel(s) {
    const n = diff(s, today());
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
    return n > 0 ? 'in ' + n + ' days' : Math.abs(n) + ' days ago';
  }

  /* ---------- Storage & validation ---------- */
  let mem = null;
  let saveTimer = null;
  let warnedQuota = false;

  function sanitizeTask(t) {
    if (!t || typeof t !== 'object' || typeof t.text !== 'string' || typeof t.date !== 'string') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return null;
    return {
      id: typeof t.id === 'string' && t.id ? t.id : uid(),
      date: t.date,
      text: t.text.slice(0, 140),
      done: !!t.done,
      imp: !!t.imp,
      time: typeof t.time === 'string' && /^\d{2}:\d{2}$/.test(t.time) ? t.time : '',
      created: typeof t.created === 'number' && Number.isFinite(t.created) ? t.created : Date.now()
    };
  }

  function sanitizeDb(raw) {
    const out = { users: {}, last: null };
    if (!raw || typeof raw !== 'object' || !raw.users || typeof raw.users !== 'object') return out;
    for (const name of Object.keys(raw.users)) {
      const u = raw.users[name];
      if (!u || typeof u !== 'object') continue;
      const list = Array.isArray(u.tasks) ? u.tasks.map(sanitizeTask).filter(Boolean) : [];
      out.users[name] = {
        ink: safeHex(u.ink, INKS[0]),
        font: safeFont(u.font),
        tasks: list,
        made: typeof u.made === 'number' ? u.made : Date.now()
      };
    }
    out.last = typeof raw.last === 'string' && out.users[raw.last] ? raw.last : null;
    return out;
  }

  function load() {
    try {
      const r = localStorage.getItem(KEY);
      if (r) return sanitizeDb(JSON.parse(r));
    } catch (e) { /* storage unavailable or malformed */ }
    return mem ? sanitizeDb(mem) : { users: {}, last: null };
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = null;
    mem = db;
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
      warnedQuota = false;
    } catch (e) {
      if (!warnedQuota) {
        warnedQuota = true;
        toast('Browser storage is full — export a backup to stay safe.');
      }
    }
  }

  function scheduleSave() {
    mem = db;
    if (saveTimer) return;
    saveTimer = setTimeout(save, 180);
  }

  let db = load();

  /* ---------- Cached DOM refs ---------- */
  const dom = {
    login: $('#login'),
    app: $('#app'),
    loginForm: $('#loginForm'),
    newForm: $('#newForm'),
    uname: $('#uname'),
    nname: $('#nname'),
    loginMsg: $('#loginMsg'),
    newMsg: $('#newMsg'),
    savedWrap: $('#savedWrap'),
    savedUsers: $('#savedUsers'),
    swatches: $('#swatches'),
    loginTod: $('#loginTod'),
    loginSub: $('#loginSub'),
    hello: $('#hello'),
    todBadge: $('#todBadge'),
    monthTitle: $('#monthTitle'),
    cal: $('#cal'),
    stats: $('#stats'),
    penRow: $('#penRow'),
    fontList: $('#fontList'),
    upcoming: $('#upcoming'),
    tabDay: $('#tabDay'),
    tabAll: $('#tabAll'),
    overBadge: $('#overBadge'),
    dayView: $('#dayView'),
    allView: $('#allView'),
    q: $('#q'),
    toast: $('#toast'),
    importFile: $('#importFile')
  };

  /* ---------- State ---------- */
  const S = {
    user: null,
    sel: today(),
    lastToday: today(),
    view: 'day',
    filter: 'all',
    q: '',
    cy: 0,
    cm: 0,
    bulk: false,
    bulkDraft: '',
    imp: false,
    editing: null,
    newId: null,
    ink: INKS[0]
  };

  const U = () => db.users[S.user];
  const tasks = () => (U() ? U().tasks : []);
  const findUser = n => Object.keys(db.users).find(k => k.toLowerCase() === n.trim().toLowerCase());
  const sortT = a => a.slice().sort((x, y) => (x.done - y.done) || (x.time || '99').localeCompare(y.time || '99') || (x.created - y.created));

  function groupByDate(list) {
    const map = new Map();
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      let arr = map.get(t.date);
      if (!arr) { arr = []; map.set(t.date, arr); }
      arr.push(t);
    }
    return map;
  }

  /* ---------- Login ---------- */
  /* ---------- Time Sense ---------- */
  const TOD_ICONS = {
    early: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M5.6 7.6l2.1 2.1M18.4 7.6l-2.1 2.1M3 17h18M7 17a5 5 0 0 1 10 0"/></svg>',
    morning: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>',
    noon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></svg>',
    afternoon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="4"/><path d="M12 4v2M4 13H2M22 13h-2M6.3 7.3L4.9 5.9M17.7 7.3l1.4-1.4M3 19h18"/></svg>',
    evening: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 17a5 5 0 0 0-10 0M3 17h18M6 21h12M12 5v2.5M6.3 9.3l1.8 1.8M17.7 9.3l-1.8 1.8"/></svg>',
    night: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    late: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 15a7.5 7.5 0 1 1-9.8-10.3A6 6 0 0 0 19 15z"/><path d="M16.5 4.5v3M15 6h3M19.5 8.5v2M18.5 9.5h2"/></svg>'
  };

  function getTimePeriod(now) {
    const h = (now || new Date()).getHours();
    if (h >= 5 && h < 8) {
      return { key: 'early', label: 'Early morning', greet: 'Good morning', loginSub: 'fresh dawn, quiet mind — start your day gently' };
    }
    if (h >= 8 && h < 12) {
      return { key: 'morning', label: 'Morning', greet: 'Good morning', loginSub: 'bright morning ahead — write down what matters today' };
    }
    if (h >= 12 && h < 14) {
      return { key: 'noon', label: 'Noon', greet: 'Good noon', loginSub: 'midday check-in — pause, breathe, and track your day' };
    }
    if (h >= 14 && h < 17) {
      return { key: 'afternoon', label: 'Afternoon', greet: 'Good afternoon', loginSub: 'steady afternoon focus — keep moving one task at a time' };
    }
    if (h >= 17 && h < 21) {
      return { key: 'evening', label: 'Evening', greet: 'Good evening', loginSub: 'golden evening hours — wrap up today or plan tomorrow' };
    }
    if (h >= 21) {
      return { key: 'night', label: 'Night', greet: 'Good night', loginSub: 'quiet night — jot down tomorrow so your mind can rest' };
    }
    return { key: 'late', label: 'Late night', greet: 'Still awake', loginSub: 'peaceful late hours — capture a thought and get some rest' };
  }

  function formatClock(now) {
    return (now || new Date()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function buildDayAdvice(period, dayTotal, dayDone, overCount, relDays) {
    const rem = dayTotal - dayDone;
    if (relDays < 0) {
      if (rem > 0) return period.label + ' check-in · ' + rem + ' unfinished from this day — move it forward or tick it off.';
      return period.label + ' review · looking back on a completed page.';
    }
    if (relDays > 0) {
      if (dayTotal === 0) return period.label + ' planning · sketch what you want this future day to look like.';
      return period.label + ' planning · ' + dayTotal + (dayTotal === 1 ? ' task is' : ' tasks are') + ' lined up ahead.';
    }
    // Today
    if (dayTotal === 0) {
      if (period.key === 'early') return 'Early riser! Plan your top 3 priorities before the day gets busy.';
      if (period.key === 'morning') return 'Good morning — a clean page waits. Add your main focus for today.';
      if (period.key === 'noon') return 'It\'s noon already — jot down what you\'d still like to finish today.';
      if (period.key === 'afternoon') return 'Afternoon clarity — even one small task written down builds momentum.';
      if (period.key === 'evening') return 'Calm evening — capture any lingering thoughts or sketch tomorrow.';
      if (period.key === 'night') return 'Night has settled in — write down tomorrow\'s first step and unwind.';
      return 'It\'s late night — keep things light and save the big list for morning.';
    }
    if (rem === 0) {
      if (period.key === 'noon') return 'All done before afternoon! Enjoy your midday break.';
      if (period.key === 'afternoon') return 'Everything ticked off this afternoon — great pace today.';
      if (period.key === 'evening') return 'Evening complete — every task done. Enjoy the rest of your night.';
      if (period.key === 'night' || period.key === 'late') return 'All finished for today — sleep well knowing tomorrow starts clear.';
      return 'Every task for today is already done. Nice work!';
    }
    const leftTxt = rem + (rem === 1 ? ' task left' : ' tasks left');
    if (period.key === 'early') return 'Quiet dawn head start — ' + leftTxt + ' lined up for today.';
    if (period.key === 'morning') return 'Morning focus — ' + leftTxt + '. Tackle the most important one first.';
    if (period.key === 'noon') return 'Midday check-in — ' + leftTxt + '. Good time for water, lunch, and a reset.';
    if (period.key === 'afternoon') return 'Afternoon stretch — ' + leftTxt + '. Pick one quick win to stay rolling.';
    if (period.key === 'evening') return 'Evening wrap-up — ' + leftTxt + '. Finish what matters, move the rest tomorrow.';
    if (period.key === 'night') {
      return overCount > 0
        ? 'Winding down — ' + leftTxt + ' (plus ' + overCount + ' overdue). Rest first, plan fresh tomorrow.'
        : 'Quiet night — ' + leftTxt + '. Move anything non-urgent to tomorrow and rest easy.';
    }
    return 'Late night hours — ' + leftTxt + '. Save energy and pick them back up after sleeping.';
  }

  let lastTodKey = '';
  function greetingText(name, now) {
    const p = getTimePeriod(now);
    return '<span class="pen" aria-hidden="true"></span>' + esc(p.greet) + ', ' + esc(name);
  }

  function applyTimeSense(force) {
    const now = new Date();
    const p = getTimePeriod(now);
    const clock = formatClock(now);
    const periodChanged = p.key !== lastTodKey;
    if (periodChanged || force) {
      document.body.dataset.tod = p.key;
      lastTodKey = p.key;
    }
    if (dom.loginTod) {
      dom.loginTod.innerHTML = TOD_ICONS[p.key] + '<span>' + esc(p.label) + '</span><span class="dot-sep" aria-hidden="true">&middot;</span><time>' + esc(clock) + '</time>';
    }
    if (dom.loginSub) {
      dom.loginSub.textContent = p.loginSub;
    }
    if (dom.todBadge) {
      dom.todBadge.innerHTML = TOD_ICONS[p.key] + '<span>' + esc(p.label) + '</span><span class="dot-sep" aria-hidden="true">&middot;</span><time>' + esc(clock) + '</time>';
    }
    if (S.user) {
      dom.hello.innerHTML = greetingText(S.user, now);
      const noteEl = $('#todNote');
      if (noteEl && (periodChanged || force)) {
        const td = today();
        const full = tasks();
        const dayTasks = full.filter(t => t.date === S.sel);
        const dayDone = dayTasks.filter(t => t.done).length;
        const overCount = full.filter(t => !t.done && t.date < td).length;
        noteEl.innerHTML = '<span class="tod-note-ico" aria-hidden="true">' + TOD_ICONS[p.key] + '</span><span>' + esc(buildDayAdvice(p, dayTasks.length, dayDone, overCount, diff(S.sel, td))) + '</span>';
      }
    }
  }

  function renderLogin() {
    const names = Object.keys(db.users);
    dom.savedWrap.hidden = !names.length;
    dom.savedUsers.innerHTML = names.map(n => {
      const c = safeHex(db.users[n].ink, INKS[0]);
      return '<span class="chip" style="--c:' + c + '">' +
        '<button type="button" data-login="' + esc(n) + '">' + esc(n) + '</button>' +
        '<button type="button" class="x" data-rm="' + esc(n) + '" aria-label="Remove ' + esc(n) + '">remove</button>' +
        '</span>';
    }).join('');
  }

  function showLogin() {
    S.user = null;
    S.editing = null;
    db.last = null;
    save();
    document.documentElement.style.removeProperty('--ink');
    document.documentElement.style.removeProperty('--hand');
    dom.app.hidden = true;
    dom.login.hidden = false;
    dom.loginForm.hidden = false;
    dom.newForm.hidden = true;
    dom.loginMsg.textContent = '';
    dom.uname.value = '';
    renderLogin();
  }

  function enter(name) {
    S.user = name;
    db.last = name;
    save();
    const td = today();
    const p = parse(td);
    S.sel = td;
    S.lastToday = td;
    S.cy = p.getFullYear();
    S.cm = p.getMonth();
    S.view = 'day';
    S.q = '';
    dom.q.value = '';
    S.filter = 'all';
    S.bulk = false;
    S.bulkDraft = '';
    S.editing = null;
    S.imp = false;
    dom.login.hidden = true;
    dom.app.hidden = false;
    applyPen();
    renderPen();
    applyTimeSense(true);
    renderAll();
    window.scrollTo(0, 0);
  }

  dom.loginForm.addEventListener('submit', e => {
    e.preventDefault();
    const n = dom.uname.value.trim();
    if (!n) { dom.loginMsg.textContent = 'Type your username first.'; return; }
    const k = findUser(n);
    if (!k) { dom.loginMsg.textContent = 'No notebook named "' + n + '" yet. Tap New user to create it.'; return; }
    enter(k);
  });

  $('#showNew').addEventListener('click', () => {
    dom.loginForm.hidden = true;
    dom.newForm.hidden = false;
    dom.nname.value = dom.uname.value.trim();
    dom.newMsg.textContent = '';
    dom.nname.focus();
  });

  $('#backLogin').addEventListener('click', () => {
    dom.newForm.hidden = true;
    dom.loginForm.hidden = false;
    dom.uname.focus();
  });

  dom.swatches.innerHTML = INKS.map(c =>
    '<button type="button" class="sw" style="--c:' + c + '" data-ink="' + c + '" aria-label="Pen colour ' + c + '" aria-pressed="' + (c === S.ink) + '"></button>'
  ).join('');

  dom.swatches.addEventListener('click', e => {
    const b = e.target.closest('[data-ink]');
    if (!b) return;
    S.ink = b.dataset.ink;
    dom.swatches.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });

  dom.newForm.addEventListener('submit', e => {
    e.preventDefault();
    const n = dom.nname.value.trim();
    if (n.length < 2) { dom.newMsg.textContent = 'Use at least 2 characters.'; return; }
    if (findUser(n)) { dom.newMsg.textContent = 'That username is taken. Pick another or log in.'; return; }
    db.users[n] = { ink: safeHex(S.ink, INKS[0]), font: 'Caveat', tasks: [], made: Date.now() };
    save();
    enter(n);
    toast('Welcome, ' + n + '. Your notebook is ready.');
  });

  dom.savedUsers.addEventListener('click', e => {
    const l = e.target.closest('[data-login]');
    if (l) { enter(l.dataset.login); return; }
    const r = e.target.closest('[data-rm]');
    if (r) {
      if (r.dataset.armed) {
        delete db.users[r.dataset.rm];
        save();
        renderLogin();
      } else {
        r.dataset.armed = '1';
        r.textContent = 'delete all tasks?';
        setTimeout(() => {
          if (r.isConnected) { delete r.dataset.armed; r.textContent = 'remove'; }
        }, 3000);
      }
    }
  });

  $('#switch').addEventListener('click', showLogin);
  $('#brandHome').addEventListener('click', e => {
    e.preventDefault();
    if (!S.user) return;
    setSel(today(), 'day');
  });

  /* ---------- Toast ---------- */
  let tt;
  function toast(msg, undo) {
    dom.toast.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button type="button" id="undoBtn">Undo</button>' : '');
    dom.toast.classList.add('on');
    clearTimeout(tt);
    tt = setTimeout(() => dom.toast.classList.remove('on'), undo ? 5200 : 2800);
    if (undo) {
      const btn = $('#undoBtn');
      if (btn) btn.onclick = () => { undo(); dom.toast.classList.remove('on'); };
    }
  }

  /* ---------- Pen & font ---------- */
  function applyPen() {
    const u = U();
    if (!u) return;
    const r = document.documentElement.style;
    r.setProperty('--ink', safeHex(u.ink, INKS[0]));
    r.setProperty('--hand', "'" + safeFont(u.font) + "','Segoe Print','Bradley Hand',cursive");
  }

  function renderPen() {
    const u = U();
    if (!u) return;
    const ink = safeHex(u.ink, INKS[0]).toLowerCase();
    const f = safeFont(u.font);
    dom.penRow.innerHTML = INKS.map(c =>
      '<button type="button" class="sw" style="--c:' + c + '" data-pen="' + c + '" aria-label="Pen colour ' + c + '" aria-pressed="' + (ink === c) + '"></button>'
    ).join('') + '<label class="custom" title="Pick any colour"><input type="color" id="penCustom" value="' + ink + '" aria-label="Custom pen colour"></label>';
    dom.fontList.innerHTML = FONTS.map(n =>
      '<button type="button" class="fbtn" data-font="' + n + '" aria-pressed="' + (n === f) + '" style="font-family:\'' + n + '\',cursive"><span>Buy milk, call Mom</span><small>' + n + '</small></button>'
    ).join('');
  }

  /* ---------- Rendering ---------- */
  function renderAll() {
    const list = tasks();
    const byDate = groupByDate(list);
    renderTabs(list);
    renderCal(byDate);
    renderStats(list);
    renderUpcoming(list);
    if (S.view === 'day') renderDay(list, byDate);
    else renderAllView(list);
  }

  function refresh() {
    const list = tasks();
    const byDate = groupByDate(list);
    updateOverBadge(list);
    renderCal(byDate);
    renderStats(list);
    renderUpcoming(list);
    if (S.view === 'day') renderDay(list, byDate);
    else renderAllView(list);
  }

  function updateOverBadge(list) {
    const td = today();
    let over = 0;
    for (let i = 0; i < list.length; i++) {
      if (!list[i].done && list[i].date < td) over++;
    }
    dom.overBadge.hidden = over === 0;
    dom.overBadge.textContent = String(over);
  }

  function renderTabs(list) {
    const isDay = S.view === 'day';
    dom.tabDay.setAttribute('aria-selected', String(isDay));
    dom.tabAll.setAttribute('aria-selected', String(!isDay));
    dom.dayView.hidden = !isDay;
    dom.allView.hidden = isDay;
    if (list) updateOverBadge(list);
  }

  function cell(date, num, out, byDate, td) {
    const l = byDate.get(date) || [];
    let pend = 0;
    for (let i = 0; i < l.length; i++) if (!l[i].done) pend++;
    const done = l.length - pend;
    const over = date < td && pend > 0;
    let dots = '';
    const pDots = Math.min(pend, 3);
    const dDots = Math.min(done, Math.max(0, 3 - pDots));
    for (let i = 0; i < pDots; i++) dots += '<i class="' + (over ? 'o' : '') + '"></i>';
    for (let i = 0; i < dDots; i++) dots += '<i class="d"></i>';
    return '<button type="button" class="day' + (out ? ' out' : '') + (date === td ? ' today' : '') + (date === S.sel ? ' sel' : '') +
      '" data-pick="' + date + '" aria-label="' + esc(longDate(date)) + ', ' + l.length + (l.length === 1 ? ' task' : ' tasks') +
      (over ? ', overdue' : '') + '"><span>' + num + '</span><span class="dots">' + dots + '</span></button>';
  }

  function renderCal(byDate) {
    const map = byDate || groupByDate(tasks());
    const y = S.cy, m = S.cm;
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;
    const n = new Date(y, m + 1, 0).getDate();
    const td = today();
    dom.monthTitle.textContent = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    let h = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => '<div class="dow" aria-hidden="true">' + d + '</div>').join('');
    for (let i = 0; i < lead; i++) {
      const d = new Date(y, m, 1 - lead + i);
      h += cell(iso(d), d.getDate(), true, map, td);
    }
    for (let d = 1; d <= n; d++) {
      h += cell(iso(new Date(y, m, d)), d, false, map, td);
    }
    const tail = (7 - (lead + n) % 7) % 7;
    for (let i = 1; i <= tail; i++) {
      const d = new Date(y, m + 1, i);
      h += cell(iso(d), d.getDate(), true, map, td);
    }
    dom.cal.innerHTML = h;
  }

  function renderStats(list) {
    const td = today();
    const a = list || tasks();
    let dayTotal = 0, dayDone = 0, pend = 0, over = 0;
    for (let i = 0; i < a.length; i++) {
      const t = a[i];
      if (t.date === td) { dayTotal++; if (t.done) dayDone++; }
      if (!t.done) { pend++; if (t.date < td) over++; }
    }
    const done = a.length - pend;
    dom.stats.innerHTML =
      '<div class="stat"><b>' + dayDone + '/' + dayTotal + '</b><span>done today</span></div>' +
      '<div class="stat"><b>' + pend + '</b><span>still to do</span></div>' +
      '<div class="stat' + (over ? ' bad' : '') + '"><button type="button" data-goover><b>' + over + '</b><span>overdue' + (over ? ' (view)' : '') + '</span></button></div>' +
      '<div class="stat"><b>' + done + '</b><span>finished in all</span></div>';
  }

  function renderUpcoming(list) {
    const td = today();
    const a = list || tasks();
    const l = a.filter(t => !t.done)
      .sort((x, y) => x.date.localeCompare(y.date) || (x.time || '99').localeCompare(y.time || '99'))
      .slice(0, 6);
    dom.upcoming.innerHTML = l.length
      ? l.map(t => {
        const o = t.date < td;
        return '<li><button type="button" data-pick="' + t.date + '" data-go="1"><span class="dt' + (o ? ' over' : '') + '">' + esc(shortDate(t.date)) + '</span><span class="tx">' + esc(t.text) + '</span></button></li>';
      }).join('')
      : '<li class="empty-s">Nothing pending. Enjoy the calm.</li>';
  }

  function taskRow(t, showOver, td) {
    const over = !t.done && t.date < td;
    const body = S.editing === t.id
      ? '<input class="edit" id="editBox" maxlength="140" value="' + esc(t.text) + '" aria-label="Edit task">'
      : '<span class="txt">' + esc(t.text) + '</span>';
    return '<li class="t' + (t.done ? ' done' : '') + (t.imp ? ' imp' : '') + (S.newId === t.id ? ' new' : '') + '" data-id="' + esc(t.id) + '">' +
      '<button class="chk" type="button" data-toggle aria-label="' + (t.done ? 'Mark not done' : 'Mark done') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6"/></svg></button>' +
      '<div>' + body + '</div>' +
      '<div class="meta">' +
      (t.time ? '<span class="tm">' + esc(t.time) + '</span>' : '') +
      (over && showOver ? '<span class="tm over">overdue</span>' : '') +
      '<button class="act" type="button" data-imp aria-label="' + (t.imp ? 'Remove highlight' : 'Highlight') + '" title="Highlight">&#9733;</button>' +
      '<button class="act" type="button" data-edit aria-label="Edit" title="Edit">&#9998;</button>' +
      '<button class="act" type="button" data-next aria-label="Move to next day" title="Move to next day">&#8594;</button>' +
      '<button class="act del" type="button" data-del aria-label="Delete" title="Delete">&#10005;</button>' +
      '</div></li>';
  }

  const doodle = '<svg width="90" height="60" viewBox="0 0 90 60" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M8 48c14-4 20-30 34-30s8 24 22 22 16-14 18-20"/><path d="M70 14l12 6-8 10"/></svg>';

  function renderDay(allTasks, byDate) {
    const td = today();
    const s = S.sel;
    const full = allTasks || tasks();
    const all = (byDate ? byDate.get(s) : full.filter(t => t.date === s)) || [];
    const ql = S.q.trim().toLowerCase();
    const list = sortT(ql ? all.filter(t => t.text.toLowerCase().includes(ql)) : all);
    const otherMatches = ql ? full.filter(t => t.date !== s && t.text.toLowerCase().includes(ql)).length : 0;

    let d = 0;
    for (let i = 0; i < all.length; i++) if (all[i].done) d++;
    const pct = all.length ? Math.round((d / all.length) * 100) : 0;
    const n = diff(s, td);
    let overCount = 0;
    for (let i = 0; i < full.length; i++) if (!full[i].done && full[i].date < td) overCount++;
    const period = getTimePeriod();
    const advice = buildDayAdvice(period, all.length, d, overCount, n);

    // Preserve active draft inputs across re-renders
    const nt = $('#newText');
    const ntm = $('#newTime');
    const bk = $('#bulk');
    const activeId = document.activeElement ? document.activeElement.id : '';
    const draft = {
      text: nt ? nt.value : '',
      time: ntm ? ntm.value : '',
      selStart: nt && typeof nt.selectionStart === 'number' ? nt.selectionStart : null,
      selEnd: nt && typeof nt.selectionEnd === 'number' ? nt.selectionEnd : null,
      bulk: bk ? bk.value : S.bulkDraft
    };
    S.bulkDraft = draft.bulk;

    dom.dayView.innerHTML =
      '<div class="dayhead">' +
        '<h2 class="date">' + esc(longDate(s)) + '<span class="rel' + (n < 0 && all.some(t => !t.done) ? ' over' : '') + '">' + rel(s) + '</span></h2>' +
        '<div class="nav">' +
          '<button class="iconbtn" type="button" data-step="-1" aria-label="Previous day">&#8249;</button>' +
          '<input type="date" id="jump" value="' + s + '" aria-label="Jump to date">' +
          '<button class="iconbtn" type="button" data-step="1" aria-label="Next day">&#8250;</button>' +
          '<button class="tab" type="button" data-today>Today</button>' +
        '</div>' +
      '</div>' +
      '<div class="prog"><span>' + (all.length ? (d === all.length ? 'All done. Nice work.' : d + ' of ' + all.length + ' done') : 'A fresh page') + '</span><div class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div></div>' +
      '<p class="tod-note" id="todNote"><span class="tod-note-ico" aria-hidden="true">' + TOD_ICONS[period.key] + '</span><span>' + esc(advice) + '</span></p>' +
      '<form class="add" id="addForm" autocomplete="off">' +
        '<input type="text" id="newText" maxlength="140" placeholder="Write a task for this day..." aria-label="New task">' +
        '<input type="time" id="newTime" aria-label="Time (optional)">' +
        '<button class="star" type="button" id="impBtn" aria-pressed="' + S.imp + '" title="Highlight with a marker">&#9733; Highlight</button>' +
        '<button class="btn" type="submit">Add</button>' +
      '</form>' +
      '<button class="linkbtn" type="button" id="bulkBtn">' + (S.bulk ? 'Hide bulk add' : 'Add many tasks at once') + '</button>' +
      (S.bulk
        ? '<div class="bulkwrap"><textarea id="bulk" placeholder="One task per line&#10;Start a line with ! to highlight it" aria-label="Many tasks, one per line"></textarea>' +
          '<div class="row" style="margin-top:8px"><button class="btn" type="button" id="bulkAdd">Add all to ' + esc(shortDate(s)) + '</button></div></div>'
        : '') +
      (otherMatches
        ? '<p class="search-note"><span>' + otherMatches + ' matching ' + (otherMatches === 1 ? 'task' : 'tasks') + ' on other dates.</span><button class="linkbtn" type="button" data-viewall-search>View in All dates</button></p>'
        : '') +
      (list.length
        ? '<ul class="list">' + list.map(t => taskRow(t, false, td)).join('') + '</ul>'
        : '<div class="empty">' + doodle + '<p>' + (ql ? 'No tasks match your search on this day.' : 'Nothing planned for this day yet.') + '</p></div>') +
      (d > 0 ? '<div class="sheetfoot"><span></span><button class="linkbtn" type="button" data-clear>Clear finished tasks for this day</button></div>' : '');

    // Restore drafts & focus safely
    const ntNew = $('#newText');
    const ntmNew = $('#newTime');
    const bkNew = $('#bulk');
    if (ntNew && draft.text) ntNew.value = draft.text;
    if (ntmNew && draft.time) ntmNew.value = draft.time;
    if (bkNew && draft.bulk) bkNew.value = draft.bulk;

    if (S.editing) {
      const e = $('#editBox');
      if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); }
    } else if (activeId === 'newText' && ntNew) {
      ntNew.focus();
      if (draft.selStart !== null && draft.selEnd !== null) {
        try { ntNew.setSelectionRange(draft.selStart, draft.selEnd); } catch (err) { /* ignore */ }
      }
    } else if (activeId === 'newTime' && ntmNew) {
      ntmNew.focus();
    } else if (activeId === 'bulk' && bkNew) {
      bkNew.focus();
    }

    S.newId = null;
  }

  function renderAllView(allTasks) {
    const td = today();
    const a = allTasks || tasks();
    const ql = S.q.trim().toLowerCase();
    const l = a.filter(t => {
      if (ql && !t.text.toLowerCase().includes(ql)) return false;
      if (S.filter === 'pending') return !t.done;
      if (S.filter === 'done') return t.done;
      if (S.filter === 'over') return !t.done && t.date < td;
      return true;
    });

    const grouped = groupByDate(l);
    const dates = Array.from(grouped.keys()).sort();
    const overdueCount = a.filter(t => !t.done && t.date < td).length;
    const F = [['all', 'Everything'], ['pending', 'To do'], ['over', 'Overdue'], ['done', 'Finished']];

    dom.allView.innerHTML =
      '<div class="dayhead"><h2 class="date">All dates</h2></div>' +
      '<div class="all-bar">' +
        '<div class="pills">' + F.map(f => '<button class="pill" type="button" data-filter="' + f[0] + '" aria-pressed="' + (S.filter === f[0]) + '">' + f[1] + '</button>').join('') + '</div>' +
        (S.filter === 'over' && overdueCount > 0
          ? '<button class="linkbtn" type="button" data-move-over>Move all overdue to today (' + overdueCount + ')</button>'
          : '') +
      '</div>' +
      (dates.length
        ? dates.map(d => {
          const g = sortT(grouped.get(d));
          return '<section class="grp"><h3><button type="button" data-pick="' + d + '" data-go="1">' + esc(longDate(d)) + '</button>' +
            '<small>' + rel(d) + ' &middot; ' + g.length + (g.length === 1 ? ' task' : ' tasks') + '</small></h3>' +
            '<ul class="list">' + g.map(t => taskRow(t, true, td)).join('') + '</ul></section>';
        }).join('')
        : '<div class="empty">' + doodle + '<p>' + (a.length ? 'Nothing matches this filter.' : 'Your notebook is empty. Open a day and write the first task.') + '</p></div>');

    if (S.editing) {
      const e = $('#editBox');
      if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); }
    }
    S.newId = null;
  }

  /* ---------- Actions ---------- */
  function setSel(d, view) {
    S.sel = d;
    const p = parse(d);
    S.cy = p.getFullYear();
    S.cm = p.getMonth();
    S.editing = null;
    if (view) S.view = view;
    renderAll();
  }

  function addTask(text, date, time, imp) {
    const t = { id: uid(), date: date, text: text.slice(0, 140), done: false, imp: !!imp, time: time || '', created: Date.now() };
    tasks().push(t);
    save();
    return t;
  }

  function commitEdit(id, rawValue) {
    if (!id || S.editing !== id) return;
    const t = tasks().find(x => x.id === id);
    const v = String(rawValue || '').trim().slice(0, 140);
    if (t && v && v !== t.text) {
      t.text = v;
      save();
    }
    S.editing = null;
    refresh();
  }

  function cancelEdit() {
    if (!S.editing) return;
    S.editing = null;
    refresh();
  }

  const tid = e => {
    const li = e.target.closest('.t');
    return li ? tasks().find(t => t.id === li.dataset.id) : null;
  };

  /* ---------- Backup Export / Import ---------- */
  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'inkdays-backup-' + today() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Backup downloaded.');
  });

  $('#importBtn').addEventListener('click', () => dom.importFile.click());

  dom.importFile.addEventListener('change', () => {
    const file = dom.importFile.files && dom.importFile.files[0];
    dom.importFile.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = sanitizeDb(JSON.parse(String(reader.result || '{}')));
        const names = Object.keys(parsed.users);
        if (!names.length) { toast('No valid notebooks found in that file.'); return; }
        let added = 0;
        for (const name of names) {
          const incoming = parsed.users[name];
          if (!db.users[name]) {
            db.users[name] = incoming;
            added += incoming.tasks.length;
          } else {
            const seen = new Set(db.users[name].tasks.map(t => t.id));
            for (const t of incoming.tasks) {
              if (!seen.has(t.id)) { db.users[name].tasks.push(t); added++; }
            }
          }
        }
        save();
        renderAll();
        toast('Backup imported (' + added + ' new ' + (added === 1 ? 'task' : 'tasks') + ').');
      } catch (err) {
        toast('Could not read that backup file.');
      }
    };
    reader.readAsText(file);
  });

  /* ---------- Event listeners ---------- */
  document.addEventListener('submit', e => {
    if (e.target.id !== 'addForm') return;
    e.preventDefault();
    const nt = $('#newText');
    const ntm = $('#newTime');
    const v = nt ? nt.value.trim() : '';
    if (!v) { if (nt) nt.focus(); return; }
    const timeVal = ntm ? ntm.value : '';
    const t = addTask(v, S.sel, timeVal, S.imp);
    S.newId = t.id;
    S.imp = false;
    if (nt) nt.value = '';
    if (ntm) ntm.value = '';
    refresh();
    const after = $('#newText');
    if (after) after.focus();
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'jump' && e.target.value) setSel(e.target.value);
    if (e.target.id === 'penCustom' && S.user) {
      U().ink = safeHex(e.target.value, INKS[0]);
      save();
      applyPen();
    }
  });

  document.addEventListener('keydown', e => {
    if (e.target.id === 'editBox') {
      const li = e.target.closest('.t');
      if (e.key === 'Enter') {
        e.preventDefault();
        if (li) commitEdit(li.dataset.id, e.target.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      }
      return;
    }

    if (!S.user) return;
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable;

    if (e.key === 'Escape') {
      if (S.editing) { cancelEdit(); return; }
      if (e.target.id === 'q' && S.q) { S.q = ''; dom.q.value = ''; refresh(); return; }
      if (S.bulk && typing) { S.bulk = false; renderDay(); return; }
      return;
    }

    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === '/') {
      e.preventDefault();
      dom.q.focus();
      dom.q.select();
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      if (S.view !== 'day') { S.view = 'day'; renderAll(); }
      const nt = $('#newText');
      if (nt) nt.focus();
    } else if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      setSel(today(), 'day');
    } else if (e.key === '[') {
      e.preventDefault();
      setSel(addDays(S.sel, -1), 'day');
    } else if (e.key === ']') {
      e.preventDefault();
      setSel(addDays(S.sel, 1), 'day');
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      S.view = S.view === 'day' ? 'all' : 'day';
      renderAll();
    }
  });

  document.addEventListener('focusout', e => {
    if (e.target.id !== 'editBox' || !S.editing) return;
    const li = e.target.closest('.t');
    const id = li ? li.dataset.id : null;
    const val = e.target.value;
    setTimeout(() => {
      if (id && S.editing === id) commitEdit(id, val);
    }, 0);
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'bulk') {
      S.bulkDraft = e.target.value;
      return;
    }
    if (e.target.id !== 'penCustom' || !S.user) return;
    const val = safeHex(e.target.value, INKS[0]);
    U().ink = val;
    scheduleSave();
    applyPen();
    dom.penRow.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-pressed', 'false'));
  });

  let searchRaf = 0;
  dom.q.addEventListener('input', e => {
    S.q = e.target.value;
    cancelAnimationFrame(searchRaf);
    searchRaf = requestAnimationFrame(() => {
      if (S.view === 'day') renderDay();
      else renderAllView();
    });
  });

  dom.tabDay.onclick = () => { S.view = 'day'; S.editing = null; renderAll(); };
  dom.tabAll.onclick = () => { S.view = 'all'; S.editing = null; renderAll(); };
  $('#prevM').onclick = () => { S.cm--; if (S.cm < 0) { S.cm = 11; S.cy--; } renderCal(); };
  $('#nextM').onclick = () => { S.cm++; if (S.cm > 11) { S.cm = 0; S.cy++; } renderCal(); };

  document.addEventListener('click', e => {
    if (!S.user) return;
    const g = e.target.closest.bind(e.target);
    let b;
    if ((b = g('[data-pen]'))) { U().ink = safeHex(b.dataset.pen, INKS[0]); save(); applyPen(); renderPen(); return; }
    if ((b = g('[data-font]'))) { U().font = safeFont(b.dataset.font); save(); applyPen(); renderPen(); toast('Handwriting changed to ' + U().font + '.'); return; }
    if ((b = g('[data-pick]'))) { setSel(b.dataset.pick, b.dataset.go ? 'day' : null); return; }
    if ((b = g('[data-step]'))) { setSel(addDays(S.sel, +b.dataset.step)); return; }
    if (g('[data-today]')) { setSel(today()); return; }
    if (g('[data-goover]')) { S.view = 'all'; S.filter = 'over'; S.editing = null; renderAll(); return; }
    if (g('[data-viewall-search]')) { S.view = 'all'; S.filter = 'all'; S.editing = null; renderAll(); return; }
    if ((b = g('[data-filter]'))) { S.filter = b.dataset.filter; S.editing = null; renderAllView(); return; }
    if (g('#impBtn')) { S.imp = !S.imp; g('#impBtn').setAttribute('aria-pressed', String(S.imp)); return; }
    if (g('#bulkBtn')) { S.bulk = !S.bulk; if (!S.bulk) S.bulkDraft = ''; renderDay(); return; }
    if (g('#bulkAdd')) {
      const box = $('#bulk');
      const lines = (box ? box.value : '').split('\n').map(x => x.trim()).filter(Boolean);
      if (!lines.length) { toast('Type at least one line first.'); return; }
      const added = lines.map(x => {
        const i = x.startsWith('!');
        return addTask((i ? x.slice(1) : x).trim().slice(0, 140), S.sel, '', i);
      });
      S.bulk = false;
      S.bulkDraft = '';
      refresh();
      const ids = new Set(added.map(x => x.id));
      toast(added.length + (added.length === 1 ? ' task' : ' tasks') + ' added.', () => {
        U().tasks = tasks().filter(t => !ids.has(t.id));
        save();
        refresh();
      });
      return;
    }
    if (g('[data-move-over]')) {
      const td = today();
      const prev = tasks().filter(t => !t.done && t.date < td).map(t => ({ t, oldDate: t.date }));
      if (!prev.length) return;
      prev.forEach(({ t }) => { t.date = td; });
      save();
      S.filter = 'all';
      refresh();
      toast('Moved ' + prev.length + ' overdue ' + (prev.length === 1 ? 'task' : 'tasks') + ' to today.', () => {
        prev.forEach(({ t, oldDate }) => { t.date = oldDate; });
        save();
        refresh();
      });
      return;
    }
    if (g('[data-clear]')) {
      const gone = tasks().filter(t => t.date === S.sel && t.done);
      if (!gone.length) return;
      U().tasks = tasks().filter(t => !(t.date === S.sel && t.done));
      save();
      refresh();
      toast(gone.length + ' finished removed.', () => {
        U().tasks.push(...gone);
        save();
        refresh();
      });
      return;
    }

    const t = tid(e);
    if (!t) return;
    if (g('[data-toggle]')) { t.done = !t.done; save(); refresh(); return; }
    if (g('[data-imp]')) { t.imp = !t.imp; save(); refresh(); return; }
    if (g('[data-edit]')) {
      S.editing = t.id;
      if (S.view === 'day') renderDay();
      else renderAllView();
      return;
    }
    if (g('[data-next]')) {
      const oldDate = t.date;
      t.date = addDays(t.date, 1);
      save();
      refresh();
      toast('Moved to ' + longDate(t.date) + '.', () => {
        t.date = oldDate;
        save();
        refresh();
      });
      return;
    }
    if (g('[data-del]')) {
      const i = tasks().indexOf(t);
      if (i === -1) return;
      tasks().splice(i, 1);
      save();
      refresh();
      toast('Task deleted.', () => {
        tasks().splice(Math.min(i, tasks().length), 0, t);
        save();
        refresh();
      });
    }
  });

  /* ---------- Cross-tab sync & midnight rollover ---------- */
  window.addEventListener('storage', e => {
    if (e.key !== KEY) return;
    db = load();
    if (S.user && !db.users[S.user]) {
      showLogin();
      toast('This notebook was removed in another tab.');
    } else if (S.user) {
      applyPen();
      renderPen();
      renderAll();
    } else {
      renderLogin();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const td = today();
    applyTimeSense(false);
    if (S.user && td !== S.lastToday) {
      S.lastToday = td;
      refresh();
    }
  });

  setInterval(() => {
    if (document.hidden) return;
    const td = today();
    applyTimeSense(false);
    if (S.user && td !== S.lastToday) {
      S.lastToday = td;
      refresh();
    }
  }, 30000);

  /* ---------- Boot ---------- */
  applyTimeSense(true);
  renderLogin();
  if (db.last && db.users[db.last]) {
    enter(db.last);
  }
})();
