/* ==================================================================
   Payment plans: how each customer pays, and what is owed next.

   Every project (and every agreed estimate) can carry j.pay:
     method 'full'       one invoice for the whole job, now or when it is done
            'deposit'    a deposit, optional progress payments, the final balance
            'financing'  a lender pays the contractor; the customer pays the lender
            'insurance'  the homeowner's deductible, then the insurer's checks:
                         first check (ACV), supplements, held-back depreciation

   Money is never tracked twice. Everything paid lands in j.collected, as it
   already does (card payments through stripe-webhook, the old CRM "Invoice
   Paid" workflow through payment-sync, and "Paid so far" typed by hand).
   A plan's steps are paid in order out of that one number, so a payment
   from anywhere moves the plan along.

   Deposit caps: some states limit the deposit on home improvement work.
   The cap is saved with the plan (pay.dep.max / pay.dep.capPct) so the
   homeowner's page (customer-portal) shows the same amounts.

   Where it shows:
     Finances > Invoices > Ready to invoice   the next payment due on each job
     the project's Money tab                  the plan, its steps, the claim or loan
     the homeowner's page                     the schedule, the loan link, the claim
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var escA = function (s) { return esc(s).replace(/'/g, '&#39;'); };
  var r2 = function (n) { return Math.round((+n || 0) * 100) / 100; };
  var num = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
  var m2 = function (n) { var v = r2(n); return (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  var m0 = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : m2(n); };
  var uid = function (p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  var toast = function (t, k) { if (window.bpToast) bpToast(t, k); };
  var day = function (t) { return t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };

  var P = window.BPP = { draft: null };

  /* ---------- jobs ---------- */
  function jobs() { return window.bpJobsGet ? bpJobsGet() : []; }
  function job(id) {
    var j = jobs().filter(function (x) { return x && x.id === id; })[0];
    if (!j && window.BPQ && BPQ._sample && BPQ._sample.id === id) j = BPQ._sample;
    return j || null;
  }
  function save() { if (window.bpJobsSet) bpJobsSet(jobs()); }

  /* ---------- deposit caps (home improvement) ----------
     California: 10% of the contract or $1,000, whichever is less (B&P 7159.5).
     Maryland and Massachusetts: one third of the contract. */
  var CAPS = {
    CA: { pct: 10, max: 1000, say: 'California caps a home improvement deposit at 10% of the price or $1,000, whichever is less.' },
    MD: { pct: 33.33, say: 'Maryland caps a home improvement deposit at one third of the price.' },
    MA: { pct: 33.33, say: 'Massachusetts caps a home improvement deposit at one third of the price.' }
  };
  function state() { try { var t = window.BPQ && BPQ.stateTax ? BPQ.stateTax() : null; return t ? t.st : ''; } catch (e) { return ''; } }
  P.cap = function () { return CAPS[state()] || null; };
  function defDepPct() { var c = P.cap(); return c ? Math.min(c.pct, 30) : 30; }

  var LENDERS = ['Wisetack', 'GreenSky', 'Service Finance', 'Hearth', 'Enhancify', 'Acorn Finance'];
  function finSettings() { try { return ((window.bpSettingsGet ? bpSettingsGet() : {}) || {}).financing || {}; } catch (e) { return {}; } }

  /* ---------- the maths ---------- */
  P.contract = function (j) {
    if (!j) return 0;
    var calc = function () { try { var c = window.BPQ && BPQ.calc ? BPQ.calc(j.id) : null; return c ? c.total : 0; } catch (e) { return 0; } };
    if (j.status === 'quote' && j.quote) return r2(calc());
    return r2(+j.estimate || (j.quote ? calc() : 0));
  };
  var agreed = function (j) { return j.status === 'active' || j.status === 'done' || !!(j.quote && j.quote.status === 'accepted'); };
  var phases = function (j) { return (j.plan && Array.isArray(j.plan.phases)) ? j.plan.phases : []; };
  var phaseDone = function (j, name) { return phases(j).some(function (p) { return p && p.name === name && p.doneAt; }); };
  var allDone = function (j) { var ph = phases(j); return ph.length > 0 && ph.every(function (p) { return p && p.doneAt; }); };
  var finished = function (j) { return j.status === 'done' || allDone(j); };
  var METHODS = {
    full: ['Pay in full', 'One invoice for the whole job', 'payments'],
    deposit: ['Deposit, then the rest', 'A deposit up front, progress payments if you want them, then the final balance', 'event_repeat'],
    financing: ['Financing', 'The customer borrows from a lender, and the lender pays you', 'account_balance'],
    insurance: ['Insurance claim', 'Their deductible, then the insurance checks', 'shield']
  };
  P.label = function (j) { var p = j && j.pay; return p && METHODS[p.method] ? METHODS[p.method][0] : 'Not set'; };
  function depAmount(pay, C) {
    var d = pay.dep || {}, a = r2(C * (+d.pct || 0) / 100);
    if (+d.capPct > 0) a = Math.min(a, r2(C * d.capPct / 100));
    if (+d.max > 0) a = Math.min(a, +d.max);
    return Math.max(0, a);
  }
  /* insurance: what the insurer has paid so far (checks marked received) */
  /* what the customer's own lender has paid so far */
  function drawsSum(f) { return r2((f && f.draws || []).reduce(function (t, d) { return t + (+d.amount || 0); }, 0)); }
  function insReceived(ins) { return r2((ins && ins.checks || []).reduce(function (t, c) { return t + (c.status === 'received' ? (+c.amount || 0) : 0); }, 0)); }

  /* every step with its amount, what is paid of it and where it stands */
  P.steps = function (j) {
    var pay = j && j.pay; if (!pay) return [];
    var C = P.contract(j), out = [];
    if (pay.method === 'full') {
      out.push({ id: 'full', kind: 'full', name: 'Full payment', amount: C, when: pay.fullWhen === 'done' ? 'done' : 'now', trig: pay.fullWhen === 'done' ? finished(j) : agreed(j) });
    } else if (pay.method === 'deposit') {
      var dep = depAmount(pay, C), used = dep;
      out.push({ id: 'dep', kind: 'deposit', name: 'Deposit', amount: dep, when: 'now', trig: agreed(j) });
      (pay.progress || []).forEach(function (s) {
        var a = r2(C * (+s.pct || 0) / 100); used += a;
        out.push({ id: s.id, kind: 'progress', name: s.name || 'Progress payment', amount: a, pct: +s.pct || 0, when: s.phase ? 'phase' : 'ready', phase: s.phase || '', trig: !!s.ready || (!!s.phase && phaseDone(j, s.phase)) });
      });
      out.push({ id: 'final', kind: 'final', name: 'Final balance', amount: Math.max(0, r2(C - used)), when: 'done', trig: !!pay.finalReady || finished(j) });
    } else if (pay.method === 'insurance') {
      var ded = r2(+(pay.ins || {}).deductible || 0);
      if (ded > 0) out.push({ id: 'ded', kind: 'deductible', name: 'Deductible', amount: ded, when: 'now', trig: agreed(j) });
      /* an insurer's check the homeowner deposited and pays on by card: billed like any other step, and never
         marked Received as well, so the money is counted once */
      ((pay.ins || {}).checks || []).forEach(function (c) { if (c.card && c.status !== 'received' && c.status !== 'denied' && +c.amount > 0) out.push({ id: 'chk:' + c.id, kind: 'inscheck', name: c.name || 'Insurance payment', amount: r2(+c.amount), when: 'now', trig: true }); });
    } else if (pay.method === 'financing' && (pay.fin || {}).own) {
      /* the customer's own lender pays the rest: only the part the customer pays themselves is ever invoiced */
      var part = Math.min(C, r2(+pay.fin.part || 0));
      if (part > 0) out.push({ id: 'own', kind: 'ownpart', name: 'Customer’s part', amount: part, when: 'done', trig: !!pay.fin.partReady || finished(j) });
    }
    /* paid in order out of what the customer has paid (for a claim, what the homeowner paid) */
    var rem = r2(+j.collected || 0);
    if (pay.method === 'insurance') rem = Math.max(0, r2(rem - insReceived(pay.ins)));
    if (pay.method === 'financing' && (pay.fin || {}).own) rem = Math.max(0, r2(rem - drawsSum(pay.fin)));
    var sent = pay.sent || {};
    out.forEach(function (s, i) {
      s.n = i + 1; s.of = out.length;
      s.paid = Math.min(s.amount, rem); rem = r2(rem - s.paid);
      s.left = r2(s.amount - s.paid);
      s.sentAt = sent[s.id] ? sent[s.id].at : 0;
      s.state = s.amount <= 0.004 ? 'none' : s.left <= 0.009 ? 'paid' : s.sentAt ? 'sent' : s.trig ? 'due' : 'later';
    });
    return out.filter(function (s) { return s.state !== 'none'; });
  };
  P.next = function (j) { return P.steps(j).filter(function (s) { return s.state === 'due'; })[0] || null; };
  P.step = function (j, id) { return P.steps(j).filter(function (s) { return s.id === id; })[0] || null; };
  P.markSent = function (j, stepId, amount, inv) {
    if (!j || !j.pay || !stepId) return;
    j.pay.sent = j.pay.sent || {}; j.pay.sent[stepId] = { at: Date.now(), amount: r2(amount), inv: inv || '' };
  };
  /* the words for "when" */
  function whenText(s) {
    if (s.when === 'now') return 'Due when the estimate is agreed';
    if (s.when === 'done') return s.kind === 'full' ? 'Due when the job is done' : 'Due when the job is done';
    if (s.when === 'phase') return 'Due when “' + s.phase + '” is done';
    return 'Due when you mark it ready';
  }

  /* ---------- money in: one place ---------- */
  function collect(j, delta) {
    j.collected = r2(Math.max(0, (+j.collected || 0) + delta));
    /* the open project sheet keeps its own "Paid so far" until Save: keep it in step */
    if (window._bpProjId === j.id) { var inp = $('bpx-pj-paid'); if (inp) { inp.value = window.bpMoneyIn ? bpMoneyIn(j.collected) : m2(j.collected); if (window.bpProjBal) try { bpProjBal(); } catch (e) {} } }
  }
  /* its tracking number (portal/moneylog.js), and the words for the message */
  function track(j, amt, method, note, who) { return window.bpMoneyTrack ? bpMoneyTrack({ amount: r2(amt), method: method, job: j, note: note, who: who }) : ''; }
  function tn(r) { return r ? ' Tracking number ' + r + '.' : ''; }
  function addExpense(j, key, amt, note) {
    var e = { cat: 'Other', amt: r2(amt), note: note, key: key, when: Date.now() };
    j.expenses = (j.expenses || []).filter(function (x) { return x.key !== key; });
    if (amt > 0) j.expenses.push(e);
    if (window._bpProjId === j.id && Array.isArray(window._bpProjExp)) {
      var list = window._bpProjExp.filter(function (x) { return x.key !== key; });
      if (amt > 0) list.push(Object.assign({}, e));
      window._bpProjExp.length = 0; Array.prototype.push.apply(window._bpProjExp, list);
      if (window.bpProjExpRender) try { bpProjExpRender(); if (window.bpProjBudgetRender) bpProjBudgetRender(); } catch (e2) {}
    }
  }

  /* ================================================================
     The plan picker
     ================================================================ */
  function draftFrom(j) {
    var p = j.pay || {}, fs = finSettings(), ins = p.ins || {};
    var acv = (ins.checks || []).filter(function (c) { return c.kind === 'acv'; })[0] || {};
    var dp = (ins.checks || []).filter(function (c) { return c.kind === 'dep'; })[0] || {};
    var C = P.contract(j);
    return {
      jid: j.id,
      method: p.method || (C >= 2500 ? 'deposit' : 'full'),
      fullWhen: p.fullWhen || 'now',
      depPct: p.dep ? +p.dep.pct : defDepPct(),
      progress: (p.progress || []).map(function (s) { return { id: s.id, name: s.name, pct: s.pct, phase: s.phase || '', ready: !!s.ready }; }),
      lender: (p.fin && !p.fin.own && p.fin.lender) || fs.lender || 'Wisetack', link: (p.fin && p.fin.link) || fs.link || '', saveLender: true,
      own: !!(p.fin && p.fin.own), ownName: (p.fin && p.fin.own && p.fin.lender) || '', ownPart: (p.fin && p.fin.own && p.fin.part) || '',
      carrier: ins.carrier || '', claim: ins.claim || '', deductible: ins.deductible != null ? ins.deductible : '', acv: acv.amount || '', acvMortgage: !!acv.mortgage,
      rcv: acv.amount ? r2((+acv.amount || 0) + (+dp.amount || 0) + (+ins.deductible || 0)) : '',
      dep: dp.amount || '', adjuster: ins.adjuster || '', adjPhone: ins.adjPhone || ''
    };
  }
  /* open the picker: in the given container (the project sheet), else in a modal */
  P.choose = function (jid, hostId) {
    var j = job(jid); if (!j) return;
    P.draft = draftFrom(j); P.draft.host = hostId || '';
    if (!hostId) {
      if (!window.bpModal) return;
      bpModal('<div id="pp-modal-host"></div>');
      var cards = document.querySelectorAll('.bpx-modalcard'), mc = cards[cards.length - 1]; if (mc) { mc.style.maxWidth = '720px'; mc.style.width = '95vw'; }
      P.draft.host = 'pp-modal-host'; P.draft.modal = true;
    }
    drawPick();
  };
  function drawPick() {
    var d = P.draft, host = d && $(d.host); if (!host) return;
    var j = job(d.jid); if (!j) return;
    host.innerHTML = '<div class="pp-pick">'
      + '<h3 class="pp-t">How is ' + esc(String(j.name || 'the customer').split(' ')[0]) + ' paying?</h3>'
      + '<p class="pp-s">' + esc(j.title && j.title !== 'New estimate' ? j.title : 'This job') + ' · ' + m2(P.contract(j)) + '</p>'
      + '<div class="pp-opts" role="radiogroup">' + Object.keys(METHODS).map(function (k) {
        var m = METHODS[k];
        return '<button type="button" role="radio" aria-checked="' + (d.method === k) + '" class="pp-opt' + (d.method === k ? ' on' : '') + '" onclick="BPP.dSet(\'method\',\'' + k + '\',1)"><span class="ms">' + m[2] + '</span><b>' + m[0] + '</b><small>' + m[1] + '</small></button>';
      }).join('') + '</div>'
      + '<div class="pp-cfg" id="pp-cfg">' + cfgHtml(j) + '</div>'
      + '<div class="pp-sum" id="pp-sum"></div>'
      + '<div class="qb-msg" id="pp-msg"></div>'
      + '<div class="pp-acts"><button type="button" class="bpx-btn ghost" onclick="BPP.dCancel()">Cancel</button><button type="button" class="bpx-addbtn" onclick="BPP.dSave()">Save payment plan</button></div>'
      + '</div>';
    drawSum();
  }
  function fld(label, inner, hint) { return '<label class="pp-f"><span>' + label + '</span>' + inner + (hint ? '<small>' + hint + '</small>' : '') + '</label>'; }
  function inp(key, val, ph, kind) {
    var money = kind === 'money', pct = kind === 'pct';
    var i = '<input ' + (money || pct ? 'type="number" min="0" step="any" inputmode="decimal" ' : '') + 'value="' + escA(val) + '" placeholder="' + escA(ph || '') + '" oninput="BPP.dSet(\'' + key + '\',this.value)">';
    return money ? '<span class="qx-in"><i>$</i>' + i + '</span>' : pct ? '<span class="qx-in">' + i + '<i>%</i></span>' : i;
  }
  function cfgHtml(j) {
    var d = P.draft, cap = P.cap();
    if (d.method === 'full') {
      return '<div class="pp-seg">' + [['now', 'Bill now'], ['done', 'Bill when the job is done']].map(function (o) {
        return '<button type="button" class="' + (d.fullWhen === o[0] ? 'on' : '') + '" onclick="BPP.dSet(\'fullWhen\',\'' + o[0] + '\',1)">' + o[1] + '</button>';
      }).join('') + '</div><p class="pp-note">Best for small repairs and quick jobs. The invoice shows up in Ready to invoice ' + (d.fullWhen === 'done' ? 'when you mark the job done.' : 'right away.') + '</p>';
    }
    if (d.method === 'deposit') {
      var ph = phases(j).map(function (p) { return p && p.name; }).filter(Boolean);
      return '<div class="pp-grid2">' + fld('Deposit', inp('depPct', d.depPct, '30', 'pct'), cap ? esc(cap.say) + ' We keep it under that.' : 'Due when the estimate is agreed.') + '<div class="pp-calc" id="pp-depamt"></div></div>'
        + '<div class="pp-sub">Progress payments <small>optional, for longer jobs</small></div>'
        + (d.progress.length ? '<div class="pp-prog">' + d.progress.map(function (s, i) {
          return '<div class="pp-pr"><input value="' + escA(s.name) + '" placeholder="e.g. Materials delivered" aria-label="Name" oninput="BPP.dProg(' + i + ',\'name\',this.value)">'
            + '<span class="qx-in"><input type="number" min="0" step="any" value="' + escA(s.pct) + '" placeholder="25" aria-label="Percent of the price" oninput="BPP.dProg(' + i + ',\'pct\',this.value)"><i>%</i></span>'
            + '<select aria-label="When it is due" onchange="BPP.dProg(' + i + ',\'phase\',this.value)"><option value="">When I mark it ready</option>'
            + ph.map(function (n) { return '<option value="' + escA(n) + '"' + (s.phase === n ? ' selected' : '') + '>When “' + esc(n) + '” is done</option>'; }).join('') + '</select>'
            + '<button type="button" class="qb-x" aria-label="Remove" onclick="BPP.dProgDel(' + i + ')">&times;</button></div>';
        }).join('') + '</div>' : '')
        + '<button type="button" class="bpx-rowbtn" onclick="BPP.dProgAdd()">+ Add a progress payment</button>'
        + '<p class="pp-note">The final balance is whatever is left. It shows up in Ready to invoice when you mark the job done' + (ph.length ? ' or every phase is ticked off' : '') + '.</p>';
    }
    if (d.method === 'financing') {
      var whose = '<div class="pp-seg" role="group" aria-label="Whose lender is it?">' + [[0, 'My lender'], [1, 'Their own lender']].map(function (o) {
        return '<button type="button" aria-pressed="' + (!!d.own === !!o[0]) + '" class="' + (!!d.own === !!o[0] ? 'on' : '') + '" onclick="BPP.dSet(\'own\',' + (o[0] ? 'true' : 'false') + ',1)">' + o[1] + '</button>';
      }).join('') + '</div>';
      if (d.own) return whose + '<div class="pp-grid2">' + fld('Lender’s name', inp('ownName', d.ownName, 'Their bank, credit union or loan company'), 'Optional. Leave it empty if you don’t know yet.')
        + fld('Is the customer paying part themselves?', inp('ownPart', d.ownPart, '0', 'money'), 'Optional. Anything the loan doesn’t cover. You bill it as a normal invoice.') + '</div>'
        + '<p class="pp-note">Pick this when their lender pays you directly. If the loan money goes to your customer and they pay you themselves, use Pay in full or Deposit instead: to you that is the same as cash.</p>'
        + '<h4 class="pp-howt">How it works</h4>' + bpSteps('pp-fin', [{ s: 'Their loan', t: 'Your customer arranges the loan', b: 'There is nothing to apply for here, and no link to send. You never see their credit.' },
          { s: 'Do the job', t: 'You do the job', b: 'Some lenders pay in stages as the work moves along and may send someone to look at it first. Others pay once at the end.' },
          { s: 'Get paid', t: 'Record each payment', b: 'When money from the lender lands, enter it here. A check made out to you and your customer needs their signature before you deposit it.' }], { plain: 1, name: 'How it works' });
      var opts = LENDERS.indexOf(d.lender) < 0 && d.lender ? LENDERS.concat([d.lender]) : LENDERS;
      return whose + '<div class="pp-grid2">' + fld('Lender', '<select onchange="BPP.dSet(\'lender\',this.value)">' + opts.map(function (n) { return '<option' + (d.lender === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>')
        + fld('Your apply link from the lender', inp('link', d.link, 'https://…'), 'Every lender gives you a link for your customers. It shows on their project page.') + '</div>'
        + '<label class="pp-chk"><input type="checkbox"' + (d.saveLender ? ' checked' : '') + ' onchange="BPP.dSet(\'saveLender\',this.checked)">Offer this lender to all my customers</label>'
        + '<h4 class="pp-howt">How it works</h4>' + bpSteps('pp-fin', [{ s: 'Apply', t: 'Your customer applies', b: 'They apply with the lender from their project page, or a link you text them. It is their loan; you never see their credit.' },
          { s: 'Approved', t: 'They get approved', b: 'You see Approved here with the amount.' },
          { s: 'Do the job', t: 'You do the job', b: 'When it is done, the lender sends the money to the bank account you gave them, usually in 1 to 3 business days, less their fee. It doesn’t go through BuilderPro.' },
          { s: 'Funded', t: 'Mark it Funded', b: 'Enter what landed in your bank. The fee is booked as a cost on the job.' }], { plain: 1, name: 'How it works' });
    }
    return '<p class="pp-lead">Copy three numbers from the insurer’s estimate. We work out the rest.</p>'
      + '<div class="pp-grid2">' + fld('Insurance company', inp('carrier', d.carrier, 'e.g. State Farm')) + fld('Claim number', inp('claim', d.claim, ''))
      + fld('Total the insurer approved', inp('rcv', d.rcv, '', 'money'), 'On the estimate as “replacement cost” or RCV.') + fld('Deductible', inp('deductible', d.deductible, '1000', 'money'), 'The homeowner pays you this part.')
      + fld('Held back until the work is done', inp('dep', d.dep, '', 'money'), 'On the estimate as “recoverable depreciation”. Leave empty if there is none.')
      + '<div class="pp-f"><span>First check from the insurer</span><b class="pp-calc" id="pp-acvamt" aria-live="polite">—</b><small>The total, less the deductible and the amount held back.</small></div></div>'
      + '<label class="pp-chk"><input type="checkbox"' + (d.acvMortgage ? ' checked' : '') + ' onchange="BPP.dSet(\'acvMortgage\',this.checked)">The checks are made out to a mortgage company too</label>'
      + '<details class="pp-more"' + (d.adjuster || d.adjPhone ? ' open' : '') + '><summary>Adjuster (optional)</summary><div class="pp-grid2">' + fld('Adjuster', inp('adjuster', d.adjuster, 'Name')) + fld('Adjuster phone', inp('adjPhone', d.adjPhone, '')) + '</div></details>'
      + '<h4 class="pp-howt">How it works</h4>' + bpSteps('pp-ins', [{ s: 'Deductible', t: 'The homeowner pays you the deductible', b: 'It shows up in Ready to invoice.' },
          { s: 'First check', t: 'The insurer sends the first check', b: 'It usually goes to the homeowner, who passes it to you. Mark it when you have it.' },
          { s: 'Do the work', t: 'You do the work', b: 'Found damage the adjuster missed? Add a supplement and track it until it is paid.' },
          { s: 'Final check', t: 'Send the completion invoice', b: 'The insurer then releases the amount they held back. You get a reminder if it is late.' }], { plain: 1, name: 'How it works' });
  }
  /* the first check is worked out from the insurer's three numbers (an older plan may only have the check itself) */
  function acvOf(d) { var rcv = num(d.rcv); return rcv > 0 ? Math.max(0, r2(rcv - num(d.deductible) - num(d.dep))) : num(d.acv); }
  function drawSum() {
    var d = P.draft, el = $('pp-sum'); if (!el || !d) return;
    var j = job(d.jid); if (!j) return;
    var C = P.contract(j), rows = [];
    if (d.method === 'full') rows.push(['Full payment', C, d.fullWhen === 'done' ? 'when the job is done' : 'now']);
    else if (d.method === 'deposit') {
      var tmp = { dep: depCfg(), progress: d.progress }, dep = depAmount(tmp, C), used = dep;
      rows.push(['Deposit', dep, 'now']);
      d.progress.forEach(function (s) { var a = r2(C * (+s.pct || 0) / 100); used += a; rows.push([s.name || 'Progress payment', a, s.phase ? 'after ' + s.phase : 'when you mark it ready']); });
      rows.push(['Final balance', Math.max(0, r2(C - used)), 'when the job is done']);
      var da = $('pp-depamt'); if (da) da.innerHTML = '= <b>' + m2(dep) + '</b>' + (r2(C * (+d.depPct || 0) / 100) > dep + 0.004 ? '<small>capped</small>' : '');
    } else if (d.method === 'insurance') {
      var ded = num(d.deductible), acv = acvOf(d), dp = num(d.dep);
      var aa = $('pp-acvamt'); if (aa) aa.textContent = acv > 0 ? m2(acv) : '—';
      rows.push(['Deductible (homeowner)', ded, 'now']);
      if (acv) rows.push(['First check (insurance)', acv, 'when it arrives']);
      if (dp) rows.push(['Final check (insurance)', dp, 'after the work is done']);
      if (ded + acv + dp > 0 && Math.abs(r2(ded + acv + dp) - C) > 0.5) rows.push(['Claim total vs your price', r2(ded + acv + dp - C), 'difference']);
    } else {
      var op = d.own ? Math.min(C, r2(num(d.ownPart))) : 0;
      if (op > 0) rows.push(['Customer’s part', op, 'when the job is done']);
      rows.push(['Paid by ' + (d.own ? (String(d.ownName || '').trim() || 'their lender') : (d.lender || 'the lender')), r2(C - op), d.own ? 'as their lender pays' : 'after the job is done']);
    }
    el.innerHTML = '<table class="qx-st"><tbody>' + rows.map(function (r) { return '<tr><td>' + esc(r[0]) + ' <small>' + esc(r[2]) + '</small></td><td></td><td>' + m2(r[1]) + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function depCfg() { var c = P.cap(), d = P.draft; return { pct: Math.max(0, num(d.depPct)), max: c && c.max ? c.max : 0, capPct: c ? c.pct : 0 }; }
  P.dSet = function (k, v, redraw) {
    var d = P.draft; if (!d) return;
    d[k] = v;
    if (redraw) { var c = $('pp-cfg'); if (k === 'method') return drawPick(); if (c) { var j = job(d.jid); c.innerHTML = cfgHtml(j); } }
    drawSum();
  };
  P.dProg = function (i, k, v) { var s = P.draft.progress[i]; if (!s) return; s[k] = v; drawSum(); };
  P.dProgAdd = function () { P.draft.progress.push({ id: uid('pp'), name: '', pct: '', phase: '' }); var c = $('pp-cfg'); if (c) c.innerHTML = cfgHtml(job(P.draft.jid)); drawSum(); var ins = document.querySelectorAll('.pp-pr input'); if (ins.length) ins[ins.length - 2].focus(); };
  P.dProgDel = function (i) { P.draft.progress.splice(i, 1); var c = $('pp-cfg'); if (c) c.innerHTML = cfgHtml(job(P.draft.jid)); drawSum(); };
  P.dCancel = function () {
    var d = P.draft; P.draft = null;
    if (d && d.modal) { if (window.bpCloseModal) bpCloseModal(); return; }
    if (d) P.render(d.jid);
  };
  P.dSave = function () {
    var d = P.draft, j = d && job(d.jid), msg = $('pp-msg'); if (!j) return;
    var bad = function (t) { if (msg) { msg.className = 'qb-msg err'; msg.textContent = t; } };
    var was = j.pay || {}, pay = { method: d.method, at: Date.now(), sent: was.sent || {} };
    if (d.method === 'full') pay.fullWhen = d.fullWhen === 'done' ? 'done' : 'now';
    if (d.method === 'deposit') {
      pay.dep = depCfg();
      if (!(pay.dep.pct > 0)) return bad('Set the deposit percent.');
      var prog = d.progress.filter(function (s) { return String(s.name || '').trim() || num(s.pct) > 0; });
      for (var i = 0; i < prog.length; i++) if (!(num(prog[i].pct) > 0)) return bad('Give each progress payment a percent, or remove it.');
      var tot = pay.dep.pct + prog.reduce(function (t, s) { return t + num(s.pct); }, 0);
      if (tot >= 100) return bad('The deposit and progress payments add up to ' + r2(tot) + '%. Leave some for the final balance.');
      pay.progress = prog.map(function (s) { var old = (was.progress || []).filter(function (o) { return o.id === s.id; })[0]; return { id: s.id || uid('pp'), name: String(s.name || '').trim() || 'Progress payment', pct: r2(num(s.pct)), phase: s.phase || '', ready: !!(old && old.ready) }; });
      pay.finalReady = !!was.finalReady;
    }
    if (d.method === 'financing') {
      var wf = was.method === 'financing' && was.fin ? was.fin : {}, link = String(d.link || '').trim();
      if (!d.own && wf.own && (wf.draws || []).length) return bad('You recorded payments from their lender. Undo those first, then change the lender.');
      if (d.own && !wf.own && wf.status === 'funded') return bad('This job is marked funded. Undo that first, then change the lender.');
      if (d.own) {
        var pt = r2(num(d.ownPart)); if (pt < 0 || pt > P.contract(j)) return bad('The customer’s part can’t be more than the price.');
        pay.fin = Object.assign({ draws: [] }, wf.own ? wf : {}, { own: true, lender: String(d.ownName || '').trim().slice(0, 60), link: '', part: pt });
        ownStatus(pay.fin, P.contract(j));
      } else {
      if (link && !/^https:\/\/[^\s]+\.[^\s]+/i.test(link)) return bad('The apply link has to start with https://');
      pay.fin = Object.assign({ status: 'offered' }, wf.own ? {} : wf, { lender: d.lender, link: link });
      }
      if (!d.own && d.saveLender && window.bpSettingsGet && window.bpSettingsSet) {
        try { var st = bpSettingsGet() || {}; st.financing = { lender: d.lender, link: link }; bpSettingsSet(st); if (window.bpSettingsPush) bpSettingsPush(st); } catch (e) {}
      }
    }
    if (d.method === 'insurance') {
      var oi = was.ins || {}, checks = (oi.checks || []).slice();
      var upsert = function (kind, name, amount, extra) {
        var c = checks.filter(function (x) { return x.kind === kind; })[0];
        if (!c && !(amount > 0)) return;
        if (!c) { c = { id: uid('ic'), kind: kind, name: name, status: kind === 'dep' ? 'held' : 'expected' }; checks.push(c); }
        if (c.status !== 'received') c.amount = r2(amount);
        Object.assign(c, extra || {});
      };
      upsert('acv', 'First check', acvOf(d), { mortgage: !!d.acvMortgage });
      upsert('dep', 'Final check', num(d.dep), { mortgage: !!d.acvMortgage });
      pay.ins = { carrier: String(d.carrier || '').trim(), claim: String(d.claim || '').trim(), deductible: r2(num(d.deductible)), adjuster: String(d.adjuster || '').trim(), adjPhone: String(d.adjPhone || '').trim(), checks: checks, completionAt: oi.completionAt || 0 };
    }
    j.pay = pay; save();
    var host = d.modal; P.draft = null;
    toast('Payment plan saved: ' + METHODS[pay.method][0] + '.', 'success');
    if (host) { if (window.bpCloseModal) bpCloseModal(); }
    P.render(j.id);
    if (window.bpQbInvs) bpQbInvs();
  };

  /* ================================================================
     The plan on a project (Money tab), or in a modal
     ================================================================ */
  P.open = function (jid) {
    if (!window.bpModal) return;
    bpModal('<div id="pp-panel-modal"></div><div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Close</button></div>');
    var cards = document.querySelectorAll('.bpx-modalcard'), mc = cards[cards.length - 1]; if (mc) { mc.style.maxWidth = '760px'; mc.style.width = '95vw'; }
    P.render(jid);
  };
  function hostOf() { return $('pp-panel-modal') || $('bpx-pj-pay'); }
  P.render = function (jid) {
    var h = hostOf(), j = job(jid); if (!h || !j) return;
    h.setAttribute('data-jid', j.id);
    var pay = j.pay, C = P.contract(j), paid = r2(+j.collected || 0);
    if (!pay) {
      h.innerHTML = '<div class="pjs-h">Payment plan</div>'
        + '<div class="pp-empty"><span class="ms">payments</span><div><b>How is ' + esc(String(j.name || 'the customer').split(' ')[0]) + ' paying?</b><p>Pay in full, a deposit then the rest, financing, or an insurance claim. The next payment due shows up in Ready to invoice.</p></div>'
        + '<button type="button" class="bpx-addbtn" onclick="BPP.choose(\'' + j.id + '\',\'' + h.id + '\')">Choose</button></div>';
      return;
    }
    var head = '<div class="pp-head"><div><div class="pjs-h">Payment plan</div><b class="pp-meth"><span class="ms">' + METHODS[pay.method][2] + '</span>' + METHODS[pay.method][0] + '</b></div>'
      + '<button type="button" class="bpx-rowbtn" onclick="BPP.choose(\'' + j.id + '\',\'' + h.id + '\')">Change</button></div>';
    var body = '';
    if (pay.method === 'full' || pay.method === 'deposit') body = stepsHtml(j);
    if (pay.method === 'financing') body = finHtml(j);
    if (pay.method === 'insurance') body = insHtml(j);
    h.innerHTML = head + body;
    if (pay.method === 'financing' || pay.method === 'insurance') toldDraw(j);
  };
  /* a short path with the step we are on, and one next step with its button */
  function pathHtml(names, ix) {
    return '<ol class="pp-fin" aria-label="Steps">' + names.map(function (n, i) {
      var st = i < ix ? 'done' : i === ix ? 'now' : '';
      return '<li class="' + st + '"' + (st === 'now' ? ' aria-current="step"' : '') + '><i aria-hidden="true">' + (st === 'done' ? '<span class="ms">check</span>' : i + 1) + '</i><span>' + esc(n) + (st === 'done' ? '<span class="pp-vh">, done</span>' : '') + '</span></li>';
    }).join('') + '</ol>';
  }
  function nextHtml(title, text, acts, done) {
    return '<div class="pp-next' + (done ? ' done' : '') + '" role="group" aria-label="' + (done ? 'Status' : 'Next step') + '"><small>' + (done ? 'All done' : 'Next step') + '</small><b>' + title + '</b>' + (text ? '<p>' + text + '</p>' : '') + (acts ? '<div class="pp-next-a">' + acts + '</div>' : '') + '</div>';
  }
  P._more = {};
  function moreHtml(jid, label, inner) { return '<details class="pp-more"' + (P._more[jid] ? ' open' : '') + ' ontoggle="BPP._more[\'' + jid + '\']=this.open"><summary>' + label + '</summary>' + inner + '</details>'; }
  function ckName(c) { return c.kind === 'acv' ? 'First check' : c.kind === 'dep' ? 'Final check' : (c.name || 'Insurance check'); }
  function money3(C, paid, owed) {
    return '<div class="pp-m3"><div><small>Price</small><b>' + m2(C) + '</b></div><div><small>Paid</small><b>' + m2(paid) + '</b></div><div class="due"><small>Still owed</small><b>' + m2(Math.max(0, owed)) + '</b></div></div>';
  }
  var BADGE = { paid: ['Paid', 'ok'], sent: ['Invoice sent', 'on'], due: ['Ready to bill', 'warn'], later: ['Later', ''] };
  function stepsHtml(j) {
    var st = P.steps(j), C = P.contract(j), paid = r2(+j.collected || 0);
    return money3(C, paid, C - paid)
      + '<ol class="pp-steps">' + st.map(function (s) {
        var b = BADGE[s.state], acts = '';
        if (s.state === 'due') acts = '<button type="button" class="bpx-addbtn sm" onclick="BPP.bill(\'' + j.id + '\',\'' + s.id + '\')">Send invoice</button><button type="button" class="bpx-rowbtn" onclick="BPP.paidBy(\'' + j.id + '\',\'' + s.id + '\')">Mark paid</button>';
        if (s.state === 'sent') acts = '<button type="button" class="bpx-rowbtn" onclick="BPP.paidBy(\'' + j.id + '\',\'' + s.id + '\')">Mark paid</button><button type="button" class="bpx-rowbtn" onclick="BPP.bill(\'' + j.id + '\',\'' + s.id + '\')">Send again</button>';
        if (s.state === 'later' && (s.kind === 'progress' || s.kind === 'final')) acts = '<button type="button" class="bpx-rowbtn" onclick="BPP.ready(\'' + j.id + '\',\'' + s.id + '\')">Mark ready to bill</button>';
        return '<li class="pp-st ' + s.state + '"><i>' + (s.state === 'paid' ? '<span class="ms">check</span>' : s.n) + '</i>'
          + '<div class="pp-st-t"><b>' + esc(s.name) + '</b><small>' + (s.state === 'paid' ? 'Paid' : s.state === 'sent' ? 'Invoice sent ' + day(s.sentAt) + (s.paid > 0 ? ' · ' + m2(s.paid) + ' paid' : '') : esc(whenText(s))) + '</small></div>'
          + '<div class="pp-st-a"><b>' + m2(s.amount) + '</b><span class="pjk-tag ' + b[1] + '">' + b[0] + '</span></div>'
          + (acts ? '<div class="pp-st-b">' + acts + '</div>' : '') + '</li>';
      }).join('') + '</ol>'
      + '<p class="pp-note">Card payments and paid invoices come in on their own. Paid by check or cash? Use Mark paid.</p>';
  }
  P.bill = function (jid, stepId) {
    var j = job(jid); if (!j) return;
    if (window.bpCloseModal && document.getElementById('bpx-modal')) bpCloseModal();
    if (window.bpInvoiceFrom) bpInvoiceFrom(jid, 'view', stepId);
  };
  P.paidBy = function (jid, stepId) {
    var j = job(jid), s = j && P.step(j, stepId); if (!s) return;
    if (j.sample) { toast('This is the sample, so nothing is recorded.'); return; }
    var go = function () { var amt = s.left; collect(j, amt); save(); var r = track(j, amt, 'hand', s.name); P.render(jid); if (window.bpQbInvs) bpQbInvs(); toast(m2(amt) + ' recorded as paid.' + tn(r), 'success'); };
    /* double confirmation for money (2026-11-26) */
    if (window.bpMoneyOk) return bpMoneyOk({ kind: 'pay', title: 'Record this as paid?', amount: s.left, who: (j.name || 'Customer') + ' \u00b7 ' + s.name,
      how: 'Paid by check, cash or transfer', lines: ['It counts as money in on this job and in Finances.', 'Card payments come in on their own; you don\u2019t need this for those.'], cta: 'Yes, mark ' + m2(s.left) + ' paid' }).then(function (ok) { if (ok) go(); });
    if (!confirm('Record ' + m2(s.left) + ' for the ' + s.name.toLowerCase() + ' as paid (check, cash or transfer)?')) return;
    go();
  };
  P.ready = function (jid, stepId) {
    var j = job(jid); if (!j || !j.pay) return;
    if (stepId === 'final') j.pay.finalReady = true;
    else if (stepId === 'own' && j.pay.fin) j.pay.fin.partReady = true;
    else (j.pay.progress || []).forEach(function (s) { if (s.id === stepId) s.ready = true; });
    save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
    toast('Ready to bill. It is in Finances > Invoices > Ready to invoice.', 'success');
  };

  /* ---------- financing ---------- */
  var FIN = [['offered', 'Offered'], ['applied', 'Applied'], ['approved', 'Approved'], ['funded', 'Funded']];
  /* where the money goes: lender to contractor, never through BuilderPro */
  function wayHtml(f, first) {
    var L = esc(f.lender || 'The lender'), box = function (ic, t, d) { return '<div><span class="ms" aria-hidden="true">' + ic + '</span><b>' + t + '</b><small>' + d + '</small></div>'; }, go = '<span class="ms" aria-hidden="true">arrow_forward</span>';
    return '<div class="pp-way">' + box('person', esc(first || 'Customer'), 'pays monthly') + go + box('account_balance', L, 'pays you') + go + box('savings', 'Your bank', 'less their fee') + '</div>'
      + (f.status === 'funded' ? '' : '<p class="pp-note">' + L + ' sends the money to the bank account you gave them when you signed up as a contractor. It doesn’t go through BuilderPro or Stripe. Not signed up with them yet? Do that first, or they can’t pay you. Most lenders ask your customer to confirm the work is done before they pay.</p>');
  }
  /* the customer's own lender (their bank, a credit union, a renovation loan): nothing to apply for through
     the contractor. The lender pays the contractor directly, often in stages, and each payment is recorded
     as it arrives. Whatever the loan doesn't cover is one normal invoice ("Customer's part"). */
  function ownShare(f, C) { return Math.max(0, r2(C - Math.min(C, +f.part || 0))); }
  function ownStatus(f, C) {
    var full = (f.draws || []).length && drawsSum(f) >= ownShare(f, C) - 0.009;
    if (full) { f.status = 'funded'; if (!f.fundedAt) f.fundedAt = Date.now(); } else { f.status = 'approved'; delete f.fundedAt; }
  }
  function finOwnHtml(j) {
    var f = j.pay.fin, C = P.contract(j), paid = r2(+j.collected || 0), jid = j.id, draws = f.draws || [], got = drawsSum(f), share = ownShare(f, C), left = Math.max(0, r2(share - got));
    var first = String(j.name || '').split(' ')[0], F = esc(first || 'your customer'), L = esc(f.lender || 'their lender'), LU = esc(f.lender || 'Their lender');
    var b = function (cls, fn, label) { return '<button type="button" class="' + cls + '" onclick="' + fn + '">' + label + '</button>'; };
    var rec = '<div class="pp-row pp-inl"><span class="qx-in"><i>$</i><input type="number" min="0" step="any" inputmode="decimal" id="pp-own-amt" placeholder="Amount" aria-label="Amount that arrived from the lender"></span>' + b('bpx-addbtn sm', 'BPP.fin(\'' + jid + '\',\'draw\')', 'Record payment') + '</div>';
    var funded = f.status === 'funded', ix = funded ? 3 : (draws.length || finished(j)) ? 2 : 1, next;
    if (funded) next = nextHtml(LU + ' paid you ' + m2(got), 'Their part of this job is paid in full.', '<span class="pjk-tag ok">Paid ' + day(f.fundedAt) + '</span>', 1);
    else if (draws.length) next = nextHtml('Record the next payment', m2(got) + ' has come in from ' + L + '. ' + m2(left) + ' of their part is still to come.', rec);
    else if (finished(j)) next = nextHtml('Record the money when it lands', 'The job is done. ' + LU + ' pays you by check or transfer. A check made out to you and ' + F + ' needs ' + F + '’s signature before you deposit it.', rec);
    else next = nextHtml('Do the work', F + ' arranged their own loan' + (f.lender ? ' with ' + L : '') + '. When ' + L + ' pays you, in one payment or in stages, record it here.', rec);
    var rows = draws.map(function (d, i) {
      return '<li class="pp-st paid"><i><span class="ms">check</span></i><div class="pp-st-t"><b>Payment ' + (i + 1) + ' from ' + L + '</b><small>' + day(d.at) + (d.ref ? ' · tracking number ' + esc(d.ref) : '') + '</small></div>'
        + '<div class="pp-st-a"><b>' + m2(d.amount) + '</b><span class="pjk-tag ok">Received</span></div><div class="pp-st-b">' + b('bpx-rowbtn', 'BPP.fin(\'' + jid + '\',\'undraw:' + d.id + '\')', 'Undo') + '</div></li>';
    }).join('');
    var s = P.step(j, 'own');
    if (s && s.state !== 'none') {
      var bd = BADGE[s.state], acts = '', bill = 'BPP.bill(\'' + jid + '\',\'own\')', mark = 'BPP.paidBy(\'' + jid + '\',\'own\')';
      if (s.state === 'due') acts = b('bpx-addbtn sm', bill, 'Send invoice') + b('bpx-rowbtn', mark, 'Mark paid');
      if (s.state === 'sent') acts = b('bpx-rowbtn', mark, 'Mark paid') + b('bpx-rowbtn', bill, 'Send again');
      if (s.state === 'later') acts = b('bpx-rowbtn', 'BPP.ready(\'' + jid + '\',\'own\')', 'Mark ready to bill');
      rows += '<li class="pp-st ' + s.state + '"><i>' + (s.state === 'paid' ? '<span class="ms">check</span>' : '<span class="ms">person</span>') + '</i><div class="pp-st-t"><b>' + F + '’s part</b><small>' + (s.state === 'paid' ? 'Paid' : s.state === 'sent' ? 'Invoice sent ' + day(s.sentAt) : 'What the loan doesn’t cover. ' + esc(whenText(s))) + '</small></div>'
        + '<div class="pp-st-a"><b>' + m2(s.amount) + '</b><span class="pjk-tag ' + bd[1] + '">' + bd[0] + '</span></div>' + (acts ? '<div class="pp-st-b">' + acts + '</div>' : '') + '</li>';
    }
    var box = function (ic, t, d) { return '<div><span class="ms" aria-hidden="true">' + ic + '</span><b>' + t + '</b><small>' + d + '</small></div>'; }, go = '<span class="ms" aria-hidden="true">arrow_forward</span>';
    var more = '<div class="pp-way">' + box('person', esc(first || 'Customer'), 'repays their lender') + go + box('account_balance', LU, 'pays you') + go + box('savings', 'Your bank', 'check or transfer') + '</div>'
      + '<p class="pp-note">' + LU + ' pays you directly. It doesn’t go through BuilderPro or Stripe, so record each payment here when it arrives. If they pay in stages, ask ' + F + ' what the lender needs from you before each one, such as photos or an inspection.</p>';
    return money3(C, paid, C - paid) + pathHtml(['Their own loan', 'Do the work', (f.lender || 'Lender') + ' pays you'], ix) + next + (rows ? '<ol class="pp-steps">' + rows + '</ol>' : '') + moreHtml(jid, 'Where the money goes', more);
  }
  function finHtml(j) {
    if ((j.pay.fin || {}).own) return finOwnHtml(j);
    var f = j.pay.fin || {}, C = P.contract(j), paid = r2(+j.collected || 0), st = f.status || 'offered';
    var first = String(j.name || '').split(' ')[0], F = esc(first || 'your customer'), ph = String(j.phone || '').replace(/[^\d+]/g, ''), L = esc(f.lender || 'the lender'), jid = j.id;
    var text = 'Hi ' + first + ', you can apply for monthly payments for your project with ' + (f.lender || 'our lender') + ' here: ' + (f.link || '');
    var b = function (cls, fn, label) { return '<button type="button" class="' + cls + '" onclick="' + fn + '">' + label + '</button>'; };
    var appr = '<div class="pp-row pp-inl"><span class="qx-in"><i>$</i><input type="number" min="0" step="any" id="pp-fin-appr" placeholder="Approved amount" aria-label="Approved amount" value="' + (f.approved || C || '') + '"></span>' + b('bpx-rowbtn', 'BPP.fin(\'' + jid + '\',\'approved\')', 'Mark approved') + '</div>';
    var ix = st === 'funded' ? 4 : st === 'approved' ? (f.askedAt || finished(j) ? 3 : 2) : st === 'applied' ? 1 : 0, next;
    if (st === 'funded') next = nextHtml(L + ' paid you ' + m2(f.funded || 0), F + ' now pays ' + L + ' monthly. The ' + m2(f.fee || 0) + ' fee is on this job as a cost.' + (f.ref ? ' Tracking number ' + esc(f.ref) + '.' : ''), '<span class="pjk-tag ok">Funded ' + day(f.fundedAt) + '</span>' + b('bpx-rowbtn', 'BPP.fin(\'' + jid + '\',\'undo\')', 'Undo'), 1);
    else if (st === 'approved') next = nextHtml(f.askedAt ? 'Record the money when it lands' : finished(j) ? 'Ask ' + L + ' to pay you' : 'Do the work',
      (f.askedAt ? 'You asked ' + L + ' to pay you ' + day(f.askedAt) + '. It usually takes 1 to 3 business days.' : (finished(j) ? 'The job is done. ' : 'When it is done, ') + 'ask ' + L + ' to pay you, on their website or app. Most lenders ask ' + F + ' to confirm the work is finished first.'),
      (f.askedAt ? '' : b('bpx-addbtn sm', 'BPP.fin(\'' + jid + '\',\'asked\')', 'I asked them to pay me'))
      + '<div class="pp-row pp-inl"><span class="qx-in"><i>$</i><input type="number" min="0" step="any" id="pp-fin-paid" placeholder="What landed in your bank" aria-label="What landed in your bank"></span><span class="qx-in"><i>$</i><input type="number" min="0" step="any" id="pp-fin-fee" placeholder="Lender fee" aria-label="Lender fee"></span>' + b(f.askedAt ? 'bpx-addbtn sm' : 'bpx-rowbtn', 'BPP.fin(\'' + jid + '\',\'funded\')', 'Mark funded') + '</div>');
    else if (!f.link) next = nextHtml('Add your apply link', 'Every lender gives you a link for your customers. Add it and ' + F + ' can apply from their project page.', b('bpx-addbtn sm', 'BPP.choose(\'' + jid + '\',\'' + (hostOf() || {}).id + '\')', 'Add the link') + appr);
    else if (st === 'applied') next = nextHtml('Waiting on ' + L, F + ' applied. Most lenders answer in minutes. When they are approved, put the amount here.', appr);
    else next = nextHtml('Send ' + F + ' the link to apply', 'They apply on ' + L + '’s own site in a few minutes. You never see their credit.',
      (ph ? '<a class="bpx-addbtn sm" href="sms:' + escA(ph) + '?&body=' + escA(encodeURIComponent(text)) + '">Text it to ' + F + '</a>' : '') + b(ph ? 'bpx-rowbtn' : 'bpx-addbtn sm', 'BPP.copy(\'' + escA(f.link) + '\',this)', 'Copy the link') + b('bpx-rowbtn', 'BPP.fin(\'' + jid + '\',\'applied\')', 'They applied') + appr);
    var more = wayHtml(f, first)
      + '<div class="pp-finbox"><div><small>Lender</small><b>' + esc(f.lender || 'Not set') + '</b></div>'
      + (f.approved ? '<div><small>Approved</small><b>' + m2(f.approved) + '</b></div>' : '')
      + (f.funded ? '<div><small>Paid to you</small><b>' + m2(f.funded) + '</b></div><div><small>Lender fee</small><b>' + m2(f.fee || 0) + '</b></div>' : '') + (f.ref ? '<div><small>Tracking number</small><b>' + esc(f.ref) + '</b></div>' : '') + '</div>'
      + (f.link ? '<div class="pp-link"><code>' + esc(f.link) + '</code>' + b('bpx-rowbtn', 'BPP.copy(\'' + escA(f.link) + '\',this)', 'Copy') + '</div>' : '');
    return money3(C, paid, C - paid) + '<div id="pp-told"></div>' + pathHtml(['Apply', 'Approved', 'Do the work', (f.lender || 'Lender') + ' pays you'], ix) + next + moreHtml(jid, 'Where the money goes', more);
  }
  P.fin = function (jid, to) {
    var j = job(jid); if (!j || !j.pay) return;
    var f = j.pay.fin = j.pay.fin || {};
    if (f.own) {
      var C = P.contract(j), lname = f.lender || 'their lender';
      if (to === 'draw') {
        var amt = r2(num(($('pp-own-amt') || {}).value)); if (!(amt > 0)) { toast('Type the amount that arrived.', 'error'); return; }
        if (j.sample) { toast('This is the sample, so nothing is recorded.'); return; }
        var left = Math.max(0, r2(ownShare(f, C) - drawsSum(f))), n0 = (f.draws || []).length;
        var putD = function () {
          if ((f.draws || []).length !== n0) return;
          var d = { id: uid('ld'), amount: amt, at: Date.now() };
          collect(j, amt); d.ref = track(j, amt, 'lender', 'Customer’s own lender', f.lender || 'Lender');
          (f.draws = f.draws || []).push(d); ownStatus(f, C);
          save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
          toast(m2(amt) + ' from ' + lname + ' recorded.' + tn(d.ref), 'success');
        };
        /* double confirmation for money, like every other payment */
        if (window.bpMoneyOk) { bpMoneyOk({ kind: 'pay', title: 'Did this land in your bank?', amount: amt, who: 'From ' + lname + ' \u00b7 ' + (j.name || 'Customer'),
          lines: [m2(amt) + ' comes off what is owed on this job.', amt > left + 0.009 ? 'That is more than the ' + m2(left) + ' still to come from the lender. Check the amount.' : left - amt > 0.009 ? m2(left - amt) + ' will still be to come from the lender.' : 'That is everything the lender owes on this job.'], cta: 'Yes, record ' + m2(amt) }).then(function (ok) { if (ok) putD(); }); return; }
        putD(); return;
      }
      if (String(to).indexOf('undraw:') === 0) {
        var dr = (f.draws || []).filter(function (x) { return 'undraw:' + x.id === to; })[0]; if (!dr) return;
        if (!confirm('Undo this payment? ' + m2(dr.amount) + ' comes off Paid so far.')) return;
        track(j, -(+dr.amount || 0), 'lender', 'Customer’s own lender', f.lender || 'Lender'); collect(j, -(+dr.amount || 0));
        f.draws = f.draws.filter(function (x) { return x !== dr; }); ownStatus(f, C);
        save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
      }
      return;
    }
    if (to === 'applied') { f.status = 'applied'; f.appliedAt = Date.now(); }
    if (to === 'asked') { f.askedAt = Date.now(); toast('Saved. We’ll remind you if it hasn’t come in after 5 days.', 'success'); }
    if (to === 'approved') {
      var a = num(($('pp-fin-appr') || {}).value); if (!(a > 0)) { toast('Type the approved amount.', 'error'); return; }
      f.status = 'approved'; f.approved = r2(a); f.approvedAt = Date.now();
    }
    if (to === 'funded') {
      var got = num(($('pp-fin-paid') || {}).value), fee = num(($('pp-fin-fee') || {}).value);
      if (!(got > 0)) { toast('Type what the lender paid you.', 'error'); return; }
      if (j.sample) { toast('This is the sample, so nothing is recorded.'); return; }
      var put = function () {
        if (f.status === 'funded') return;
        f.status = 'funded'; f.funded = r2(got); f.fee = r2(fee); f.fundedAt = Date.now();
        /* the customer's price is paid in full: what landed plus the fee the lender kept */
        collect(j, r2(got + fee)); addExpense(j, 'finfee:' + j.id, fee, 'Financing fee (' + (f.lender || 'lender') + ')');
        f.ref = track(j, got, 'lender', 'Financing' + (fee > 0 ? ', after a ' + m2(fee) + ' fee' : ''), f.lender || 'Lender');
        save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
        toast(m2(got) + ' from ' + (f.lender || 'the lender') + ' recorded.' + tn(f.ref), 'success');
      };
      /* double confirmation for money, like every other payment */
      if (window.bpMoneyOk) { bpMoneyOk({ kind: 'pay', title: 'Did this land in your bank?', amount: got, who: 'From ' + (f.lender || 'the lender') + ' \u00b7 ' + (j.name || 'Customer'),
        lines: [fee > 0 ? 'They kept ' + m2(fee) + '. It counts as a cost on this job.' : 'No lender fee.', m2(got + fee) + ' comes off what the customer owes.'], cta: 'Yes, record ' + m2(got) }).then(function (ok) { if (ok) put(); }); return; }
      put(); return;
    }
    if (to === 'undo' && f.status === 'funded') {
      if (!confirm('Undo the funding? ' + m2((f.funded || 0) + (f.fee || 0)) + ' comes off Paid so far.')) return;
      track(j, -(f.funded || 0), 'lender', 'Financing', f.lender || 'Lender');
      collect(j, -r2((f.funded || 0) + (f.fee || 0))); addExpense(j, 'finfee:' + j.id, 0, '');
      f.status = 'approved'; delete f.funded; delete f.fee; delete f.fundedAt; delete f.ref;
    }
    save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
  };
  P.copy = function (t, btn) {
    try { navigator.clipboard.writeText(t); } catch (e) {}
    if (btn) { var o = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = o; }, 1400); }
  };

  /* ---------- insurance ---------- */
  var INS_ST = { expected: ['Expected', ''], held: ['Held back', ''], requested: ['Requested', 'on'], submitted: ['Submitted', 'on'], approved: ['Approved', 'on'], endorse: ['Needs endorsement', 'warn'], received: ['Received', 'ok'], denied: ['Denied', 'late'] };
  function insTotals(j) {
    var ins = j.pay.ins || {}, ded = r2(+ins.deductible || 0), recv = insReceived(ins);
    var homeowner = Math.max(0, r2((+j.collected || 0) - recv)), dedPaid = Math.min(ded, homeowner);
    var claim = r2(ded + (ins.checks || []).reduce(function (t, c) { return t + (c.status === 'denied' || c.status === 'submitted' ? 0 : (+c.amount || 0)); }, 0));
    var cardAmt = r2((ins.checks || []).reduce(function (t, c) { return t + (c.card && c.status !== 'received' && c.status !== 'denied' ? (+c.amount || 0) : 0); }, 0));
    var cardPaid = Math.min(cardAmt, Math.max(0, r2(homeowner - dedPaid)));
    return { ded: ded, dedPaid: dedPaid, recv: recv, cardPaid: cardPaid, claim: claim, owed: Math.max(0, r2(claim - recv - dedPaid - cardPaid)) };
  }
  P.insTotals = function (j) { return j && j.pay && j.pay.method === 'insurance' ? insTotals(j) : null; };
  function insHtml(j) {
    var ins = j.pay.ins || {}, t = insTotals(j), C = P.contract(j), ded = P.step(j, 'ded'), jid = j.id;
    var tel = String(ins.adjPhone || '').replace(/[^\d+]/g, ''), F = esc(String(j.name || '').split(' ')[0] || 'the homeowner'), I = esc(ins.carrier || 'the insurer');
    var b = function (cls, fn, label) { return '<button type="button" class="' + cls + '" onclick="' + fn + '">' + label + '</button>'; };
    var live = function (c) { return c.status !== 'received' && c.status !== 'denied' && +c.amount > 0; };
    var checks = ins.checks || [], dep = checks.filter(function (c) { return c.kind === 'dep'; })[0];
    var cardDue = checks.filter(function (c) { var s = c.card && live(c) ? P.step(j, 'chk:' + c.id) : null; return s && s.state !== 'paid'; })[0];
    var open1 = checks.filter(function (c) { return c.kind !== 'dep' && !c.card && live(c) && c.status !== 'submitted'; })[0];
    var depOpen = dep && !dep.card && live(dep), dedOpen = ded && (ded.state === 'due' || ded.state === 'sent');
    var got = function (c) { return c.status === 'endorse' ? b('bpx-addbtn sm', 'BPP.insEndorsed(\'' + jid + '\',\'' + c.id + '\')', 'Signed and deposited') : b('bpx-addbtn sm', 'BPP.insGot(\'' + jid + '\',\'' + c.id + '\')', 'I have the check'); };
    var comp = function (cls) { return b(cls, 'BPP.insCompletion(\'' + jid + '\')', 'Completion invoice'); };
    var ix, next;
    if (!checks.some(function (c) { return +c.amount > 0; }) && !(t.ded > 0)) { ix = 0; next = nextHtml('Add the insurer’s numbers', 'Copy the total, the deductible and the amount held back from the insurer’s estimate.', b('bpx-addbtn sm', 'BPP.choose(\'' + jid + '\',\'' + (hostOf() || {}).id + '\')', 'Add the numbers')); }
    else if (dedOpen) { ix = 0; next = nextHtml('Collect the ' + m2(ded.left) + ' deductible', F + ' pays this part themselves. The insurance pays the rest.' + (ded.state === 'sent' ? ' The invoice is sent.' : ''), (ded.state === 'due' ? b('bpx-addbtn sm', 'BPP.bill(\'' + jid + '\',\'ded\')', 'Send invoice') : '') + b('bpx-rowbtn', 'BPP.paidBy(\'' + jid + '\',\'ded\')', 'Mark paid')); }
    else if (cardDue) { var cs = P.step(j, 'chk:' + cardDue.id); ix = cardDue.kind === 'dep' ? 3 : 1; next = nextHtml('Bill ' + F + ' ' + m2(cs.left) + ' by card', F + ' deposited the insurer’s check and pays you by card.' + (cs.state === 'sent' ? ' The invoice is sent.' : ''), (cs.state === 'due' ? b('bpx-addbtn sm', 'BPP.bill(\'' + jid + '\',\'chk:' + cardDue.id + '\')', 'Send invoice') : '') + b('bpx-rowbtn', 'BPP.insCard(\'' + jid + '\',\'' + cardDue.id + '\',0)', 'They’ll bring the check instead')); }
    else if (open1) { ix = 1; next = open1.status === 'endorse' ? nextHtml('Waiting on the mortgage company', 'The ' + m2(open1.amount) + ' check has the mortgage company’s name on it, so they sign it first. Tap when it is signed and in your bank.', got(open1))
      : nextHtml('Get the ' + ckName(open1).toLowerCase() + ', ' + m2(open1.amount), open1.told ? F + ' has it' + (open1.told === 'mail' ? ' and is mailing it to you.' : open1.told === 'mortgage' ? '. The mortgage company has to sign it first.' : ' and will hand it to you.') + ' Tap when it is in your hand.' : I + ' usually sends it to ' + F + ', who passes it to you. Tap when it is in your hand.', got(open1)); }
    else if (depOpen && !finished(j) && !ins.completionAt) { ix = 2; next = nextHtml('Do the work', 'When it is done, send ' + I + ' the completion invoice. That releases the final ' + m2(dep.amount) + '.', comp('bpx-rowbtn')); }
    else if (depOpen && !ins.completionAt) { ix = 3; next = nextHtml('Send the completion invoice', 'The work is done. This asks ' + I + ' to release the final ' + m2(dep.amount) + '.', comp('bpx-addbtn sm')); }
    else if (depOpen) { ix = 3; next = dep.status === 'endorse' ? nextHtml('Waiting on the mortgage company', 'They sign the final check first. Tap when it is signed and in your bank.', got(dep)) : nextHtml('Get the final check, ' + m2(dep.amount), 'You sent the completion invoice ' + day(ins.completionAt) + '. You get a reminder if nothing comes in 30 days.', got(dep) + comp('bpx-rowbtn')); }
    else if (t.owed <= 0.009) { ix = 4; next = nextHtml('Paid in full', 'Everything on this claim is in.', '', 1); }
    else { ix = finished(j) ? 3 : 2; next = nextHtml(finished(j) ? 'Waiting on the insurer' : 'Do the work', m2(t.owed) + ' is still to come. See the checks below.', ''); }
    var h = '<div class="pp-m3"><div><small>Claim total</small><b>' + m2(t.claim) + '</b></div><div><small>Received</small><b>' + m2(t.recv + t.dedPaid + t.cardPaid) + '</b></div><div class="due"><small>Still owed</small><b>' + m2(t.owed) + '</b></div></div>'
      + '<div id="pp-told"></div>' + pathHtml(['Deductible', 'First check', 'Do the work', 'Final check'], ix) + next;
    if (t.claim > 0 && Math.abs(t.claim - C) > 0.5 && j.status !== 'quote') h += '<div class="pp-warn"><span>Your price is ' + m2(C) + ', the claim adds up to ' + m2(t.claim) + '.</span>' + b('bpx-rowbtn', 'BPP.insUseClaim(\'' + jid + '\')', 'Use the claim total as the price') + '</div>';
    var m = '<div class="pp-claim"><div><small>Insurance</small><b>' + esc(ins.carrier || 'Not set') + '</b></div><div><small>Claim</small><b>' + esc(ins.claim || '—') + '</b></div>'
      + '<div><small>Adjuster</small><b>' + esc(ins.adjuster || '—') + (tel ? ' <a href="tel:' + escA(tel) + '">' + esc(ins.adjPhone) + '</a>' : '') + '</b></div></div>';
    m += '<table class="pp-it"><tbody>';
    m += '<tr><td><b>Deductible</b><small>from the homeowner</small></td><td>' + m2(t.ded) + '</td><td><span class="pjk-tag ' + (t.ded > 0 && t.dedPaid >= t.ded - 0.009 ? 'ok">Paid' : ded && ded.state === 'sent' ? 'on">Invoice sent' : '">Due') + '</span></td><td>'
      + (ded && ded.state === 'due' ? b('bpx-rowbtn', 'BPP.bill(\'' + jid + '\',\'ded\')', 'Send invoice') : '')
      + (dedOpen ? b('bpx-rowbtn', 'BPP.paidBy(\'' + jid + '\',\'ded\')', 'Mark paid') : '') + '</td></tr>';
    checks.forEach(function (c) {
      var s = INS_ST[c.status] || [c.status, ''], a = '', cs = c.card && c.status !== 'received' && c.status !== 'denied' ? P.step(j, 'chk:' + c.id) : null;
      if (c.status === 'expected' || c.status === 'held' || c.status === 'requested' || c.status === 'approved') a = b('bpx-rowbtn', 'BPP.insGot(\'' + jid + '\',\'' + c.id + '\')', 'Received');
      if (c.status === 'submitted') a = b('bpx-rowbtn', 'BPP.insSt(\'' + jid + '\',\'' + c.id + '\',\'approved\')', 'Approved') + b('bpx-rowbtn', 'BPP.insSt(\'' + jid + '\',\'' + c.id + '\',\'denied\')', 'Denied');
      if (c.status === 'endorse') a = b('bpx-rowbtn', 'BPP.insEndorsed(\'' + jid + '\',\'' + c.id + '\')', 'Signed and deposited');
      if (c.card && c.status !== 'received' && c.status !== 'denied') {
        s = !cs || cs.state === 'paid' ? ['Paid by card', 'ok'] : cs.state === 'sent' ? ['Invoice sent', 'on'] : ['To invoice', ''];
        a = cs && cs.state !== 'paid' ? (cs.state === 'due' ? b('bpx-rowbtn', 'BPP.bill(\'' + jid + '\',\'chk:' + c.id + '\')', 'Send invoice') : '') + b('bpx-rowbtn', 'BPP.insCard(\'' + jid + '\',\'' + c.id + '\',0)', 'They’ll bring the check instead') : '';
      }
      if (c.status === 'received') a = b('bpx-rowbtn', 'BPP.insUndo(\'' + jid + '\',\'' + c.id + '\')', 'Undo');
      if (c.kind === 'supp' && c.status !== 'received') a += '<button type="button" class="qb-x" aria-label="Remove ' + escA(ckName(c)) + '" onclick="BPP.insDel(\'' + jid + '\',\'' + c.id + '\')">&times;</button>';
      m += '<tr><td><b>' + esc(ckName(c)) + '</b><small>' + (c.kind === 'dep' ? 'held back until the work is done' : c.kind === 'supp' ? 'supplement' + (c.note ? ': ' + esc(c.note) : '') : 'from ' + I) + (c.mortgage ? ' · mortgage co. on the check' : '') + (c.card ? ' · homeowner deposited it and pays you by card' : c.told && c.status !== 'received' ? ' · the homeowner has it' + (c.told === 'mail' ? ' and is mailing it' : c.told === 'hand' ? ' and will hand it over' : '') : '') + (c.at ? ' · ' + day(c.at) : '') + '</small></td>'
        + '<td>' + m2(c.amount) + '</td><td><span class="pjk-tag ' + s[1] + '">' + (c.status === 'endorse' ? 'Needs signature' : s[0]) + '</span></td><td>' + a + '</td></tr>';
    });
    m += '</tbody></table>';
    m += '<p class="pp-note">Found damage the adjuster missed? Add it here as a supplement and track it until it is paid.</p>'
      + '<div class="pp-row pp-inl" id="pp-supp"><input id="pp-supp-n" placeholder="What was missed" aria-label="Supplement: what was missed"><span class="qx-in"><i>$</i><input type="number" min="0" step="any" id="pp-supp-a" placeholder="Amount" aria-label="Supplement amount"></span>' + b('bpx-rowbtn', 'BPP.insSupp(\'' + jid + '\')', '+ Add supplement') + '</div>';
    m += '<div class="pp-row">' + comp('bpx-rowbtn')
      + (ins.completionAt ? '<span class="bpx-mut">Sent ' + day(ins.completionAt) + (dep && dep.status !== 'received' ? '. Final check not in yet: you get a reminder after 30 days.' : '') + '</span>' : '<span class="bpx-mut">For when the work is done. It asks the insurer to release the final check.</span>') + '</div>';
    return h + moreHtml(jid, 'All checks and claim details', m);
  }
  P.insCard = function (jid, id, on) { var j = job(jid), c = j && insCheck(j, id); if (!c) return; if (on) c.card = true; else delete c.card; save(); P.render(jid); if (window.bpQbInvs) bpQbInvs(); };

  /* ---------- what the homeowner told us from their project page ----------
     customer-portal (ins_check, fin_status) writes fixed sentences into the message thread. Here they turn
     into one tap on the Money tab. Nothing is recorded as paid from this: money still goes through Received,
     an invoice or Mark funded. Handled notes are remembered on the plan (pay.told). */
  var TOLD_INS = /^Insurance check: \$([\d,]+(?:\.\d+)?) arrived\.\s*(.*)$/i, TOLD_FIN = /^Financing update:\s*(.*)$/i;
  function toldParse(m) {
    var b = String(m.body || ''), x = TOLD_INS.exec(b);
    if (x) { var r = x[2] || ''; return { id: m.id, at: m.created_at, kind: 'ins', amount: num(x[1]), how: /by card/i.test(r) ? 'card' : /mortgage/i.test(r) ? 'mortgage' : /mail/i.test(r) ? 'mail' : 'hand', text: r }; }
    x = TOLD_FIN.exec(b); if (!x) return null;
    var a = /approved for \$([\d,]+(?:\.\d+)?)/i.exec(x[1]);
    return { id: m.id, at: m.created_at, kind: 'fin', status: a ? 'approved' : 'applied', amount: a ? num(a[1]) : 0, text: x[1] };
  }
  /* the open check this one is: the same amount, else the first check if it hasn't come yet, else a new line */
  function toldCheck(j, amt, used) {
    var open = ((j.pay.ins || {}).checks || []).filter(function (c) { return c.status !== 'received' && c.status !== 'denied' && c.status !== 'endorse' && !c.card && !c.told && !(used && used[c.id]); });
    /* a different amount only ever replaces the first check's estimate; the held-back and extra amounts are left alone */
    return open.filter(function (c) { return Math.abs((+c.amount || 0) - amt) < 1; })[0] || open.filter(function (c) { return c.kind === 'acv' && c.status === 'expected'; })[0] || null;
  }
  /* each waiting note gets its own check, oldest note first */
  function toldPick(j, list, id) {
    var used = {}, hit = null;
    (list || []).some(function (t) { if (t.kind !== 'ins') return false; var c = toldCheck(j, t.amount, used); if (c) used[c.id] = 1; if (String(t.id) === String(id)) { hit = c; return true; } return false; });
    return hit;
  }
  function toldDraw(j) {
    var h = $('pp-told'); if (!h || !window.bpCustMsgs || j.sample) return;
    var jid = j.id, method = j.pay.method;
    bpCustMsgs(jid).then(function (ms) {
      var host = $('pp-told'), jj = job(jid); if (!host || !jj || !jj.pay || (hostOf() || {}).getAttribute('data-jid') !== jid) return;
      var done = jj.pay.told || {}, f = jj.pay.fin || {}, first = esc(String(jj.name || 'The homeowner').split(' ')[0]);
      var list = (ms || []).filter(function (m) { return m && m.from_customer; }).map(toldParse).filter(function (t) {
        if (!t || done[t.id] || t.kind !== (method === 'insurance' ? 'ins' : 'fin')) return false;
        if (t.kind === 'fin') { var ix = ['offered', 'applied', 'approved', 'funded'].indexOf(f.status || 'offered'); return ix < (t.status === 'approved' ? 2 : 1); }
        return true;
      });
      host.innerHTML = list.map(function (t) {
        var say, act;
        if (t.kind === 'ins') {
          var c = toldPick(jj, list, t.id), diff = c && Math.abs((+c.amount || 0) - t.amount) >= 1;
          say = '<b>' + first + ' got a ' + m2(t.amount) + ' check from the insurer.</b><span>' + (t.how === 'card' ? 'They deposited it and want to pay you by card.' : t.how === 'mortgage' ? 'It is made out to them and their mortgage company, so it needs the mortgage company’s signature first.' : t.how === 'mail' ? 'They are mailing it to you.' : 'They will hand it to you.')
            + (c ? ' This looks like the ' + esc(ckName(c).toLowerCase()) + (diff ? ', which you had at ' + m2(c.amount) + '. It changes to ' + m2(t.amount) + '.' : '.') : ' It goes on the claim as a new check.') + '</span>';
          act = t.how === 'card' ? 'Bill it by card' : 'Add it to the claim';
        } else {
          say = '<b>' + first + (t.status === 'approved' ? ' says they were approved for ' + m2(t.amount) + '.' : ' says they applied.') + '</b><span>Check it with ' + esc(f.lender || 'the lender') + ' if you want to be sure. Nothing counts as paid until the money lands in your bank.</span>';
          act = t.status === 'approved' ? 'Mark approved' : 'Mark applied';
        }
        return '<div class="pp-told"><span class="ms" aria-hidden="true">' + (t.kind === 'ins' ? 'mail' : 'account_balance') + '</span><div>' + say + '<small>From their project page, ' + day(Date.parse(t.at)) + '</small></div>'
          + '<div class="pp-told-a"><button type="button" class="bpx-addbtn sm" onclick="BPP.toldDo(\'' + jid + '\',\'' + escA(t.id) + '\')">' + act + '</button><button type="button" class="bpx-rowbtn" onclick="BPP.toldDo(\'' + jid + '\',\'' + escA(t.id) + '\',1)">Dismiss</button></div></div>';
      }).join('');
      P._told = list;
    }).catch(function () {});
  }
  P.toldDo = function (jid, id, skip) {
    var j = job(jid), t = (P._told || []).filter(function (x) { return String(x.id) === String(id); })[0]; if (!j || !j.pay || !t) return;
    if (skip) (j.pay.told = j.pay.told || {})[t.id] = Date.now();
    if (skip) { save(); P.render(jid); return; }
    if (t.kind === 'fin') {
      var f = j.pay.fin = j.pay.fin || {};
      if (t.status === 'approved') { f.status = 'approved'; f.approved = r2(t.amount); f.approvedAt = Date.now(); if (!f.appliedAt) f.appliedAt = Date.now(); }
      else { f.status = 'applied'; f.appliedAt = Date.now(); }
      (j.pay.told = j.pay.told || {})[t.id] = Date.now();
      save(); P.render(jid); toast(t.status === 'approved' ? 'Marked approved for ' + m2(t.amount) + '.' : 'Marked applied.', 'success'); return;
    }
    var ins = j.pay.ins = j.pay.ins || {}, c = toldPick(j, P._told, t.id);
    if (!c) { c = { id: uid('ic'), kind: 'supp', name: 'Insurance check', status: 'approved' }; (ins.checks = ins.checks || []).push(c); }
    c.amount = r2(t.amount); c.told = t.how; c.toldAt = Date.now(); (j.pay.told = j.pay.told || {})[t.id] = Date.now();
    if (t.how === 'mortgage') c.mortgage = true;
    if (t.how === 'card') c.card = true;
    save(); P.render(jid); if (window.bpQbInvs) bpQbInvs();
    toast(t.how === 'card' ? 'Added. Send the invoice and they can pay by card.' : t.how === 'mortgage' ? 'Added. Mark it when the mortgage company has signed and it is deposited.' : 'Added. Tap Received when the check is in your hand.', 'success');
  };
  function insCheck(j, id) { return ((j.pay.ins || {}).checks || []).filter(function (c) { return c.id === id; })[0]; }
  P.insGot = function (jid, id) {
    var j = job(jid), c = j && insCheck(j, id); if (!c) return;
    if (j.sample) { toast('This is the sample, so nothing is recorded.'); return; }
    if (!(+c.amount > 0)) { toast('This check has no amount yet. Use Change to add it.', 'error'); return; }
    if (c.mortgage) { c.status = 'endorse'; c.at = Date.now(); save(); P.render(jid); toast('Waiting on the mortgage company to endorse it. Mark it when it is deposited.'); return; }
    c.status = 'received'; c.at = Date.now(); collect(j, +c.amount); save(); var r = track(j, +c.amount, 'insurer', c.name, (j.pay.ins || {}).carrier || j.name); P.render(jid); toast(m2(c.amount) + ' received from the insurer.' + tn(r), 'success');
  };
  P.insEndorsed = function (jid, id) {
    var j = job(jid), c = j && insCheck(j, id); if (!c) return;
    c.status = 'received'; c.at = Date.now(); collect(j, +c.amount || 0); save(); var r = track(j, +c.amount, 'insurer', c.name, (j.pay.ins || {}).carrier || j.name); P.render(jid); toast(m2(c.amount) + ' deposited.' + tn(r), 'success');
  };
  P.insUndo = function (jid, id) {
    var j = job(jid), c = j && insCheck(j, id); if (!c || c.status !== 'received') return;
    if (!confirm('Undo? ' + m2(c.amount) + ' comes off Paid so far.')) return;
    collect(j, -(+c.amount || 0)); c.status = c.kind === 'dep' ? ((j.pay.ins || {}).completionAt ? 'requested' : 'held') : c.kind === 'supp' ? 'approved' : 'expected'; delete c.at;
    track(j, -(+c.amount || 0), 'insurer', c.name, (j.pay.ins || {}).carrier || j.name);
    save(); P.render(jid);
  };
  P.insSt = function (jid, id, st) { var j = job(jid), c = j && insCheck(j, id); if (!c) return; c.status = st; save(); P.render(jid); };
  P.insDel = function (jid, id) { var j = job(jid); if (!j) return; var ins = j.pay.ins; ins.checks = ins.checks.filter(function (c) { return c.id !== id || c.status === 'received'; }); save(); P.render(jid); };
  P.insSupp = function (jid) {
    var j = job(jid); if (!j) return;
    var n = String(($('pp-supp-n') || {}).value || '').trim(), a = num(($('pp-supp-a') || {}).value);
    if (!(a > 0)) { toast('Type the supplement amount.', 'error'); return; }
    var ins = j.pay.ins = j.pay.ins || { checks: [] }; ins.checks = ins.checks || [];
    var k = ins.checks.filter(function (c) { return c.kind === 'supp'; }).length + 1;
    ins.checks.push({ id: uid('ic'), kind: 'supp', name: 'Supplement ' + k, note: n, amount: r2(a), status: 'submitted', mortgage: (ins.checks.filter(function (c) { return c.kind === 'acv'; })[0] || {}).mortgage || false });
    save(); P.render(jid);
  };
  P.insUseClaim = function (jid) {
    var j = job(jid); if (!j) return; var t = insTotals(j);
    j.estimate = t.claim;
    if (window._bpProjId === j.id) { var e = $('bpx-pj-est'); if (e) { e.value = m0(t.claim); if (window.bpProjBal) try { bpProjBal(); } catch (x) {} } }
    save(); P.render(jid);
  };
  /* the completion invoice: every line of the work, the claim number, a
     certificate of completion. Opens to print or save as PDF. */
  P.insCompletion = function (jid) {
    var j = job(jid); if (!j) return;
    var ins = j.pay.ins || {}, st = {}; try { st = bpSettingsGet() || {}; } catch (e) {}
    var co = st.company || {}, t = insTotals(j), C = P.contract(j);
    var lines = [];
    try { if (j.quote && window.BPQ && BPQ.calc) lines = BPQ.calc(j.id).lines; } catch (e) {}
    if (!lines.length) lines = [{ name: j.title || 'Work performed', qty: 1, price: C }];
    var sub = r2(lines.reduce(function (s, l) { return s + r2(l.qty * l.price); }, 0));
    var dt = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    var dep = (ins.checks || []).filter(function (c) { return c.kind === 'dep'; })[0];
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>Completion invoice ' + esc(ins.claim || '') + '</title><style>body{font:13px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1D1F23;max-width:780px;margin:32px auto;padding:0 24px}h1{font-size:26px;margin:0}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{padding:8px 6px;border-bottom:1px solid #E1E7EF;text-align:left}th:not(:first-child),td:not(:first-child){text-align:right;white-space:nowrap}.m{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;margin-top:18px}.m div{min-width:160px}.m b{display:block}.t td{font-weight:700;border-top:2px solid #1D1F23}.cert{margin-top:28px;padding:16px;border:1px solid #CDD5E0;border-radius:8px}.sig{display:flex;gap:40px;margin-top:36px}.sig div{flex:1;border-top:1px solid #1D1F23;padding-top:6px;font-size:12px;color:#4b5563}@media print{button{display:none}}</style></head><body>'
      + '<button onclick="print()" style="float:right;padding:8px 14px">Print or save PDF</button>'
      + '<h1>Completion invoice</h1><div>' + esc(co.name || '') + (co.phone ? ' · ' + esc(co.phone) : '') + (co.address ? '<br>' + esc(co.address) : '') + '</div>'
      + '<div class="m"><div><b>Insured</b>' + esc(j.name || '') + '<br>' + esc(j.addr || '') + '</div><div><b>Insurance company</b>' + esc(ins.carrier || '') + '</div><div><b>Claim number</b>' + esc(ins.claim || '') + '</div><div><b>Date</b>' + dt + '</div></div>'
      + '<table><thead><tr><th>Work performed</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead><tbody>'
      + lines.map(function (l) { return '<tr><td>' + esc(l.name) + '</td><td>' + (+l.qty % 1 ? r2(l.qty) : +l.qty) + (l.unit && l.unit !== 'ea' ? ' ' + esc(l.unit) : '') + '</td><td>' + m2(l.price) + '</td><td>' + m2(l.qty * l.price) + '</td></tr>'; }).join('')
      + '<tr class="t"><td>Total for the work</td><td></td><td></td><td>' + m2(sub) + '</td></tr></tbody></table>'
      + '<table><tbody><tr><td>Claim total</td><td>' + m2(t.claim) + '</td></tr><tr><td>Received from the insurer</td><td>' + m2(t.recv) + '</td></tr><tr><td>Deductible (paid by the insured)</td><td>' + m2(t.ded) + '</td></tr>'
      + (dep && dep.status !== 'received' ? '<tr class="t"><td>Recoverable depreciation now due</td><td>' + m2(dep.amount) + '</td></tr>' : '<tr class="t"><td>Balance due</td><td>' + m2(t.owed) + '</td></tr>') + '</tbody></table>'
      + '<div class="cert"><b>Certificate of completion</b><p>The work above at ' + esc(j.addr || 'the insured property') + ' was completed on ' + dt + '. We ask that the recoverable depreciation be released.</p>'
      + '<div class="sig"><div>Contractor signature and date</div><div>Insured signature and date</div></div></div></body></html>';
    var w = window.open('', '_blank');
    if (!w) { toast('Your browser blocked the new tab. Allow pop-ups for this site and try again.', 'error'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    if (!j.sample) {
      ins.completionAt = Date.now();
      (ins.checks || []).forEach(function (c) { if (c.kind === 'dep' && c.status === 'held') c.status = 'requested'; });
      save();
    }
    P.render(jid);
  };

  /* ---------- the project sheet: a Payment plan section at the top of Money ---------- */
  function mountSheet() {
    var pane = document.querySelector('[data-pj-pane="money"]'), id = window._bpProjId;
    if (!pane || !id || (window.bpTeamIsCrew && bpTeamIsCrew())) return;
    if (!$('bpx-pj-pay')) { var s = document.createElement('section'); s.className = 'pjs-sec pp-sec'; s.id = 'bpx-pj-pay'; pane.insertBefore(s, pane.firstChild); }
    if (!$('bpx-pj-log')) { var lg = document.createElement('section'); lg.className = 'pjs-sec'; lg.id = 'bpx-pj-log'; $('bpx-pj-pay').after(lg); }
    P.render(id); if (window.bpMoneyJob) bpMoneyJob(id, $('bpx-pj-log'));
  }
  function hook() {
    if (!window.bpProjOpen || window.bpProjOpen._pp) return;
    var open = window.bpProjOpen;
    var w = function () { var r = open.apply(this, arguments); try { mountSheet(); } catch (e) { if (window.console) console.error(e); } return r; };
    w._pp = true; w._pjs = open._pjs; window.bpProjOpen = w;
  }
  hook();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook);

  /* ---------- the bell: payments ready to bill, a late insurance check, a loan to collect ---------- */
  var on = function () { return !!(window.BP_LIVE && window.BP_SB && BP_SB.rpc) && !(window.bpTeamIsCrew && bpTeamIsCrew()) && !(window.bpTeamIsSub && bpTeamIsSub()); };
  function ring(kind, title, body, link, pri, dedupe) {
    return Promise.resolve(BP_SB.rpc('bp_notify_self', { p_kind: kind, p_title: title, p_body: body, p_link: link, p_priority: pri, p_dedupe: dedupe })).catch(function () {});
  }
  function scan() {
    if (!on() || !window._bpFinLoaded) return;
    var mon = new Date().toISOString().slice(0, 7);
    jobs().forEach(function (j) {
      if (!j || !j.pay || j.sample) return;
      var nm = j.name || 'A customer';
      var nx = P.next(j);
      if (nx) ring('needs_invoice', 'Bill ' + nm + ': ' + nx.name.toLowerCase(), m2(nx.left) + ' is ready to invoice for ' + (j.title || 'the job') + '.', 'invoices', 'high', 'pp:' + j.id + ':' + nx.id);
      if (j.pay.method === 'insurance') {
        var ins = j.pay.ins || {}, dep = (ins.checks || []).filter(function (c) { return c.kind === 'dep' && c.status !== 'received'; })[0];
        if (dep && ins.completionAt && Date.now() - ins.completionAt > 30 * 864e5) ring('reminder', 'Depreciation check is late: ' + nm, (ins.carrier || 'The insurer') + ' has not released ' + m2(dep.amount) + ' on claim ' + (ins.claim || '') + '. Call the adjuster.', 'activejobs:' + j.id, 'high', 'ins-dep:' + j.id + ':' + mon);
      }
      if (j.pay.method === 'financing') {
        var f = j.pay.fin || {};
        if (f.status === 'approved' && f.askedAt) { if (Date.now() - f.askedAt > 5 * 864e5) ring('reminder', (f.lender || 'The lender') + ' hasn’t paid yet: ' + nm, 'You asked ' + day(f.askedAt) + '. Check your bank, then call them if it isn’t there.', 'activejobs:' + j.id, 'high', 'fin-late:' + j.id); }
        else if (f.status === 'approved' && finished(j)) ring('reminder', 'Collect from ' + (f.lender || (f.own ? 'their lender' : 'the lender')) + ': ' + nm, f.own ? 'The job is done. Record the lender’s payment when it arrives.' : 'The job is done. Ask the lender to fund it, then mark it funded.', 'activejobs:' + j.id, 'high', 'fin:' + j.id);
      }
    });
  }
  setTimeout(scan, 15000); setInterval(scan, 600000);
})();
