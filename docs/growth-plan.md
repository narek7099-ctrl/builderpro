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

- **A page for every contractor with real permits** (2026-12-26, `tools/build-pros.py`): 14,366 pages at
  `/ca/pro/<name>-<license>/` with license, insurance, permits by year and kind, areas and similar pros, plus 400
  city lists at `/ca/contractors/<city>/`. Only contractors with 10+ permits, an active license and no open
  discipline; one-person businesses only under a business name. To take one down: `site/pro-pages-hide.txt`.
- **City pages went from 40 to 150 cities** (about 1,850 pages) and list the pros with the most permits.
- **The 44 trade, calculator and compare pages are back** (they had been sending visitors to the homepage since
  2026-11-29), recolored green.
- **Hiring guides** at `/guides/`: license check, down payment limit, cancelling, bond and workers' comp.
- **Sitemaps** split in three (`sitemap-main`, `-cities`, `-pros`), all listed in `sitemap.xml`. A real 404 page.

- **2026-12-29:** 45 pages on what each California license covers (`/licenses/`, `tools/license_pages.py`, wording in
  `tools/data/license-types.json`), linked from every contractor page. What home projects cost, from permit values
  (`/guides/home-project-costs-california/`). Local numbers on every trade and city page (`tools/license-facts.py` makes
  `data/ca-license-facts.json`). Questions on `/check.html` that search engines can read without scripts. A by-trade page
  that links to the 44 trade and calculator pages nothing linked to. `llms.txt`.

- **2026-12-29 (later):** trade pages for every California city with 8 or more licensed in the trade (the first 150
  cities keep the old bar), and for every county (`/ca/<trade>/<county>-county/`). The data now comes from the local
  copy of the state list: `tools/city-pages-data.py` (no database pull, `--check` compares with the file in the repo).
  City pages link to nearby cities and their county instead of to all 150 cities.

- **2026-12-29 (Spanish):** `/es/` with the contractor check box and six guides in Spanish (`tools/es_pages.py`). Each is a
  translation of one English guide and the build stops if the English one changes shape, so they stay in step.
  The search and the report are still English only.

- 2026-12-29: contractor pages now cover everyone with 5 or more permits (18,099 pages, was 14,366). Add-on prices moved from the pricing pages to the last sign-up step.

- 2026-12-29: three more hiring guides (what a contract must have, comparing bids, small claims), 17 guides in all.

- 2026-12-29: profile now has one cover, a logo and five projects; contractor site leads with Find a Pro and lists every tool; homeowners can report insurer checks and loan steps from their project page (20261229g, 20261229h).

- 2026-12-30: scan a truck, sign or card (camera in every search box; /scan/, /scan/yard-sign/, /scan/business-card/).

- 2027-01-02: contractor pages now cover everyone with 3 or more permits (21,363 pages, was 18,099), since Google started sending people to them on 2026-12-30. 19 new cost pages for Los Angeles and San Francisco (kitchen, bathroom, roof, ADU, pool and more) from real permit values, by year and neighborhood (20270102a).

## Next steps, in order

### 1. Get Google to read the site (this week, needs you, free)
- Add builderpro-os.com to **Google Search Console** (search.google.com/search-console). Verify it with
  a DNS record, then submit `https://builderpro-os.com/sitemap.xml`.
- Do the same in **Bing Webmaster Tools**, which can import from Search Console in one click.
- Make a **Google Business Profile** for BuilderPro.
- City pages usually start showing up in search results 2 to 6 weeks after Google reads the sitemap. Watch
  "City pages (from Google)" in Command Center > Website.

### 2. More pages Google can find (weeks 2 to 6)
- Add cost guides, for example "How much does a roof replacement cost in Fresno?". Only write them once
  there is real price data from BuilderPro estimates. Made-up numbers hurt trust and rankings.
- Refresh the license and permit data every month or two and rebuild the contractor pages, so they stay right.
- When Search Console shows the first pages doing well, lower the 10-permit bar and add more.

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
