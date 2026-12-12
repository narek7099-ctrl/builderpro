# Growing builderpro-os.com: traffic and conversions

Written 2026-12-12. The goal is a lot of homeowners searching on the site, and a lot of those searches becoming
calls and quote requests to contractors. More homeowners bring in contractors, and more contractors make the
site more useful to homeowners.

## What is live now

- **No account needed.** Homeowners can search, call, save pros and ask for quotes with just a name and a
  phone number. Saved pros stay in the browser. An account is optional and only offered after a quote is
  sent. This is the main thing that sets us apart from lead sites like Angi, so the home page, results, quote
  form and city pages all say it.
- **City pages for Google** (`/ca/<trade>/<city>/`, made by `tools/build-pages.py`): 545 pages, covering 14
  trades in California's 40 biggest contractor cities. Each page has a real count, the 10 longest-licensed
  pros, how to hire, and FAQs with structured data. They're in `sitemap.xml` and linked from the homepage
  ("Popular in California") and every footer.
- **Contractor pages:** `/contractors.html`, `/contractors-how-it-works.html` and `/contractors-pricing.html`.
- **Tracking.** The `market_events` table records visits, searches, result clicks, profile views, phone
  taps, website taps, quote form opens and sends, saves, shares, filters, contractor clicks and city page
  views. It keeps no names, phone numbers or IP addresses.
  - **You** see it in the Command Center under Website: the funnel, visitors by day, top searches and
    places, searches with no results, traffic sources and the pros people chose.
  - **Each contractor** sees their own numbers in Settings > Find a Pro listing: how often they were shown
    in searches, opened, called, and sent quote requests.

## Next steps, in order

### 1. Get Google to read the site (this week, needs you, free)
- Add builderpro-os.com to **Google Search Console** (search.google.com/search-console). Verify it with
  a DNS record, then submit `https://builderpro-os.com/sitemap.xml`.
- Do the same in **Bing Webmaster Tools**, which can import from Search Console in one click.
- Make a **Google Business Profile** for BuilderPro.
- City pages usually start showing up in search results 2 to 6 weeks after Google reads the sitemap. Watch
  "City pages (from Google)" in Command Center > Website.

### 2. More pages Google can find (weeks 2 to 6)
- Grow from 40 cities to 150 or more. Change `limit 40` in `ca_city_pages`, refresh the data (steps in
  `tools/build-pages.py`) and rebuild.
- Add cost guides, for example "How much does a roof replacement cost in Fresno?". Only write them once
  there is real price data from BuilderPro estimates. Made-up numbers hurt trust and rankings.
- Add a page for each BuilderPro contractor at a stable address, such as `/pro/<name>/`, so their name shows
  up on Google too. It's also a selling point for the contractor pages.

### 3. Get contractors to claim their listings (supply)
- Command Center > Website lists "Pros people chose" who are **not on BuilderPro yet**. Homeowners already
  wanted those contractors, so they're the best ones to invite. The pitch: "37 homeowners looked at your
  listing this month. Claim it free to get their quote requests."
- **How to reach them.** The state list has phone numbers, but no emails.
  - **No cold texts** (the TCPA forbids them).
  - A short phone call from a person is fine, and so is a postcard.
  - Ask before spending money on mail.
- Every claimed listing gets photos and reviews, which makes the search better for homeowners.

### 4. Bring homeowners in directly
- Post in local Nextdoor, Facebook and Reddit groups when someone asks "anyone know a good roofer?" Link
  the city page, such as `/ca/roofers/fresno/`, not the home page.
- After a job is done, the "review request" text that contractors already send brings the homeowner back
  to BuilderPro.
- Run paid search (Google Ads on "roofer near me") only once the funnel shows the share of visits that
  become leads. Then the cost per lead is known before spending.

### 5. Turn more visits into calls and quotes (every week)
Open Command Center > Website every Monday and check:
- **From visit to lead:** the share of visits that ended in a call, website tap or quote request. Write the
  number down every week. Any change to the site should move it up.
- **Searches with no results:** each one is a trade or town to fix. Add a search word in `pros` (`CA_WANT`)
  or a city page.
- **What people search for:** make sure the top 10 searches have strong results and their own city pages.
- **Phone vs desktop:** most visitors will be on phones, so test changes on a phone first.

Ideas to test, one at a time:
- Make "Call" the first button on licensed results.
- Show "Responds fast" for pros who reply quickly.
- Fill the photo slots (docs/website-media.md). Real photos make the results look trustworthy.
- Collect reviews on BuilderPro after each job.

## Numbers to watch

| Number | Where | Why |
|---|---|---|
| Visitors per week | Command Center > Website | Is traffic growing? |
| Visits that searched or opened a city page | Funnel, row 2 | Do people find what they came for? |
| Visits that became leads (calls, website taps, quote requests) | Funnel, row 4 | Conversion: the number that matters most |
| Quote requests sent | KPI row | Leads BuilderPro delivers to members |
| Contractor clicks | KPI row | Interest from contractors |
| City page views | Bottom table | Google traffic, once it starts |
| Searches with no results | Table | Gaps to fix |
