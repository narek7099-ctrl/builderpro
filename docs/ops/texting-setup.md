# Turning on business texting and calls (2026-12-01)

Everything is built and switched on in code. Nothing sends until these are done.
All of it is free to leave as is; turning it on costs money (number + per text).

## What's built
- `functions/inbox`: sends and receives texts, missed calls, and the app's Texts / Email pages.
- `functions/lisa`: Lisa's brain (Claude). Answers texts, books, saves leads, hands off, closes out.
- `functions/automations`: first text to new leads, two follow-ups, "needs time" 30-day check-in,
  storm follow-up texts.
- Tables: `text_numbers`, `text_outbox`, `text_optouts`, `email_log`, `lisa_threads`, `lisa_messages`.
- Timer `bp-texting` (every minute, only wakes the function when a text is due).
- Texts only go out 8am to 8pm where the business is (Lisa's replies and missed-call texts any time).
  Anyone who texts STOP is never texted again until they text START.

## To turn it on (needs approval: costs money)
1. Phone company account (Twilio), opened by the adult signer. Texting registration (A2P 10DLC)
   needs the LLC and takes 1 to 3 weeks.
2. Supabase secrets (Dashboard > Edge Functions > Secrets): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
   and `ANTHROPIC_API_KEY` for Lisa.
3. On the Twilio number, set the webhooks (HTTP POST):
   - A message comes in: `https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox?hook=sms`
   - A call comes in: `https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox?hook=voice`
4. Add the number to `text_numbers` (number in +1 format, the account's owner id, the owner's cell in
   `forward_to`, `live = true`). Calls ring the cell for 20 seconds; unanswered or after hours = text-back.
5. Test with your own phone before any customer: text the number, call it and don't answer.
