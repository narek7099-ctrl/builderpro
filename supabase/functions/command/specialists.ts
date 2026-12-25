// The Software Team's specialists: one AI per feature of BuilderPro OS.
// The Software Team (key "support") hands a client's problem to the right
// specialist with ask_specialist; the owner can also open a specialist and
// talk to it directly in the Command Center (agent key "sw_<key>").
// Specialists only read: the feature's own tables (feature_data), client
// accounts and support requests. Anything that changes a
// client's data or contacts a customer still waits for the owner.

export type Spec = { key: string; name: string; short: string; tables: string[]; knows: string };

// tables whose owner column is user_id instead of owner
export const OWNER_COL: Record<string, string> = { accounts: "user_id", client_settings: "user_id", usage_month: "user_id", device_tokens: "user_id", bp_directory: "user_id" };

const PAUSED = "BuilderPro runs texting, Lisa, automations, invoices and the calendar itself. Texts and calls only go out once the contractor's business number is live (text_numbers, Twilio), and Lisa needs the Anthropic key; until then they don't send. Say so plainly instead of treating it as a bug.";

export const SPECS: Spec[] = [
  { key: "leads", name: "Leads & Contacts", short: "Leads, contacts, calculators, lead sources",
    tables: ["contacts", "lead_log", "lead_sources", "lead_events", "roof_checks", "calculator_pricing", "embed_themes", "automations", "automation_runs"],
    knows: `The Leads page (Leads > Contacts first, then Automations, Calculator leads, Calculators). Contacts live in the contacts table. Website forms and the free calculators (cost calculators and roof health/damage checks a contractor embeds on their own site) send leads through the lead-in / lead-intake functions: each one lands in lead_log, and calculator results land in roof_checks. Automations (Settings > Automations) run inside BuilderPro every 5 minutes: each account's switches are in automations, and every send is logged in automation_runs (key, channel, status sent/skipped/failed, detail says why). Calculator leads and Calculators come with Unlimited, or as the $29 Calculators add-on. The status label on a contact comes from its tags (new lead, contacted, estimate sent, won, inspection booked, missed call). CSV import and export are on the Contacts tab. Lead sources (Angi, Thumbtack...) track cost per lead.` },
  { key: "estimates", name: "Estimates & Contracts", short: "Good/Better/Best estimates, e-sign, change orders",
    tables: ["estimate_options", "contracts", "customer_change_orders", "user_signatures", "invoices"],
    knows: `Estimates are built step by step; a Good/Better/Best estimate (estimate_options) has three tiers. The contractor either sends their pick or lets the customer choose; every send is a link to a BuilderPro web page (token), never an attachment. Status goes sent > viewed > chosen. Contracts (contracts) go sent > viewed > signed or declined; the customer signs on the web page. Change orders on a job go to the homeowner for approval (customer_change_orders). After signing, BuilderPro emails the deposit invoice (invoices) by the job's payment plan. ${PAUSED}` },
  { key: "payments", name: "Invoices & Payments", short: "Invoices, Stripe card payments, finances, QuickBooks",
    tables: ["stripe_accounts", "stripe_payments", "portal_finance", "qb_connections", "qb_sync_log", "invoices"],
    knows: `Contractors connect their own Stripe account (Stripe Connect, stripe_accounts) to take card payments from customers; payments are in stripe_payments (amounts in cents). BuilderPro's own invoices are in invoices (status sent, viewed, partial, paid; a reminder goes 1, 4 and 10 days late when switched on). Finances (income, expenses, payment plans) live in portal_finance as JSON (fin, payplans). QuickBooks sync is in qb_connections / qb_sync_log. BuilderPro's own billing of the contractor (their plan) is the Accounts specialist's area. Stripe is live: never suggest test card payments. ${PAUSED}` },
  { key: "jobs", name: "Jobs & Calendar", short: "Jobs, phases, calendar, inspections, storm alerts",
    tables: ["portal_finance", "calendar_notes", "booking_closed_days", "inspection_reports", "notifications", "storm_alerts"],
    knows: `Jobs are stored in portal_finance.jobs (a JSON array per contractor: name, customer, address, status, phases with dates, crew, photos, starred). The calendar shows jobs, inspections, booked appointments and calendar_notes (to-dos and notes); booking_closed_days blocks days for inspection bookings (there is no public booking page; homeowners book through Lisa by phone, text or website chat). Inspection reports are written in the app. Storm alerts flag hail and wind near jobs. Notifications drive the bell (the badge counts only action items).` },
  { key: "crew", name: "Crew & Subcontractors", short: "Crew app, time clock, subs and their documents",
    tables: ["employees", "team_members", "time_clock", "time_entries", "time_breaks", "subcontractors", "sub_documents", "worker_reviews", "team_threads"],
    knows: `Employees (kind must be 'w2' or '1099') get the crew app: tabs Job, Photos, Materials, Files, More, and they clock in and out (time_clock, then time_entries with hours and overtime). A crew member signs in with the email the owner added under Employees; if they see "ask your boss to add you", the email doesn't match. Subcontractors get the sub app (Job, Money, Photos, Files, More) and have compliance documents (insurance, license, W-9) with expiry dates. team_members are extra office logins on the account. Crew ratings come from customers (worker_reviews).` },
  { key: "portal", name: "Customer Portal", short: "Homeowner project pages, messages, reviews, Find a pro",
    tables: ["customer_portal_links", "homeowner_links", "customer_messages", "review_requests", "bp_directory"],
    knows: `Each job can have a customer project page (a link with a token: app.html#home=<token>). The homeowner sees a timeline of the job's phases, photos, documents, payments, change orders and can message the contractor (customer_messages; unanswered ones matter). If the homeowner makes a free account, opened links are linked to it (homeowner_links) and they see all their projects under My projects. Review requests go out after a job. bp_directory is the 'Find a pro' listing of contractors. A link can be turned off by the contractor, then the page says so.` },
  { key: "phone", name: "Phone, Texts & Lisa", short: "AI receptionist, business number, texting inbox",
    tables: ["ai_brain", "text_numbers", "lisa_threads", "lisa_messages", "text_outbox", "text_optouts", "support_requests"],
    knows: `Lisa is the AI receptionist (the contractor can rename her): she answers texts and calls on the contractor's BuilderPro business number and books inspections, using the knowledge in ai_brain (services, pricing, hours, area, FAQs; filled from their sign-up answers and the AI page). Numbers are in text_numbers (live once approved; number requests come in as support_requests). Conversations are lisa_threads and lisa_messages (a team reply pauses Lisa on that conversation for a day); texts waiting to go out are in text_outbox (sent 8am to 8pm, except Lisa's replies and missed-call texts); anyone who texted STOP is in text_optouts. ${PAUSED}` },
  { key: "supply", name: "Supply & Materials", short: "Suppliers, material orders, kits, equipment",
    tables: ["suppliers", "supplier_items", "purchase_orders", "parts_lists", "job_kits", "assets", "asset_services"],
    knows: `Contractors keep suppliers and their prices, build material lists and kits per job type, and send purchase orders (PO number, status, sent and picked up, invoice match). Equipment/assets (with nameplate scan) and their service history are tracked per job or customer.` },
  { key: "ai", name: "AI Team (in the app)", short: "The contractor's AI assistants and the Ask AI helper",
    tables: ["cai_threads", "cai_approvals", "cai_usage", "ceo_reports", "ceo_asks"],
    knows: `The AI Team inside the contractor's app comes with the Unlimited ($249) plan, or as the $49 add-on on Solo and Crew: assistants (Sales, Marketing, Research, Client Care, Office, Projects, Permits, Workflows, and an AI CEO with reports) chat with the contractor, read the app pages their role allows, and queue actions for the contractor's approval (cai_approvals). Usage is counted in cai_usage. The 'Ask AI' button in the top bar is a separate in-app helper that answers how-to questions.` },
  { key: "marketing", name: "Website & Marketing", short: "Contractor websites, visits, social posts, email",
    tables: ["site_events", "social_posts", "competitors", "farm_campaigns", "campaign_requests", "mail_connections", "mail_templates", "google_connections"],
    knows: `Marketing starts on the Crew ($129) plan. Contractors get a website (a $49/month add-on), visit tracking (site_events), social posts to Facebook/Instagram, competitor tracking, neighborhood 'farm' campaigns after a job, and connected email (Gmail/Outlook in mail_connections) with templates. Google connections cover Google Business and Analytics.` },
  { key: "account", name: "Accounts, Plans & Setup", short: "Sign-up, trial, plan locks, settings, phone app",
    tables: ["accounts", "client_settings", "usage_month", "device_tokens", "notification_prefs"],
    knows: `Plans: Free $0, Solo $49 (saved as foundation), Crew $129 (os), Unlimited $249 (enterprise); paid plans are 14 days free, card taken at sign-up by Stripe, no setup fee. Free has no Lisa, texting or automations and one login. Solo adds those but not the crew tools (employees, subs, routes, team chat), Marketing, QuickBooks, Reputation, the AI Team or Calculators; Crew adds everything except the AI Team and Calculators. accounts.kind says customer, demo (our tests) or ours. accounts holds plan, status (checkout = no card yet, trial, active, past_due, cancelled), trial end, onboard_state (ready = BuilderPro set it up at sign-up) and the setup log; client_settings holds company info, branding (logo), and app settings. The phone app (iOS/Android) uses device_tokens for push notifications. Logins reset through 'Forgot password'. Never share or ask for passwords.` },
];

export const SPEC_BY_KEY: Record<string, Spec> = Object.fromEntries(SPECS.map((s) => [s.key, s]));
export const SPEC_TABLES = [...new Set(SPECS.flatMap((s) => s.tables))];
