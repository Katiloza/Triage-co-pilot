/* Hematology Triage Copilot — POC app.
 * Plain JS, no build step: state → view model → HTML string → #app.
 * The triager always makes the decision; nothing is written back to Epic. */
(function () {
  'use strict';
  var D = window.HT_DATA, R = window.HT_RULES, X = window.HT_DRAFTS;

  /* Received-date filter: [key, label, max days before TODAY] (on = a picked date) */
  var DATE_FILTERS = [['any', 'Any received date', null], ['today', 'Received today', 0], ['7d', 'Received in the last 7 days', 6], ['30d', 'Received in the last 30 days', 29], ['on', 'Received on a date…', null]];
  var TABS = [['referral', 'Referral details'], ['ai', 'AI decision'], ['docs', 'Supporting documents'], ['outputs', 'Communications']];
  var NOT_IN_POC = {
    dashboard: 'Dashboard view is coming soon',
    ask: 'Copilot chat is not connected in the POC',
    epic: 'Epic is read-only in the POC — open the chart in Epic directly'
  };

  /* ================= state ================= */
  var state = {
    view: 'list', pid: D.PATIENTS[0].id, tab: 'ai',
    // list
    q: '', stage: 'All', recvF: 'any', recvOn: D.TODAY_ISO, urgOnly: false, sel: {},
    // triage work (in memory only)
    status: {}, dec: {},
    // AI decision tab
    tnode: {}, showNA: false,
    // documents tab
    doc: '', docFilter: 'all',
    // communications tab
    pick: {}, addrs: {}, edits: {}, editing: false, tipPinned: false,
    // export dialog
    exp: false, scope: 'view', cols: D.COLS.map(function () { return true; }),
    toast: ''
  };

  function setState(patch) {
    var changed = false;
    for (var k in patch) if (state[k] !== patch[k]) { changed = true; break; }
    if (!changed) return;
    var prevView = state.view, prevPid = state.pid;
    Object.assign(state, patch);
    var moved = state.view !== prevView || state.pid !== prevPid;
    syncHash(moved);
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
  function daysBefore(iso) { return Math.round((Date.parse(D.TODAY_ISO) - Date.parse(iso)) / 864e5); }
  function recvMatch(iso) {
    if (state.recvF === 'any') return true;
    if (state.recvF === 'on') return !state.recvOn || iso === state.recvOn;
    for (var i = 0; i < DATE_FILTERS.length; i++) if (DATE_FILTERS[i][0] === state.recvF) { var d = daysBefore(iso); return d >= 0 && d <= DATE_FILTERS[i][2]; }
    return true;
  }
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
        id: b.id, cond: b.cond, act: b.act, det: b.det, next: b.next || [], taken: taken, met: r.met, on: sel === b.id,
        metTag: r.met ? (taken ? 'Criteria met' : 'Also met') : 'Not met',
        trend: R.trendOf(p.id, b.id), evd: evd,
        focus: {
          kicker: 'Branch ' + (i + 1) + ' · ' + (taken ? 'path taken' : r.met ? 'criteria met, lower priority' : 'not taken'),
          title: 'If ' + b.cond, badge: r.met ? 'MET' : 'NOT MET', badgeClass: r.met ? 'tag--met' : 'tag--notmet',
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
      kicker: 'Pathway · chosen from the referral', title: E.path.name, badge: f.src.toUpperCase(), badgeClass: 'tag--path',
      why: 'The referral asks: “' + p.q + '” The platform picks the tree from the reason for referral and the referring provider’s question, then the ' + srcLow + ' version from the referral source.',
      evd: [byId[f.ev.order]].filter(Boolean), noEvd: false, crit: crit
    };
    var refDocs = [byId[f.ev.order], f.ev.note && f.ev.note !== f.ev.order ? byId[f.ev.note] : null].filter(Boolean);
    var refFocus = {
      kicker: 'Referral received', title: 'Referral received ' + X.recvLong(p.recv), badge: f.src.toUpperCase(), badgeClass: 'tag--outline',
      qText: p.q, why: 'This is the question the triage has to answer. The pathway below is chosen from the indication and this question.',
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
      srcText: R.isExternal(f) ? 'External request — external tree applies' : 'Internal request — internal tree applies',
      headline: E.outcome, sel: sel, branches: branches, taken: taken,
      shown: branches.filter(function (b) { return b.taken || b.met || b.on; }),
      hidden: branches.filter(function (b) { return !(b.taken || b.met || b.on); }),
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
    var pick = state.pick[p.id] || '';
    var sugId = /^Hematology referral accepted|^Established/.test(outs[1].title) ? 'pat' : 'ref';
    var sug = outs.filter(function (o) { return o.id === sugId; })[0];
    var t = tl.taken;
    return {
      outs: outs, pick: pick, out: outs.filter(function (o) { return o.id === pick; })[0] || null,
      opts: opts, addr: addr, sug: sug,
      act: tl.est ? 'Established patient — skip triage, send to scheduling' : t ? t.act : tl.headline,
      cond: tl.est ? tl.estText : t ? 'If ' + t.cond + ' · ' + tl.pathName : tl.pathName,
      det: t ? t.det : [],
      from: [{ label: 'Referral received', node: 'ref' }, { label: 'Pathway · ' + tl.pathName, node: 'path' }].concat(t ? [{ label: 'If ' + t.cond, node: t.id, strong: true }] : []),
      missing: p.ai.prereq.filter(function (x) { return x.st === 'Missing'; }),
      tipPinned: state.tipPinned
    };
  }

  /* ================= shared fragments ================= */
  /* Stage → badge palette (pill). Color always pairs with the status label. */
  var STAGE_BADGE = { 'Received': 'neutral', 'Awaiting / Pending': 'warning', 'Sent to scheduling': 'info', 'Scheduled': 'success', 'Declined': 'danger', 'Canceled': 'dashed' };
  var ICON = {
    inbox: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 11.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5M3 11.5 5 4.5h10l2 7M3 11.5h4l1 2h4l1-2h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    download: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 3v9m0 0L6.5 8.5M10 12l3.5-3.5M4 14v2h12v-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2l6.5 11.5h-13L8 2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.6v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    dashboard: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="3" width="6" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="11" y="3" width="6" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="11" y="10" width="6" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="13" width="6" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    back: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function badge(kind, text) { return '<span class="badge badge--' + kind + '">' + text + '</span>'; }
  function stageBadge(r) { return badge(STAGE_BADGE[r.stage], e(r.status)); }
  function aiBadge(text) { return badge('info', '✦ ' + e(text)); }

  function statusSelect(id, current, rec, cls, label, withLabel) {
    return when(withLabel !== false, '<label class="sr" for="' + id + '">' + e(label) + '</label>') +
      '<select id="' + id + '" class="select ' + cls + '" data-input="status" data-arg="' + e(id.replace(/^st-|^pt-status-/, '')) + '">' +
      each(D.STAGES, function (g) {
        return '<optgroup label="' + e(g) + '">' + each(D.STATUSES.filter(function (s) { return s[1] === g; }), function (s) {
          return '<option value="' + e(s[0]) + '"' + (s[0] === current ? ' selected' : '') + '>' + e(s[0]) + (s[0] === rec ? '  ★ AI recommended' : '') + '</option>';
        }) + '</optgroup>';
      }) + '</select>';
  }

  function trendFig(t) {
    if (!t) return '';
    return '<figure class="trend" role="img" aria-label="' + e(t.alt) + '">' +
      '<figcaption class="t-small strong">' + e(t.label) + ' (' + e(t.unit) + ') <span class="t-meta">· dashed line = ' + e(t.thrLabel) + ' · dark bars meet it</span></figcaption>' +
      '<div class="trend__plot"><span class="trend__thr" aria-hidden="true" style="bottom:' + t.thrY + 'px"></span>' +
      each(t.bars, function (b) {
        return '<div class="trend__col"><span class="t-meta strong">' + e(b.v) + '</span><span class="trend__bar' + (b.fill === '#333333' ? ' trend__bar--hit' : '') + '" style="height:' + b.h + 'px"></span></div>';
      }) + '</div>' +
      '<div class="trend__axis" aria-hidden="true">' + each(t.bars, function (b) { return '<span>' + e(b.d) + '</span>'; }) + '</div></figure>';
  }

  function hlText(d) { return e(d.pre) + ' <mark class="hl">' + e(d.hl) + '</mark> ' + e(d.post); }
  function isDelay(act) { return /^(Delay|Defer)/.test(act); }

  /* Decision summary card, used in the communications tooltip */
  function decisionCard(c) {
    return '<div class="node node--action' + (isDelay(c.act) ? ' node--delay' : '') + '" style="align-self:stretch">' +
      '<span class="t-sub">' + e(c.act) + '</span><span class="node__detail">' + e(c.cond) + '</span>' +
      each(c.det, function (d) { return '<span class="node__detail">• ' + e(d) + '</span>'; }) + '</div>';
  }

  /* ================= app shell ================= */
  function rail() {
    var onList = state.view === 'list';
    return '<nav class="rail" aria-label="Main">' +
      '<span class="rail__mark" aria-hidden="true">HT</span>' +
      '<button type="button" class="rail__item is-active" ' + act('home') + (onList ? ' aria-current="page"' : '') + ' aria-label="New consults" data-tip="New consults">' + ICON.inbox + '</button>' +
      '<button type="button" class="rail__item rail__item--soon" ' + act('notInPoc', 'dashboard') + ' aria-disabled="true" aria-label="Dashboard, coming soon" data-tip="Dashboard · coming soon">' + ICON.dashboard + '<span class="rail__soon" aria-hidden="true"></span></button>' +
      '<button type="button" class="rail__item" ' + act('exportOpen') + ' aria-label="Export to CSV" data-tip="Export to CSV">' + ICON.download + '</button>' +
      '<span class="grow"></span>' +
      '<span class="rail__avatar" role="img" aria-label="Signed in as triage RN">RN</span></nav>';
  }
  /* Account-wide notice sits above the workspace header */
  function notice() {
    return '<div class="notice notice--warning" role="note">' + ICON.warn + '<span><strong>Proof of concept.</strong> Mock referrals only — nothing you change is saved or written to Epic.</span></div>';
  }
  function searchBox() {
    return '<label class="sr" for="q">Patient lookup</label>' +
      '<input id="q" class="input search" type="search" placeholder="Patient lookup: name or MRN" autocomplete="off" data-input="q" value="' + e(state.q) + '">';
  }

  /* ================= consult list ================= */
  function listView() {
    var all = allRows(), base = filteredRows(false), rows = viewRows();
    var table = rows.filter(function (r) { return !r.est; }), est = rows.filter(function (r) { return r.est; });
    var selN = all.filter(function (r) { return state.sel[r.id]; }).length;
    var allChecked = rows.length > 0 && rows.every(function (r) { return state.sel[r.id]; });
    var stages = [{ k: 'All', label: 'All stages', n: base.length }].concat(D.STAGES.map(function (k) { return { k: k, label: k, n: base.filter(function (r) { return r.stage === k; }).length }; }));

    var header = '<header class="ws-header"><div class="ws-header__title"><h1 class="t-title">New consults</h1><span class="t-meta">' + e(D.TODAY) + ' · ' + all.filter(function (r) { return r.open; }).length + ' open · urgent first</span></div>' +
      '<div class="ws-header__actions">' + searchBox() + '<button type="button" class="btn btn--secondary" ' + act('quickView') + '>Export view (' + rows.length + ')</button></div></header>';

    var dates = all.map(function (r) { return r.recv; }).sort();
    var filters = '<div class="filters" role="group" aria-label="Filter consults"><span class="t-label">Filter by</span><div class="row g-3">' +
      '<label class="sr" for="stage-f">Triage stage</label><select id="stage-f" class="select select--sm' + (state.stage !== 'All' ? ' is-set' : '') + '" data-input="stage">' +
      each(stages, function (g) { return '<option value="' + e(g.k) + '"' + (state.stage === g.k ? ' selected' : '') + '>' + e(g.label) + ' (' + g.n + ')</option>'; }) + '</select>' +
      '<label class="sr" for="recv-f">Received date</label><select id="recv-f" class="select select--sm' + (state.recvF !== 'any' ? ' is-set' : '') + '" data-input="recvF">' +
      each(DATE_FILTERS, function (d) { return '<option value="' + d[0] + '"' + (state.recvF === d[0] ? ' selected' : '') + '>' + e(d[1]) + '</option>'; }) + '</select>' +
      when(state.recvF === 'on', '<label class="sr" for="recv-on">Received on</label><input id="recv-on" class="input input--sm" type="date" data-input="recvOn" min="' + dates[0] + '" max="' + D.TODAY_ISO + '" value="' + e(state.recvOn) + '">') +
      '<label class="check"><input type="checkbox" id="urg-only" data-input="urgOnly"' + (state.urgOnly ? ' checked' : '') + '>Urgent only</label></div></div>';

    /* Bulk-selection toolbar: count + actions whose labels name the scope */
    var toolbar = '<div class="toolbar" role="region" aria-label="Selected referrals">' +
      (selN
        ? '<span class="t-sub">' + selN + ' selected</span><button type="button" class="btn btn--secondary btn--sm" ' + act('quickSel') + '>' + ICON.download + 'Export selected (' + selN + ')</button><button type="button" class="btn btn--secondary btn--sm" ' + act('exportOptions') + '>Export options…</button><button type="button" class="btn btn--tertiary btn--sm" ' + act('clearSel') + '>Clear selection</button>'
        : '<span class="t-small muted">Select referrals to export them.</span>') +
      '<span class="grow"></span><span class="row g-2 t-meta">' + badge('error', 'Urgent') + 'Hgb &lt; 8.5 · PLT &lt; 50 · ANC &lt; 1 · ITP PLT &lt; 30 · any MD-triage case</span></div>';

    var tableHtml = '<div class="table-wrap"><table class="consults"><thead><tr>' +
      '<th class="col-check"><label class="sr" for="sel-all">Select all</label><input id="sel-all" type="checkbox" data-input="selAll"' + (allChecked ? ' checked' : '') + '></th>' +
      '<th>Urgency</th><th>Patient · MRN</th><th>Referring MD</th><th>Specialty</th><th>Indication</th><th class="col-q">Clinical question</th><th>Consult</th><th>Int / Ext</th><th>AI decision</th><th>Triage status</th>' +
      '</tr></thead><tbody>' +
      each(table, function (r) {
        return '<tr' + (state.sel[r.id] ? ' class="is-selected"' : '') + '>' +
          '<td><input type="checkbox" id="sel-' + r.id + '" data-input="sel" data-arg="' + r.id + '"' + (state.sel[r.id] ? ' checked' : '') + ' aria-label="Select ' + e(r.name) + '"></td>' +
          '<td>' + when(r.urgent, badge('error', e(r.urg))) + '</td>' +
          '<td><button type="button" class="link name-btn" ' + act('open', r.id) + '>' + e(r.name) + '</button><div class="t-meta">MRN ' + e(r.mrn) + ' · rec’d ' + recvShort(r.recv) + '</div></td>' +
          '<td>' + e(r.refMd) + '</td><td>' + e(r.spec) + '</td><td class="strong">' + e(r.ind) + '</td><td class="muted">' + e(r.q) + '</td><td>' + e(r.type) + '</td><td>' + e(r.src) + '</td>' +
          '<td><div class="stack g-1 start">' + aiBadge(r.aiShort) + '<button type="button" class="btn btn--tertiary btn--sm" style="margin-left:-12px" ' + act('agree', r.id) + '>' + (r.dec ? '✓ ' + e(r.decLabel) : 'Agree with AI') + '</button></div></td>' +
          '<td>' + statusSelect('st-' + r.id, r.status, r.aiRec, 'select--sm', 'Triage status for ' + r.name) + '</td>' +
          '</tr>';
      }) +
      '</tbody></table></div>' + when(!table.length, '<p class="t-small muted p-4">No new consults match these filters.</p>');

    var estHtml = '<section class="card" aria-labelledby="est-h"><div class="card__head"><h2 id="est-h" class="t-heading">Established hematology patients</h2><span class="t-meta">Seen in Hematology within 3 years — no triage needed, route straight to scheduling.</span></div>' +
      each(est, function (r) {
        return '<div class="est-row" style="border-top:0"><span class="stack" style="min-width:200px"><button type="button" class="link name-btn" ' + act('open', r.id) + '>' + e(r.name) + '</button><span class="t-meta">MRN ' + e(r.mrn) + '</span></span>' +
          '<span class="t-small muted" style="flex:1 1 320px">' + e(r.ind) + ' · ' + e(r.refMd) + '</span>' + stageBadge(r) +
          '<button type="button" class="btn btn--secondary" ' + act('send', r.id) + '>Send to scheduling</button></div>';
      }) + when(!est.length, '<p class="t-small muted p-4">None in this view.</p>') + '</section>';

    return header + '<main class="page" id="main">' + filters + '<section class="card" aria-label="New consults table">' + toolbar + tableHtml + '</section>' + estHtml + '</main>';
  }

  /* ================= patient view ================= */
  function patientView() {
    var p = patient(state.pid), r = rowOf(p), tl = treeModel(p), oc = commsModel(p, tl);
    var rows = viewRows(), idx = rows.map(function (x) { return x.id; }).indexOf(p.id);
    var met = p.ai.prereq.filter(function (x) { return x.st === 'Met'; }).length;
    var hasNext = idx >= 0 && idx < rows.length - 1;

    var header = '<header class="ws-header"><div class="ws-header__title">' +
      '<button type="button" class="btn btn--tertiary btn--sm" ' + act('back') + '>' + ICON.back + 'New consults</button><span class="crumb-sep" aria-hidden="true">/</span>' +
      '<h1 class="t-title">' + e(r.name) + '</h1>' + when(r.urgent, badge('error', 'Urgent · ' + e(p.urg))) + stageBadge(r) + '</div>' +
      '<div class="ws-header__actions">' + searchBox() + '<span class="t-meta">Referral ' + (idx >= 0 ? idx + 1 + ' of ' + rows.length : 'not in current view') + '</span>' +
      '<button type="button" class="btn btn--secondary" ' + act('next') + (hasNext ? '' : ' disabled') + '>Next referral</button></div></header>';

    var tabs = '<nav class="ws-tabs" aria-label="Patient sections">' + each(TABS, function (t) {
      var n = t[0] === 'docs' ? p.docs.length : t[0] === 'outputs' ? oc.outs.length : 0;
      return '<button type="button" class="tab" ' + act('tab', t[0]) + ' aria-current="' + (state.tab === t[0] ? 'page' : 'false') + '">' + e(t[1]) + when(n, '<span class="tab__count">' + n + '</span>') + '</button>';
    }) + '</nav>';

    var aside = '<aside class="patient__aside" aria-label="Patient">' +
      '<section class="card p-4 stack g-4"><div class="stack g-1"><h2 class="t-heading">' + e(p.first + ' ' + p.last) + '</h2><p class="t-meta">' + p.age + ' ' + p.sex + ' · MRN ' + e(p.mrn) + '</p></div>' +
      '<div class="field"><label for="pt-status-' + p.id + '" class="t-label">Triage status</label>' + statusSelect('pt-status-' + p.id, r.status, p.ai.rec, '', 'Triage status', false) +
      '<span class="t-meta">' + (state.status[p.id] ? 'Set by you just now' : p.statusBy ? 'Last set by ' + e(p.statusBy) + ' · ' + e(p.statusAt) : 'Default for new consults') + '</span></div>' +
      '<dl class="dl-grid divider"><dt>Referring</dt><dd class="strong">' + e(p.refMd) + '</dd><dt>Specialty</dt><dd>' + e(p.spec) + '</dd><dt>Source</dt><dd>' + e(p.src) + '</dd><dt>Requested</dt><dd>' + e(p.type) + '</dd></dl>' +
      '<div class="field"><span class="t-label">Indication</span><span class="t-sub">' + e(p.ind) + '</span></div>' +
      '<div class="field"><span class="t-label">Clinical question</span><span class="t-body">' + e(p.q) + '</span></div></section>' +
      '<section class="card p-4 stack g-3" aria-labelledby="pre-h"><h2 id="pre-h" class="t-sub">Prerequisites · ' + met + ' of ' + p.ai.prereq.length + ' met</h2>' +
      each(p.ai.prereq, function (x) {
        var b = x.st === 'Met' ? badge('success', '✓ Met') : x.st === 'Missing' ? badge('warning', '! Missing') : badge('neutral', e(x.st));
        return '<div class="prereq"><span class="self-start">' + b + '</span><span class="t-small">' + e(x.item) + (x.code !== '—' ? ' <span class="muted">' + e(x.code) + '</span>' : '') + '</span><span class="t-meta">' + e(x.src) + '</span></div>';
      }) + when(!p.ai.prereq.length, '<span class="t-small muted">None required by this branch.</span>') + '</section>' +
      '<button type="button" class="btn btn--secondary btn--block" ' + act('notInPoc', 'ask') + '>✦ Ask the copilot about ' + e(p.first) + '</button>' +
      '</aside>';

    var body = state.tab === 'referral' ? referralTab(p, tl) : state.tab === 'docs' ? docsTab(p, tl) : state.tab === 'outputs' ? commsTab(p, tl, oc) : aiTab(p, tl);
    return header + tabs + '<div class="patient">' + aside + '<main class="patient__main" id="main">' + body + '</main></div>';
  }

  /* ---------- AI decision tab ---------- */
  function branchRow(b) {
    var dim = !b.taken;
    return '<div class="branch' + (b.taken ? ' branch--taken' : '') + '">' +
      '<span class="branch__conn" aria-hidden="true"></span>' +
      '<button type="button" class="branch__btn" ' + act('node', b.id) + ' aria-pressed="' + b.on + '">' +
      '<span class="branch__if"><span class="row g-2"><span class="t-label">If</span>' + badge(b.met ? 'success' : 'neutral', (b.met ? '✓ ' : '') + e(b.metTag)) + '</span><span class="branch__cond">' + e(b.cond) + '</span></span>' +
      '<span class="branch__arrow" aria-hidden="true"><span class="branch__line"></span>▶</span>' +
      '<span class="node node--action' + (isDelay(b.act) ? ' node--delay' : '') + (b.on ? ' is-selected' : '') + (dim ? ' is-dim' : '') + '" style="align-self:stretch">' +
      '<span class="node__head"><span class="t-label">Decision + action</span>' + when(b.taken, aiBadge('AI suggestion')) + '</span>' +
      '<span class="t-sub">' + e(b.act) + '</span>' +
      each(b.det, function (d) { return '<span class="node__detail">• ' + e(d) + '</span>'; }) +
      when(b.next.length, '<span class="node__detail strong" style="margin-top:4px">When results return:</span>' + each(b.next, function (n) { return '<span class="node__detail">' + e(n[0]) + ' → ' + e(n[1]) + '</span>'; })) +
      '</span></button></div>';
  }

  function aiTab(p, tl) {
    var fo = tl.focus, hidN = tl.hidden.length;
    return '<section class="card p-5 stack g-3" aria-labelledby="rec-h">' +
      '<div class="row g-2">' + aiBadge('AI suggestion') + '<span class="t-meta">Algorithm: <span class="strong">' + e(tl.pathName) + '</span> · ' + e(D.ALGOS[p.algo].ver) + '</span></div>' +
      '<div class="row g-4 between"><h2 id="rec-h" class="t-title" style="flex:1 1 420px">' + e(tl.headline) + '</h2>' +
      '<button type="button" class="btn btn--primary" ' + act('draftMsg') + '>Draft provider message</button></div>' +
      '<p class="t-body measure">' + e(p.ai.summary) + '</p></section>' +

      '<div class="cols">' +
      '<section class="card cols__main" aria-labelledby="tree-h"><div class="card__head"><h2 id="tree-h" class="t-heading">Decision tree</h2>' +
      '<div class="legend" role="note" aria-label="Legend"><span class="legend__item"><span class="legend__swatch" aria-hidden="true"></span>Referral (trigger)</span><span class="legend__item"><span class="legend__swatch legend__swatch--flow" aria-hidden="true"></span>Pathway</span><span class="legend__item"><span class="legend__swatch legend__swatch--action" aria-hidden="true"></span>Decision + action</span><span class="legend__item"><span class="legend__swatch legend__swatch--delay" aria-hidden="true"></span>Delay</span></div></div>' +
      '<div class="canvas">' +
      when(tl.est, '<div class="node node--action" style="align-self:stretch"><span class="node__head"><span class="t-label">Decision + action</span>' + aiBadge('AI suggestion') + '</span><span class="t-sub">Established patient — skip triage, send to scheduling</span><span class="node__detail">' + e(tl.estText) + '. The pathway below is shown for reference only.</span></div>') +
      '<div class="tree' + (tl.est ? ' tree--faded' : '') + '">' +
      '<button type="button" class="node' + (tl.sel === 'ref' ? ' is-selected' : '') + '" ' + act('node', 'ref') + ' aria-pressed="' + (tl.sel === 'ref') + '" aria-label="Referral received. Show the referral order and clinical question"><span class="t-label">Referral received · ' + e(X.recvLong(p.recv)) + '</span><span class="t-sub">' + e(p.refMd + ' · ' + p.spec) + '</span><span class="node__detail">Asks: “' + e(p.q) + '”</span></button>' +
      '<span class="stem" aria-hidden="true"></span>' +
      '<button type="button" class="node node--path' + (tl.sel === 'path' ? ' is-selected' : '') + '" ' + act('node', 'path') + ' aria-pressed="' + (tl.sel === 'path') + '" aria-label="Pathway: ' + e(tl.pathName) + '. Show why this tree"><span class="t-label">Pathway · ' + e(tl.srcLabel) + '</span><span class="t-heading">' + e(tl.pathName) + '</span><span class="node__detail">From the referral: “' + e(p.ind) + '” · matched on “' + e(tl.pathHit) + '”</span></button>' +
      '<div class="branches">' + each(tl.shown, branchRow) +
      when(hidN, '<div class="branch"><span class="branch__conn" aria-hidden="true"></span><button type="button" class="na-toggle" ' + act('toggleNA') + ' aria-expanded="' + state.showNA + '">' + (state.showNA ? '▾ Hide ' : '▸ Show ') + hidN + ' not applicable branch' + (hidN === 1 ? '' : 'es') + ' — criteria not met</button></div>' + when(state.showNA, each(tl.hidden, branchRow))) +
      '</div></div></div></section>' +

      /* Inspector stays next to the canvas */
      '<aside class="inspector cols__side" aria-labelledby="ev-h"><span class="t-label">Supporting evidence · ' + e(fo.kicker) + '</span>' +
      '<div class="row g-2 start"><h3 id="ev-h" class="t-heading" style="flex:1 1 200px">' + e(fo.title) + '</h3>' + badge(fo.badge === 'MET' ? 'success' : fo.badge === 'NOT MET' ? 'neutral' : 'neutral', e(fo.badge)) + '</div>' +
      when(fo.qText, '<div class="callout"><span class="t-label">Clinical question to answer</span><span class="t-sub">' + e(fo.qText) + '</span></div>') +
      '<p class="t-body divider"><strong>Why:</strong> ' + e(fo.why) + '</p>' +
      when(fo.crit.length, '<div class="stack g-1"><span class="t-label">Criteria from the tree</span>' + each(fo.crit, function (k) { return '<span class="t-small">' + k.mark + ' ' + e(k.t) + '</span>'; }) + '</div>') +
      trendFig(fo.trend) +
      when(fo.evd.length, '<span class="t-label">Supporting documents</span>' + each(fo.evd, function (d) {
        return '<blockquote class="quote"><span class="t-meta">' + e(d.type + ' · ' + d.title + ' · ' + d.date + ' · ' + d.author) + '</span><span class="t-body">' + hlText(d) + '</span></blockquote>';
      })) +
      when(fo.noEvd, '<span class="t-small muted">Taken from structured chart data — no note passage.</span>') +
      '</aside></div>';
  }

  /* ---------- Referral details tab ---------- */
  /* Relevant labs: lab lines from the referral plus the trend the tree used */
  function labsCard(p, tl) {
    return '<section class="card p-4 stack g-3" aria-labelledby="dc-labs"><h2 id="dc-labs" class="t-heading">Relevant labs</h2><div class="stack">' + each(p.labs, function (l) { return '<span class="lab-line">' + e(l) + '</span>'; }) + '</div>' +
      trendFig(tl.trendBranch && tl.trendBranch.trend) + '</section>';
  }
  function referralTab(p, tl) {
    var byId = docsById(p), doc = byId[tl.refDocId] || p.docs[0];
    var fields = [['Referring provider', p.refMd], ['Specialty', p.spec], ['Facility', p.facility], ['Source', p.src + ' referral'], ['Consult type requested', p.type], ['Referral order', p.order]];
    return '<div class="cols"><div class="cols__main stack g-5">' +
      '<section class="card" aria-labelledby="rf-h"><div class="card__head"><h2 id="rf-h" class="t-heading">Referral received · ' + e(X.recvLong(p.recv)) + '</h2>' + badge('neutral', e(p.src)) + '</div>' +
      '<dl class="dl-fields p-4">' + each(fields, function (f) { return '<div class="field"><dt class="t-label">' + e(f[0]) + '</dt><dd class="t-body">' + e(f[1]) + '</dd></div>'; }) + '</dl></section>' +

      '<section class="card p-4 stack g-4" aria-labelledby="rf-q"><div class="callout"><span id="rf-q" class="t-label">Clinical question to answer</span><span class="t-heading">' + e(p.q) + '</span></div>' +
      '<div class="dl-fields"><div class="field"><span class="t-label">Indication</span><span class="t-sub">' + e(p.ind) + '</span></div><div class="field"><span class="t-label">Diagnosis</span><span class="t-body">' + e(p.dx) + '</span></div></div>' +
      '<div class="node node--path row g-3 between" style="align-self:stretch;flex-direction:row"><span class="stack g-1" style="flex:1 1 280px"><span class="t-label">Pathway chosen from this referral</span><span class="t-sub">' + e(tl.pathName + ' · ' + tl.srcLabel) + '</span><span class="node__detail">Matched on “' + e(tl.pathHit) + '”</span></span>' +
      '<button type="button" class="btn btn--tertiary btn--sm" ' + act('goNode', 'path') + '>See in decision tree</button></div>' +
      '<div class="row g-2" role="group" aria-label="Pre-checks"><span class="t-label">Pre-checks</span>' + (tl.est ? badge('warning', 'Established patient — skip triage') : badge('success', '✓ Not an established patient')) + badge('success', '✓ ' + e(tl.srcText)) + '</div></section></div>' +

      '<aside class="inspector cols__side" aria-labelledby="rf-doc"><span class="t-label">Supporting document · from the referring provider</span><h3 id="rf-doc" class="t-heading">' + e(doc.title) + '</h3>' +
      '<span class="t-meta">' + e(doc.type + ' · ' + doc.date + ' · ' + doc.author) + '</span><article class="doc-text">' + hlText(doc) + '</article>' +
      '<span class="t-meta">Highlighted: the passage the platform used to pick the pathway and read the clinical question.</span>' +
      '<div class="row g-2"><button type="button" class="btn btn--secondary btn--sm" ' + act('allDocs', doc.id) + '>All documents (' + p.docs.length + ')</button><button type="button" class="btn btn--tertiary btn--sm" ' + act('notInPoc', 'epic') + '>Open in Epic</button></div></aside></div>';
  }

  /* ---------- Supporting documents tab ---------- */
  function docsTab(p, tl) {
    var all = p.docs.map(function (d) { return Object.assign({ uses: tl.uses[d.id] || [] }, d); });
    var used = all.filter(function (d) { return d.uses.length; });
    var list = state.docFilter === 'used' ? used : state.docFilter === 'unused' ? all.filter(function (d) { return !d.uses.length; }) : all;
    var selId = state.doc && all.some(function (d) { return d.id === state.doc; }) ? state.doc : (list[0] || all[0]).id;
    var doc = all.filter(function (d) { return d.id === selId; })[0];
    var trendByDoc = {}; tl.branches.forEach(function (b) { if (b.trend) b.evd.forEach(function (d) { trendByDoc[d.id] = b.trend; }); });
    var filters = [['all', 'All', all.length], ['used', 'Used by the AI', used.length], ['unused', 'Not used', all.length - used.length]];
    function useBtn(u, cls) { return '<button type="button" class="' + cls + (u.strong ? ' ' + cls + '--strong' : '') + '" ' + act('goNode', u.node) + '>'; }

    return '<div class="cols"><div class="cols__main stack g-5"><section class="card" aria-labelledby="dc-h">' +
      '<div class="card__head"><h2 id="dc-h" class="t-heading">Supporting documents</h2><span class="t-meta">Each document shows where the decision tree used it</span></div>' +
      '<div class="p-4 stack g-3"><div class="row g-2" role="group" aria-label="Filter documents">' + each(filters, function (f) { return '<button type="button" class="filter" aria-pressed="' + (state.docFilter === f[0]) + '" ' + act('docFilter', f[0]) + '>' + e(f[1]) + ' <span class="count">' + f[2] + '</span></button>'; }) + '</div>' +
      each(list, function (d) {
        return '<div class="doc-card' + (d.id === selId ? ' is-selected' : '') + '"><button type="button" class="doc-card__pick" ' + act('doc', d.id) + ' aria-pressed="' + (d.id === selId) + '">' +
          '<span class="row g-2">' + badge('neutral', e(d.type)) + '<span class="t-meta">' + e(d.date + ' · ' + d.author) + '</span></span><span class="t-sub">' + e(d.title) + '</span><span class="t-small muted">“' + e(d.hl) + '”</span></button>' +
          '<div class="row g-2"><span class="t-label">Used in the tree</span>' + each(d.uses, function (u) { return useBtn(u, 'chip-link') + e(u.label) + ' →</button>'; }) + when(!d.uses.length, '<span class="t-meta">Not used by the AI</span>') + '</div></div>';
      }) + when(!list.length, '<p class="t-small muted">No documents in this filter.</p>') + '</div></section>' + labsCard(p, tl) + '</div>' +

      '<aside class="inspector cols__side" aria-labelledby="dc-v"><span class="t-label">Document · ' + e(doc.type) + '</span><h3 id="dc-v" class="t-heading">' + e(doc.title) + '</h3><span class="t-meta">' + e(doc.date + ' · ' + doc.author) + '</span>' +
      '<article class="doc-text">' + hlText(doc) + '</article>' + trendFig(trendByDoc[doc.id]) +
      '<div class="stack g-2 divider"><span class="t-label">Why it’s highlighted</span>' + each(doc.uses, function (u) { return useBtn(u, 'why-link') + e(u.why) + ' →</button>'; }) +
      when(!doc.uses.length, '<span class="t-small muted">The AI did not use this document for the decision.</span>') + '</div>' +
      '<button type="button" class="btn btn--tertiary btn--sm self-start" ' + act('notInPoc', 'epic') + '>Open in Epic</button></aside></div>';
  }

  /* ---------- Communications tab (message editor) ---------- */
  function commsTab(p, tl, oc) {
    var o = oc.out;
    /* Shows on hover or keyboard focus (CSS); a click pins it open */
    var tip = '<span class="tip' + (oc.tipPinned ? ' is-pinned' : '') + '"><button type="button" id="tip-btn" class="tip-btn" ' + act('tipToggle') + ' aria-expanded="' + oc.tipPinned + '" aria-describedby="tip">ⓘ Built from the decision</button>' +
      '<div role="tooltip" id="tip" class="tooltip"><span class="t-label">Built from the decision</span>' + decisionCard(oc) +
      when(oc.missing.length, '<div class="stack g-1"><span class="t-label">Labs requested</span>' + each(oc.missing, function (x) { return '<span class="t-small">' + e(x.item) + (x.code !== '—' ? ' <span class="muted">' + e(x.code) + '</span>' : '') + '</span>'; }) + '</div>') +
      '<button type="button" class="link t-small self-start" ' + act('goNode', tl.taken ? tl.taken.id : 'path') + '>See it in the decision tree →</button></div></span>';

    var picker = '<div class="picker">' +
      '<div class="field" style="flex:1 1 340px"><label for="comms-pick" class="t-label">What do you want to draft?</label><select id="comms-pick" class="select" data-input="pick"><option value="">Choose a communication…</option>' +
      each(oc.outs, function (x) { return '<option value="' + x.id + '"' + (oc.pick === x.id ? ' selected' : '') + '>' + e(x.label + ' — to ' + x.to) + '</option>'; }) + '</select></div>' +
      (oc.opts.length
        ? '<div class="field" style="flex:1 1 220px"><label for="comms-addr" class="t-label">Address to · routed providers</label><select id="comms-addr" class="select" data-input="addr">' +
          each(oc.opts, function (n, i) { return '<option value="' + e(n) + '"' + (oc.addr === n ? ' selected' : '') + '>Dr. ' + e(n) + (i === 0 ? ' · 1st choice' : '') + '</option>'; }) + '</select></div>'
        : '<span class="t-small muted" style="flex:1 1 200px;align-self:center">No provider routing for this decision</span>') +
      '<div class="field" style="flex:1 1 240px"><span class="t-label">✦ Suggested next</span><button type="button" class="btn btn--tertiary self-start" style="margin-left:-12px" ' + act('pick', oc.sug.id) + '>' + e(oc.sug.label + ' → ' + oc.sug.to) + '</button></div></div>';

    var draft = !o
      ? '<div class="draft-empty"><span class="t-heading">Pick a communication to draft</span><span class="t-small muted" style="max-width:520px">The AI drafts it from the decision, the referral and the labs. You review it, edit if needed, and copy it into Epic.</span></div>'
      : '<article class="editor" aria-label="Draft: ' + e(o.label) + '">' +
        /* metadata above the toolbar and the editable body */
        '<div class="editor__meta"><span class="t-sub">' + e(o.label) + '</span><span class="t-meta">' + e(o.meta) + '</span><span class="t-meta">→ ' + e(o.dest) + '</span></div>' +
        '<div class="editor__bar">' + aiBadge('AI draft — review before charting') + '<span class="t-meta" role="status">' + (o.edited ? 'Edited · kept for this session' : 'Unedited AI draft') + '</span><span class="grow"></span>' +
        when(o.edited, '<button type="button" class="btn btn--danger btn--sm" ' + act('resetDraft', o.key) + '>Discard edits</button>') +
        '<button type="button" class="btn btn--secondary btn--sm" ' + act('toggleEdit') + '>' + (state.editing ? 'Done editing' : 'Edit') + '</button>' +
        '<button type="button" class="btn btn--primary btn--sm" ' + act('copyDraft', o.id) + '>Copy for Epic</button></div>' +
        '<div class="editor__body">' +
        (state.editing
          ? '<label class="sr" for="draft-edit">Edit draft</label><textarea id="draft-edit" class="editor__edit" data-input="edit" data-arg="' + e(o.key) + '">' + e(o.text) + '</textarea>'
          : o.edited
            ? '<pre class="editor__plain">' + e(o.text) + '</pre>'
            : '<div class="editor__title"><h3 class="t-title">' + e(o.title) + '</h3></div>' +
              each(o.sections, function (x) { return '<section class="editor__section stack g-1"><h4>' + e(x.h) + '</h4><p>' + e(x.p) + '</p></section>'; })) +
        '</div><div class="editor__foot"><span class="t-label">Drafted from</span>' +
        each(oc.from, function (u) { return '<button type="button" class="chip-link' + (u.strong ? ' chip-link--strong' : '') + '" ' + act('goNode', u.node) + '>' + e(u.label) + ' →</button>'; }) + '</div></article>';

    return '<section class="card" aria-labelledby="ot-h">' +
      '<div class="card__head"><div class="comms-head"><h2 id="ot-h" class="t-heading">Communications</h2>' + tip + '</div><span class="t-meta">Drafted from the decision · review, edit and copy into Epic</span></div>' +
      '<div class="p-4 stack g-4">' + picker + draft + '</div></section>';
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

    root.innerHTML = '<div class="shell">' + rail() + '<div class="workspace">' + notice() + (state.view === 'patient' ? patientView() : listView()) + '</div></div>' +
      exportDialog() + when(state.toast, '<div class="toast" role="status">' + e(state.toast) + '</div>');
    document.title = (state.view === 'patient' ? patient(state.pid).last + ' · ' : '') + 'Hematology Triage Copilot';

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
    setState({ view: 'patient', pid: id, tab: tab || 'ai', doc: '', docFilter: 'all', editing: false, tipPinned: false });
  }
  function goNode(node) { setState(Object.assign({ tab: 'ai' }, put('tnode', state.pid, node))); }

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
    back: function () { setState({ view: 'list' }); },
    open: function (id) { openPatient(id); },
    next: function () {
      var rows = viewRows(), i = rows.map(function (r) { return r.id; }).indexOf(state.pid);
      if (i >= 0 && i < rows.length - 1) openPatient(rows[i + 1].id, state.tab);
    },
    agree: function (id) { var p = patient(id); setState(put('dec', id, p.ai.d)); toast(p.last + ', ' + p.first + ': decision set to the AI suggestion'); },
    send: function (id) { var p = patient(id); setState(put('status', id, 'Sent to Scheduling')); toast(p.last + ', ' + p.first + ' → Sent to Scheduling'); },
    clearSel: function () { setState({ sel: {} }); },
    exportOpen: function () { setState({ exp: true, scope: 'view' }); var c = document.getElementById('exp-close'); if (c) c.focus(); },
    exportOptions: function () { setState({ exp: true, scope: 'sel' }); var c = document.getElementById('exp-close'); if (c) c.focus(); },
    quickView: function () { exportCsv(viewRows(), 'view'); },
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
    goNode: goNode,
    toggleNA: function () { setState({ showNA: !state.showNA }); },
    draftMsg: function () { setState(Object.assign({ tab: 'outputs', editing: false }, put('pick', state.pid, 'ref'))); },
    allDocs: function (id) { setState({ tab: 'docs', doc: id, docFilter: 'all' }); },
    docFilter: function (k) { setState({ docFilter: k }); },
    doc: function (id) { setState({ doc: id }); },
    tipToggle: function () { setState({ tipPinned: !state.tipPinned }); },
    pick: function (id) { setState(Object.assign({ editing: false }, put('pick', state.pid, id))); },
    toggleEdit: function () { setState({ editing: !state.editing }); },
    resetDraft: function (key) { var ed = Object.assign({}, state.edits); delete ed[key]; setState({ edits: ed, editing: false }); },
    copyDraft: function (id) {
      var p = patient(state.pid), oc = commsModel(p, treeModel(p)), o = oc.outs.filter(function (x) { return x.id === id; })[0];
      copyText(o.text, o.edited ? X.textToHtml(o.text) : X.toHtml(o)).then(function (ok) {
        toast(ok ? 'Copied “' + o.label + '” — paste into ' + o.dest : 'Clipboard blocked by the browser');
      });
    },
    notInPoc: function (k) { toast(NOT_IN_POC[k]); }
  };

  var INPUTS = {
    q: function (v) { setState(state.view === 'patient' ? { q: v, view: 'list' } : { q: v }); },
    stage: function (v) { setState({ stage: v }); },
    recvF: function (v) { setState({ recvF: v }); },
    recvOn: function (v) { setState({ recvOn: v }); },
    urgOnly: function (v, el) { setState({ urgOnly: el.checked }); },
    sel: function (v, el, id) { setState(put('sel', id, el.checked)); },
    selAll: function (v, el) {
      var o = {};
      if (el.checked) viewRows().forEach(function (r) { o[r.id] = true; });
      setState({ sel: o });
    },
    status: function (v, el, id) {
      var p = patient(id);
      setState(put('status', id, v));
      toast(state.view === 'patient' ? 'Triage status → ' + v : p.last + ', ' + p.first + ' → ' + v);
    },
    pick: function (v) { setState(Object.assign({ editing: false }, put('pick', state.pid, v))); },
    addr: function (v) { setState(put('addrs', state.pid, v)); },
    edit: function (v, el, key) { setState(put('edits', key, v)); },
    scope: function (v) { setState({ scope: v }); },
    col: function (v, el, i) { var a = state.cols.slice(); a[+i] = el.checked; setState({ cols: a }); }
  };

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled) return;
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
  root.addEventListener('change', onInput);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.tip')) document.activeElement.blur();
    if (state.exp) setState({ exp: false });
    else if (state.tipPinned) setState({ tipPinned: false });
    else if (state.editing) setState({ editing: false });
  });

  /* ================= routing: #/  ·  #/patient/<id>/<tab> ================= */
  function hashFor() { return state.view === 'patient' ? '#/patient/' + state.pid + '/' + state.tab : '#/'; }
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
    } else setState({ view: 'list' });
    routing = false;
  }
  window.addEventListener('popstate', readHash);
  window.addEventListener('hashchange', readHash);

  render();
  readHash();
})();
