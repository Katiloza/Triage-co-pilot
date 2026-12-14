/* Rules engine for the Hematology Triage Copilot POC.
 *
 * 1. Pick the pathway (tree) from the referral reason, clinical question and diagnosis.
 * 2. Pick the internal or external version of that tree from the referral source.
 * 3. Walk the branches in priority order; the first branch whose criteria are met decides.
 *
 * Trees follow the decision-tree PDF. FACTS stand in for the structured chart data
 * the backend will supply. Nothing here writes anywhere.
 */
window.HT_RULES = (function () {
  /* Structured chart facts per test patient (what the backend supplies) */
  var FACTS = {
    ramirez: { src: 'Internal', est: false, plt: 38, pltDate: '11/25', itp: false, onc: false, bleed: false, ev: { order: 'd1', note: 'd2', plt: 'd3', smear: 'd4' } },
    ahmed: { src: 'External', est: false, plt: 24, pltDate: '11/30', itp: true, petechiae: true, spleen: false, isolated: true, clumping: false, onc: false, ev: { order: 'd1', note: 'd1', plt: 'd2', smear: 'd2' } },
    larsen: { src: 'Internal', est: false, plt: 92, pltDate: '11/20', itp: false, onc: false, bleed: false, ev: { order: 'd1', note: 'd1', plt: 'd1' } },
    abbott: { src: 'Internal', est: true, estWhy: 'Hematology visit 10/2026 with Dr. Harris', plt: 96, pltDate: '11/30', itp: true, petechiae: false, spleen: false, isolated: true, clumping: false, ev: { order: 'd1', note: 'd1', plt: 'd1' } },
    nguyen: { src: 'Internal', est: false, malignant: false, age: 66, cbc: { anc: 4.3, eos: 0.2, mono: 0.6, baso: 0.05, alc: 6.2 }, cbcDate: '11/28', flow: null, ev: { order: 'd1', cbc: 'd2' } },
    brennan: { src: 'Internal', est: false, malignant: false, age: 49, cbc: { anc: 11.0, eos: 0.1, mono: 0.5, baso: 0.03, alc: 2.0 }, cbcDate: '11/24', flow: null, ev: { order: 'd1', cbc: 'd1' } },
    okafor: { src: 'Internal', est: false, malignant: false, age: 62, cbc: { anc: 6.1, eos: 0.2, mono: 0.7, baso: 0.4, alc: 2.2 }, cbcDate: '11/22', flow: null, ev: { order: 'd1', cbc: 'd1' } },
    haddad: { src: 'External', est: false, malignant: false, age: 44, cbc: { anc: 8.4, eos: 0.2, mono: 0.6, baso: 0.05, alc: 2.4 }, cbcDate: '11/18', flow: null, ev: { order: 'd1', cbc: 'd1' } },
    castillo: { src: 'Internal', est: false, thrombophilia: false, apsPos: 0, refillsOnly: false, lengthQ: true, vte: 'Unprovoked PE 11/10/2026', testingQ: true, ev: { order: 'd1', imaging: 'd2' } },
    whitfield: { src: 'Internal', est: false, thrombophilia: false, apsPos: 0, refillsOnly: true, lengthQ: false, vte: 'DVT 2024, on apixaban', testingQ: false, ev: { order: 'd1' } },
    torres: { src: 'Internal', est: false, thrombophilia: false, apsPos: 1, apsDetail: 'Lupus anticoagulant positive 10/02/2026', refillsOnly: false, lengthQ: false, vte: null, testingQ: false, ev: { order: 'd1', aps: 'd2' } }
  };
  var ULN = { anc: 7.0, eos: 0.5, mono: 1.0, baso: 0.2, alc: 3.1 };
  function ext(f) { return f.src === 'External'; }
  function ids() { return Array.prototype.slice.call(arguments).filter(Boolean); }
  function cbc(f, k, name) { var v = f.cbc[k]; return name + ' ' + v + (v > ULN[k] ? ' — above ' : ' — within ') + 'upper limit ' + ULN[k] + ' (' + f.cbcDate + ')'; }

  /* Which pathway: decided from the referral reason + the referring provider's question */
  var PATHS = [
    { id: 'itp', name: 'Immune thrombocytopenia (ITP)', re: /\bITP\b|immune thrombocytop/i },
    { id: 'thrombo', name: 'Thrombocytopenia', re: /thrombocytop|platelet|\bPLT\b/i },
    { id: 'leuko', name: 'Leukocytosis', re: /leukocyt|lymphocyt|neutrophil|basophil|eosinophil|monocyt|\bWBC\b/i },
    { id: 'clot', name: 'Clotting disorder', re: /\bAPS\b|antiphospholipid|lupus anticoag|\bPE\b|\bDVT\b|thromb(osis|ophilia)|apixaban|eliquis|anticoag/i }
  ];
  function pathwayOf(p) {
    var text = p.ind + ' · ' + p.q + ' · ' + p.dx;
    for (var i = 0; i < PATHS.length; i++) {
      var m = text.match(PATHS[i].re);
      if (m) return { id: PATHS[i].id, name: PATHS[i].name, hit: m[0] };
    }
    return { id: 'unclear', name: 'Indication unclear', hit: '' };
  }

  /* Trees, as in the decision-tree PDF: each branch = criteria (evidence) → decision + action */
  var TREES = {
    itp: { pdf: 'PDF p.10 (ITP) · p.14 (external)', criteria: ['Petechiae and purpura', 'Without splenomegaly', 'Isolated thrombocytopenia', 'Peripheral smear negative for clumping', 'PLT < 30 = urgent'],
      both: [
        { id: 'itp_u', cond: 'PLT < 30', act: 'Accept F2F — urgent', det: ['1st: Dr. Harris or Dr. Shah', '2nd: Dr. Padrnos or Dr. Northfelt', 'No Kusne'], short: 'F2F · urgent', rule: 'ITP · PLT < 30 = urgent', eff: 'Externals open 10/20/2025',
          test: function (f) { return { met: f.plt < 30, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt, f.ev.note) }; } },
        { id: 'itp_r', cond: 'PLT ≥ 30', act: 'Accept F2F', det: ['1st: Dr. Harris or Dr. Shah', '2nd: Dr. Padrnos or Dr. Northfelt', 'No Kusne'], short: 'F2F', rule: 'ITP · F2F', eff: 'Externals open 10/20/2025',
          test: function (f) { return { met: f.plt >= 30, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt) }; } }] },
    thrombo: { pdf: 'PDF p.4 (internal) · p.14 (external)', criteria: [],
      int: [
        { id: 't_50', cond: 'PLT < 50', act: 'Triage with MD — Dr. Padrnos', det: ['By info request', 'Hold scheduling until MD triage'], short: 'MD triage', rule: 'Thrombocytopenia · internal · PLT < 50', eff: 'Current rule', urgent: true,
          test: function (f) { return { met: f.plt < 50, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt, f.ev.smear) }; } },
        { id: 't_onc', cond: 'PLT < 150, oncology-related (chemo or radiation), no bleeding or clotting', act: 'Schedule F2F with Dr. Kusne', det: ['Research cytopenias (12/17/2025)'], short: 'F2F · Kusne', rule: 'Thrombocytopenia · internal · oncology-related', eff: 'Effective 12/17/2025',
          test: function (f) { return { met: f.plt < 150 && !!f.onc && !f.bleed, v: f.onc ? 'Chemo or radiation documented' : 'No chemo or radiation in history or medication list', ev: ids(f.ev.note) }; } },
        { id: 't_150', cond: 'PLT 50–150', act: 'Accept F2F', det: ['Dr. Shah, Harris, Northfelt or Padrnos'], short: 'F2F', rule: 'Thrombocytopenia · internal · PLT 50–150', eff: 'Effective 10/14/2025',
          test: function (f) { return { met: f.plt >= 50 && f.plt < 150, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt) }; } }],
      ext: [
        { id: 'te_itp', cond: 'ITP suspected', act: 'Follow the ITP pathway', det: ['F2F with Harris or Shah'], short: 'ITP pathway', rule: 'Thrombocytopenia · external · ITP', eff: 'Externals open 10/20/2025',
          test: function (f) { return { met: !!f.itp, v: f.itp ? 'ITP features documented' : 'No ITP features', ev: ids(f.ev.note) }; } },
        { id: 'te_50', cond: 'Not ITP, PLT < 50', act: 'Accept F2F', det: ['Dr. Shah or Dr. Harris'], short: 'F2F', rule: 'Thrombocytopenia · external · PLT < 50', eff: 'Current rule',
          test: function (f) { return { met: !f.itp && f.plt < 50, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt) }; } },
        { id: 'te_k', cond: 'Not ITP, other', act: 'Accept F2F with Dr. Kusne', det: ['Externals reopened for cytopenias 01/13/2026'], short: 'F2F · Kusne', rule: 'Thrombocytopenia · external · non-ITP', eff: 'Effective 01/13/2026',
          test: function (f) { return { met: !f.itp && f.plt >= 50, v: 'PLT ' + f.plt + ' ×10⁹/L on ' + f.pltDate, ev: ids(f.ev.plt) }; } }] },
    leuko: { pdf: 'PDF p.5 (internal) · p.15 (external)', criteria: [],
      int: [
        { id: 'l_neu', cond: 'Neutrophilia', act: 'eConsult', det: ['Labs: repeat CBC w/diff and smear within 1 week'], short: 'eConsult', rule: 'Leukocytosis · neutrophilia', eff: 'Current rule (offer F2F per 02/25/2026)',
          test: function (f) { return { met: f.cbc.anc > ULN.anc, v: cbc(f, 'anc', 'ANC'), ev: ids(f.ev.cbc) }; } },
        { id: 'l_eos', cond: 'Eosinophilia', act: 'Accept F2F', det: [], short: 'F2F', rule: 'Leukocytosis · eosinophilia', eff: 'Current rule',
          test: function (f) { return { met: f.cbc.eos > ULN.eos, v: cbc(f, 'eos', 'Eosinophils'), ev: ids(f.ev.cbc) }; } },
        { id: 'l_baso', cond: 'Basophilia', act: 'Delay triage — labs first', det: ['Repeat CBC w/diff and smear within 1 week', 'Age > 50: add BCR/ABL1 reflex, qual/quant (LAB105254)'], short: 'Delay · labs', rule: 'Leukocytosis · basophilia', eff: 'Current rule',
          next: [['Abnormal BCR/ABL', 'Reroute to MPN team'], ['Normal', 'eConsult']],
          test: function (f) { return { met: f.cbc.baso > ULN.baso, v: cbc(f, 'baso', 'Basophils') + ' · age ' + f.age, ev: ids(f.ev.cbc) }; } },
        { id: 'l_mono', cond: 'Monocytosis', act: 'Accept F2F', det: ['Labs: repeat CBC w/diff and smear within 1 week of appointment'], short: 'F2F', rule: 'Leukocytosis · monocytosis', eff: 'Current rule',
          test: function (f) { return { met: f.cbc.mono > ULN.mono, v: cbc(f, 'mono', 'Monocytes'), ev: ids(f.ev.cbc) }; } },
        { id: 'l_lym', cond: 'Lymphocytosis', act: 'Delay triage — flow cytometry first', det: ['Need flow cytometry for routing'], short: 'Delay · flow', rule: 'Leukocytosis · lymphocytosis', eff: 'Current rule',
          next: [['Flow WNL', 'Accept F2F with any classic provider'], ['Flow abnormal', 'Reroute to malignant heme · inform referring, no patient message']],
          test: function (f) { return { met: f.cbc.alc > ULN.alc, v: cbc(f, 'alc', 'Lymphocytes') + (f.flow ? ' · flow ' + f.flow : ' · no flow cytometry on file'), ev: ids(f.ev.cbc) }; } },
        { id: 'l_unc', cond: 'Cell line unclear', act: 'Defer triage — ask referring which cell line', det: [], short: 'Defer', rule: 'Leukocytosis · ask which cell line', eff: 'Current rule',
          test: function (f) { var any = Object.keys(ULN).some(function (k) { return f.cbc[k] > ULN[k]; }); return { met: !any, v: any ? 'An elevated line is identified' : 'No line above its upper limit', ev: ids(f.ev.cbc) }; } }],
      ext: [
        { id: 'le_mal', cond: 'Malignant heme diagnosis', act: 'Reroute to malignant heme, if possible', det: [], short: 'Reroute', rule: 'Leukocytosis · external · malignant', eff: 'Effective 10/20/2025',
          test: function (f) { return { met: !!f.malignant, v: f.malignant ? 'Malignant diagnosis documented' : 'No malignant diagnosis in referral or records', ev: ids(f.ev.order) }; } },
        { id: 'le_ben', cond: 'Benign heme', act: 'Decline due to capacity', det: ['Leukocytosis closed to externals 10/20/2025'], short: 'Decline', rule: 'Leukocytosis · external · benign', eff: 'Effective 10/20/2025',
          test: function (f) { return { met: !f.malignant, v: 'Benign — ' + cbc(f, 'anc', 'ANC'), ev: ids(f.ev.order, f.ev.cbc) }; } }] },
    clot: { pdf: 'PDF p.7 (internal) · p.13–14 (external)', criteria: [],
      int: [
        { id: 'c_thph', cond: 'Diagnosed protein C/S or antithrombin deficiency, Factor V Leiden, or prothrombin mutation', act: 'F2F with classic', det: ['Needs records of testing', 'No Kusne'], short: 'F2F', rule: 'Clotting · diagnosed thrombophilia', eff: 'Current rule',
          test: function (f) { return { met: !!f.thrombophilia, v: f.thrombophilia ? 'Thrombophilia diagnosis on file' : 'No thrombophilia diagnosis on file', ev: ids(f.ev.order) }; } },
        { id: 'c_aps2', cond: 'APS · diagnosed with 2 positive tests ≥ 12 weeks apart', act: 'F2F, preferably Dr. Shah', det: ['Next available', 'Needs records', 'No Kusne'], short: 'F2F', rule: 'APS · diagnosed', eff: 'Current rule',
          test: function (f) { return { met: f.apsPos >= 2, v: f.apsPos ? f.apsPos + ' positive test' + (f.apsPos > 1 ? 's' : '') + (f.apsDetail ? ': ' + f.apsDetail : '') : 'No antiphospholipid testing', ev: ids(f.ev.aps) }; } },
        { id: 'c_aps1', cond: 'APS · undiagnosed, or one initial test positive', act: 'Accept F2F — after repeat labs', det: ['Labs 12 weeks after initial test; consult ~2 weeks later', 'APS labs: CBC w/diff, β2-glycoprotein 1 IgG & IgM, lupus anticoagulant panel, phospholipid IgG & IgM', 'Preferably Dr. Shah'], short: 'F2F · timed', rule: 'APS · one positive', eff: 'Current rule',
          test: function (f) { return { met: f.apsPos === 1, v: f.apsPos === 1 ? f.apsDetail : 'No antiphospholipid testing', ev: ids(f.ev.aps, f.ev.order) }; } },
        { id: 'c_ref', cond: 'Anticoagulation management and refills', act: 'Decline — recommend PCP', det: ['Team has no capacity to manage anticoagulation'], short: 'Decline', rule: 'Clotting · anticoagulation management', eff: 'Current rule',
          test: function (f) { return { met: !!f.refillsOnly, v: f.refillsOnly ? 'Referral asks to take over refills' : 'Not a refill request', ev: ids(f.ev.order) }; } },
        { id: 'c_pe', cond: 'PE/DVT · provoked, unprovoked or unclear; heme input on length of therapy or cause', act: 'F2F with classic, non-urgent', det: ['1–2 months from the event', 'No Kusne'], short: 'F2F · 1–2 mo', rule: 'Clotting · PE/DVT', eff: 'Effective 10/14/2025',
          test: function (f) { return { met: !!f.vte && !!f.lengthQ, v: f.vte ? f.vte + (f.lengthQ ? ' · asks about length of therapy and cause' : '') : 'No PE/DVT documented', ev: ids(f.ev.order, f.ev.imaging) }; } },
        { id: 'c_test', cond: 'Clinical question: thrombophilia testing or possible coag disorder', act: 'Accept F2F', det: [], short: 'F2F', rule: 'Clotting · testing question', eff: 'Current rule',
          test: function (f) { return { met: !!f.testingQ, v: f.testingQ ? 'Referral asks about thrombophilia work-up' : 'No testing question', ev: ids(f.ev.order) }; } }],
      ext: [
        { id: 'ce_aps', cond: 'Confirmed APS (2 sets of labs and a thrombotic event)', act: 'F2F with Dr. Shah', det: [], short: 'F2F', rule: 'APS · external · confirmed', eff: 'Current rule',
          test: function (f) { return { met: f.apsPos >= 2 && !!f.vte, v: f.apsPos + ' positive tests', ev: ids(f.ev.aps) }; } },
        { id: 'ce_ref', cond: 'Eliquis management, needs refills', act: 'Set expectations — PCP manages refills', det: ['Possible one-time visit', 'Document in a portal message to the patient'], short: 'F2F · one-time', rule: 'Thrombosis · external · refills', eff: 'Effective 02/10/2026',
          test: function (f) { return { met: !!f.refillsOnly, v: f.refillsOnly ? 'Asks for refills' : 'Not a refill request', ev: ids(f.ev.order) }; } },
        { id: 'ce_hx', cond: 'Recurrent DVT/PE, thrombophilia, Factor V or prothrombin mutation', act: 'F2F for possible coag disorder or length of therapy', det: [], short: 'F2F', rule: 'Thrombosis · external', eff: 'Effective 01/13/2026',
          test: function (f) { return { met: !!f.vte || !!f.thrombophilia, v: f.vte || 'No event documented', ev: ids(f.ev.order, f.ev.imaging) }; } }] }
  };

  var TREND = {
    ramirez: { node: 't_50', label: 'Platelets', unit: '×10⁹/L', thr: 50, max: 160, thrLabel: 'PLT < 50', pts: [['06/02', 142], ['09/14', 88], ['11/04', 41], ['11/25', 38]] },
    ahmed: { node: 'itp_u', label: 'Platelets', unit: '×10⁹/L', thr: 30, max: 160, thrLabel: 'ITP urgent if PLT < 30', pts: [['11/30', 24]] },
    larsen: { node: 't_150', label: 'Platelets', unit: '×10⁹/L', thr: 50, max: 160, thrLabel: 'PLT < 50 line', pts: [['05/12', 101], ['11/20', 92]] },
    nguyen: { node: 'l_lym', label: 'Lymphocytes, absolute', unit: '×10⁹/L', thr: 3.1, max: 7, above: true, thrLabel: 'upper limit 3.1', pts: [['11/28', 6.2]] },
    okafor: { node: 'l_baso', label: 'Basophils, absolute', unit: '×10⁹/L', thr: 0.2, max: 0.5, above: true, thrLabel: 'upper limit 0.2', pts: [['11/22', 0.4]] },
    brennan: { node: 'l_neu', label: 'Neutrophils, absolute', unit: '×10⁹/L', thr: 7.0, max: 12, above: true, thrLabel: 'upper limit 7.0', pts: [['11/24', 11.0]] }
  };
  function trendOf(pid, id) {
    var t = TREND[pid]; if (!t || t.node !== id) return null;
    var H = 100;
    return { label: t.label, unit: t.unit, thrLabel: t.thrLabel, thrY: Math.round(t.thr / t.max * H),
      bars: t.pts.map(function (p) { var hit = t.above ? p[1] > t.thr : p[1] < t.thr; return { d: p[0], v: String(p[1]), h: Math.max(4, Math.round(p[1] / t.max * H)), fill: hit ? '#333333' : '#BBBBBB' }; }),
      alt: t.label + ' ' + t.pts.map(function (p) { return p[0] + ': ' + p[1]; }).join(', ') + '; ' + t.thrLabel };
  }

  function evaluate(p) {
    var f = FACTS[p.id], path = pathwayOf(p), T = TREES[path.id];
    var branches = T ? (T.both || (ext(f) ? T.ext : T.int)) : [];
    var results = branches.map(function (b) { return b.test(f); });
    var taken = -1;
    if (!f.est) results.forEach(function (r, i) { if (taken < 0 && r.met) taken = i; });
    var b = taken >= 0 ? branches[taken] : null;
    var outcome = f.est ? 'Established patient — skip triage, send to scheduling' : b ? b.act + (b.det.length ? ' · ' + b.det[0] : '') : 'Accept F2F, next available (indication unclear)';
    return { f: f, path: path, T: T, branches: branches, results: results, taken: taken, outcome: outcome,
      short: f.est ? 'Established' : b ? b.short : 'F2F', rule: f.est ? 'Cross-cutting · established patients skip triage' : b ? b.rule + ' · ' + b.eff : 'Indication or method unclear → accept F2F' };
  }

  /* Providers the communication can be addressed to, from the routing and exclusions */
  var PROVIDERS = ['Harris', 'Shah', 'Padrnos', 'Northfelt', 'Kusne'];
  function providerOptions(p) {
    var re = new RegExp(PROVIDERS.join('|'), 'g');
    var text = p.ai.providers.join(' ') + (p.ai.sched ? ' ' + p.ai.sched.prov : '');
    var bad = (p.ai.excl + ' ' + (p.ai.sched ? p.ai.sched.prov : '')).match(new RegExp('No (' + PROVIDERS.join('|') + ')', 'g')) || [];
    var out = [];
    (text.match(re) || []).forEach(function (n) { if (out.indexOf(n) < 0 && bad.indexOf('No ' + n) < 0) out.push(n); });
    if (!out.length && /classic/i.test(text)) out = ['Harris', 'Shah', 'Padrnos', 'Northfelt'];
    return out;
  }

  /* Short label for the consult list ("MD triage", "F2F · urgent", …) */
  function shortLabel(p) { return FACTS[p.id] ? evaluate(p).short : p.ai.short; }

  return { evaluate: evaluate, trendOf: trendOf, providerOptions: providerOptions, providers: PROVIDERS, shortLabel: shortLabel, isExternal: ext };
})();
