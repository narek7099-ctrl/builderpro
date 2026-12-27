# Turning on business texting and calls (2026-12-01)

Everything is built and switched on in code. Nothing sends until these are done.
All of it is free to leave as is; turning it on costs money (number + per text).

## What's built
- `functions/inbox`: sends and receives texts, missed calls, and the app's Texts / Email pages.
- `functions/lisa`: Lisa's brain (Claude). Answers texts, books, saves leads, hands off, closes out.
  Also answers phone calls (op `voice`): same brain, phone rules, can transfer to the owner's cell
  or say goodbye and hang up. Every call gets a summary note in the conversation.
- `functions/automations`: first text to new leads, two follow-ups, "needs time" 30-day check-in,
  storm follow-up texts.
- Tables: `text_numbers`, `text_outbox`, `text_optouts`, `email_log`, `lisa_threads`, `lisa_messages`.
- Timer `bp-texting` (every minute, only wakes the function when a text is due).
- Texts only go out 8am to 8pm where the business is (Lisa's replies and missed-call texts any time).
  Anyone who texts STOP is never texted again until they text START.

## To turn it on (needs approval: costs money)
1. Phone company account (Twilio), opened by the adult signer, then texting registration (A2P 10DLC).
   There are two separate registrations, because there are two senders:
   - **BuilderPro's own texts** (to contractors about their account): one brand under BuilderPro's LLC.
   - **Each contractor's texts to their customers**: every contractor is registered as their own business
     (own brand, own campaign, own number), under a separate Twilio subaccount per contractor. Twilio calls
     this ISV onboarding: https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/onboarding-isv
     Never put a contractor's number under BuilderPro's brand.
   Needed from each contractor: legal business name exactly as on their tax papers, EIN, address, website,
   contact name, email and phone. A contractor with no EIN can use Twilio's sole proprietor registration
   (one number, one campaign). Any LLC has an EIN, so an LLC can't use that route.
   The campaign has to describe what is really sent: first reply to a new lead, follow-ups, appointment and
   project messages, 30-day check-ins, storm follow-ups. Don't call it "service notifications".
   Storm follow-ups are marketing: only to past customers who agreed to marketing texts.
   Before filing, check that:
   - the privacy page lists the same kinds of texts (updated 2026-12-23), and
   - every form that collects a phone number says who will text, what about, and how to stop.
   Approval is the carriers' decision and can take a few weeks.
2. Supabase secrets (Dashboard > Edge Functions > Secrets): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
   and `ANTHROPIC_API_KEY` for Lisa.
3. On the Twilio number, set the webhooks (HTTP POST):
   - A message comes in: `https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox?hook=sms`
   - A call comes in: `https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox?hook=voice`
   - Call status changes: `https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox?hook=call_end`
4. Once that contractor's own registration is approved, add the number to `text_numbers` (number in +1 format, the account's owner id, the owner's cell in
   `forward_to`, `live = true`). Calls ring the cell for 20 seconds. Not picked up, or after hours:
   Lisa answers (Automations > "Voice AI: Lisa (calls)", on by default, needs `ANTHROPIC_API_KEY`).
   With that switched off: the missed-call text-back. Calls with Lisa are capped at 10 minutes.
5. Test with your own phone before any customer: text the number, call it and don't answer,
   talk to Lisa, ask her for the owner (transfer), and hang up without talking (text-back).

## Google Calendar
- `functions/gcal` syncs both ways every 5 minutes (timer `gcal-sync`): Google events block Lisa's
  open times, BuilderPro appointments show in Google, moving or deleting one in Google moves or
  cancels it here.
- If Settings shows "Reconnect", sign in to Google again. While the Google app is in Testing mode,
  Google expires the sign-in every 7 days; publishing the Google app ends that.
