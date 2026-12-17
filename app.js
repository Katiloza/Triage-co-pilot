/* Hematology Triage Copilot — POC app.
 * Plain JS, no build step: state → view model → HTML string → #app.
 * The triager always makes the decision; nothing is written back to Epic. */
(function () {
  'use strict';
  var D = window.HT_DATA, R = window.HT_RULES, X = window.HT_DRAFTS;

  /* Received-date filter: [key, label, max days before TODAY] (on = a picked date) */
  var TABS = [['ai', 'AI decision'], ['docs', 'Supporting documents'], ['outputs', 'Communications']];
  /* Copilot opens on "What would you like to draft?"; the suggested set is one click away */
  var CHAT_START = { step: '2', path: 'set', type: '', picked: '', other: '', checks: {}, fromSet: false };
  var NOT_IN_POC = {
    dashboard: 'Dashboard view is coming soon',
    ask: 'Copilot chat is not connected in the POC'
  };

  /* ================= state ================= */
  var state = {
    view: 'list', pid: D.PATIENTS[0].id, tab: 'ai',
    // list
    q: '', lookupQ: '', stage: 'All', recvFrom: '', recvTo: '', recvOpen: false, calMonth: '', calFocus: '', calPick: '', calStart: '', urgOnly: false, ptType: 'all', fMenu: '', sel: {}, hideCols: {}, colMenu: false,
    // triage work (in memory only)
    status: {}, dec: {},
    // patient header: triage status menu
    statusOpen: false,
    // AI decision tab
    tnode: {}, showNA: false, whyOpen: false,
    // documents tab
    doc: '', docFilter: 'all', labSel: '',
    // communications tab
    pick: {}, addrs: {}, edits: {}, editing: false, copied: {},
    // Copilot chat panel: collapsed to the bubble until opened
    chatOpen: false, chatW: 400, chatMsg: '', chat: CHAT_START,
    // export dialog
    exp: false, scope: 'view', cols: D.COLS.map(function () { return true; }),
    toast: '',
    mrnCopied: ''
  };

  function setState(patch) {
    var changed = false;
    for (var k in patch) if (state[k] !== patch[k]) { changed = true; break; }
    if (!changed) return;
    var prevView = state.view, prevPid = state.pid, prevTab = state.tab;
    Object.assign(state, patch);
    var moved = state.view !== prevView || state.pid !== prevPid;
    syncHash(moved);
    resetScroll = moved || state.tab !== prevTab;
    render();
    if (moved) window.scrollTo(0, 0);
  }
  function put(key, id, v) { var o = Object.assign({}, state[key]); o[id] = v; var u = {}; u[key] = o; return u; }

  var toastTimer;
  function toast(msg) {
    setState({ toast: msg });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { setState({ toast: '' }); }, 3000);
  }

  /* ================= helpers ================= */
  function e(s) { return s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function act(name, arg) { return 'data-act="' + name + '" data-arg="' + e(arg == null ? '' : arg) + '"'; }
  function each(list, fn) { return list.map(fn).join(''); }
  function when(c, html) { return c ? html : ''; }

  function patient(id) { for (var i = 0; i < D.PATIENTS.length; i++) if (D.PATIENTS[i].id === id) return D.PATIENTS[i]; return D.PATIENTS[0]; }
  function stageOf(s) { for (var i = 0; i < D.STATUSES.length; i++) if (D.STATUSES[i][0] === s) return D.STATUSES[i][1]; return 'Received'; }
  function recvShort(iso) { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][parseInt(iso.slice(5, 7), 10) - 1] + ' ' + parseInt(iso.slice(8, 10), 10); }
  function docsById(p) { var m = {}; p.docs.forEach(function (d) { m[d.id] = d; }); return m; }

  /* One referral as a list row (also the CSV record) */
  function rowOf(p) {
    var status = state.status[p.id] || p.status, stage = stageOf(status), dec = state.dec[p.id] || '';
    return {
      p: p, id: p.id, name: p.last + ', ' + p.first, last: p.last, first: p.first, mrn: p.mrn,
      refMd: p.refMd, spec: p.spec, src: p.src, ind: p.ind, q: p.q, type: p.type, recv: p.recv, urg: p.urg,
      algo: p.algo, urgent: !!p.urg, est: !!p.est,
      aiLabel: p.ai.label, aiShort: R.shortLabel(p), aiD: p.ai.d, aiRec: p.ai.rec,
      status: status, stage: stage, open: stage === 'Received' || stage === 'Awaiting / Pending',
      dec: dec, decLabel: X.decisionLabel(dec),
      triager: state.status[p.id] ? 'You (RN)' : (p.statusBy || ''), notes: ''
    };
  }
  function allRows() { return D.PATIENTS.map(rowOf); }
  // Received date: one day picked on the calendar; empty shows every date.
  function recvMatch(iso) { return !state.recvFrom || (iso >= state.recvFrom && iso <= state.recvTo); }
  function filteredRows(withStage) {
    var q = state.q.trim().toLowerCase();
    return allRows().filter(function (r) {
      return recvMatch(r.recv) && (!state.urgOnly || r.urgent) &&
        (!q || (r.name + ' ' + r.mrn + ' ' + r.refMd + ' ' + r.ind).toLowerCase().indexOf(q) >= 0) &&
        (!withStage || state.stage === 'All' || r.stage === state.stage);
    });
  }
  /* Urgent first, established last, newest first */
  function viewRows() {
    return filteredRows(true).sort(function (a, b) {
      return (b.urgent - a.urgent) || (a.est - b.est) || (b.recv > a.recv ? 1 : b.recv < a.recv ? -1 : 0);
    });
  }

  /* ================= decision tree view model ================= */
  function treeModel(p) {
    var E = R.evaluate(p), f = E.f, T = E.T, byId = docsById(p);
    var defSel = E.taken >= 0 ? E.branches[E.taken].id : 'path';
    var sel = state.tnode[p.id] || defSel;
    var srcLow = f.src.toLowerCase();

    var branches = E.branches.map(function (b, i) {
      var r = E.results[i], taken = i === E.taken;
      var evd = (r.ev || []).map(function (id) { return byId[id]; }).filter(Boolean);
      return {
        id: b.id, cond: b.cond, act: b.act, det: b.det, next: b.next || [], taken: taken, met: r.met, on: sel === b.id, v: r.v,
        metTag: r.met ? (taken ? 'Matched criteria' : 'Also met') : 'Not met',
        trend: R.trendOf(p.id, b.id), evd: evd,
        focus: {
          kicker: 'Branch ' + (i + 1) + ' · ' + (taken ? 'path taken' : r.met ? 'criteria met, lower priority' : 'not taken'),
          title: 'If ' + b.cond, badge: r.met ? 'Met' : 'Not met', badgeClass: r.met ? 'tag--met' : 'tag--notmet',
          why: taken ? 'This is the first branch whose criteria are met in the chart, so it decides the triage.' : r.met ? 'Criteria also met, but a higher-priority branch above was taken.' : 'The chart does not meet these criteria.',
          trend: R.trendOf(p.id, b.id), evd: evd, noEvd: evd.length === 0, crit: []
        }
      };
    });

    var crit = (T && T.criteria || []).map(function (t) {
      var ok = /Petechiae/.test(t) ? f.petechiae : /splenomegaly/.test(t) ? f.spleen === false : /Isolated/.test(t) ? f.isolated : /clumping/.test(t) ? f.clumping === false : /PLT < 30/.test(t) ? f.plt < 30 : null;
      return { t: t, mark: ok === true ? '✓' : ok === false ? '✗' : '—' };
    });
    var pathFocus = {
      kicker: 'Pathway · chosen from the referral', title: E.path.name, badge: f.src.charAt(0).toUpperCase() + f.src.slice(1), badgeClass: 'tag--path',
      why: 'The referral asks: “' + p.q + '” The platform picks the tree from the reason for referral and the referring provider’s question, then the ' + srcLow + ' version from the referral source.',
      evd: [byId[f.ev.order]].filter(Boolean), noEvd: false, crit: crit
    };
    var refDocs = [byId[f.ev.order], f.ev.note && f.ev.note !== f.ev.order ? byId[f.ev.note] : null].filter(Boolean);
    var refFocus = {
      kicker: 'Referral (trigger)', title: 'Referral received ' + X.recvLong(p.recv), badge: 'Trigger', badgeClass: 'tag--outline', ref: true,
      why: 'The referral question is what the triage has to answer. The pathway is chosen from the indication and this question.',
      evd: refDocs, noEvd: false, crit: []
    };

    /* Where each document was used, for the documents tab */
    var uses = {};
    function addUse(id, label, why, node, strong) {
      if (!id) return;
      uses[id] = uses[id] || [];
      if (uses[id].some(function (u) { return u.label === label; })) return;
      uses[id].push({ label: label, why: why, node: node, strong: !!strong });
    }
    addUse(f.ev.order, 'Referral received', 'Referral received — the referral order and clinical question', 'ref');
    if (f.ev.note && f.ev.note !== f.ev.order) addUse(f.ev.note, 'Referral received', 'Referral received — the referring provider’s last note', 'ref');
    addUse(f.ev.order, 'Pathway', 'Pathway — matched “' + E.path.hit + '” to ' + E.path.name, 'path');
    E.branches.forEach(function (b, i) {
      var r = E.results[i], taken = i === E.taken;
      if (!r.met && !taken) return;
      (r.ev || []).forEach(function (id) {
        addUse(id, 'If ' + b.cond + (taken ? ' · taken' : ''), 'If ' + b.cond + ' — ' + (taken ? 'branch taken' : 'criteria also met') + ': ' + r.v, b.id, taken);
      });
    });

    var onBranch = branches.filter(function (b) { return b.on; })[0];
    var taken = branches.filter(function (b) { return b.taken; })[0] || null;
    return {
      E: E, f: f, est: !!f.est, estText: f.estWhy || '',
      pathName: E.path.name, pathHit: E.path.hit, srcLabel: f.src + ' request',
      headline: E.outcome, sel: sel, branches: branches, taken: taken,
      shown: branches.filter(function (b) { return b.taken || b.met; }),
      hidden: branches.filter(function (b) { return !(b.taken || b.met); }),
      focus: sel === 'ref' ? refFocus : sel === 'path' ? pathFocus : (onBranch ? onBranch.focus : pathFocus),
      uses: uses, refDocId: f.ev.order,
      trendBranch: branches.filter(function (b) { return b.trend; })[0] || null
    };
  }

  /* ================= communications view model ================= */
  function commsModel(p, tl) {
    var opts = R.providerOptions(p);
    var addr = state.addrs[p.id] || opts[0] || '';
    var outs = X.outputs(p, state.dec[p.id] || '', addr).map(function (o) {
      var key = p.id + ':' + o.id, edited = state.edits[key] != null;
      return Object.assign(o, { key: key, edited: edited, text: edited ? state.edits[key] : X.toText(o) });
    });
    var pick = state.pick[p.id] || outs[0].id;
    return { outs: outs, pick: pick, out: outs.filter(function (o) { return o.id === pick; })[0] || outs[0], opts: opts, addr: addr };
  }

  /* ================= shared fragments ================= */
  /* Stage → badge palette (pill). Color always pairs with the status label. */
  var ICON = {
    home: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3.5 9 10 3.5 16.5 9v7a1 1 0 0 1-1 1H12v-4.5H8V17H4.5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    inbox: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 11.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5M3 11.5 5 4.5h10l2 7M3 11.5h4l1 2h4l1-2h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    download: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 3v9m0 0L6.5 8.5M10 12l3.5-3.5M4 14v2h12v-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dashboard: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="3" width="6" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="11" y="3" width="6" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="11" y="10" width="6" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="13" width="6" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    chevron: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevL: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10 4L6 8l4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevR: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.3" r="1.1" fill="currentColor"/></svg>',
    search: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    restart: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10a6 6 0 1 0 1.8-4.3M4 3.5v3h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    panel: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="4" width="14" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 4v12M7 8l2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    send: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mail: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="5" width="14" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 6l6.5 5 6.5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    note: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M6 3h6l3 3v11H6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 10h5M8 13h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    copy: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.5 3.5v-.5A1 1 0 0 0 9.5 2h-6A1 1 0 0 0 2.5 3v6a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    calendar: '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="4.5" width="14" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 8.5h14M7 3v3M13 3v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  function badge(kind, text) { return '<span class="badge badge--' + kind + '">' + text + '</span>'; }
  /* List views show triage status as plain text; it is changed on the patient page */
  function statusText(r) { return '<td>' + e(r.status) + '</td>'; }
  function aiBadge(text) { return badge('ai', '✦ ' + e(text)); }
  /* List views show the AI decision as one of three outcomes; a pending eConsult order counts as pending */
  var AI_CAT = { f2f: ['success', 'Accept'], econ: ['warning', 'Pending'], md: ['warning', 'Pending'], delay: ['warning', 'Pending'], decline: ['danger', 'Decline'] };
  /* MRN as a click-to-copy button: copies only the number, shows a check briefly */
  function mrnCopy(mrn, prefix, cls) {
    return '<button type="button" class="mrn-copy' + (cls ? ' ' + cls : '') + '" ' + act('copyMrn', mrn) + ' aria-label="Copy MRN ' + e(mrn) + '" title="Copy MRN">' + e((prefix || '') + mrn) +
      (state.mrnCopied === mrn ? ICON.check : ICON.copy) + '</button>';
  }
  function aiCat(d) { return AI_CAT[d] || AI_CAT.md; }
  function aiDecision(r) { var c = aiCat(r.aiD); return badge(c[0], '✦ ' + c[1]); }

  function hlText(d) { return e(d.pre) + ' <mark class="hl">' + e(d.hl) + '</mark> ' + e(d.post); }
  function isDelay(act) { return /^(Delay|Defer)/.test(act); }

  /* ================= app shell ================= */
  function rail() {
    var onList = state.view === 'list', onLookup = state.view === 'lookup';
    return '<nav class="rail" aria-label="Main">' +
      '<button type="button" class="rail__item' + (onLookup ? '' : ' is-active') + '" ' + act('home') + (onList ? ' aria-current="page"' : '') + ' aria-label="Home: triage requests" data-tip="Home · Triage Requests">' + ICON.home + '</button>' +
      '<button type="button" class="rail__item rail__item--soon" ' + act('notInPoc', 'dashboard') + ' aria-disabled="true" aria-label="Dashboard, coming soon" data-tip="Dashboard · coming soon">' + ICON.dashboard + '<span class="rail__soon" aria-hidden="true"></span></button>' +
      '<button type="button" class="rail__item" ' + act('exportOpen') + ' aria-label="Export to CSV" data-tip="Export to CSV">' + ICON.download + '</button>' +
      '<button type="button" class="rail__item' + (onLookup ? ' is-active' : '') + '" ' + act('lookup') + (onLookup ? ' aria-current="page"' : '') + ' aria-label="Patient lookup" data-tip="Patient lookup">' + ICON.search + '</button></nav>';
  }
  function searchBox() {
    return '<label class="sr" for="q">Patient lookup</label>' +
      '<input id="q" class="input search" type="search" placeholder="Patient lookup: name or MRN" autocomplete="off" data-input="q" value="' + e(state.q) + '">';
  }

  /* ================= patient lookup ================= */
  function lookupView() {
    var q = state.lookupQ.trim().toLowerCase();
    var hits = q ? allRows().filter(function (r) { return (r.name + ' ' + r.first + ' ' + r.last + ' ' + r.mrn).toLowerCase().indexOf(q) >= 0; }) : [];
    var header = '<header class="ws-header"><div class="ws-header__title"><h1 class="t-title">Patient lookup</h1><span class="t-meta">Find a referral by patient name or MRN</span></div></header>';
    var search = '<div class="lookup-search"><label class="t-label" for="lookup-q">Patient name or MRN</label>' +
      '<input id="lookup-q" class="input lookup-search__input" type="search" placeholder="Search by name or MRN" autocomplete="off" data-input="lookupQ" value="' + e(state.lookupQ) + '"></div>';
    var results = !q
      ? '<p class="lookup-empty t-small muted">Search by patient name or MRN to see results.</p>'
      : !hits.length
        ? '<p class="lookup-empty t-small muted">No patients match “' + e(state.lookupQ.trim()) + '”.</p>'
        : '<div class="table-wrap"><table class="consults lookup-table" aria-label="Lookup results"><thead><tr><th>Triage status</th><th>Patient</th><th>MRN</th><th>Indication</th><th>Referring MD</th><th>Received</th><th>AI decision</th></tr></thead><tbody>' +
          each(hits, function (r) {
            return '<tr data-row="' + r.id + '">' + statusText(r) + '<td><button type="button" class="link name-btn" ' + act('open', r.id) + '>' + e(r.name) + '</button>' + when(r.est, '<div class="t-meta">Established patient</div>') + '</td>' +
              '<td class="nowrap">' + mrnCopy(r.mrn, '', 'mrn-copy--cell') + '</td><td class="strong">' + e(r.ind) + '</td><td>' + e(r.refMd) + '</td><td class="nowrap">' + recvShort(r.recv) + '</td>' +
              '<td>' + aiDecision(r) + '</td></tr>';
          }) + '</tbody></table></div>';
    return header + '<main class="page" id="main">' + search +
      '<section class="card" aria-labelledby="lookup-h"><div class="card__head"><h2 id="lookup-h" class="t-heading">Results</h2>' + when(q, '<span class="t-meta" role="status">' + hits.length + ' found</span>') + '</div>' + results + '</section></main>';
  }

  /* ================= consult list ================= */
  function listView() {
    var all = allRows(), base = filteredRows(false), rows = viewRows();
    var table = rows.filter(function (r) { return !r.est; }), est = rows.filter(function (r) { return r.est; });
    var selN = all.filter(function (r) { return state.sel[r.id]; }).length;
    var stages = [{ k: 'All', label: 'All stages', n: base.length }].concat(D.STAGES.map(function (k) { return { k: k, label: k, n: base.filter(function (r) { return r.stage === k; }).length }; }));

    var header = '<header class="ws-header"><div class="ws-header__title"><h1 class="t-display">Triage Requests</h1></div>' +
      '<div class="ws-header__actions">' + searchBox() + '</div></header>';

    var filters = '<div class="filters" role="group" aria-label="Filter consults"><span class="t-label">Filter by</span><div class="row g-3">' +
      datePicker(all) +
      filterSelect('pt', 'Patients', PT_TYPES.map(function (x) { return [x[0], x[1] + ' (' + (x[0] === 'all' ? rows.length : x[0] === 'new' ? table.length : est.length) + ')']; }), state.ptType, 'all') +
      filterSelect('stage', 'Stage', stages.map(function (g) { return [g.k, g.label + ' (' + g.n + ')']; }), state.stage, 'All') +
      colPicker() +
      '<label class="check"><input type="checkbox" id="urg-only" data-input="urgOnly"' + (state.urgOnly ? ' checked' : '') + '>Urgent only</label></div></div>';

    /* Bulk-selection toolbar: count + actions whose labels name the scope */
    var toolbar = when(selN, '<div class="toolbar" role="region" aria-label="Selected referrals">' +
      '<span class="t-sub">' + selN + ' selected</span><button type="button" class="btn btn--secondary btn--sm" ' + act('quickSel') + '>' + ICON.download + 'Export selected (' + selN + ')</button><button type="button" class="btn btn--secondary btn--sm" ' + act('exportOptions') + '>Export options…</button><button type="button" class="btn btn--tertiary btn--sm" ' + act('clearSel') + '>Clear selection</button></div>');

    /* New and established consults share one table layout: same columns, selection and status */
    var cols = TCOLS.filter(function (c) { return !state.hideCols[c.k]; });
    function consultTable(list, group, label, empty) {
      var checked = list.length > 0 && list.every(function (r) { return state.sel[r.id]; });
      /* fixed column widths keep the two tables' columns lined up */
      return '<div class="table-wrap"><table class="consults" aria-label="' + e(label) + '"><colgroup><col class="col-check">' + each(cols, function (c) { return '<col style="width:' + c.w + '%">'; }) + '</colgroup><thead><tr>' +
        '<th class="col-check"><label class="sr" for="sel-all-' + group + '">Select all ' + e(label.toLowerCase()) + '</label><input id="sel-all-' + group + '" type="checkbox" data-input="selAll" data-arg="' + group + '"' + (checked ? ' checked' : '') + '></th>' +
        each(cols, function (c) { return '<th' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + e(c.label) + '</th>'; }) +
        '</tr></thead><tbody>' +
        each(list, function (r) {
          return '<tr data-row="' + r.id + '"' + (state.sel[r.id] ? ' class="is-selected"' : '') + '>' +
            '<td class="cell-check"><input type="checkbox" id="sel-' + r.id + '" data-input="sel" data-arg="' + r.id + '"' + (state.sel[r.id] ? ' checked' : '') + ' aria-label="Select ' + e(r.name) + '"></td>' +
            each(cols, function (c) { return c.td(r); }) +
            '</tr>';
        }) +
        '</tbody></table></div>' + when(!list.length, '<p class="t-small muted p-4">' + e(empty) + '</p>');
    }
    var showNew = state.ptType !== 'est', showEst = state.ptType !== 'new';
    var newHtml = !showNew ? '' : '<section class="card" aria-labelledby="new-h"><div class="card__head"><div class="head-title"><h2 id="new-h" class="t-heading">New patients</h2>' + headTip('new', 'New patients', 'Not seen in Hematology within 3 years — needs triage.') + '</div></div>' +
      toolbar + consultTable(table, 'new', 'New patients', 'No new patients match these filters.') + '</section>';
    var estHtml = !showEst ? '' : '<section class="card" aria-labelledby="est-h"><div class="card__head"><div class="head-title"><h2 id="est-h" class="t-heading">Established patients</h2>' + headTip('est', 'Established patients', 'Seen in Hematology within 3 years — no triage needed, route straight to scheduling.') + '</div></div>' +
      (showNew ? '' : toolbar) + consultTable(est, 'est', 'Established patients', 'None in this view.') + '</section>';

    return header + '<main class="page" id="main">' + filters + newHtml + estHtml + '</main>';
  }

  var PT_TYPES = [['all', 'All patients'], ['new', 'New'], ['est', 'Established']];

  /* Filter dropdown styled like the other filter controls: a button that opens a listbox.
     opts: [[value, label]]; the arrow keys move between options, Enter or a click picks one. */
  var FSEL_KEYS = { pt: 'ptType', stage: 'stage' };
  function filterSelect(key, label, opts, value, def) {
    var open = state.fMenu === key, cur = opts.filter(function (o) { return o[0] === value; })[0] || opts[0];
    return '<span class="filter-f fsel"><span id="fsel-' + key + '-lab" class="t-label">' + e(label) + '</span>' +
      '<button type="button" id="fsel-' + key + '" class="select select--sm fsel__btn' + (value !== def ? ' is-set' : '') + '" ' + act('fMenu', key) +
      ' aria-haspopup="listbox" aria-expanded="' + open + '" aria-labelledby="fsel-' + key + '-lab fsel-' + key + '"' + (open ? ' aria-controls="fsel-' + key + '-menu"' : '') + '>' +
      '<span class="fsel__val">' + e(cur[1]) + '</span>' + ICON.chevron + '</button>' +
      when(open, '<div id="fsel-' + key + '-menu" class="fsel__menu" role="listbox" aria-labelledby="fsel-' + key + '-lab">' +
        each(opts, function (o, i) {
          var sel = o[0] === cur[0];
          return '<button type="button" id="fopt-' + key + '-' + i + '" class="fsel__opt' + (sel ? ' is-current' : '') + '" role="option" aria-selected="' + sel + '" tabindex="' + (sel ? '0' : '-1') + '" ' + act('fPick', key + '|' + o[0]) + '>' +
            '<span class="fsel__check" aria-hidden="true">' + (sel ? ICON.check : '') + '</span>' + e(o[1]) + '</button>';
        }) + '</div>') + '</span>';
  }
  function closeFMenu(key) { setState({ fMenu: '' }); var b = document.getElementById('fsel-' + key); if (b) b.focus(); }

  /* Info icon beside a table heading; the description shows on hover or keyboard focus */
  function headTip(id, title, text) {
    return '<span class="head-tip"><button type="button" class="head-tip__btn" aria-label="About ' + e(title.toLowerCase()) + '" aria-describedby="tip-' + id + '">' + ICON.info + '</button>' +
      '<span id="tip-' + id + '" role="tooltip" class="head-tip__pop">' + e(text) + '</span></span>';
  }

  /* ---------- Received date picker: quick ranges + month grid with referral dots ---------- */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var WEEKDAYS = [['Su', 'Sunday'], ['Mo', 'Monday'], ['Tu', 'Tuesday'], ['We', 'Wednesday'], ['Th', 'Thursday'], ['Fr', 'Friday'], ['Sa', 'Saturday']];
  function isoDate(dt) { return dt.toISOString().slice(0, 10); }
  function dayDate(iso) { return new Date(iso + 'T00:00:00Z'); }
  function addDays(iso, n) { var d = dayDate(iso); d.setUTCDate(d.getUTCDate() + n); return isoDate(d); }
  function addMonths(iso, n) {
    var d = dayDate(iso), day = d.getUTCDate(), t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
    var last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    t.setUTCDate(Math.min(day, last)); return isoDate(t);
  }
  var YESTERDAY_ISO = addDays(D.TODAY_ISO, -1), WEEK_ISO = addDays(D.TODAY_ISO, -6);
  /* Quick ranges: [key, label, from, to]. Custom range lets the user pick a start and an end day. */
  var QUICK = [
    ['all', 'All dates', '', ''],
    ['today', 'Today · ' + recvShort(D.TODAY_ISO), D.TODAY_ISO, D.TODAY_ISO],
    ['yest', 'Yesterday · ' + recvShort(YESTERDAY_ISO), YESTERDAY_ISO, YESTERDAY_ISO],
    ['week', 'Last 7 days', WEEK_ISO, D.TODAY_ISO]
  ];
  function quickKey() {
    for (var i = 0; i < QUICK.length; i++) if (QUICK[i][2] === state.recvFrom && QUICK[i][3] === state.recvTo) return QUICK[i][0];
    return 'custom';
  }
  function recvLabel() {
    var k = quickKey();
    if (k !== 'custom') return QUICK.filter(function (q) { return q[0] === k; })[0][1];
    return state.recvFrom === state.recvTo ? recvShort(state.recvFrom) : recvShort(state.recvFrom) + ' – ' + recvShort(state.recvTo);
  }
  function datePicker(rows) {
    var open = state.recvOpen, label = recvLabel(), from = state.recvFrom, to = state.recvTo, pick = state.calPick;
    var btn = '<span class="filter-f datepick"><span id="recv-lab" class="t-label">Received</span>' +
      '<button type="button" id="recv-btn" class="select select--sm datepick__btn' + (from ? ' is-set' : '') + '" ' + act('recvMenu') + ' aria-haspopup="dialog" aria-expanded="' + open + '" aria-labelledby="recv-lab recv-btn">' +
      ICON.calendar + '<span class="datepick__val">' + e(label) + '</span>' + ICON.chevron + '</button>';
    if (!open) return btn + '</span>';

    /* While picking an end day, only the chosen start is shown as selected */
    var selFrom = pick === 'end' ? state.calStart : pick === 'start' ? '' : from, selTo = pick ? selFrom : to;
    var byDay = {};
    rows.forEach(function (r) { var o = byDay[r.recv] || (byDay[r.recv] = { n: 0, u: 0 }); o.n++; if (r.urgent) o.u++; });
    var month = state.calMonth || (to || D.TODAY_ISO).slice(0, 7), first = month + '-01';
    var start = addDays(first, -dayDate(first).getUTCDay()), m = dayDate(first).getUTCMonth();
    var focus = state.calFocus && state.calFocus.slice(0, 7) === month ? state.calFocus : (D.TODAY_ISO.slice(0, 7) === month ? D.TODAY_ISO : first);
    var weeks = [], d = start;
    do { var wk = []; for (var i = 0; i < 7; i++) { wk.push(d); d = addDays(d, 1); } weeks.push(wk); } while (dayDate(d).getUTCMonth() === m);

    var grid = '<table class="datepick__grid' + (pick === 'end' ? ' is-picking' : '') + '" role="grid" aria-labelledby="cal-h"' + when(pick, ' aria-describedby="cal-hint"') + ' data-start="' + e(state.calStart || '') + '"><thead><tr>' +
      each(WEEKDAYS, function (w) { return '<th scope="col" abbr="' + w[1] + '">' + w[0] + '</th>'; }) + '</tr></thead><tbody>' +
      each(weeks, function (wk) {
        return '<tr>' + each(wk, function (iso) {
          var dt = dayDate(iso), c = byDay[iso], out = dt.getUTCMonth() !== m, today = iso === D.TODAY_ISO;
          var inRange = selFrom && iso >= selFrom && iso <= selTo, edge = inRange && (iso === selFrom || iso === selTo);
          var cls = 'cal-day' + (out ? ' is-out' : '') + (today ? ' is-today' : '') + (edge ? ' is-sel' : inRange ? ' is-range' : '') +
            (edge && selFrom !== selTo ? (iso === selFrom ? ' is-from' : ' is-to') : '');
          var name = WEEKDAYS[dt.getUTCDay()][1] + ', ' + MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + ', ' + dt.getUTCFullYear() +
            (today ? ', today' : '') + (c ? ', ' + c.n + ' new referral' + (c.n === 1 ? '' : 's') + (c.u ? ', ' + c.u + ' urgent' : '') : '');
          return '<td role="gridcell" aria-selected="' + !!inRange + '"><button type="button" id="cal-' + iso + '" class="' + cls + '" ' +
            act('calDay', iso) + ' tabindex="' + (iso === focus ? '0' : '-1') + '" aria-label="' + e(name) + '"' + (today ? ' aria-current="date"' : '') + '>' +
            '<span>' + dt.getUTCDate() + '</span><span class="cal-day__dots" aria-hidden="true">' + when(c, '<i class="dot dot--new"></i>') + when(c && c.u, '<i class="dot dot--urg"></i>') + '</span></button></td>';
        }) + '</tr>';
      }) + '</tbody></table>';

    var qk = pick ? 'custom' : quickKey();
    var hint = pick === 'start' ? 'Choose a start date' : pick === 'end' ? 'Choose an end date · starts ' + recvShort(state.calStart) : '';
    return btn + '<div class="datepick__pop" role="dialog" aria-label="Choose received date">' +
      '<div class="datepick__quick"><span class="t-label">Quick ranges</span>' +
      each(QUICK, function (q) { return '<button type="button" class="datepick__range" ' + act('recvQuick', q[0]) + ' aria-pressed="' + (qk === q[0]) + '">' + e(q[1]) + '</button>'; }) +
      '<button type="button" id="recv-custom" class="datepick__range" ' + act('recvQuick', 'custom') + ' aria-pressed="' + (qk === 'custom') + '">Custom range' +
      when(qk === 'custom' && !pick, '<span class="datepick__rangeval">' + e(label) + '</span>') + '</button></div>' +
      '<div class="datepick__cal"><div class="datepick__nav">' +
      '<button type="button" class="datepick__navbtn" ' + act('calNav', '-1') + ' aria-label="Previous month">' + ICON.chevL + '</button>' +
      '<h3 id="cal-h" class="datepick__month" aria-live="polite">' + MONTHS[m] + ' ' + first.slice(0, 4) + '</h3>' +
      '<button type="button" class="datepick__navbtn" ' + act('calNav', '1') + ' aria-label="Next month">' + ICON.chevR + '</button></div>' +
      '<p id="cal-hint" class="datepick__hint" aria-live="polite">' + e(hint) + '</p>' +
      grid +
      '<div class="datepick__legend"><span><i class="dot dot--new"></i>New referrals</span><span><i class="dot dot--urg"></i>Urgent</span><span><i class="datepick__todaykey"></i>Today</span></div>' +
      '</div></div></span>';
  }
  /* Range preview while choosing an end day (visual only, no re-render) */
  function previewRange(target) {
    var g = document.querySelector('.datepick__grid.is-picking');
    if (!g) return;
    var s = g.getAttribute('data-start'), b = target && target.closest && target.closest('.cal-day'), h = b ? b.id.slice(4) : s;
    var lo = s < h ? s : h, hi = s < h ? h : s;
    Array.prototype.forEach.call(g.querySelectorAll('.cal-day'), function (el) {
      var iso = el.id.slice(4);
      el.classList.toggle('is-preview', iso > lo && iso < hi);
      el.classList.toggle('is-preview-end', iso === h && h !== s);
    });
  }
  function closeRecv(patch) {
    patch.recvOpen = false; patch.calPick = ''; patch.calStart = '';
    setState(patch);
    var b = document.getElementById('recv-btn'); if (b) b.focus();
  }
  function focusDay(iso) { var b = document.getElementById('cal-' + iso); if (b) b.focus(); }
  function moveCalFocus(iso) { setState({ calFocus: iso, calMonth: iso.slice(0, 7) }); focusDay(iso); }

  /* Consults table columns; the patient column is always shown */
  var TCOLS = [
    /* Read-only here: status is changed on the patient page */
    { k: 'status', w: 11, label: 'Triage status', td: statusText },
    { k: 'pt', w: 12, label: 'Patient', fixed: true, td: function (r) { return '<td><button type="button" class="link name-btn" ' + act('open', r.id) + '>' + e(r.name) + '</button><div class="t-meta">Rec’d ' + recvShort(r.recv) + '</div></td>'; } },
    { k: 'mrn', w: 8, label: 'MRN', td: function (r) { return '<td class="nowrap">' + mrnCopy(r.mrn, '', 'mrn-copy--cell') + '</td>'; } },
    { k: 'md', w: 9, label: 'Referring MD', td: function (r) { return '<td>' + e(r.refMd) + '</td>'; } },
    { k: 'spec', w: 7.5, label: 'Specialty', td: function (r) { return '<td>' + e(r.spec) + '</td>'; } },
    { k: 'ind', w: 11, label: 'Indication', td: function (r) { return '<td class="strong">' + e(r.ind) + '</td>'; } },
    { k: 'q', w: 11.5, label: 'Clinical question', cls: 'col-q', td: function (r) { return '<td class="muted">' + e(r.q) + '</td>'; } },
    { k: 'type', w: 6.5, label: 'Consult', td: function (r) { return '<td>' + e(r.type) + '</td>'; } },
    { k: 'ai', w: 8.5, label: 'AI decision', td: function (r) { return '<td>' + aiDecision(r) + '</td>'; } },
    { k: 'urg', w: 9, label: 'Urgency', td: function (r) { return '<td>' + when(r.urgent, '<span class="urg-text">Needs review</span>') + '</td>'; } },
    { k: 'src', w: 6, label: 'Int / Ext', td: function (r) { return '<td>' + e(r.src) + '</td>'; } }
  ];
  function colPicker() {
    var shown = TCOLS.filter(function (c) { return !state.hideCols[c.k]; }).length;
    return '<span class="filter-f"><span class="t-label" id="colpick-lab">Columns</span><div class="colpick">' +
      '<button type="button" id="colpick-btn" class="select select--sm colpick__btn' + (shown < TCOLS.length ? ' is-set' : '') + '" ' + act('colMenu') + ' aria-labelledby="colpick-lab colpick-btn" aria-expanded="' + state.colMenu + '" aria-controls="colpick-menu">' + shown + ' of ' + TCOLS.length + ' shown</button>' +
      when(state.colMenu, '<div id="colpick-menu" class="colpick__menu" role="group" aria-label="Table columns">' +
        each(TCOLS, function (c) {
          return '<label class="check"><input type="checkbox" id="tcol-' + c.k + '" data-input="tcol" data-arg="' + c.k + '"' + (state.hideCols[c.k] ? '' : ' checked') + (c.fixed ? ' disabled' : '') + '>' + e(c.label) + (c.fixed ? ' <span class="t-meta">(always shown)</span>' : '') + '</label>';
        }) +
        '<button type="button" class="btn btn--tertiary btn--sm" ' + act('colReset') + '>Show all columns</button></div>') +
      '</div></span>';
  }

  /* ================= patient view ================= */
  /* Referral facts, shown in the header popover and in the tree's evidence for "Referral received" */
  function refTable(p, cls) {
    var rows = [['Referring', p.refMd, true], ['Specialty', p.spec], ['Source', p.src], ['Requested', p.type], ['Received', X.recvLong(p.recv)], ['Indication', p.ind, true]];
    return '<dl class="ref-table ' + cls + '">' + each(rows, function (f) {
      return '<div class="ref-table__row"><dt>' + e(f[0]) + '</dt><dd' + (f[2] ? ' class="strong"' : '') + '>' + e(f[1]) + '</dd></div>';
    }) + '</dl>';
  }

  /* ⓘ next to the name: opens on hover or keyboard focus (CSS) */
  function refInfo(p, refDoc) {
    return '<span class="ref-info"><button type="button" id="ref-info-btn" class="ref-info__btn" aria-label="Referral details" aria-describedby="ref-pop">' + ICON.info + '</button>' +
      '<div id="ref-pop" role="tooltip" class="ref-pop"><div class="ref-pop__head"><span class="t-sub">Referral details</span><span class="t-meta">Received ' + e(X.recvLong(p.recv)) + '</span></div>' +
      refTable(p, 'ref-table--pop') +
      '<div class="ref-pop__q"><span class="t-label">Clinical question · from the referral</span><div class="doc-text doc-text--sm">' + hlText(refDoc) + '</div>' +
      '<span class="t-meta">' + e(refDoc.title + ' · ' + refDoc.date + ' · ' + refDoc.author) + '</span></div></div></span>';
  }

  /* Triage status: current value + "Change" menu, the AI's pick marked */
  function statusMenu(p, r) {
    var open = state.statusOpen;
    return '<div class="status"><span id="status-lbl" class="t-label status__label">Triage status</span>' +
      '<button type="button" id="status-btn" class="status__btn" ' + act('statusMenu') + ' aria-haspopup="listbox" aria-expanded="' + open + '" aria-labelledby="status-lbl status-val"' + (open ? ' aria-controls="status-menu"' : '') + '>' +
      '<span id="status-val" class="status__value">' + e(r.status) + '</span>' + ICON.chevron + '</button>' +
      when(open, '<div id="status-menu" class="status__menu" role="listbox" aria-label="Set triage status">' +
        each(D.STAGES, function (g) {
          return '<div role="group" aria-label="' + e(g) + '"><span class="t-label status__glabel" aria-hidden="true">' + e(g) + '</span>' +
            each(D.STATUSES.filter(function (s) { return s[1] === g; }), function (s) {
              var cur = s[0] === r.status;
              return '<button type="button" class="status__opt' + (cur ? ' is-current' : '') + '" role="option" aria-selected="' + cur + '" ' + act('setStatus', s[0]) + '>' +
                '<span class="status__check" aria-hidden="true">' + (cur ? ICON.check : '') + '</span><span class="grow">' + e(s[0]) + '</span></button>';
            }) + '</div>';
        }) + '</div>') + '</div>';
  }

  function patientHeader(p, r, tl, oc) {
    var rows = viewRows(), idx = rows.map(function (x) { return x.id; }).indexOf(p.id);
    var hasNext = idx >= 0 && idx < rows.length - 1, hasPrev = idx > 0;
    var refDoc = docsById(p)[tl.refDocId] || p.docs[0];
    var tabs = '<nav class="pt-tabs" aria-label="Referral sections">' + each(TABS, function (t) {
      var n = t[0] === 'docs' ? p.docs.length : t[0] === 'outputs' ? oc.outs.length : 0;
      return '<button type="button" class="tab" ' + act('tab', t[0]) + ' aria-current="' + (state.tab === t[0] ? 'page' : 'false') + '">' + e(t[1]) + when(n, '<span class="tab__count">' + n + '</span>') + '</button>';
    }) + '</nav>';
    /* Referral pagination sits above the patient it pages through */
    return '<header class="pt-header"><div class="pt-header__top">' +
      '<nav class="pager" aria-label="Referral pages">' +
      '<button type="button" class="pager__btn" ' + act('prev') + ' aria-label="Previous referral"' + (hasPrev ? '' : ' disabled') + '>' + ICON.chevL + '<span>Previous</span></button>' +
      '<span class="t-small muted" aria-live="polite">Referral ' + (idx >= 0 ? idx + 1 + ' of ' + rows.length : 'not in current view') + '</span>' +
      '<button type="button" class="pager__btn" ' + act('next') + ' aria-label="Next referral"' + (hasNext ? '' : ' disabled') + '><span>Next</span>' + ICON.chevR + '</button></nav>' +
      '<div class="pt-header__title"><h1 class="pt-name">' + e(r.name) + '</h1>' + refInfo(p, refDoc) +
      '<span class="pt-meta"><span class="t-small muted">' + p.age + ' ' + p.sex + ' ·</span>' +
      mrnCopy(p.mrn, 'MRN ') + '</span>' + when(r.urgent, badge('error', 'Urgent · ' + e(p.urg))) + '</div></div>' +
      '<div class="pt-header__status">' + statusMenu(p, r) + when(r.status === p.ai.rec, badge('success', ICON.check + 'Matches the AI suggestion')) + '</div>' +
      tabs + '</header>';
  }

  function patientView() {
    var p = patient(state.pid), r = rowOf(p), tl = treeModel(p), oc = commsModel(p, tl);
    var body = state.tab === 'docs' ? docsTab(p, tl) : state.tab === 'outputs' ? commsTab(p, tl, oc) : aiTab(p, tl, r);
    return '<div class="pv"><div class="pv__main" data-scroll="main">' + patientHeader(p, r, tl, oc) +
      '<main class="pv__body" id="main">' + body + '</main></div>' + chatPanel(p, tl, oc) + '</div>';
  }

  /* Disclosure button: round chevron + underlined label */
  function disc(name, open, controls, label, cls) {
    return '<button type="button" class="disc' + (cls ? ' ' + cls : '') + '" ' + act(name) + ' aria-expanded="' + open + '" aria-controls="' + controls + '">' +
      '<span class="disc__chev" aria-hidden="true">' + ICON.chevron + '</span><span class="disc__t">' + e(label) + '</span></button>';
  }

  /* ---------- AI decision tab ---------- */
  /* "Why this decision": each reason points at the step of the tree it comes from */
  function whyItems(p, tl) {
    var t = tl.taken, items = [{ node: 'ref', text: tl.f.src + ' referral from ' + p.refMd + ', ' + p.spec + ': “' + p.q + '”' }];
    if (tl.est) return items.concat([{ node: 'decision', text: tl.estText + ', so triage is skipped and the referral goes to scheduling.' }]);
    items.push({ node: 'path', text: 'The indication, ' + p.ind.toLowerCase() + ', matched the ' + tl.pathName + ' algorithm. ' + tl.f.src + ' referral rules apply.' });
    if (t) {
      items.push({ node: t.id, text: t.v + ' meets “' + t.cond + '”, the first branch whose criteria are met.' });
      if (t.evd[0]) items.push({ node: t.id, text: t.evd[0].title + ', ' + t.evd[0].date + ': ' + t.evd[0].hl });
      items.push({ node: 'decision', text: t.act + (t.det.length ? ' · ' + t.det.join(' · ') : '') + '.' });
    } else items.push({ node: 'decision', text: tl.headline + '.' });
    return items;
  }

  function branchRow(b) {
    return '<div class="branch" id="tree-b-' + e(b.id) + '"><span class="branch__conn' + (b.taken ? '' : ' branch__conn--dash') + '" aria-hidden="true"></span>' +
      '<button type="button" class="branch-btn' + (b.on ? ' is-selected' : '') + '" ' + act('node', b.id) + ' aria-pressed="' + b.on + '">' +
      badge(b.met ? 'success' : 'neutral', (b.met ? ICON.check : '') + e(b.metTag)) + '<span class="branch__cond">' + e(b.cond) + '</span>' +
      '<span class="t-small muted">' + e(b.taken ? b.v : '→ ' + b.act) + '</span></button></div>';
  }
  function naRow(b) {
    return '<div class="branch" id="tree-b-' + e(b.id) + '"><span class="branch__conn branch__conn--dash" aria-hidden="true"></span>' +
      '<button type="button" class="branch-btn branch-btn--na' + (b.on ? ' is-selected' : '') + '" ' + act('node', b.id) + ' aria-pressed="' + b.on + '">' +
      '<span class="na-pill">' + e(b.cond) + '</span><span class="t-small muted">→ ' + e(b.act) + '</span><span class="t-meta">Not met · ' + e(b.v) + '</span></button></div>';
  }
  function decisionBox(tl) {
    var t = tl.taken;
    var title = tl.est ? 'Established patient — skip triage, send to scheduling' : t ? t.act : tl.headline;
    var det = tl.est ? [tl.estText + '. The pathway above is shown for reference only.'] : t ? t.det : [];
    function li(x) { return '<li>' + e(x) + '</li>'; }
    return '<section id="tree-decision" class="decision" tabindex="-1" aria-label="Decision and action">' +
      '<div class="node__head"><span class="t-small muted">Decision + action</span>' + aiBadge('AI suggestion') + '</div>' +
      '<span class="decision__title">' + e(title) + '</span>' + when(det.length, '<ul class="decision__list">' + each(det, li) + '</ul>') +
      when(t && t.next.length, '<span class="t-small strong">When results return</span><ul class="decision__list">' + each(t ? t.next : [], function (n) { return li(n[0] + ' → ' + n[1]); }) + '</ul>') +
      '</section>';
  }

  function aiTab(p, tl, r) {
    var fo = tl.focus, hidN = tl.hidden.length, applied = r.status === p.ai.rec, changed = !!state.status[p.id] && !applied;
    var card = '<section class="card sugg" aria-labelledby="rec-h">' +
      '<div class="sugg__head"><h2 id="rec-h" class="sugg__title">' + e(tl.headline) + '</h2>' +
      '<span class="sugg__algo">Algorithm: <strong class="strong">' + e(tl.pathName) + '</strong></span></div>' +
      '<p class="sugg__summary">' + e(p.ai.summary) + '</p>' +
      '<div class="sugg__top"><div class="sugg__pill' + (applied ? ' is-applied' : '') + '"><span>✦ AI suggestion: <strong>' + e(aiCat(p.ai.d)[1] + ' / ' + p.ai.rec) + '</strong></span>' +
        when(!applied, '<button type="button" class="btn btn--sm sugg__apply" ' + act('applyAI') + '>Apply</button>') + '</div>' +
        when(applied, '<span id="sugg-match" class="sugg__match" tabindex="-1">' + ICON.check + 'Applied · matches triage status</span>') +
        when(changed, badge('neutral', 'Changed by RN')) + '</div>' +
      '<div class="stack g-2">' + disc('whyToggle', state.whyOpen, 'why-list', 'Why this decision', 'disc--plain') +
      when(state.whyOpen, '<ul id="why-list" class="why-list">' + each(whyItems(p, tl), function (w) {
        return '<li><button type="button" class="why-link" ' + act('why', w.node) + '>' + e(w.text) + '</button></li>';
      }) + '</ul>') + '</div></section>';

    var tree = '<section class="card cols__main" aria-labelledby="tree-h"><div class="card__head card__head--lg"><h2 id="tree-h" class="t-heading">Decision tree</h2>' +
      '<div class="legend" role="note" aria-label="Legend"><span class="legend__item"><span class="legend__swatch" aria-hidden="true"></span>Referral (trigger)</span><span class="legend__item"><span class="legend__swatch legend__swatch--flow" aria-hidden="true"></span>Pathway</span><span class="legend__item"><span class="legend__swatch legend__swatch--action" aria-hidden="true"></span>Decision + action</span><span class="legend__item"><span class="legend__dash" aria-hidden="true"></span>Not met</span><span>Select a step to see its evidence</span></div></div>' +
      '<div class="canvas"><div class="tree' + (tl.est ? ' tree--faded' : '') + '">' +
      '<button type="button" id="tree-ref" class="node' + (tl.sel === 'ref' ? ' is-selected' : '') + '" ' + act('node', 'ref') + ' aria-pressed="' + (tl.sel === 'ref') + '"><span class="t-small muted">Referral received · ' + e(X.recvLong(p.recv)) + '</span><span class="node__title">' + e(p.refMd + ' · ' + p.spec) + '</span></button>' +
      '<span class="stem" aria-hidden="true"></span>' +
      '<button type="button" id="tree-path" class="node node--path' + (tl.sel === 'path' ? ' is-selected' : '') + '" ' + act('node', 'path') + ' aria-pressed="' + (tl.sel === 'path') + '"><span class="t-small muted">Pathway · ' + e(tl.srcLabel) + '</span><span class="node__title node__title--lg">' + e(tl.pathName) + '</span></button>' +
      '<div class="branches">' + each(tl.shown, branchRow) +
      when(hidN, disc('toggleNA', state.showNA, 'na-list', (state.showNA ? 'Hide ' : 'Show ') + hidN + ' branch' + (hidN === 1 ? '' : 'es') + ' with criteria not met', 'disc--na') +
        when(state.showNA, '<div id="na-list" class="stack g-2">' + each(tl.hidden, naRow) + '</div>')) +
      '</div></div>' + decisionBox(tl) + '</div></section>';

    /* Evidence for the selected step stays next to the tree */
    var aside = '<aside class="inspector cols__side" id="tree-evidence" aria-labelledby="ev-h">' +
      '<div class="stack g-1"><span class="ev-kicker">Supporting evidence</span>' +
      '<div class="row g-2 between"><h3 id="ev-h" class="ev-title">' + e(fo.title) + '</h3>' + badge(fo.badge === 'Met' ? 'success' : 'neutral', e(fo.badge)) + '</div></div>' +
      '<p class="ev-why divider"><strong>Why:</strong> ' + e(fo.why) + '</p>' +
      when(fo.ref, '<div class="stack g-2"><h4 class="ev-section">Referral details</h4>' + refTable(p, 'ref-table--box') + '</div>') +
      when(fo.crit.length, '<div class="stack g-2"><h4 class="ev-section">Criteria from the tree</h4><ul class="ev-crit">' + each(fo.crit, function (k) { return '<li><span class="ev-crit__mark">' + k.mark + '</span> ' + e(k.t) + '</li>'; }) + '</ul></div>') +
      evidenceTrend(p, fo.trend) +
      when(fo.evd.length, '<div class="stack g-2"><h4 class="ev-section">' + (fo.ref ? 'Clinical question · ' : '') + 'Supporting documents · ' + fo.evd.length + '</h4>' + each(fo.evd, function (d) {
        return '<button type="button" class="ev-doc" ' + act('openDoc', d.id) + '><span class="ev-doc__meta">' + e(d.type + ' · ' + d.title + ' · ' + d.date) + '</span><span class="ev-doc__text">' + hlText(d) + '</span></button>';
      }) + '</div><button type="button" class="link self-start ev-link" ' + act('tab', 'docs') + '>Open all in Supporting documents</button>') +
      when(fo.noEvd, '<span class="ev-note">Taken from structured chart data — no note passage.</span>') +
      '</aside>';

    return card + '<div class="cols">' + tree + aside + '</div>';
  }

  /* Document filter groups: referral orders, labs and other results, everything else is a provider note */
  var DOC_FILTERS = [['all', 'All'], ['labs', 'Labs'], ['referral', 'Referral notes'], ['provider', 'Provider notes']];
  function docGroup(d) { return /referral/i.test(d.type) ? 'referral' : /lab|pathology|imaging/i.test(d.type) ? 'labs' : 'provider'; }

  /* ---------- Supporting documents tab ---------- */
  /* Lab dates are MM/DD in the referral year */
  var LAB_YEAR = 2026;
  function dayOf(d) { var a = d.split('/'); return Math.round(new Date(LAB_YEAR, +a[0] - 1, +a[1]).getTime() / 864e5); }
  function labSeries(l) { return Object.keys(l.vals).sort(function (a, b) { return dayOf(a) - dayOf(b); }).map(function (d) { return { d: d, v: l.vals[d] }; }); }
  function labFlag(l, v) { return v < l.lo ? 'L' : v > l.hi ? 'H' : ''; }
  /* Red is kept for important values: ones that meet the lab's decision rule */
  function labCrit(l, v) { return !!(l.rule && v < l.rule.v); }
  function labDates(rows) {
    var seen = {};
    rows.forEach(function (l) { if (l.vals) Object.keys(l.vals).forEach(function (d) { seen[d] = 1; }); else if (l.date) seen[l.date] = 1; });
    return Object.keys(seen).sort(function (a, b) { return dayOf(b) - dayOf(a); });
  }
  function num(v) { return Math.round(v * 10) / 10; }

  /* y scale shared by the sparkline and the full chart: covers the values, the ref range and the rule */
  function labScale(l, s, top, bottom) {
    var vs = s.map(function (x) { return x.v; }).concat([l.lo, l.hi], l.rule ? [l.rule.v] : []);
    var min = Math.min.apply(null, vs), max = Math.max.apply(null, vs), pad = (max - min) * 0.1 || 1;
    min = Math.max(0, min - pad); max = max + pad;
    return function (v) { return bottom - (v - min) / (max - min) * (bottom - top); };
  }
  function xScale(s, left, right) {
    var d0 = dayOf(s[0].d), d1 = dayOf(s[s.length - 1].d);
    return function (d) { return d1 === d0 ? (left + right) / 2 : left + (dayOf(d) - d0) / (d1 - d0) * (right - left); };
  }

  /* Smooth monotone curve through the points (no overshoot past real values) */
  function smoothPath(pts) {
    var n = pts.length, d = [], m = [], i;
    if (n < 2) return '';
    for (i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      var a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { var t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    var p = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (i = 0; i < n - 1; i++) {
      var dx = (pts[i + 1][0] - pts[i][0]) / 3;
      p += ' C' + (pts[i][0] + dx) + ' ' + (pts[i][1] + m[i] * dx) + ' ' + (pts[i + 1][0] - dx) + ' ' + (pts[i + 1][1] - m[i + 1] * dx) + ' ' + pts[i + 1][0] + ' ' + pts[i + 1][1];
    }
    return p;
  }
  function areaPath(pts, base) { return smoothPath(pts) + ' L' + pts[pts.length - 1][0] + ' ' + base + ' L' + pts[0][0] + ' ' + base + ' Z'; }
  function gradDef(id) {
    return '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="trend-grad__top"/><stop offset="1" class="trend-grad__bottom"/></linearGradient></defs>';
  }
  function slug(t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-'); }

  function sparkline(l) {
    var s = labSeries(l), W = 88, H = 24, y = labScale(l, s, 3, H - 3), x = xScale(s, 4, W - 4), last = s[s.length - 1];
    var pts = s.map(function (p) { return [x(p.d), y(p.v)]; }), id = 'sg-' + slug(l.name);
    return '<svg class="spark" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true" focusable="false">' +
      (s.length > 1 ? gradDef(id) + '<path class="spark__area" fill="url(#' + id + ')" d="' + areaPath(pts, H) + '"/><path class="spark__line" d="' + smoothPath(pts) + '"/>'
        : '<line class="spark__base" x1="0" x2="' + W + '" y1="' + (H - 1) + '" y2="' + (H - 1) + '"/>') +
      '<circle class="spark__dot' + (labCrit(l, last.v) ? ' is-crit' : '') + '" r="2.5" cx="' + x(last.d) + '" cy="' + y(last.v) + '"/></svg>';
  }

  /* Trend chart, styled like a light analytics chart: smooth line with a soft fill, dashed grid,
     the reference range as two labelled grid lines. Points keep at least GAP units apart so value
     and date labels never collide; a value label sits below its point only where the point dips
     below its neighbours; the decision rule is explained in the key, not on the plot. */
  function labChart(l, width) {
    var s = labSeries(l), n = s.length, W = width || 480, H = 200, L = 48, R = W - 12, T = 12, B = H - 30;
    var GAP = n > 1 ? Math.min(56, (R - L - 56) / (n - 1)) : 56;
    var y = labScale(l, s, T + 22, B - 22), tx = xScale(s, L + 28, R - 28);
    var xs = s.map(function (p) { return tx(p.d); });
    for (var i = 1; i < n; i++) xs[i] = Math.max(xs[i], xs[i - 1] + GAP);
    for (var j = n - 1; j >= 0; j--) xs[j] = Math.min(xs[j], R - 28 - (n - 1 - j) * GAP);
    var pts = s.map(function (p, k) { return [xs[k], y(p.v)]; }), id = 'lg-' + slug(l.name);
    function below(k) {
      var v = s[k].v, prev = k > 0 ? s[k - 1].v : null, next = k < n - 1 ? s[k + 1].v : null;
      return n > 1 && (prev == null || v < prev) && (next == null || v < next);
    }
    function hline(yy, cls) { return '<line class="' + cls + '" x1="' + L + '" x2="' + R + '" y1="' + yy + '" y2="' + yy + '"/>'; }
    var yLabels = [l.hi, l.lo].filter(function (v, k, a) { return k === 0 || Math.abs(y(v) - y(a[0])) >= 14; });
    return '<svg class="lab-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + e(l.name + ' results over time, reference range ' + l.lo + ' to ' + l.hi + ' ' + l.unit) + '">' + gradDef(id) +
      hline(T, 'lab-chart__grid') +
      each(xs, function (xx) { return '<line class="lab-chart__grid" x1="' + xx + '" x2="' + xx + '" y1="' + T + '" y2="' + B + '"/>'; }) +
      hline(y(l.hi), 'lab-chart__grid lab-chart__grid--range') + hline(y(l.lo), 'lab-chart__grid lab-chart__grid--range') +
      each(yLabels, function (v) { return '<text class="lab-chart__y" x="' + (L - 8) + '" y="' + (y(v) + 4) + '">' + v + '</text>'; }) +
      when(l.rule, l.rule && hline(y(l.rule.v), 'lab-chart__rule')) +
      when(n > 1, '<path class="lab-chart__area" fill="url(#' + id + ')" d="' + areaPath(pts, B) + '"/><path class="lab-chart__line" d="' + smoothPath(pts) + '"/>') +
      hline(B, 'lab-chart__axis') +
      each(s, function (p, k) {
        var crit = labCrit(l, p.v) ? ' is-crit' : '';
        return '<circle class="lab-chart__dot' + crit + '" r="3.5" cx="' + xs[k] + '" cy="' + y(p.v) + '"/>' +
          '<text class="lab-chart__val' + crit + '" x="' + xs[k] + '" y="' + (below(k) ? y(p.v) + 18 : y(p.v) - 10) + '">' + p.v + '</text>' +
          '<text class="lab-chart__x" x="' + xs[k] + '" y="' + (B + 18) + '">' + p.d + '</text>';
      }) + '</svg>';
  }
  function labLegend(l) {
    return l.rule ? '<div class="lab-legend t-meta"><span><i class="lab-legend__rule" aria-hidden="true"></i>Decision rule: ' + e(l.rule.label) + '</span></div>' : '';
  }


  /* Lab trend in the AI decision evidence panel: the same chart as Supporting documents,
     sized for the narrow panel. Falls back to nothing if the lab isn't in the structured labs. */
  function evidenceTrend(p, t) {
    if (!t) return '';
    var key = t.label.split(/[ ,]/)[0].toLowerCase();
    var lab = ((D.LABS && D.LABS[p.id]) || []).filter(function (l) { return l.vals && l.name.toLowerCase().indexOf(key) === 0; })[0];
    if (!lab) return '';
    return '<figure class="ev-trend" aria-label="' + e(lab.name + ' trend') + '"><figcaption class="ev-trend__cap">' + e(lab.name) + ' <span class="muted">' + e(lab.unit) + '</span></figcaption>' +
      labLegend(lab) + labChart(lab, 340) + '</figure>';
  }

  function labSummary(l) {
    var s = labSeries(l), rng = l.lo + '–' + l.hi, last = s[s.length - 1], txt;
    if (s.length > 1) {
      var first = s[0], diff = num(last.v - first.v), mo = Math.max(1, Math.round((dayOf(last.d) - dayOf(first.d)) / 30));
      var out = s.filter(function (p) { return labFlag(l, p.v); }).length;
      txt = l.name + ' ' + (diff < 0 ? 'falling' : diff > 0 ? 'rising' : 'steady') + ': ' + first.v + ' → ' + last.v + ' ' + l.unit +
        ' over about ' + mo + ' mo (' + (diff > 0 ? '+' : diff < 0 ? '−' : '') + Math.abs(diff) + '). ' + out + ' of ' + s.length + ' results outside ' + rng + '.';
    } else {
      txt = l.name + ' ' + last.v + ' ' + l.unit + ' on ' + last.d + ', ' + (last.v < l.lo ? 'below' : last.v > l.hi ? 'above' : 'within') + ' the reference range (' + rng + '). One result, so no trend yet.';
    }
    return '<p class="t-small">' + e(txt) + '</p>' +
      when(l.rule, l.rule && ('<p class="t-small muted">Latest result ' + (last.v < l.rule.v ? 'meets' : 'does not meet') + ' the decision rule: ' + e(l.rule.label) + '.</p>'));
  }

  /* Labs table: select a row to see its trend in the panel below the table */
  function labsBlock(rows) {
    var dates = labDates(rows);
    var trendRows = rows.map(function (l, i) { return l.vals ? String(i) : null; }).filter(function (k) { return k != null; });
    var selKey = trendRows.indexOf(state.labSel) >= 0 ? state.labSel : trendRows[0];
    var sel = selKey != null ? rows[+selKey] : null;
    return '<div class="stack g-3"><div class="row g-3 between baseline"><h3 id="dc-labs" class="t-heading">Labs</h3><span class="t-meta">L / H = outside the reference range · <span class="lab-crit">Red</span> = meets a decision rule · Select a row to see its trend</span></div>' +
      '<div class="table-wrap labs-wrap"><table class="labs" aria-labelledby="dc-labs"><thead><tr><th scope="col">Component</th><th scope="col">Ref range</th><th scope="col">Trend</th>' +
      each(dates, function (d) { return '<th scope="col" class="labs__date">' + e(d) + '<span>' + LAB_YEAR + '</span></th>'; }) + '</tr></thead><tbody>' +
      each(rows, function (l, i) {
        var key = String(i);
        if (!l.vals) {
          return '<tr><th scope="row"><span class="strong">' + e(l.name) + '</span></th><td class="muted">—</td><td></td>' +
            each(dates, function (d) { return '<td' + (d === l.date && l.flag ? ' class="lab-crit"' : '') + '>' + (d === l.date ? e(l.text) : '') + '</td>'; }) + '</tr>';
        }
        var on = key === selKey;
        return '<tr class="labs__row' + (on ? ' is-selected' : '') + '" ' + act('labRow', key) + '><th scope="row">' +
          '<button type="button" id="lab-btn-' + i + '" class="labs__name" aria-pressed="' + on + '" aria-controls="lab-panel">' +
          '<span class="strong">' + e(l.name) + '</span> <span class="t-meta">' + e(l.unit) + '</span></button></th>' +
          '<td>' + l.lo + '–' + l.hi + '</td><td>' + sparkline(l) + '</td>' +
          each(dates, function (d) {
            var v = l.vals[d]; if (v == null) return '<td></td>';
            var fl = labFlag(l, v);
            return '<td' + (labCrit(l, v) ? ' class="lab-crit"' : fl ? ' class="lab-flag"' : '') + '>' + v + (fl ? '<sup aria-label="' + (fl === 'L' ? 'low' : 'high') + '">' + fl + '</sup>' : '') + '</td>';
          }) + '</tr>';
      }) + '</tbody></table></div>' +
      when(sel, sel && ('<div id="lab-panel" class="lab-panel" aria-live="polite"><div class="labs__plot"><span class="t-sub">' + e(sel.name) + ' <span class="t-meta">' + e(sel.unit) + ' · selected row</span></span>' +
        labLegend(sel) + labChart(sel) + '</div><div class="stack g-2 labs__summary">' + labSummary(sel) + '</div></div>')) + '</div>';
  }

  function docRows(list, uses) {
    return '<div class="stack g-3"><div class="row g-3 between baseline"><h3 id="dc-docs" class="t-heading">Documents (' + list.length + ')</h3><span class="t-meta">Expand a row to read it</span></div>' +
      '<ul class="doc-rows" aria-labelledby="dc-docs">' + each(list, function (d) {
        var open = state.doc === d.id;
        return '<li class="doc-row' + (open ? ' is-open' : '') + '" id="doc-' + e(d.id) + '"><button type="button" id="doc-btn-' + e(d.id) + '" class="doc-row__head" ' + act('docToggle', d.id) + ' aria-expanded="' + open + '" aria-controls="doc-body-' + e(d.id) + '">' + ICON.chevron +
          '<span class="doc-row__title"><strong>' + e(d.type) + '</strong> <span class="muted">' + e(d.title) + '</span></span>' +
          when(uses[d.id], '<span class="badge badge--ai">Used by AI</span>') +
          '<span class="t-meta doc-row__meta">' + e(d.date + ' · ' + d.author) + '</span></button>' +
          when(open, '<div id="doc-body-' + e(d.id) + '" class="doc-row__body"><article class="doc-text">' + hlText(d) + '</article></div>') + '</li>';
      }) + '</ul></div>';
  }

  function docsTab(p, tl) {
    var all = p.docs, f = state.docFilter, labs = (D.LABS && D.LABS[p.id]) || [];
    var list = f === 'all' ? all : all.filter(function (d) { return docGroup(d) === f; });
    var showLabs = (f === 'all' || f === 'labs') && labs.length;
    function count(k) { return k === 'all' ? all.length : all.filter(function (d) { return docGroup(d) === k; }).length; }

    return '<section class="card" aria-labelledby="dc-h">' +
      '<div class="card__head card__head--lg"><h2 id="dc-h" class="t-heading">Supporting documents</h2><span class="t-small muted"><mark class="hl">Highlighted</mark> = used by the AI</span></div>' +
      '<div class="card__body stack g-5"><div class="row g-2" role="group" aria-label="Filter documents">' + each(DOC_FILTERS, function (x) { return '<button type="button" class="filter" aria-pressed="' + (f === x[0]) + '" ' + act('docFilter', x[0]) + '>' + e(x[1]) + ' <span class="count">' + count(x[0]) + '</span></button>'; }) + '</div>' +
      when(showLabs, labsBlock(labs)) +
      (list.length ? docRows(list, tl.uses) : when(!showLabs, '<p class="t-small muted">No documents in this filter.</p>')) +
      '</div></section>';
  }

  /* ---------- Communications tab: review, edit and copy what was drafted in Copilot ---------- */
  function draftState(o) { return state.copied[o.key] ? 'Copied' : o.edited ? 'Edited' : 'Unedited'; }
  function commsTab(p, tl, oc) {
    var o = oc.out, st = draftState(o);
    var segs = '<div class="row g-2" role="group" aria-label="Drafts">' + each(oc.outs, function (x) {
      var s = draftState(x);
      return '<button type="button" class="filter" aria-pressed="' + (o.id === x.id) + '" ' + act('pick', x.id) + '>' + e(x.label) + badge(s === 'Copied' ? 'success' : 'neutral', s) + '</button>';
    }) + '</div>';

    var draft = '<article class="editor" aria-label="Draft: ' + e(o.label) + '">' +
      '<div class="editor__meta"><span class="editor__label">' + e(o.label) + '</span><span class="t-small muted">' + e(o.meta) + '</span><span class="t-small muted">→ ' + e(o.dest) + '</span></div>' +
      '<div class="editor__bar">' + aiBadge('AI draft — review before charting') + '<span class="t-small muted" role="status">' +
      (st === 'Copied' ? 'Copied for Epic · paste into the chart' : st === 'Edited' ? 'Edited · kept for this session' : 'Unedited AI draft') + '</span><span class="grow"></span>' +
      when(o.edited, '<button type="button" class="btn btn--danger btn--sm" ' + act('resetDraft', o.key) + '>Discard edits</button>') +
      '<button type="button" class="btn btn--secondary btn--sm" ' + act('toggleEdit') + '>' + (state.editing ? 'Done editing' : 'Edit') + '</button>' +
      '<button type="button" class="btn btn--primary btn--sm" ' + act('copyDraft', o.id) + '>' + (st === 'Copied' ? 'Copied' : 'Copy for Epic') + '</button></div>' +
      '<div class="editor__body">' +
      (state.editing
        ? '<label class="sr" for="draft-edit">Edit draft</label><textarea id="draft-edit" class="editor__edit" data-input="edit" data-arg="' + e(o.key) + '">' + e(o.text) + '</textarea>'
        : o.edited
          ? '<pre class="editor__plain">' + e(o.text) + '</pre>'
          : '<div class="editor__title"><h3 class="t-title">' + e(o.title) + '</h3></div>' +
            each(o.sections, function (x) { return '<section class="editor__section stack g-1"><h4>' + e(x.h) + '</h4><p>' + e(x.p) + '</p></section>'; })) +
      '</div></article>';

    return '<section class="card" aria-labelledby="ot-h">' +
      '<div class="card__head card__head--lg"><div class="row g-3"><h2 id="ot-h" class="t-heading">Communications</h2>' + aiBadge('Drafted in Copilot') + '</div><span class="t-small muted">Review, edit and copy into Epic</span></div>' +
      '<div class="card__body stack g-4">' + segs + draft + '</div></section>';
  }

  /* ================= Copilot chat panel (docked right on the patient page) ================= */
  var CHAT_W = { min: 320, max: 560, def: 400 };
  var CHAT_TYPES = [
    ['Info request', 'Ask a hematologist to triage or advise', 'mail'],
    ['Triage note', 'Document the decision in the chart', 'note'],
    ['Message to referring office', 'Update ' + '{refMd}' + ' or request labs', 'mail'],
    ['Note to scheduling', 'Book, hold or route a visit', 'calendar']];

  function chatModel(p, tl, oc) {
    var c = state.chat, name = ' — ' + p.first + ' ' + p.last;
    var irTo = p.ai.d === 'md' && p.ai.irs.length ? p.ai.irs[0].to : '';
    var items = oc.outs.map(function (o) {
      var optional = o.id === 'pat' && /^(Hold|No scheduling)/.test(o.title);
      var title = o.id === 'note' ? 'Triage note → Chart' : o.id === 'ref' ? 'Message → Referring office' : /^Scheduling/.test(o.to) ? 'Note to scheduling' : 'Message → Patient';
      var sub = o.id === 'note' ? (irTo ? 'Documents the decision, with the MD triage request to ' + irTo : 'Documents the AI suggestion and your decision') : o.title.replace(name, '');
      return { id: o.id, title: title, sub: (optional ? 'Optional: ' : '') + sub, to: o.to, o: o, checked: c.checks[o.id] != null ? c.checks[o.id] : !optional };
    });
    /* The 1st-choice routed provider is recommended; every other hematologist is a chip */
    var routed = R.providerOptions(p).slice(0, 1).map(function (n) { return 'Dr. ' + n; });
    var t = tl.taken;
    var primary = routed.map(function (n) { return { name: n, sub: '1st choice · routed by rule' + (t ? ': ' + t.cond : ''), tag: 'Recommended' }; })
      .concat([{ name: 'On-call hematologist', sub: 'For same-day concerns such as new bleeding', tag: '' }]);
    var others = R.providers.map(function (n) { return 'Dr. ' + n; }).filter(function (n) { return routed.indexOf(n) < 0; });
    var picked = c.picked || primary[0].name;

    var drafts, request;
    function card(it, title, to) { return { id: it.id, title: title || it.title, to: to || it.to, o: it.o }; }
    function item(id) { return items.filter(function (x) { return x.id === id; })[0]; }
    if (c.path === 'set') {
      drafts = items.filter(function (x) { return x.checked; }).map(function (x) { return card(x); });
      request = 'Draft ' + drafts.length + ' selected';
    } else if (c.type === 'Info request') {
      drafts = [card(item('note'), 'Info request → ' + picked, 'MD triage, in the triage note')];
      request = 'Info request to ' + picked;
    } else if (c.type === 'Note to scheduling') {
      drafts = [card(item('pat'), 'Note to scheduling · book with ' + picked)];
      request = 'Note to scheduling, book with ' + picked;
    } else if (c.type === 'Message to referring office') {
      drafts = [card(item('ref'))]; request = 'Message to referring office';
    } else { drafts = [card(item('note'))]; request = 'Triage note'; }
    var drafted = drafts.map(function (d) { return d.id; });
    var next = items.filter(function (x) { return drafted.indexOf(x.id) < 0; })[0] || null;
    return { c: c, items: items, n: items.filter(function (x) { return x.checked; }).length, primary: primary, others: others, picked: picked, drafts: drafts, request: request, next: next };
  }

  function chip(name, arg, label) { return '<button type="button" class="chip" ' + act(name, arg) + '>' + e(label) + '</button>'; }
  function userMsg(text) { return '<div class="chat__user">' + e(text) + '</div>'; }

  function chatPanel(p, tl, oc) {
    var m = chatModel(p, tl, oc), c = m.c, body;
    if (!state.chatOpen) {
      return '<button type="button" id="chat-bubble" class="chat-bubble" ' + act('chatOpen') + ' aria-label="Open Copilot chat, ' + m.n + ' suggested drafts">✦ Copilot<span class="chat-bubble__n">' + m.n + '</span></button>';
    }
    var intro = '<p>I suggested <strong>' + e(tl.headline) + '</strong>.' + (c.step === '1' ? ' Here’s what usually goes out next.' : '') + '</p>';
    if (c.step === '2') {
      body = intro + when(c.fromSet, userMsg('Something else')) + '<p>What would you like to draft?</p><div class="stack g-2">' + each(CHAT_TYPES, function (x) {
        return '<button type="button" class="chat-opt" ' + act('chatType', x[0]) + '><span class="chat-opt__icon" aria-hidden="true">' + ICON[x[2]] + '</span><span class="stack"><span class="strong">' + e(x[0]) + '</span><span class="t-meta">' + e(x[1].replace('{refMd}', p.refMd)) + '</span></span></button>';
      }) + '<button type="button" class="link t-small self-start" ' + act('chatStep', '1') + '>' + (c.fromSet ? '← Back to the suggested set' : '✦ Or draft the suggested set (' + m.n + ')') + '</button></div>';
    } else if (c.step === '3') {
      var routedNote = m.primary.length > 1 ? m.primary[0].name + ' is the routed provider for this decision.' : 'No provider is routed for this decision.';
      body = intro + userMsg(c.type) + '<p>' + (c.type === 'Note to scheduling' ? 'Which provider should scheduling book with? ' : 'Who should it go to? ') + e(routedNote) + '</p>' +
        '<div class="chat-card chat-card--pad stack g-3" role="group" aria-label="Recipient">' +
        '<span class="t-label">Routed providers</span>' + each(m.primary, function (x) {
          var on = m.picked === x.name;
          return '<button type="button" class="chat-radio' + (on ? ' is-on' : '') + '" ' + act('chatPick', x.name) + ' aria-pressed="' + on + '"><span class="chat-radio__dot" aria-hidden="true"></span>' +
            '<span class="stack grow"><span class="strong">' + e(x.name) + '</span><span class="t-meta">' + e(x.sub) + '</span></span>' + when(x.tag, badge('success', e(x.tag))) + '</button>';
        }) +
        when(m.others.length, '<span class="t-label">Other hematologists</span><div class="row g-2">' + each(m.others, function (n) {
          return '<button type="button" class="chip chip--lg' + (m.picked === n ? ' is-on' : '') + '" ' + act('chatPick', n) + ' aria-pressed="' + (m.picked === n) + '">' + e(n) + '</button>';
        }) + '</div>') +
        '<label class="t-label" for="chat-other">Someone else</label><input id="chat-other" class="input input--sm" type="text" placeholder="Search the directory or paste an Epic provider ID" autocomplete="off" data-input="chatOther" value="' + e(c.other || '') + '">' +
        '<div class="row g-2"><button type="button" class="btn btn--primary" ' + act('chatDraftPicked') + '>Draft to ' + e(m.picked) + '</button><button type="button" class="btn btn--secondary" ' + act('chatStep', '2') + '>Back</button></div></div>';
    } else if (c.step === '4') {
      body = intro + userMsg(m.request) + '<p>' + (m.drafts.length === 1 ? 'Drafted 1 message.' : 'Drafted ' + m.drafts.length + ' messages.') + ' Open one to review it in Communications.</p>' +
        each(m.drafts, function (d) {
          var o = oc.outs.filter(function (x) { return x.id === d.id; })[0];
          return '<div class="chat-card chat-draft"><span class="chat-draft__icon" aria-hidden="true">' + ICON.note + '</span><span class="stack grow"><span class="t-small strong">' + e(d.title) + '</span><span class="t-meta">' + e(d.to) + ' · ' + { Unedited: 'Unedited AI draft', Edited: 'Edited', Copied: 'Copied for Epic' }[draftState(o)] + '</span></span>' +
            '<button type="button" class="btn btn--secondary btn--sm" ' + act('chatOpenDraft', d.id) + ' aria-label="Open ' + e(d.title) + ' in Communications">Open</button></div>';
        }) +
        '<div class="row g-2">' + chip('chatNotConnected', '', 'Shorten') + chip('chatNotConnected', '', 'More formal') + chip('chatStep', '3', 'Change recipient') + '</div>' +
        when(m.next, m.next && ('<div class="chat-card chat-next"><span class="stack grow"><span class="t-meta strong">✦ Next suggested</span><span class="t-small">' + e(m.next.title + ': ' + m.next.sub.replace(/^Optional: /, '')) + '</span></span><button type="button" class="btn btn--primary btn--sm" ' + act('chatAdd', m.next.id) + '>Draft it</button></div>'));
    } else {
      body = intro + '<div class="chat-card"><div class="chat-card__head"><span class="t-meta strong">✦ Suggested next</span><span class="t-meta">Built from the decision</span></div>' +
        each(m.items, function (x) {
          return '<label class="chat-check"><input type="checkbox" id="chat-chk-' + x.id + '" data-input="chatCheck" data-arg="' + x.id + '"' + (x.checked ? ' checked' : '') + '><span class="stack"><span class="strong">' + e(x.title) + '</span><span class="t-meta">' + e(x.sub) + '</span></span></label>';
        }) +
        '<div class="row g-2 chat-card__foot"><button type="button" class="btn btn--primary" ' + act('chatDraftSet') + (m.n ? '' : ' disabled') + '>Draft ' + m.n + ' selected</button><button type="button" class="btn btn--secondary" ' + act('chatStep', '2') + '>Something else</button></div></div>' +
        '<div class="row g-2">' + chip('chatWhy', '', 'Why this decision?') + chip('chatChange', '', 'What would change it?') + '</div>';
    }
    return '<aside class="chat" id="chat" style="width:' + state.chatW + 'px" aria-label="Copilot">' +
      '<div id="chat-resizer" class="resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-valuemin="' + CHAT_W.min + '" aria-valuemax="' + CHAT_W.max + '" aria-valuenow="' + state.chatW + '" aria-label="Resize Copilot panel. Drag, or use the left and right arrow keys. Double-click to reset."></div>' +
      '<div class="chat__head"><span class="chat__avatar" aria-hidden="true">✦</span><span class="stack grow chat__who"><span class="t-sub">Copilot</span><span class="t-meta">' + e(p.last + ', ' + p.first + ' · MRN ' + p.mrn) + '</span></span>' +
      '<button type="button" class="icon-btn" ' + act('chatReset') + ' aria-label="Start over" data-tip="Start over">' + ICON.restart + '</button>' +
      '<button type="button" class="icon-btn" ' + act('chatClose') + ' aria-label="Collapse Copilot panel">' + ICON.panel + '</button></div>' +
      '<div class="chat__body" data-scroll="chat" aria-live="polite">' + body + '</div>' +
      '<div class="chat__foot"><div class="chat__composer"><label class="sr" for="chat-msg">Message Copilot</label><textarea id="chat-msg" rows="2" placeholder="Ask about ' + e(p.first) + ' or describe a message…" data-input="chatMsg">' + e(state.chatMsg) + '</textarea>' +
      '<button type="button" class="chat__send" ' + act('chatSend') + ' aria-label="Send message">' + ICON.send + '</button></div>' +
      '<span class="t-meta">Scoped to this referral. Review every draft before charting.</span></div></aside>';
  }

  /* ================= export dialog ================= */
  function exportRows() {
    var all = allRows();
    return state.scope === 'all' ? all : state.scope === 'open' ? all.filter(function (r) { return r.open; }) : state.scope === 'sel' ? all.filter(function (r) { return state.sel[r.id]; }) : viewRows();
  }
  function chosenCols() { return D.COLS.filter(function (c, i) { return state.cols[i]; }); }
  function csvFile(scope) { return 'heme-triage-' + scope + '-' + D.TODAY_ISO + '.csv'; }

  function exportDialog() {
    if (!state.exp) return '';
    var all = allRows(), rows = exportRows(), cols = chosenCols();
    var scopes = [['view', 'Current view', viewRows().length + ' rows, as filtered now'], ['all', 'All referrals', all.length + ' rows, ignores filters'],
      ['open', 'Active tab only', all.filter(function (r) { return r.open; }).length + ' open referrals (Received, Awaiting / Pending)'], ['sel', 'Selected rows', all.filter(function (r) { return state.sel[r.id]; }).length + ' selected']];
    return '<div class="overlay" data-act="expBackdrop" data-arg=""><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="exp-h">' +
      '<div class="dialog__head"><div class="stack g-1"><h2 id="exp-h" class="t-title">Export to CSV</h2><span class="t-meta">Same fields as the Excel Active tab.</span></div><button type="button" id="exp-close" class="icon-btn" ' + act('expClose') + ' aria-label="Close export">×</button></div>' +
      '<div class="dialog__body"><fieldset><legend class="t-label">Rows</legend><div class="scopes">' + each(scopes, function (s) {
        return '<label class="scope"><input type="radio" name="scope" id="scope-' + s[0] + '" data-input="scope" value="' + s[0] + '"' + (state.scope === s[0] ? ' checked' : '') + '><span class="stack"><span class="t-sub">' + e(s[1]) + '</span><span class="t-meta">' + e(s[2]) + '</span></span></label>';
      }) + '</div></fieldset>' +
      '<fieldset><legend class="t-label">Columns (' + cols.length + ' of ' + D.COLS.length + ')</legend><div class="colgrid">' + each(D.COLS, function (c, i) {
        return '<label><input type="checkbox" id="col-' + i + '" data-input="col" data-arg="' + i + '"' + (state.cols[i] ? ' checked' : '') + '>' + e(c[0]) + '</label>';
      }) + '</div></fieldset>' +
      '<div class="field"><label for="csv-prev" class="t-label">Preview · ' + csvFile(state.scope) + ' · ' + rows.length + ' rows</label><textarea id="csv-prev" class="csv-preview" readonly>' + e(X.csv(rows, cols)) + '</textarea></div></div>' +
      '<div class="dialog__foot"><button type="button" class="btn btn--tertiary" ' + act('expClose') + '>Cancel</button><button type="button" class="btn btn--secondary" ' + act('expCopy') + '>Copy CSV</button><button type="button" class="btn btn--primary" ' + act('expDownload') + '>' + ICON.download + 'Download CSV (' + rows.length + ')</button></div>' +
      '</section></div>';
  }

  /* ================= render ================= */
  var root = document.getElementById('app');
  var resetScroll = false;

  function focusKey(el) {
    if (!el || el === document.body || !root.contains(el)) return null;
    if (el.id) return '#' + CSS.escape(el.id);
    var a = el.getAttribute('data-act');
    return a ? '[data-act="' + CSS.escape(a) + '"][data-arg="' + CSS.escape(el.getAttribute('data-arg') || '') + '"]' : null;
  }

  function render() {
    var active = document.activeElement, key = focusKey(active);
    var selStart = null, selEnd = null, scrollTop = 0;
    if (key && active.setSelectionRange && /text|search|textarea/.test(active.type)) { selStart = active.selectionStart; selEnd = active.selectionEnd; scrollTop = active.scrollTop; }

    /* Inner scroll areas (patient page, chat) keep their place across renders */
    var scrolls = {};
    root.querySelectorAll('[data-scroll]').forEach(function (el) { scrolls[el.getAttribute('data-scroll')] = el.scrollTop; });
    if (resetScroll) delete scrolls.main;
    resetScroll = false;

    var pv = state.view === 'patient';
    root.innerHTML = '<div class="shell' + (pv ? ' shell--fixed' : '') + '">' + rail() + '<div class="workspace">' + (pv ? patientView() : state.view === 'lookup' ? lookupView() : listView()) + '</div></div>' +
      exportDialog() + when(state.toast, '<div class="toast" role="status">' + e(state.toast) + '</div>');
    root.querySelectorAll('[data-scroll]').forEach(function (el) { var k = el.getAttribute('data-scroll'); if (scrolls[k]) el.scrollTop = scrolls[k]; });
    document.title = (state.view === 'patient' ? patient(state.pid).last + ' · ' : state.view === 'lookup' ? 'Patient lookup · ' : '') + 'Hematology Triage Copilot';

    if (key) {
      var el = root.querySelector(key);
      if (el) {
        el.focus({ preventScroll: true });
        if (selStart != null && el.setSelectionRange) { try { el.setSelectionRange(selStart, selEnd); el.scrollTop = scrollTop; } catch (err) { /* not a text field */ } }
      }
    }
  }

  /* ================= actions ================= */
  function openPatient(id, tab) {
    setState({ view: 'patient', pid: id, tab: tab || 'ai', doc: '', docFilter: 'all', labSel: '', editing: false, statusOpen: false, whyOpen: false, chat: CHAT_START, chatMsg: '' });
  }
  /* Bring a step of the page into view (after render) and briefly mark it */
  function reveal(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    var f = el.matches('button, [tabindex]') ? el : el.querySelector('button');
    if (f) f.focus({ preventScroll: true });
    el.classList.add('is-flash');
    setTimeout(function () { el.classList.remove('is-flash'); }, 1400);
  }
  function chatSet(patch) { setState({ chat: Object.assign({}, state.chat, patch) }); }
  function setStatus(id, v) {
    var p = patient(id);
    setState(Object.assign({ statusOpen: false }, put('status', id, v)));
    toast(state.view === 'patient' ? 'Triage status → ' + v : p.last + ', ' + p.first + ' → ' + v);
  }
  function setChatW(w) { setState({ chatW: Math.max(CHAT_W.min, Math.min(CHAT_W.max, Math.round(w))) }); }

  function download(text, name, mime) {
    try {
      var url = URL.createObjectURL(new Blob(['﻿' + text], { type: mime }));
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
      return true;
    } catch (err) { return false; }
  }
  function exportCsv(rows, scope) {
    var f = csvFile(scope);
    toast(download(X.csv(rows, chosenCols()), f, 'text/csv;charset=utf-8') ? 'Exported ' + rows.length + ' rows → ' + f : 'Download blocked — use Copy CSV');
  }

  function copyText(text, html) {
    if (navigator.clipboard && window.ClipboardItem && html) {
      return navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
        .catch(function () { return navigator.clipboard.writeText(text); }).then(function () { return true; }, legacyCopy);
    }
    if (navigator.clipboard) return navigator.clipboard.writeText(text).then(function () { return true; }, legacyCopy);
    return Promise.resolve(legacyCopy());
    function legacyCopy() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove(); return ok;
    }
  }

  var ACTIONS = {
    home: function () { setState({ view: 'list' }); },
    lookup: function () { setState({ view: 'lookup' }); var q = document.getElementById('lookup-q'); if (q) q.focus(); },
    statusMenu: function () { setState({ statusOpen: !state.statusOpen }); },
    setStatus: function (v) { setStatus(state.pid, v); var b = document.getElementById('status-btn'); if (b) b.focus(); },
    applyAI: function () {
      setStatus(state.pid, patient(state.pid).ai.rec);
      var m = document.getElementById('sugg-match'); if (m) m.focus();
    },
    whyToggle: function () { setState({ whyOpen: !state.whyOpen }); },
    why: function (node) {
      if (node !== 'decision') setState(put('tnode', state.pid, node));
      reveal(node === 'decision' ? 'tree-decision' : node === 'ref' ? 'tree-ref' : node === 'path' ? 'tree-path' : 'tree-b-' + node);
    },
    openDoc: function (id) { setState({ tab: 'docs', docFilter: 'all', doc: id }); reveal('doc-btn-' + id); },
    chatOpen: function () { setState({ chatOpen: true }); },
    chatClose: function () { setState({ chatOpen: false }); var b = document.getElementById('chat-bubble'); if (b) b.focus(); },
    chatReset: function () { setState({ chat: CHAT_START }); },
    chatStep: function (s) {
      if (s === '1') chatSet({ step: '1', path: 'set' });
      else if (s === '2' && state.chat.step === '1') chatSet({ step: '2', fromSet: true });
      else if (s === '3') chatSet({ step: '3', path: 'single', type: state.chat.type && state.chat.type !== 'Triage note' && state.chat.type !== 'Message to referring office' ? state.chat.type : 'Info request' });
      else chatSet({ step: s });
    },
    chatType: function (t) { chatSet({ step: /^(Info request|Note to scheduling)$/.test(t) ? '3' : '4', path: 'single', type: t, picked: '', other: '' }); },
    chatPick: function (n) { chatSet({ picked: n, other: '' }); },
    chatDraftPicked: function () {
      var m = /^Dr\. (\w+)$/.exec(state.chat.picked || '');
      if (m && R.providers.indexOf(m[1]) >= 0) setState(put('addrs', state.pid, m[1]));
      chatSet({ step: '4', path: 'single' });
    },
    chatDraftSet: function () { chatSet({ step: '4', path: 'set' }); },
    chatAdd: function (id) {
      var p = patient(state.pid), m = chatModel(p, treeModel(p), commsModel(p, treeModel(p))), checks = {};
      m.items.forEach(function (x) { checks[x.id] = m.drafts.some(function (d) { return d.id === x.id; }) || x.id === id; });
      chatSet({ step: '4', path: 'set', checks: checks });
    },
    chatOpenDraft: function (id) { setState(Object.assign({ tab: 'outputs', editing: false }, put('pick', state.pid, id))); },
    chatWhy: function () { setState({ tab: 'ai', whyOpen: true }); reveal('rec-h'); },
    chatChange: function () { setState({ tab: 'ai', showNA: true }); reveal('na-list'); },
    chatNotConnected: function () { toast(NOT_IN_POC.ask); },
    chatSend: function () { if (state.chatMsg.trim()) setState({ chatMsg: '' }); toast(NOT_IN_POC.ask); },
    colMenu: function () { setState({ colMenu: !state.colMenu, fMenu: '', recvOpen: false }); },
    fMenu: function (key) {
      if (state.fMenu === key) { setState({ fMenu: '' }); return; }
      setState({ fMenu: key, colMenu: false, recvOpen: false });
      var o = document.querySelector('#fsel-' + key + '-menu .is-current'); if (o) o.focus();
    },
    fPick: function (arg) {
      var i = arg.indexOf('|'), key = arg.slice(0, i), patch = {};
      patch[FSEL_KEYS[key]] = arg.slice(i + 1);
      setState(patch); closeFMenu(key);
    },
    colReset: function () { setState({ hideCols: {} }); },
    open: function (id) { openPatient(id); },
    next: function () {
      var rows = viewRows(), i = rows.map(function (r) { return r.id; }).indexOf(state.pid);
      if (i >= 0 && i < rows.length - 1) openPatient(rows[i + 1].id, state.tab);
    },
    prev: function () {
      var rows = viewRows(), i = rows.map(function (r) { return r.id; }).indexOf(state.pid);
      if (i > 0) openPatient(rows[i - 1].id, state.tab);
    },
    clearSel: function () { setState({ sel: {} }); },
    recvMenu: function () {
      if (state.recvOpen) { setState({ recvOpen: false, calPick: '' }); return; }
      var f = state.recvTo || D.TODAY_ISO;
      setState({ recvOpen: true, calPick: '', calMonth: f.slice(0, 7), calFocus: f, colMenu: false, fMenu: '' });
      focusDay(f);
    },
    recvQuick: function (k) {
      if (k === 'custom') {
        var f = state.recvFrom || D.TODAY_ISO;
        setState({ calPick: 'start', calStart: '', calMonth: f.slice(0, 7), calFocus: f });
        focusDay(f); return;
      }
      var q = QUICK.filter(function (x) { return x[0] === k; })[0];
      closeRecv({ recvFrom: q[2], recvTo: q[3] });
    },
    calDay: function (iso) {
      if (state.calPick === 'start') { setState({ calPick: 'end', calStart: iso, calFocus: iso, calMonth: iso.slice(0, 7) }); focusDay(iso); return; }
      if (state.calPick === 'end') {
        var s = state.calStart;
        closeRecv({ recvFrom: s < iso ? s : iso, recvTo: s < iso ? iso : s }); return;
      }
      closeRecv({ recvFrom: iso, recvTo: iso });
    },
    calNav: function (n) {
      var month = state.calMonth || D.TODAY_ISO.slice(0, 7);
      setState({ calMonth: addMonths(month + '-01', +n).slice(0, 7), calFocus: addMonths(state.calFocus || month + '-01', +n) });
    },
    exportOpen: function () { setState({ exp: true, scope: 'view' }); var c = document.getElementById('exp-close'); if (c) c.focus(); },
    exportOptions: function () { setState({ exp: true, scope: 'sel' }); var c = document.getElementById('exp-close'); if (c) c.focus(); },
    quickSel: function () { exportCsv(allRows().filter(function (r) { return state.sel[r.id]; }), 'selected'); },
    expClose: function () { setState({ exp: false }); },
    expBackdrop: function (arg, ev) { if (ev.target === ev.currentTarget) setState({ exp: false }); },
    expCopy: function () {
      var rows = exportRows();
      copyText(X.csv(rows, chosenCols())).then(function (ok) { toast(ok ? 'CSV copied (' + rows.length + ' rows)' : 'Clipboard blocked by the browser'); });
    },
    expDownload: function () { var rows = exportRows(), scope = state.scope; setState({ exp: false }); exportCsv(rows, scope); },
    tab: function (t) { setState({ tab: t, editing: false }); },
    node: function (id) { setState(put('tnode', state.pid, id)); },
    toggleNA: function () { setState({ showNA: !state.showNA }); },
    docFilter: function (k) { setState({ docFilter: k }); },
    docToggle: function (id) { setState({ doc: state.doc === id ? '' : id }); },
    labRow: function (i) { setState({ labSel: i }); },
    pick: function (id) { setState(Object.assign({ editing: false }, put('pick', state.pid, id))); },
    toggleEdit: function () { setState({ editing: !state.editing }); },
    resetDraft: function (key) { var ed = Object.assign({}, state.edits); delete ed[key]; setState({ edits: ed, editing: false }); },
    copyDraft: function (id) {
      var p = patient(state.pid), oc = commsModel(p, treeModel(p)), o = oc.outs.filter(function (x) { return x.id === id; })[0];
      copyText(o.text, o.edited ? X.textToHtml(o.text) : X.toHtml(o)).then(function (ok) {
        if (ok) setState(put('copied', o.key, true));
        toast(ok ? 'Copied “' + o.label + '” — paste into ' + o.dest : 'Clipboard blocked by the browser');
      });
    },
    notInPoc: function (k) { toast(NOT_IN_POC[k]); },
    copyMrn: function (mrn) {
      copyText(mrn).then(function (ok) {
        if (!ok) { toast('Clipboard blocked by the browser'); return; }
        setState({ mrnCopied: mrn }); toast('MRN ' + mrn + ' copied');
        setTimeout(function () { if (state.mrnCopied === mrn) setState({ mrnCopied: '' }); }, 2000);
      });
    }
  };

  var INPUTS = {
    q: function (v) { setState(state.view === 'patient' ? { q: v, view: 'list' } : { q: v }); },
    stage: function (v) { setState({ stage: v }); },
    lookupQ: function (v) { setState({ lookupQ: v }); },
    ptType: function (v) { setState({ ptType: v }); },
    urgOnly: function (v, el) { setState({ urgOnly: el.checked }); },
    sel: function (v, el, id) { setState(put('sel', id, el.checked)); },
    selAll: function (v, el, group) {
      var o = Object.assign({}, state.sel);
      viewRows().filter(function (r) { return group === 'est' ? r.est : !r.est; }).forEach(function (r) { if (el.checked) o[r.id] = true; else delete o[r.id]; });
      setState({ sel: o });
    },
    chatCheck: function (v, el, id) { var o = Object.assign({}, state.chat.checks); o[id] = el.checked; chatSet({ checks: o }); },
    chatOther: function (v) { chatSet({ other: v, picked: v.trim() }); },
    chatMsg: function (v) { state.chatMsg = v; },
    pick: function (v) { setState(Object.assign({ editing: false }, put('pick', state.pid, v))); },
    addr: function (v) { setState(put('addrs', state.pid, v)); },
    edit: function (v, el, key) { setState(put('edits', key, v)); },
    scope: function (v) { setState({ scope: v }); },
    tcol: function (v, el, k) { setState(put('hideCols', k, !el.checked)); },
    col: function (v, el, i) { var a = state.cols.slice(); a[+i] = el.checked; setState({ cols: a }); }
  };

  document.addEventListener('click', function (ev) {
    if (state.colMenu && !(ev.target.closest && ev.target.closest('.colpick'))) setState({ colMenu: false });
    if (state.fMenu && !(ev.target.closest && ev.target.closest('.fsel'))) setState({ fMenu: '' });
    if (state.recvOpen && !(ev.target.closest && ev.target.closest('.datepick'))) setState({ recvOpen: false, calPick: '', calStart: '' });
    if (state.statusOpen && !(ev.target.closest && ev.target.closest('.status'))) setState({ statusOpen: false });
  });
  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el) {
      /* A click anywhere on a consult row opens the patient, except the select checkbox or while selecting text */
      var row = ev.target.closest('tr[data-row]');
      if (row && !ev.target.closest('.cell-check, input, label, select, textarea, a') && !String(window.getSelection && window.getSelection())) ACTIONS.open(row.getAttribute('data-row'));
      return;
    }
    if (!root.contains(el) || el.disabled) return;
    var fn = ACTIONS[el.getAttribute('data-act')];
    if (fn) fn(el.getAttribute('data-arg'), { target: ev.target, currentTarget: el });
  });
  function onInput(ev) {
    var el = ev.target, name = el.getAttribute && el.getAttribute('data-input');
    if (!name || !INPUTS[name]) return;
    var typing = el.tagName === 'TEXTAREA' || el.type === 'search' || el.type === 'text';
    if ((ev.type === 'input') !== typing) return; // text fields on input, everything else on change
    INPUTS[name](el.value, el, el.getAttribute('data-arg'));
  }
  root.addEventListener('input', onInput);

  /* Copilot panel resizer: drag, arrow keys, double-click to reset */
  root.addEventListener('pointerdown', function (ev) {
    var h = ev.target.closest && ev.target.closest('.resizer');
    if (!h) return;
    var panel = h.parentNode, x0 = ev.clientX, w0 = panel.offsetWidth;
    ev.preventDefault();
    h.setPointerCapture(ev.pointerId);
    function move(m) { panel.style.width = Math.max(CHAT_W.min, Math.min(CHAT_W.max, w0 - (m.clientX - x0))) + 'px'; }
    function up() { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); setChatW(panel.offsetWidth); }
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  });
  root.addEventListener('dblclick', function (ev) { if (ev.target.closest && ev.target.closest('.resizer')) setChatW(CHAT_W.def); });
  root.addEventListener('keydown', function (ev) {
    if (!(ev.target.classList && ev.target.classList.contains('resizer'))) return;
    var step = ev.shiftKey ? 48 : 16;
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); setChatW(state.chatW + step); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); setChatW(state.chatW - step); }
    else if (ev.key === 'Home') { ev.preventDefault(); setChatW(CHAT_W.max); }
    else if (ev.key === 'End') { ev.preventDefault(); setChatW(CHAT_W.min); }
  });
  root.addEventListener('mouseover', function (ev) { previewRange(ev.target); });
  root.addEventListener('focusin', function (ev) { previewRange(ev.target); });
  /* Filter dropdown options: arrows, Home and End move focus; Tab closes the list */
  root.addEventListener('keydown', function (ev) {
    var o = ev.target.closest && ev.target.closest('.fsel__opt');
    if (!o) return;
    if (ev.key === 'Tab') { ev.preventDefault(); closeFMenu(state.fMenu); return; }
    var list = Array.prototype.slice.call(o.parentNode.querySelectorAll('.fsel__opt')), i = list.indexOf(o), to = -1;
    if (ev.key === 'ArrowDown') to = Math.min(i + 1, list.length - 1);
    else if (ev.key === 'ArrowUp') to = Math.max(i - 1, 0);
    else if (ev.key === 'Home') to = 0;
    else if (ev.key === 'End') to = list.length - 1;
    if (to < 0) return;
    ev.preventDefault();
    list.forEach(function (x, j) { x.tabIndex = j === to ? 0 : -1; });
    list[to].focus();
  });
  /* Calendar grid: arrows move by day/week, Home/End to week edges, Page Up/Down by month */
  root.addEventListener('keydown', function (ev) {
    var b = ev.target.closest && ev.target.closest('.cal-day');
    if (!b) return;
    var iso = b.id.slice(4), wd = dayDate(iso).getUTCDay(), to = null;
    if (ev.key === 'ArrowLeft') to = addDays(iso, -1);
    else if (ev.key === 'ArrowRight') to = addDays(iso, 1);
    else if (ev.key === 'ArrowUp') to = addDays(iso, -7);
    else if (ev.key === 'ArrowDown') to = addDays(iso, 7);
    else if (ev.key === 'Home') to = addDays(iso, -wd);
    else if (ev.key === 'End') to = addDays(iso, 6 - wd);
    else if (ev.key === 'PageUp') to = addMonths(iso, -1);
    else if (ev.key === 'PageDown') to = addMonths(iso, 1);
    if (!to) return;
    ev.preventDefault();
    moveCalFocus(to);
  });
  root.addEventListener('change', onInput);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.ref-info, .head-tip')) { document.activeElement.blur(); return; }
    if (state.fMenu) closeFMenu(state.fMenu);
    else if (state.recvOpen) { setState({ recvOpen: false, calPick: '', calStart: '' }); var rb = document.getElementById('recv-btn'); if (rb) rb.focus(); }
    else if (state.colMenu) { setState({ colMenu: false }); var b = document.getElementById('colpick-btn'); if (b) b.focus(); }
    else if (state.statusOpen) { setState({ statusOpen: false }); var s = document.getElementById('status-btn'); if (s) s.focus(); }
    else if (state.exp) setState({ exp: false });
    else if (state.editing) setState({ editing: false });
  });

  /* ================= routing: #/  ·  #/patient/<id>/<tab> ================= */
  function hashFor() { return state.view === 'patient' ? '#/patient/' + state.pid + '/' + state.tab : state.view === 'lookup' ? '#/lookup' : '#/'; }
  var routing = false;
  function syncHash(push) {
    if (location.hash === hashFor()) return;
    if (push && !routing) history.pushState(null, '', hashFor()); else history.replaceState(null, '', hashFor());
  }
  function readHash() {
    routing = true;
    var m = location.hash.match(/^#\/patient\/([a-z]+)(?:\/([a-z]+))?/);
    if (m && D.PATIENTS.some(function (p) { return p.id === m[1]; })) {
      var tab = TABS.some(function (t) { return t[0] === m[2]; }) ? m[2] : 'ai';
      if (state.view !== 'patient' || state.pid !== m[1]) openPatient(m[1], tab); else setState({ tab: tab });
    } else setState({ view: location.hash === '#/lookup' ? 'lookup' : 'list' });
    routing = false;
  }
  window.addEventListener('popstate', readHash);
  window.addEventListener('hashchange', readHash);

  render();
  readHash();
})();
