/* ==================================================================
   What each automation does in BuilderPro (2026-12-01), drawn the way
   the old CRM's workflow builder draws it: triggers on top, then the steps.
   portal/automations.js shows these on Settings > Automations (and the
   Command Center's Automations tab). They describe what actually runs:
   functions/automations (the 5-minute timer), functions/inbox (texts and
   calls), functions/lisa (Lisa by text), functions/invoices, the calendar.

   Step: [type, detail, title?]   type: sms, email, ai (Lisa), alert, wait,
         tag, note, stage, sys (BuilderPro does it), end, goto
   Branch: { if: 'question', paths: [{ label, when?, steps: [...] }] }
   Trigger: [type, detail]   type: created, tag, ai, call, reply, appt, est,
         inv, bp (a BuilderPro event), date
   {{x}} shows as a chip.
   ================================================================== */
(function () {
  'use strict';
  var E = ['end'];
  var TEXT = ['Texts 8am to 8pm their time', 'Never to anyone who texted STOP', 'Starts once your business number is live'];
  var MAIL = ['From your business name', 'Replies go to your email', 'Off until you switch it on'];
  var ALERT = ['On by default', 'Alert in the app (and your phone, if notifications are on)'];
  /* an email to the customer when a BuilderPro event happens */
  function ev(trigger, subject, body, extra) {
    return { triggers: [['bp', trigger]], settings: MAIL.concat(extra || []), steps: [{ 'if': 'Sample or test job?', paths: [
      { label: 'Sample / test', steps: [['sys', 'Skipped, nothing is sent'], E] },
      { label: 'Real job', steps: [['email', subject + '<br><span class="wa-q">' + body + '</span>'], E] }] }] };
  }
  /* an alert to you when a BuilderPro event happens */
  function heads(trigger, title, body, high) {
    return { triggers: [['bp', trigger]], settings: ALERT.concat(high ? ['High priority'] : []), steps: [['alert', title + (body ? '<br><span class="wa-q">' + body + '</span>' : '')], E] };
  }
  var FOLLOW = [['wait', 'For a reply, up to 1 day'],
    { 'if': 'Did they reply?', paths: [
      { label: 'Replied', steps: [['ai', 'Lisa takes the conversation: answers from what she knows, books the free inspection, saves the lead'], E] },
      { label: 'No reply', steps: [['sms', '“Hi {{first name}}, just checking in. Do you still need help with your project? Happy to set up a free inspection.”', 'Follow-up 1'],
        ['wait', '3 more days, for a reply'], ['sms', '“Last check-in from {{business}}. If you ever need us, just text here or call {{your phone}}.”', 'Follow-up 2'],
        ['wait', '3 more days'], ['tag', 'Needs time'], E] }] }];

  window.BP_AUTOFLOWS = {
    /* ---------------- new leads to booked ---------------- */
    '01': { triggers: [['created', 'New lead with a phone number: website form, chat, lead sources, a missed call']], settings: TEXT.concat(['Once per person']), steps: [
      { 'if': 'Who is it?', paths: [
        { label: 'Skip', when: 'Already a customer, already texting, sample or test, said STOP', steps: [E] },
        { label: 'New lead', steps: [['sms', '“Hi {{first name}}, this is {{Lisa}} with {{business}}. Thanks for reaching out! What kind of project can we help you with?”', 'First text, within a minute']].concat(FOLLOW) }] }] },
    'S3': { triggers: [['created', 'Any new contact that didn’t get a first text']], settings: TEXT, steps: [
      { 'if': 'Already in a conversation?', paths: [
        { label: 'Yes', steps: [E] },
        { label: 'No', steps: [['goto', 'Lisa texts every new lead']] }] }] },
    '02': { triggers: [['created', 'New lead with an email address']], settings: MAIL.concat(['Only leads that come in after you switch it on']), steps: [
      ['email', '“Thanks for reaching out to {{business}}”<br><span class="wa-q">We got your request and will be in touch shortly. Reply with a few photos and the best time to reach you.</span>'], E] },
    '02a': { triggers: [['tag', 'Calculator lead (someone priced a job with your website calculator)']], settings: TEXT, steps: [
      ['note', 'Their price range, project and address are on the lead'],
      ['sms', '“Hi {{first name}}, this is {{Lisa}} with {{business}}. Thanks for getting an instant quote! Want us to come out and confirm the numbers with a free inspection?”', 'First text']].concat(FOLLOW) },
    '03a': { triggers: [['ai', 'Lisa learns it’s a repair']], settings: ALERT, steps: [['tag', 'Repair lead'], ['note', 'What they need and where, added to the contact'], ['alert', 'New repair lead from Lisa'], E] },
    '03b': { triggers: [['ai', 'Lisa learns they want a replacement']], settings: ALERT, steps: [['tag', 'Replacement lead'], ['note', 'What they need and where, added to the contact'], ['alert', 'New replacement lead from Lisa'], E] },
    '03c': { triggers: [['ai', 'Lisa learns it’s storm or insurance damage']], settings: ALERT, steps: [['tag', 'Storm lead'], ['note', 'What happened and where, added to the contact'],
      { 'if': 'Emergency? (water coming in, active leak)', paths: [
        { label: 'Yes', steps: [['alert', 'Urgent text: call them now (high priority)'], E] },
        { label: 'No', steps: [['alert', 'New storm lead from Lisa'], E] }] }] },
    '03e': { triggers: [['ai', 'They say they’re not ready yet, want to wait, or will think about it']], settings: TEXT, steps: [
      ['sms', 'Lisa: no problem, she’ll check back in a few weeks'], ['tag', 'Needs time'], ['sys', 'Follow-up texts stop'], ['wait', '30 days'],
      { 'if': 'Did they text in the meantime?', paths: [
        { label: 'Yes', steps: [['ai', 'Lisa already answered them'], E] },
        { label: 'No', steps: [['sms', '“Hi {{first name}}, it’s {{Lisa}} with {{business}} checking back in. Still thinking about your project? Happy to set up a free inspection whenever works.”', 'Check-in'], ['ai', 'Lisa answers if they reply'], E] }] }] },
    '23': { triggers: [['tag', 'Find a Pro quote request (a homeowner asked you for a quote on BuilderPro)']], settings: TEXT, steps: [
      ['sms', '“Hi {{first name}}, this is {{business}}. Got your quote request, we’ll text you shortly.”'], ['alert', 'New quote request: answer from Texts (high priority)'],
      ['wait', '4 hours (Lisa stays out of it so you can answer first)'],
      { 'if': 'Did you reply?', paths: [
        { label: 'Yes', steps: [E] },
        { label: 'Not yet', steps: [['alert', 'Quote request still waiting'], ['ai', 'Lisa takes over so the lead doesn’t go cold']].concat(FOLLOW.slice(1)) }] }] },
    '09': { triggers: [['ai', 'They say they’re not interested, went with someone else, or don’t want texts']], settings: ALERT, steps: [
      ['sms', 'Lisa: one short, kind goodbye'], ['tag', 'Not interested'], ['sys', 'Lisa stops texting them for good, and no automation texts them'], ['alert', 'Not interested: closed out (low priority)'], E] },
    '13': { triggers: [['reply', 'A customer replies to any email BuilderPro sent for you']], settings: ['Nothing to switch on'], steps: [
      ['sys', 'The reply goes straight to your own email inbox (every email’s reply-to is your address)'], E] },

    /* ---------------- missed calls and messages ---------------- */
    'V1': { triggers: [['call', 'You don’t pick up in 20 seconds (it rings your cell first)'], ['call', 'A call comes in when you’re closed (Settings > Hours)']],
      settings: ['Starts once your business number is live', 'Up to 10 minutes a call', 'The whole call shows up in Texts'], steps: [
      ['ai', '“Hi, thanks for calling {{business}}, this is {{Lisa}}. How can I help?”', 'Lisa picks up'],
      ['ai', 'Same brain as her texts: answers from what she knows, asks one or two questions, offers the free inspection', 'Lisa talks with them'],
      { 'if': 'What do they need?', paths: [
        { label: 'A visit', steps: [['sys', 'Checks your calendar (and your Google Calendar) and books it'], ['sms', 'Confirms the day, time and address out loud']] },
        { label: 'You, or an emergency', steps: [['sys', 'Puts the call through to your cell'], { 'if': 'Did you pick up?', paths: [
          { label: 'Yes', steps: [E] },
          { label: 'No', steps: [['alert', 'Call them back within the hour (high priority)'], E] }] }] },
        { label: 'They hang up without talking', steps: [['goto', 'Text back a missed call']] }] },
      ['ai', 'Sums up what happens next and says goodbye'], ['alert', 'Lisa took a call: who it was and what was set up'], E] },
    '04': { triggers: [['call', 'A call to your business number isn’t answered (it rings your cell for 20 seconds)']], settings: ['Any time', 'Never to anyone who texted STOP', 'Starts once your business number is live'], steps: [
      ['alert', 'Missed call from {{name or number}}'],
      { 'if': 'Who called?', paths: [
        { label: 'A customer', when: 'Has a job with you', steps: [['sms', '“Hi {{first name}}, sorry we missed your call! We’ll call you right back, or just text us here.”'], E] },
        { label: 'Someone new', steps: [['sms', '“Hi, this is {{Lisa}} with {{business}}. Sorry we missed your call! How can we help?”'], ['ai', 'Lisa takes it from there when they text back'], E] }] }] },
    'S4': { triggers: [['call', 'A call comes in when you’re closed (Settings > Hours; 8am to 7pm if not set)']], settings: ['Any time', 'Starts once your business number is live'], steps: [
      ['sys', 'The caller hears: “Thanks for calling {{business}}. We’re closed right now. We’ll text you in a moment, and call you back first thing in the morning.”'],
      ['sms', '“Sorry we missed you! This is {{business}}. We’ll call you first thing in the morning. If it’s easier, just text us here what you need.”'],
      ['alert', 'Missed call after hours'], E] },
    'S1': { triggers: [['reply', 'A customer’s message has no reply yet']], settings: ALERT, steps: [['alert', '{{name}} is waiting on a reply (high priority)'], E] },
    '44': { triggers: [['reply', 'A message on a customer’s project page has no reply yet']], settings: ALERT, steps: [['alert', '{{name}} is waiting on a reply (high priority)'], E] },
    'S2': { triggers: [['created', 'New lead']], settings: ALERT, steps: [['wait', '30 minutes'],
      { 'if': 'Picked up yet? (a job for them)', paths: [
        { label: 'Yes', steps: [E] },
        { label: 'No', steps: [['alert', 'New lead waiting: came in 30 minutes ago and hasn’t been picked up. Call {{phone}}. (high priority)'], E] }] }] },
    'S5': { triggers: [['ai', 'They ask for a person, they’re upset, it’s a complaint, or it’s an emergency']], settings: ALERT, steps: [
      ['sms', 'Lisa: someone will call you shortly'], ['sys', 'Lisa goes quiet on this conversation for 24 hours (or until you tap “Let Lisa answer again” in Texts)'],
      ['alert', '{{Lisa}} needs you: call or text them back (high priority for emergencies)'], E] },

    /* ---------------- inspections and visits ---------------- */
    '05': { triggers: [['appt', 'Inspection booked or moved (Calendar, or Lisa by text)']], settings: MAIL, steps: [
      ['email', '“You’re booked” for {{visit}} on {{day and time}} at {{address}}, or “Your visit has a new time” when it moves'],
      ['wait', 'Until the day before'], ['email', '“See you soon” reminder with the time and address'], E] },
    '05b': { triggers: [['appt', 'Inspection cancelled']], settings: MAIL, steps: [['email', '“Your visit was cancelled. Want a new time? Just reply to this email.”'], E] },
    '14': { triggers: [['appt', 'You tap No-show on the visit in the calendar']], settings: MAIL, steps: [['email', '“Sorry we missed you. Reply with a day and time that works and we’ll come back.”'], E] },
    '20': ev('A job or maintenance visit is tomorrow', '“See you tomorrow”', 'A reminder with the address and time, and their project page link.'),

    /* ---------------- estimates and deposits ---------------- */
    '06': { triggers: [['appt', 'An inspection’s time is over (not a no-show)']], settings: ALERT, steps: [['alert', 'Estimate due: {{name}}. Send the estimate while it’s fresh.'], E] },
    '07': { triggers: [['est', 'Estimate sent and not answered']], settings: MAIL.concat(['Stops when they sign or it expires']), steps: [
      ['wait', '2 days'], ['email', '“Just checking in on your estimate” with a button to see and approve it', 'Follow-up 1'],
      ['wait', '3 more days'], ['email', 'Second check-in with the same button', 'Follow-up 2'], E] },
    '08': { triggers: [['est', 'Customer signs the estimate']], settings: ['Nothing to switch on'], steps: [
      ['stage', 'The job moves to Won'], ['sys', 'The deposit invoice is made from the job’s payment plan'], ['email', 'Deposit invoice with a secure pay link'], E] },
    '37': ev('Contract e-signed', '“Welcome aboard”', 'Their project page: schedule, photos, documents, payments and messages.'),
    '41': ev('A change order is waiting on them', '“A change to {{job}} needs your OK”', 'A button to review and sign it.'),

    /* ---------------- job updates to customers ---------------- */
    'P1': { triggers: [['bp', 'A project is made (on the computer, the phone, by Lisa, or synced from offline)']],
      settings: MAIL.concat(['Texts too once your business number is live', 'OS and Enterprise']), steps: [
      { 'if': 'Sample or test job?', paths: [
        { label: 'Sample / test', steps: [['sys', 'Skipped, nothing is sent'], E] },
        { label: 'Real project', steps: [
          { 'if': 'Automatic project updates on for this project?', paths: [
            { label: 'Off', when: 'Switched off on the project’s Customer tab', steps: [['sys', 'Skipped, nothing is sent'], E] },
            { label: 'On', steps: [['sys', 'Their private project page link (made by itself; a link you turned off means nothing is sent)'],
              ['email', '“Your project page: {{project}}”<br><span class="wa-q">Hi {{first name}}, here’s your project page for {{project}}: the schedule, photos, payments and messages, all in one place.</span>', 'Email with an Open your project page button'],
              ['sms', '“Hi {{first name}}, it’s {{business}}. Here’s your project page for {{project}}: schedule, photos, payments and messages in one place. {{link}}”', 'Text (once your number is live)'], E] }] }] }] }] },
    '30': ev('Job put on the schedule', '“You’re on the schedule”', 'The start date and their project page link.'),
    '31': ev('Crew is coming tomorrow', '“See you tomorrow”', 'The address and time.'),
    '32': ev('First crew clock-in at the job', '“Our crew just arrived”', 'They’re getting started.'),
    '38': ev('A phase is marked done', '“Progress update”', 'What’s done, what’s next, photos on the project page.'),
    '39': ev('The start date moves', '“Schedule update”', 'The new date, with an apology.'),
    '42': ev('A permit inspection is scheduled', '“Your inspection is scheduled”', 'The date. Nothing they need to do.'),
    '43': ev('Warranty saved on the job', '“Your warranty information”', 'Where to find it on their project page.'),
    '51': { triggers: [['bp', 'You move a job’s dates']], settings: ['Nothing to switch on'], steps: [['sys', 'That crew’s later jobs move by the same number of days'], ['alert', 'Shows what moved'], E] },

    /* ---------------- getting paid ---------------- */
    '10': { triggers: [['inv', 'Customer pays by card']], settings: ['Nothing to switch on'], steps: [['sys', 'The invoice and the job are marked paid'], ['alert', 'Payment received'], E] },
    '15': { triggers: [['bp', 'Job marked done']], settings: MAIL, steps: [
      { 'if': 'How are they paying?', paths: [
        { label: 'Financing or insurance', steps: [['sys', 'Skipped'], E] },
        { label: 'Anything else', steps: [{ 'if': 'Anything left to bill?', paths: [
          { label: 'No', steps: [E] },
          { label: 'Yes', steps: [['sys', 'Final invoice for the balance, due in 7 days'], ['email', 'The invoice with a secure pay link'], ['alert', 'Final invoice sent'], E] }] }] }] }] },
    '16': { triggers: [['inv', 'Invoice past its due date']], settings: MAIL.concat(['Stops when it’s paid']), steps: [
      ['email', 'Friendly reminder with the pay link', '1 day late'], ['wait', '3 days'], ['email', 'Second reminder', '4 days late'], ['wait', '6 days'], ['email', 'Last reminder', '10 days late'], E] },
    '34': heads('A payment is overdue', '{{name}}: payment overdue', 'How much and how late. Send a reminder from Invoices.', true),
    '40': ev('Payment received', '“Payment received, thank you”', 'The amount, receipts and balance on their project page.'),

    /* ---------------- reviews and repeat work ---------------- */
    '11': ev('Job marked done', '“{{job}} is complete”', 'Thank you, and a button to leave a review (your review link from Settings).'),
    '33': ev('Job marked done', '“{{job}} is complete”', 'Thank you, and a button to leave a review.'),
    '12': { triggers: [['created', 'A lead from 90 days ago who never hired you']], settings: MAIL, steps: [['email', '“Still thinking about your project?” No pressure either way.'], E] },
    '19': ev('A year since the job was finished', '“A year already”', 'Offer a quick check-up. They reply to book.'),
    '19b': ev('A year since the job was finished', '“A year already”', 'Offer a quick check-up. They reply to book.'),
    '35': ev('A year since the job was finished', '“A year already”', 'Offer a quick check-up. They reply to book.'),
    '36': { triggers: [['bp', 'You tap “Send to past customers” for some ZIP codes or towns after a storm']], settings: TEXT, steps: [
      { 'if': 'Past customer in that area?', paths: [
        { label: 'No', steps: [E] },
        { label: 'Yes', steps: [['sms', '“Hi {{first name}}, it’s {{business}}. After the recent storm we’re offering free roof checks for past customers. Want us to swing by? Just reply YES.”'],
          ['wait', 'For a reply'], ['ai', 'Lisa books the storm check when they say yes'], E] }] }] },
    '52': heads('A storm hits near past customers', 'Storm near past customers', 'So you can send the storm follow-up.'),

    /* ---------------- heads-ups to you ---------------- */
    '21': { triggers: [['reply', 'A customer writes “leak”, “emergency”, “refund”, “lawyer”, “cancel the job”…']], settings: ALERT.concat(['High priority']), steps: [['alert', 'Urgent: {{name}} needs you, with their message'], E] },
    '22': { triggers: [['reply', 'A customer writes “leak”, “emergency”, “refund”, “lawyer”, “cancel the job”…']], settings: ALERT.concat(['High priority']), steps: [['alert', 'Urgent: {{name}} needs you, with their message'], E] },
    '45': heads('A job’s costs go over its budget', '{{name}}: job over budget', 'How much is spent of the budget.', true),
    '46': heads('A sub’s insurance is about to expire', 'A sub’s insurance is expiring', 'Ask them for a new certificate before their next job.'),
    '47': heads('Nobody clocked in on a job that should have started', 'No one has clocked in at {{job}}', 'Check with your crew.', true),
    '48': heads('Rain or wind is forecast for a work day', 'Weather risk for {{job}}', ''),
    '49': heads('A job starts soon and materials aren’t confirmed', 'Materials not ready for {{job}}', '', true),
    '50': heads('A job hasn’t moved in a while', '{{name}}: job looks stuck', '')
  };

  /* ---------- BuilderPro's own automations (functions/house): our customers, the contractors ---------- */
  var HS = ['Off until you switch it on (Command Center)', 'Email from BuilderPro, replies to support@', 'Texts too once BuilderPro’s number is live', 'Only for things that happen after it’s switched on'];
  var ADD = window.BP_AUTOFLOWS;
  ADD.H1 = { triggers: [['created', 'Someone starts a sign-up and doesn’t finish (45 minutes)'], ['created', 'Someone asks for a walkthrough on the homepage']], settings: HS, steps: [
    { 'if': 'Did they make an account?', paths: [
      { label: 'Yes', steps: [['sys', 'Nothing sent: they’re a customer now'], E] },
      { label: 'No', steps: [['email', '“Want a quick look at BuilderPro?” or “Your BuilderPro walkthrough”<br><span class="wa-q">What BuilderPro does for you, and a button to book 20 minutes.</span>'],
        ['sms', '“Hi {{first name}}, it’s Narek from BuilderPro. Want me to walk you through it this week?”'],
        ['wait', '1 day'], { 'if': 'Still no account?', paths: [
          { label: 'Still no account', steps: [['email', '“Still want that walkthrough?”'], ['sms', '“Still want that BuilderPro walkthrough? Takes 20 min.”'], E] },
          { label: 'Signed up', steps: [E] }] }] }] }] };
  ADD.H2 = { triggers: [['bp', 'A new BuilderPro account is made (sign-up)']], settings: HS, steps: [
    ['email', '“Welcome to BuilderPro”<br><span class="wa-q">The 3 things that matter most this week: publish Lisa, add a project, invite the crew.</span>'], ['sms', '“Your account is ready: builderpro-os.com/app”'],
    { 'if': 'Card added at checkout?', paths: [
      { label: 'No card yet', when: 'After 1 hour', steps: [['email', '“Finish starting your free trial”, with the checkout button'], E] },
      { label: 'Card added', steps: [E] }] },
    ['wait', '2 days'], ['email', '“Quick wins for your first week”<br><span class="wa-q">Only what they haven’t done yet: publish Lisa, first project, invite the crew.</span>'],
    ['wait', '1 day'], ['alert', 'Task for you in Support: “Call {{name}}: how’s setup going?” with what they still haven’t done', 'Task for you'],
    ['wait', '2 days'], ['email', '“Put BuilderPro on your phone” (Add to Home Screen)'], E] };
  ADD.H3 = { triggers: [['date', '3 days before the trial ends']], settings: HS, steps: [
    { 'if': 'Card on file?', paths: [
      { label: 'Card on file', steps: [['email', '“Your trial ends in 3 days. You keep everything when it switches to your plan.”'], E] },
      { label: 'No card', steps: [['email', '“Your trial ends {{date}}. Add a card to keep your account.”'], E] }] },
    ['wait', '2 days'], ['email', '“Last day of your trial tomorrow. Anything I can help with?”'], ['sms', 'Same, by text'], E] };
  ADD.H4 = { triggers: [['bp', 'Their plan is paid (Stripe)']], settings: HS, steps: [
    ['email', '“Thanks for choosing BuilderPro”<br><span class="wa-q">Reply any time and you’ll get a real person.</span>'],
    ['wait', '30 days'], ['email', '“How’s BuilderPro working for you?” + ask them to tell another contractor'], ['sms', 'Same, by text'], E] };
  ADD.H5 = { triggers: [['bp', 'Their card payment fails (Stripe)']], settings: HS, steps: [
    ['email', '“Your payment didn’t go through”, with an Update my card button'],
    ['wait', '3 days'], { 'if': 'Still failing?', paths: [
      { label: 'Fixed', steps: [['sys', 'Stops: their status is back to paid'], E] },
      { label: 'Still failing', steps: [['email', '“Your card still needs updating”'], ['sms', 'Same, by text'], ['wait', '4 more days'],
        ['email', '“Please update your card”'], ['alert', 'Task for you in Support: “Call {{name}} about payment”', 'Task for you'], E] }] }] };
  ADD.H6 = { triggers: [['bp', 'They cancel their plan']], settings: HS, steps: [
    ['email', '“One quick question: what made you cancel?” (they reply)'],
    ['wait', '30 days'], ['email', '“We’ve added a lot since you left”, with a walkthrough button'], ['sms', 'Same, by text'],
    ['wait', '30 more days'], ['email', '“Still open to a quick look?” (last one)'], E] };
  ADD.H7 = { triggers: [['date', 'They haven’t opened BuilderPro in 7 days (trial or paid)']], settings: HS, steps: [
    ['email', '“Want help getting set up?”, with a button to book 15 minutes'], ['sms', 'Same, by text'],
    ['sys', 'Once per absence: opening BuilderPro again resets it'], E] };
})();
