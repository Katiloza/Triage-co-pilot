/* Drafts for the Communications tab: the triage note and two info requests.
 * Everything is drafted from the decision, the referral and the labs; the nurse
 * reviews, edits and copies it into Epic. Also: CSV export helpers. */
window.HT_DRAFTS = (function () {
  var D = window.HT_DATA;
  var SIGN = '\n\n[Triager name], RN\nHematology Triage';

  function decisionLabel(id) {
    for (var i = 0; i < D.DECISIONS.length; i++) if (D.DECISIONS[i].id === id) return D.DECISIONS[i].l;
    return '';
  }
  function recvLong(iso) { return iso.slice(5, 7) + '/' + iso.slice(8, 10) + '/' + iso.slice(0, 4); }
  function todayLong() { return recvLong(D.TODAY_ISO); }

  /* p: patient · dec: triage decision id ('' if not set) · addr: routed provider surname ('' if none) */
  function outputs(p, dec, addr) {
    var name = p.first + ' ' + p.last, d = p.ai.d;
    var refName = /NP$|PA$/.test(p.refMd) ? p.refMd.split(',')[0] : 'Dr. ' + p.refMd.split(',')[0].split(' ').pop();
    var her = p.sex === 'F' ? 'her' : 'his', she = p.sex === 'F' ? 'she' : 'he', herObj = p.sex === 'F' ? 'her' : 'him';
    var dl = dec ? decisionLabel(dec) : '';
    var decText = dl ? dl + (dec === p.ai.d ? ' (matches AI suggestion)' : ' (AI suggested: ' + p.ai.label + ')') : 'Not set yet. AI suggests: ' + p.ai.label;
    var mdIr = d === 'md' && p.ai.irs.length ? p.ai.irs[0] : null;
    var refIr = d !== 'md' && p.ai.irs.length ? p.ai.irs[0] : null;
    var algo = D.ALGOS[p.algo];

    /* Triage note — the formal triage record (info request note) */
    var noteSections = [
      { h: 'Triage decision', p: decText },
      { h: 'Reason for referral', p: p.ind + '. ' + p.src + ' referral from ' + p.refMd + ' (' + p.spec + '), received ' + recvLong(p.recv) + '.' },
      { h: 'Clinical question', p: p.q },
      { h: 'Referring provider’s last note', p: p.lastNote },
      { h: 'Relevant labs', p: p.labs.join('\n') },
      { h: 'Algorithm', p: algo.name + ' — ' + p.ai.rule + ' (' + algo.ver + ')' },
      { h: 'Plan', p: p.ai.plan }];
    if (mdIr) noteSections.push({ h: 'MD triage request — ' + mdIr.to, p: mdIr.body });
    noteSections.push({ h: 'Triaged by', p: '[Triager name], RN' });
    var list = [{ id: 'note', label: 'Triage note', to: 'Chart (info request note)', dest: 'Epic › Info request note',
      title: 'Hematology Triage Note', meta: name + ' · MRN ' + p.mrn + ' · ' + todayLong(), sections: noteSections }];

    /* Info request 1 · referring office */
    var ref;
    if (p.ai.decline) ref = { title: 'Hematology referral not accepted — ' + name, sections: [{ h: 'Message', p: refName + ',\n\nThank you for referring ' + name + '. ' + p.ai.decline.reason + '\n\nRecommended instead: ' + p.ai.decline.instead + SIGN }] };
    else if (refIr) ref = { title: refIr.subj, sections: [{ h: 'Message', p: refIr.body }] };
    else if (d === 'md') ref = { title: 'Referral received, under hematologist review — ' + name, sections: [{ h: 'Message', p: refName + ',\n\nThank you for referring ' + name + '. Because of the ' + (p.urg || 'findings') + ', ' + her + ' referral is being reviewed by a hematologist today. We will send the triage decision and any labs needed before the visit.\n\nIf ' + she + ' develops new bleeding in the meantime, please direct ' + herObj + ' to the emergency department.' + SIGN }] };
    else if (p.est) ref = { title: 'Established hematology patient — ' + name, sections: [{ h: 'Message', p: refName + ',\n\n' + name + ' is an established hematology patient, so no new consult is needed. We have sent the request to scheduling for a return visit (' + p.ai.sched.prov + ').' + SIGN }] };
    else ref = { title: 'Hematology referral accepted — ' + name, sections: [{ h: 'Message', p: refName + ',\n\nThank you for the referral. ' + name + ' has been accepted for hematology.' + (p.ai.sched ? '\n\nVisit: ' + p.ai.sched.visit + '\nTiming: ' + p.ai.sched.timing : '') + '\n\nScheduling will contact the patient. No labs are needed before the visit.' + SIGN }] };
    list.push(Object.assign({ id: 'ref', label: 'Info request 1 · Referring office', to: 'Referring office · ' + p.refMd, dest: 'Epic › Clinical communication', meta: 'To: ' + p.refMd + ' (' + p.spec + ')' }, ref));

    /* Info request 2 · patient / scheduling */
    var pat;
    if (p.ai.decline) pat = { to: 'Patient · portal message', dest: 'Epic › MyChart message', title: 'About your hematology referral', sections: [{ h: 'Message', p: 'Dear ' + p.first + ',\n\nWe reviewed the hematology referral from ' + refName + '. We are not able to schedule a hematology visit for this request. ' + (/PCP|primary/i.test(p.ai.decline.instead) ? 'Your primary care team will continue to manage your blood thinner and refills.' : 'We have shared other options with ' + refName + ', who will follow up with you.') + '\n\nIf you have questions, please contact your referring provider’s office.\n\nThe Division of Hematology' }] };
    else if (d === 'md') pat = { to: 'Scheduling', dest: 'Epic › Appointment Desk', title: 'Hold — pending MD triage', sections: [{ h: 'Status', p: 'Do not schedule yet. Urgent referral (' + (p.urg || 'flagged') + ') is with Dr. Padrnos for MD triage.' }, { h: 'Next step', p: 'Triage RN will send the accept order with visit type, provider and timing after the MD responds.' }] };
    else if (d === 'delay') pat = { to: 'Scheduling', dest: 'Epic › Appointment Desk', title: 'Hold — waiting on labs before triage', sections: [{ h: 'Status', p: 'Do not schedule yet. Triage is delayed until labs result.' }, { h: 'Waiting on', p: p.ai.prereq.filter(function (x) { return x.st === 'Missing'; }).map(function (x) { return x.item + (x.code !== '—' ? ' (' + x.code + ')' : ''); }).join('\n') || 'Requested labs' }, { h: 'Next step', p: 'The referral returns to triage when results post; the accept order follows.' }] };
    else if (p.ai.sched) pat = { to: 'Scheduling', dest: 'Epic › Appointment Desk', title: 'Accept order — Hematology', sections: [{ h: 'Visit', p: p.ai.sched.visit }, { h: 'Provider', p: p.ai.sched.prov }, { h: 'Timing', p: p.ai.sched.timing }, { h: 'Labs before visit', p: p.ai.sched.labs }, { h: 'If scheduling cannot reach the patient', p: 'Send the patient the hematology consult request letter: accepted, please call 480-342-4800 to schedule the next available appointment.' }] };
    else pat = { to: 'Scheduling', dest: 'Epic › Appointment Desk', title: 'No scheduling action', sections: [{ h: 'Status', p: 'Nothing to schedule for this decision.' }] };
    list.push(Object.assign({ id: 'pat', label: 'Info request 2 · Patient / scheduling', meta: 'To: ' + pat.to }, pat));

    if (addr) addressTo(p, list, 'Dr. ' + addr);
    return list;
  }

  /* Weave the routed provider the nurse picked into each draft */
  function addressTo(p, list, dr) {
    list.forEach(function (o) {
      if (o.id === 'note') o.sections.splice(o.sections.length - 1, 0, { h: 'Routed to', p: dr });
      if (o.id === 'pat') {
        o.sections.forEach(function (x) { if (x.h === 'Provider') x.p = dr + ' (selected) · routing: ' + x.p; });
        if (/^Hold/.test(o.title)) o.sections.push({ h: 'Intended provider', p: dr + ', once cleared' });
      }
      if (o.id === 'ref' && (p.ai.d === 'f2f' || p.ai.d === 'econ') && !/not accepted/.test(o.title)) {
        o.sections.forEach(function (x) { if (x.h === 'Message') x.p = x.p.replace('\n\n[Triager name], RN', '\n\nThe consult will be with ' + dr + '.\n\n[Triager name], RN'); });
      }
    });
    return list;
  }

  /* Plain text, as pasted into Epic */
  function toText(o) {
    return o.title + '\n' + o.meta + '\n\n' + o.sections.map(function (x) { return x.h.toUpperCase() + '\n' + x.p; }).join('\n\n');
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  /* Formatted copy, so headings survive the paste */
  function toHtml(o) {
    return '<h3>' + esc(o.title) + '</h3><p><em>' + esc(o.meta) + '</em></p>' + o.sections.map(function (x) {
      return '<p><strong>' + esc(x.h.toUpperCase()) + '</strong><br>' + esc(x.p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }
  /* Free text after the nurse edited it */
  function textToHtml(t) { return esc(t).replace(/\n/g, '<br>'); }

  function csv(rows, cols) {
    function cell(v) { v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    return [cols.map(function (c) { return cell(c[0]); }).join(',')]
      .concat(rows.map(function (r) { return cols.map(function (c) { return cell(r[c[1]]); }).join(','); }))
      .join('\r\n');
  }

  return { outputs: outputs, toText: toText, toHtml: toHtml, textToHtml: textToHtml, csv: csv, decisionLabel: decisionLabel, recvLong: recvLong };
})();
