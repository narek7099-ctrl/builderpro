#!/usr/bin/env python3
"""The website's plain pages, in the same look as the search (assets/market/pages.css). Re-runnable.

  contractors.html                 For contractors: what BuilderPro does for them and why
  contractors-how-it-works.html    How it runs, from the listing to the paid invoice
  contractors-pricing.html         Plans (kept in step with the contractor homepage, preview.html)
  ca/index.html                    California: every trade and city
  ca/<trade>/index.html            one trade, every city
  ca/<trade>/<city>/index.html     "Roofers in Fresno, CA": how many are licensed, the 10 longest licensed, how to
                                   hire one, and a search that opens the live results (no account needed)
  assets/market/pop.json           the "Popular in California" links on the homepage (build-home puts them in)

The city pages are how the site gets found on Google ("roofers in fresno"): one real page per trade and city, made
from the state license board's public list (data/ca-city-pages.json, no street addresses). Refresh the data:
grant execute on public.ca_city_pages_n to anon, call it 25 cities at a time up to 150 (the trades below as
{slug: classes}), revoke, join the parts into data/ca-city-pages.json, and set DATA_DAY.
Then: python3 tools/build-pages.py (site/assemble.py runs it too).

Every page counts visits and clicks (phone taps, contractor sign-up clicks) through market_track, like the search.
"""
import collections, datetime, gzip, hashlib, html, io, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://builderpro-os.com'
E = html.escape
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import license_pages, es_pages, job_cost_pages
lic_link = license_pages.lic_link
YEAR = datetime.date.today().year
DATA_DAY = '2026-12-26'   # when data/ca-city-pages.json was last read
PAGES_DAY = '2026-12-29'  # when what these pages say last changed (the sitemap's date): bump it with the data or the wording

# slug, plural, singular, what the search box searches for, license classes, a line about the work
TRADES = [
    ('roofers', 'Roofers', 'roofer', 'roofing', ['C39'], 'roof repairs, leaks and new roofs'),
    ('plumbers', 'Plumbers', 'plumber', 'plumbing', ['C36'], 'leaks, drains, water heaters and repipes'),
    ('electricians', 'Electricians', 'electrician', 'electrical', ['C10'], 'panels, wiring, lighting and EV chargers'),
    ('hvac', 'HVAC contractors', 'HVAC contractor', 'hvac', ['C20'], 'AC, furnaces, heat pumps and ducts'),
    ('general-contractors', 'General contractors', 'general contractor', 'general contractor', ['B', 'B2'], 'remodels, additions, ADUs and whole-home projects'),
    ('painters', 'Painters', 'painter', 'painting', ['C33'], 'interior and exterior painting'),
    ('landscapers', 'Landscapers', 'landscaper', 'landscaping', ['C27'], 'yards, irrigation and hardscape'),
    ('concrete', 'Concrete contractors', 'concrete contractor', 'concrete', ['C8'], 'driveways, patios, slabs and foundations'),
    ('flooring', 'Flooring contractors', 'flooring contractor', 'flooring', ['C15'], 'hardwood, tile, vinyl and carpet'),
    ('windows-doors', 'Window and door installers', 'window and door installer', 'windows and doors', ['C17', 'D28'], 'new windows, doors and gates'),
    ('solar', 'Solar installers', 'solar installer', 'solar', ['C46'], 'solar panels and batteries'),
    ('pools', 'Pool contractors', 'pool contractor', 'pool', ['C53', 'D35'], 'pool builds, repairs and service'),
    ('tree-service', 'Tree services', 'tree service', 'tree service', ['D49', 'C49'], 'tree trimming and removal'),
    ('fencing', 'Fence contractors', 'fence contractor', 'fencing', ['C13'], 'wood, vinyl and iron fences'),
]
TR = {t[0]: t for t in TRADES}
def trade_pics():
    """the search page's trade pictures (var TI in site/market.html), so the city pages use the same ones"""
    m = io.open(os.path.join(ROOT, 'site', 'market.html'), encoding='utf-8').read()
    b = m[m.index('var TI = {'):]; b = b[:b.index('\n};')]
    return {k.strip("'"): v for k, v in re.findall(r"^  ('[^']+'|\w+): '(.*)',?$", b, re.M)}
PICS = trade_pics()
def pic(q):
    d = PICS.get(q); assert d, q
    return '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true">%s</svg>' % d.replace(' id="hv"', '')
OUT_OF_STATE = {'RENO', 'LAS VEGAS', 'PHOENIX', 'HENDERSON', 'PORTLAND'}
MIN_N = 5   # fewer licensed than this in a city: no page (too thin to help anyone)
CA_LABEL = {'A': 'General engineering', 'B': 'General building', 'B2': 'Residential remodeling', 'C2': 'Insulation', 'C4': 'Boilers', 'C5': 'Framing',
    'C6': 'Cabinets & millwork', 'C7': 'Low voltage', 'C8': 'Concrete', 'C9': 'Drywall', 'C10': 'Electrical', 'C11': 'Elevators', 'C12': 'Grading & paving',
    'C13': 'Fencing', 'C15': 'Flooring', 'C16': 'Fire protection', 'C17': 'Glass & windows', 'C20': 'HVAC', 'C21': 'Demolition', 'C22': 'Asbestos',
    'C23': 'Ornamental metal', 'C27': 'Landscaping', 'C28': 'Locks & security', 'C29': 'Masonry', 'C31': 'Traffic control', 'C32': 'Parking & highway',
    'C33': 'Painting', 'C34': 'Pipelines', 'C35': 'Plastering', 'C36': 'Plumbing', 'C38': 'Refrigeration', 'C39': 'Roofing', 'C42': 'Sanitation',
    'C43': 'Sheet metal', 'C45': 'Signs', 'C46': 'Solar', 'C47': 'Manufactured housing', 'C49': 'Tree service', 'C50': 'Reinforcing steel',
    'C51': 'Structural steel', 'C53': 'Swimming pools', 'C54': 'Tile', 'C55': 'Water treatment', 'C57': 'Well drilling', 'C60': 'Welding',
    'C61': 'Specialty', 'D28': 'Doors & gates', 'D35': 'Pool & spa service', 'D49': 'Tree service', 'D06': 'Concrete work'}


def anon():
    return re.search(r'var BP_ANON="([^"]+)"', io.open(os.path.join(ROOT, 'app.html'), encoding='utf-8').read()).group(1)


def title_case(s):
    s = re.sub(r'\b([a-z])', lambda m: m.group(1).upper(), str(s or '').lower())
    return re.sub(r'\b(Llc|Inc|Hvac|Dba|Ii|Iii|Usa|Ca|Lp|Llp)\b', lambda m: m.group(1).upper(), s).replace('DBA', 'dba')


def city_slug(c): return re.sub(r'[^a-z0-9]+', '-', c.lower()).strip('-')
def phone(d): return '(%s) %s-%s' % (d[:3], d[3:6], d[6:]) if re.fullmatch(r'\d{10}', d or '') else ''
def ld(o): return '<script type="application/ld+json">' + json.dumps(o, ensure_ascii=False, separators=(',', ':')) + '</script>'
def crumb(items): return {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': SITE + u} for i, (n, u) in enumerate(items)]}


TRACK = r"""<script>
/* counts this visit and clicks (phone taps, contractor sign-ups) for Command Center > Website. No names, numbers or IPs. */
(function(){try{
var on=/[?&]track=1\b/.test(location.search)||(!/^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname)&&!navigator.webdriver&&!/bot|crawl|spider|slurp|lighthouse|preview|headless|externalagent|facebookexternalhit|GoogleOther|Google-|adbeat/i.test(navigator.userAgent));
if(!on)return;var K='__ANON__',U='https://ttzwzouhiwdwamuimhpo.supabase.co/rest/v1/rpc/market_track';
function rid(){var a='';for(var i=0;i<20;i++)a+='abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random()*36));return a;}
function g(s,k){try{return s.getItem(k)||''}catch(e){return ''}}function p(s,k,v){try{s.setItem(k,v)}catch(e){}}
var v=g(localStorage,'bpm_vid');if(!v){v=rid();p(localStorage,'bpm_vid',v);}var s=g(sessionStorage,'bpm_sid');if(!s){s=rid();p(sessionStorage,'bpm_sid',s);}
var ref='';try{ref=document.referrer?new URL(document.referrer).hostname:'';}catch(e){}if(ref===location.hostname)ref='';
var u=new URLSearchParams(location.search),d=/iPad|Tablet/i.test(navigator.userAgent)?'tablet':/Mobi|Android|iPhone/i.test(navigator.userAgent)?'phone':'desktop';
function send(ev){try{fetch(U,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:K,Authorization:'Bearer '+K},body:JSON.stringify({e:{v:v,s:s,d:d,src:(u.get('utm_source')||'').slice(0,40),ref:ref,e:ev}})}).catch(function(){});}catch(e){}}
var path=location.pathname.slice(0,200),k=document.body.getAttribute('data-k')||'visit',first=!g(sessionStorage,'bpm_seen');p(sessionStorage,'bpm_seen','1');
var ev=[{k:k,p:path,q:document.body.getAttribute('data-q')||undefined,near:document.body.getAttribute('data-near')||undefined}];if(first&&k!=='visit')ev.unshift({k:'visit',p:path});send(ev);
document.addEventListener('click',function(e){var el=e.target.closest&&e.target.closest('[data-t]');if(el)send([{k:el.getAttribute('data-t'),p:path,pro:el.getAttribute('data-pro')||undefined}]);},true);
}catch(e){}})();
</script>"""


def og(path):
    """the picture a shared link shows (assets/og, made by tools/og-home.js)"""
    a = path.split('/')
    n = 'h-find-%s' % a[1] if a[0] == 'ca' and len(a) > 2 else 'h-numbers' if 'california-contractor-numbers' in path else 'h-costs' if '-cost-' in path and a[0] == 'guides' or 'home-project-costs' in path else 'h-guide-%s' % a[1] if a[0] == 'guides' and len(a) > 2 else ''
    return 'assets/og/%s.jpg' % n if n and os.path.exists(os.path.join(ROOT, 'assets', 'og', n + '.jpg')) else 'assets/og/default.png'


WROTE = set()
def page(path, title, desc, body, kind='visit', q='', near='', graph=None, nav=''):
    url = SITE + '/' + path.replace('index.html', '')
    depth = path.count('/')
    head = ['<!doctype html>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
            '<title>%s</title>' % E(title), '<meta name="description" content="%s">' % E(desc),
            '<link rel="canonical" href="%s">' % url,
            '<meta property="og:type" content="website">',
            '<meta property="og:title" content="%s"><meta property="og:description" content="%s">' % (E(title), E(desc)),
            '<meta property="og:url" content="%s">' % url,
            '<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#FFFFFF"><meta name="color-scheme" content="light">',
            '<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/assets/app/apple-touch-icon.png">',
            '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
            '<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700;800&display=swap" rel="stylesheet">',
            '<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..600,0..1,0&display=block" rel="stylesheet">',
            '<link rel="stylesheet" href="/assets/market/pages.css?v=%s">' % VER] + (['<link rel="stylesheet" href="/assets/market/pro.css">'] if path.startswith(('ca/', 'guides/', 'licenses/', 'es/', 'scan/')) else [])
    if depth:  # pages at the root get the share image from tools/seo.py, like every other page there
        head.append('<meta property="og:site_name" content="BuilderPro"><meta property="og:image" content="%s/%s"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:image" content="%s/%s">' % (SITE, og(path), SITE, og(path)))
    if graph: head.append(ld({'@context': 'https://schema.org', '@graph': graph}))
    head.append('</head>')
    pro_side = nav in ('pros', 'how', 'price', 'trade')
    links = ([('/', 'Find a pro', 'find'), ('/contractors.html', 'For contractors', 'pros'), ('/contractors-how-it-works.html', 'How it works', 'how'), ('/contractors-pricing.html', 'Pricing', 'price')]
             if pro_side else [('/', 'Find a pro', 'find'), ('/?match=1', 'AI match', 'ai'), ('/ca/', 'Pros by city', 'city'), ('/?view=saved', 'Saved pros', 'saved')])
    navh = ''.join('<a class="tl%s%s" href="%s"%s>%s%s</a>' % (' on' if k == nav else '', ' ai' if k == 'ai' else '', h, ' data-t="pro_cta"' if k in ('pros', 'how', 'price') else '', '<span class="ms">auto_awesome</span>' if k == 'ai' else '', t) for h, t, k in links)
    right = ('<a class="tl hm" href="/app.html">Log in</a><a class="btn mint sm" href="/signup.html?utm_source=contractors-%s" data-t="pro_signup_click">Get your free listing</a>' % nav
             if pro_side else '<a class="tl hm" href="/contractors.html" data-t="pro_cta">For contractors</a><a class="btn mint sm" href="/">Search pros</a>')
    top = ('<header class="top"><div class="wrap top-in"><a class="brand" href="/"><img src="/assets/brand/logo-mark-64.png" alt="" width="28" height="28"><b>Builder<i>Pro</i></b></a>'
           '<nav class="nav" aria-label="Main">%s</nav>%s</div></header>' % (navh, right))
    foot = ('<footer class="ft"><div class="wrap"><div class="ft-g">'
            '<div><span class="ft-brand"><img src="/assets/brand/logo-mark-64.png" alt="" width="24" height="24">BuilderPro</span><p>Find a licensed contractor in California. Free for homeowners, and no account needed.</p></div>'
            '<nav aria-label="Homeowners"><b>Homeowners</b><a href="/">Search pros</a><a href="/check.html">Check a contractor</a><a href="/ca/">Pros by city</a><a href="/licenses/">License types</a><a href="/guides/home-project-costs-california/">What jobs cost</a><a href="/guides/">Hiring guides</a><a href="/es/" hreflang="es" lang="es">En español</a><a href="/?view=projects">My projects</a></nav>'
            '<nav aria-label="Contractors"><b>Contractors</b><a href="/contractors.html" data-t="pro_cta">For contractors</a><a href="/contractors-how-it-works.html" data-t="pro_cta">How it works</a><a href="/contractors-pricing.html" data-t="pro_cta">Pricing</a><a href="/contractors-by-trade.html" data-t="pro_cta">By trade</a><a href="/app.html">Contractor log in</a></nav>'
            '<nav aria-label="Company"><b>BuilderPro</b><a href="mailto:support@builderpro-os.com">Contact us</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="tel:+18184531111">818-453-1111</a></nav>'
            '</div><div class="ft-b"><span>© BuilderPro · California</span><span>License facts come from the California Contractors State License Board\'s public list.</span></div></div></footer>')
    attrs = ' data-k="%s"' % kind + (' data-q="%s"' % E(q) if q else '') + (' data-near="%s"' % E(near) if near else '')
    doc = '\n'.join(head) + '\n<body%s>\n%s\n<main>\n%s\n</main>\n%s\n%s\n</body>\n</html>\n' % (attrs, top, body, foot, TRACK.replace('__ANON__', ANON))
    out = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if not os.path.exists(out) or io.open(out, encoding='utf-8').read() != doc: io.open(out, 'w', encoding='utf-8').write(doc); WROTE.add(path)
    return path


def faq_html(qa): return '<div class="faq">' + ''.join('<details><summary>%s</summary><p>%s</p></details>' % (E(q), a) for q, a in qa) + '</div>'
def faq_ld(qa): return {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': re.sub(r'<[^>]+>', '', a)}} for q, a in qa]}
def ok(t): return '<li><span class="ms">check</span><span>%s</span></li>' % t


# ------------------------------------------------------------------ contractor pages
def contractors():
    signup = '/signup.html?utm_source=contractors'
    qa = [
        ('Is the listing really free?', 'Yes. The Free plan lists your business on BuilderPro with 30 contacts, 3 active jobs at a time, a calendar, estimates and invoices. No card and no time limit.'),
        ('Do you charge per lead?', 'No. Quote requests and calls from your listing cost nothing. We don\'t sell leads, and a homeowner\'s request goes only to the pro they pick (or to 3 pros at most, when they ask us to).'),
        ('Am I already listed?', 'Probably. Every California contractor with an active license is on BuilderPro from the state license board\'s public list. Claim your listing to add photos, reviews and services.'),
        ('Why don\'t homeowners need an account?', 'Because sign-up walls lose people. Homeowners search and call without signing up, so more of them actually reach you.'),
        ('How do homeowners reach me?', 'They tap your number and call you directly. If you use a BuilderPro number, Lisa can answer when you can\'t, and the caller lands in your Contacts as a new lead.'),
        ('Can I cancel?', 'Yes. No contracts and no setup fee. Paid plans start with 14 days free, and you can go back to the Free plan any time.'),
    ]
    body = ('<section class="hero hero2"><div class="wrap h2g"><div class="h2t"><span class="kick"><span class="ms">construction</span>For contractors</span>'
            '<h1>Homeowners near you are searching. Get found, win the job, get paid.</h1>'
            '<p class="lead">BuilderPro is where California homeowners look up licensed contractors, plus simple software that answers your phone, sends your estimates and collects your payments.</p>'
            '<div class="acts"><a class="btn mint" href="%s" data-t="pro_signup_click">Get your free listing</a><a class="btn line" href="/contractors-how-it-works.html" data-t="pro_cta">How it works</a></div>'
            '<p class="fine">Free forever for the listing. Paid plans from $49 a month, 14 days free.</p></div>'
            # the cube from the contractor homepage (preview.html): an intro clip that plays once, then a loop
            '<div class="stage" aria-hidden="true"><video class="sv" id="cvIntro" muted playsinline preload="auto" src="/assets/site/hero-intro.mp4?v=20261113c"></video>'
            '<video class="sv" id="cvLoop" muted playsinline loop preload="auto" src="/assets/site/hero-loop.mp4?v=20261113d"></video></div>'
            '<script>(function(){var a=document.getElementById("cvIntro"),b=document.getElementById("cvLoop");if(!a||!b)return;'
            'var rm=matchMedia("(prefers-reduced-motion: reduce)").matches;function on(v){a.classList.toggle("on",v===a);b.classList.toggle("on",v===b)}'
            'function p(v){var r=v.play();if(r&&r.catch)r.catch(function(){})}'
            'if(rm){b.removeAttribute("loop");b.addEventListener("loadeddata",function(){on(b)},{once:true});return}'
            'a.addEventListener("loadeddata",function(){if(!b.classList.contains("on"))on(a)});'
            'a.addEventListener("ended",function(){var g=function(){b.removeEventListener("playing",g);on(b)};b.addEventListener("playing",g);p(b);setTimeout(g,700)});'
            'a.addEventListener("error",function(){on(b);p(b)});p(a)})();</script>'
            '</div></section>' % signup)
    body += ('<section class="sec"><div class="wrap"><h2>Why contractors list on BuilderPro</h2><p class="sub">Built for the owner who still answers the phone.</p><div class="grid3">'
             '<div class="card"><span class="ic"><span class="ms">money_off</span></span><h3>No pay-per-lead</h3><p>Calls from your listing are free. We don\'t sell the same lead to five contractors.</p></div>'
             '<div class="card"><span class="ic"><span class="ms">person_off</span></span><h3>No sign-up wall for homeowners</h3><p>Homeowners see your number and call you, with no account to make first. Fewer hoops means more of them reach you.</p></div>'
             '<div class="card"><span class="ic"><span class="ms">verified</span></span><h3>Your license, front and center</h3><p>Connect your California license and your listing shows it as verified, with your years in business, insurance and bond.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">notifications_active</span></span><h3>Leads land in your app</h3><p>Every request goes straight into your BuilderPro Contacts with the job details, and your phone buzzes.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">photo_library</span></span><h3>Photos and reviews</h3><p>Show your work and your reviews from BuilderPro and Yelp, so homeowners pick you before they call.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">insights</span></span><h3>See what your listing does</h3><p>How often you showed up in searches, how many people opened your page and tapped your number.</p></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>You\'re probably already listed</h2><p>Every California contractor with an active license is on BuilderPro, from the state license board\'s public list. '
             'Homeowners can already find you and call the number on your license. Claim your listing to add photos, reviews and services.</p>'
             '<div class="acts" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px"><a class="btn mint" href="/signup.html?utm_source=contractors-claim" data-t="pro_signup_click">Claim my listing</a><a class="btn line" href="/">Search for my business</a></div></div>'
             '<div class="vs"><div><span class="ms">check_circle</span><span>Listed free, with your license facts</span></div><div><span class="ms">check_circle</span><span>Quote requests sent only to you</span></div>'
             '<div><span class="ms">check_circle</span><span>No contracts, no fee per lead</span></div><div class="no"><span class="ms">block</span><span>No bidding against five others for the same lead</span></div></div></div></div></section>')
    body += ('<section class="sec"><div class="wrap"><h2>More than a listing</h2><p class="sub">When you\'re ready, BuilderPro runs the rest of the business, from the first call to the final payment.</p><div class="grid2">'
             '<div class="card"><h3>Lisa answers every call</h3><p>Your AI receptionist picks up when you\'re on a roof, answers questions, books the visit into your calendar and texts back every missed call.</p></div>'
             '<div class="card"><h3>Estimates and contracts</h3><p>Good, better and best estimates, signed contracts with e-signature, and payment plans, from your phone.</p></div>'
             '<div class="card"><h3>Jobs your customers can follow</h3><p>Each job gets a project page for the homeowner: schedule, photos as the work goes, the agreement and payments.</p></div>'
             '<div class="card"><h3>Get paid, then get reviewed</h3><p>Invoices and card payments, profit per job, and review requests that go out the day the job wraps.</p></div>'
             '</div><div class="pills"><span><span class="ms">check</span>14 days free</span><span><span class="ms">check</span>No setup fee</span><span><span class="ms">check</span>Cancel any time</span><span><span class="ms">check</span>Live in 3 to 4 days</span></div></div></section>')
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2><p class="sub">Call us at <a href="tel:+18184531111">818-453-1111</a> or email support@builderpro-os.com.</p>%s</div></section>' % faq_html(qa)
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Get your free listing</h2><p>Five minutes to set up. Add your license, your services and a few photos.</p></div>'
             '<div><a class="btn mint" href="%s" data-t="pro_signup_click">Get your free listing</a> <a class="btn line" href="/contractors-pricing.html" data-t="pro_cta">See pricing</a></div></div></div></section>' % signup)
    page('contractors.html', 'BuilderPro for contractors · Free listing, no fee per lead',
         'Get found by homeowners searching for licensed contractors in California. Free listing, no fee per lead, and simple software that answers your calls, sends estimates and collects payments.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html')]), faq_ld(qa)], nav='pros')


def how():
    body = ('<section class="hero"><div class="wrap"><span class="kick"><span class="ms">route</span>How BuilderPro works</span>'
            '<h1>From a homeowner\'s search to a paid invoice.</h1>'
            '<p class="lead">Here\'s what happens on both sides: what the homeowner does on the website, and what you see in the BuilderPro app.</p>'
            '<div class="acts"><a class="btn mint" href="/signup.html?utm_source=contractors-how" data-t="pro_signup_click">Get your free listing</a><a class="btn line" href="/contractors-pricing.html" data-t="pro_cta">See pricing</a></div></div></section>')
    body += ('<section class="sec"><div class="wrap narrow"><h2>The steps</h2><p class="sub">Most contractors are set up in an afternoon.</p><div class="steps">'
             '<div class="step"><div><h3>Claim or create your listing</h3><p>Find your business, make a login and send a photo of your license card. Once we\'ve checked it, your listing shows as verified with your years in business, insurance and bond.</p><small>Free. No card needed.</small></div></div>'
             '<div class="step"><div><h3>Homeowners find you</h3><p>They search by trade and ZIP code, like "roofing near 93720". You show up with your license facts, photos, services and reviews, on the map and in the list. Joining makes you more visible, but it doesn\'t move you up: the order depends on distance, license, insurance, experience, permits and reviews.</p><small>They don\'t need an account to search or call you.</small></div></div>'
             '<div class="step"><div><h3>They call you</h3><p>A tap on your number calls you directly. If you use a BuilderPro number, the caller is saved to your Contacts as a new lead.</p><small>The call goes to you, and we never sell it. No fee per lead.</small></div></div>'
             '<div class="step"><div><h3>You win the job</h3><p>Call or text them back from the app. Send a good, better and best estimate, then a contract they sign on their phone. On paid plans, Lisa answers when you can\'t and texts back missed calls.</p></div></div>'
             '<div class="step"><div><h3>Run it and get paid</h3><p>The job gets a project page the homeowner can follow: the schedule, photos as the work goes, the agreement and the payments. Send invoices, take card payments and see the profit on every job.</p></div></div>'
             '<div class="step"><div><h3>Get reviewed, get found again</h3><p>A review request goes out the day the job wraps. Reviews show on your listing, so the next homeowner picks you.</p></div></div>'
             '<div class="step"><div><h3>Earn the badge for your own website</h3><p>Rated 4.0 stars or more? You get a free badge that shows your rating and active license and links to your BuilderPro page. <a href="/contractors-badge.html" data-t="pro_cta">See if you\'ve earned it</a></p><small>It\'s part of sign-up.</small></div></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="grid2">'
             '<div class="card"><span class="ic"><span class="ms">home</span></span><h3>What the homeowner sees</h3><ul>%s</ul></div>'
             '<div class="card"><span class="ic b"><span class="ms">smartphone</span></span><h3>What you see in BuilderPro</h3><ul>%s</ul></div>'
             '</div></div></section>') % (
        ''.join(ok(x) for x in ['A search with your listing, your license and your reviews', 'Your number, one tap to call', 'No account and no password to reach you', 'A project page once they hire you']),
        ''.join(ok(x) for x in ['New callers in Contacts, with what they said', 'Calls answered by Lisa on paid plans', 'Estimates, contracts, jobs, invoices and payments', 'How often your listing was seen, opened and called']))
    body += ('<section class="sec"><div class="wrap narrow"><h2>Going live with the full system</h2><p class="sub">On a paid plan we set it up with you. Think days, not months.</p><div class="steps">'
             '<div class="step"><div><h3>Day 1: kickoff call</h3><p>We learn your services, prices, hours and service area.</p></div></div>'
             '<div class="step"><div><h3>Day 2: Lisa learns your business</h3><p>Your AI receptionist is trained on your trade and the way you work.</p></div></div>'
             '<div class="step"><div><h3>Day 3: your customers and open jobs come in</h3><p>We import what you have, so nothing gets lost.</p></div></div>'
             '<div class="step"><div><h3>Day 4: live on your line</h3><p>Business texting needs carrier approval, which usually takes a few days. Your 14-day trial covers it.</p></div></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Start with the free listing</h2><p>Upgrade when you want Lisa, texting and the AI tools. Your contacts and jobs stay where they are.</p></div>'
             '<div><a class="btn mint" href="/signup.html?utm_source=contractors-how" data-t="pro_signup_click">Get your free listing</a> <a class="btn line" href="/contractors-pricing.html" data-t="pro_cta">See pricing</a></div></div></div></section>')
    page('contractors-how-it-works.html', 'How BuilderPro works for contractors · BuilderPro',
         'How homeowners find you on BuilderPro, how they call you with no fee per lead, and how BuilderPro runs the job from estimate to paid invoice.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html'), ('How it works', '/contractors-how-it-works.html')])], nav='how')


def badge():
    qa = [
        ('How do I earn it?', 'You need a BuilderPro rating of 4.0 stars or more and a license in good standing. The rating comes from public records (license, years licensed, workers\' comp, bond and permits) and reviews homeowners leave on BuilderPro. Paying BuilderPro never changes it.'),
        ('Is it free?', 'Yes. You need a BuilderPro account, and the Free plan is enough. You get the code at the end of sign-up, and it stays in your settings after that.'),
        ('What does the badge say?', 'Your business name, your rating and "License active" with your California license number. It links to your page on BuilderPro, where a homeowner can see the full record.'),
        ('What if my rating drops?', 'The badge works the rating out again each time it loads. Below 4.0 stars it stops showing the rating and becomes a plain link to your record. It comes back on its own when your rating does.'),
        ('Does it slow down my site or track my visitors?', 'No. It loads after your page. It doesn\'t read your page, set cookies or record your visitors.'),
    ]
    body = ('<section class="hero"><div class="wrap"><span class="kick"><span class="ms">verified</span>BuilderPro badge</span><h1>Rated 4.0 or higher? Show it on your website.</h1>'
            '<p class="lead">California contractors with a BuilderPro rating of 4.0 stars or more earn a free badge. It shows your rating and your active license, and links to your full record.</p></div></section>')
    body += ('<section class="sec" style="padding-top:0"><div class="wrap narrow"><h2>1. See if you\'ve earned it</h2><p class="sub">Type your business name or your license number.</p>'
             '<form id="bgf" class="bg-f" onsubmit="return bgFind(this)"><input id="bgq" name="q" type="search" autocomplete="off" placeholder="Business name or license number" aria-label="Business name or license number">'
             '<button class="btn mint" type="submit">Find</button></form><div id="bgr" class="bg-r" aria-live="polite"></div><div id="bgn" class="bg-msg" style="margin-top:14px" aria-live="polite"></div></div></section>')
    body += ('<section class="sec" id="bgs2" hidden><div class="wrap narrow"><h2>2. Pick a look</h2><div class="bg-st" role="radiogroup" aria-label="Badge look">'
             '<label><input type="radio" name="bgst" value="" checked onchange="bgDraw()"> White</label><label><input type="radio" name="bgst" value="mint" onchange="bgDraw()"> Mint</label>'
             '<label><input type="radio" name="bgst" value="small" onchange="bgDraw()"> Small</label></div><div id="bgp" class="bg-p"></div>'
             '<h2 style="margin-top:28px">3. Copy this onto your website</h2><p class="sub">Paste it where you want the badge to show, for example in your footer or on your About page. On WordPress, Wix or Squarespace, use a "Custom HTML" or "Embed code" block.</p>'
             '<textarea id="bgc" class="bg-c" readonly rows="4" aria-label="Badge code" onclick="this.select()"></textarea>'
             '<div class="acts"><button class="btn mint" type="button" onclick="bgCopy(this)"><span class="ms">content_copy</span>Copy the code</button><a class="btn line" id="bgv" href="/" target="_blank" rel="noopener">See your page</a></div></div></section>')
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
    body += ('<style>.bg-f{display:flex;gap:10px;flex-wrap:wrap}.bg-f input{flex:1 1 260px;height:46px;border:1px solid var(--line);border-radius:999px;padding:0 18px;font:inherit;font-size:16px;background:var(--card);color:var(--ink)}'
             '.bg-f input:focus{outline:2px solid var(--mint);outline-offset:1px}.bg-r{margin-top:14px;display:grid;gap:8px}'
             '.bg-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border:1px solid var(--line);border-radius:14px;background:var(--card);text-align:left;font:inherit;color:var(--ink);cursor:pointer;width:100%}'
             '.bg-row:hover,.bg-row.on{border-color:var(--mint);background:var(--mint-s)}.bg-row b{display:block;font-size:15.5px}.bg-row small{color:var(--mut);font-size:13.5px}.bg-row .ms{color:var(--mint-d)}'
             '.bg-go{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}.bg-msg{color:var(--mut);font-size:15px}.bg-st{display:flex;gap:18px;flex-wrap:wrap;margin:6px 0 16px;font-size:15px}.bg-st label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}.bg-st input{accent-color:#16C79A}'
             '.bg-p{padding:28px;border:1px dashed var(--line);border-radius:16px;background:var(--card);display:grid;place-items:center;min-height:64px}'
             '.bg-c{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:14px;padding:14px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--card);color:var(--ink);resize:vertical}'
             '.sec .acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}</style>')
    body += ('<script src="/badge.js?v=%s"></script><script>(function(){' % hashlib.md5(open(os.path.join(ROOT, 'badge.js'), 'rb').read()).hexdigest()[:8] +
             'var K=' + json.dumps(anon()) + ',U="https://ttzwzouhiwdwamuimhpo.supabase.co/rest/v1/rpc/market_license_check",SITE="https://builderpro-os.com",rows=[],pick=null,n=0;'
             'function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;"}[c]})}'
             'function nice(s){s=String(s||"");return s===s.toUpperCase()?s.toLowerCase().replace(/(^|[\\s\\-&.\\/(])([a-z])/g,function(m,a,b){return a+b.toUpperCase()}):s}'
             'function $(i){return document.getElementById(i)}'
             'function msg(t){$("bgn").textContent="";$("bgs2").hidden=true;$("bgr").innerHTML=\'<div class="bg-msg">\'+t+"</div>"}'
             'window.bgFind=function(f){var q=String(f.elements.q.value||"").trim();if(q.length<3){f.elements.q.focus();return false}var me=++n;msg("Looking…");'
             'fetch(U,{method:"POST",headers:{"Content-Type":"application/json",apikey:K,Authorization:"Bearer "+K},body:JSON.stringify({q:q})}).then(function(r){return r.ok?r.json():null}).then(function(d){if(me!==n)return;'
             'if(!Array.isArray(d)){msg("We couldn’t look that up just now. Please try again.");return}rows=d.filter(function(x){return x.status==="CLEAR"}).slice(0,8);'
             'if(!rows.length){msg(d.length?"That license isn’t active in the state’s record, so there’s no badge for it.":"No California license found with that name or number. Try the license number.");return}'
             '$("bgr").innerHTML=rows.map(function(x,i){return \'<button type="button" class="bg-row" onclick="bgPick(\'+i+\')"><span><b>\'+esc(nice(x.dba||x.name))+"</b><small>"+esc(nice(x.city||""))+(x.city?" · ":"")+"License #"+esc(x.lic)+\'</small></span><span class="ms">chevron_right</span></button>\'}).join("");'
             'if(rows.length===1)bgPick(0)}).catch(function(){if(me===n)msg("We couldn’t look that up just now. Please try again.")});return false};'
             # the code goes to the account that holds the license (owner, 2026-12-27: signing up is required)
             'function mine(lic){var t="";try{var a=JSON.parse(localStorage.getItem("sb-ttzwzouhiwdwamuimhpo-auth-token")||"null");if(a&&a.access_token&&(!a.expires_at||a.expires_at*1000>Date.now()))t=a.access_token}catch(e){}'
             'if(!t)return Promise.resolve("no");return fetch(U.replace("market_license_check","bp_my_license"),{method:"POST",headers:{"Content-Type":"application/json",apikey:K,Authorization:"Bearer "+t},body:"{}"}).then(function(r){return r.ok?r.json():null}).then(function(d){return !d?"no":d.linked&&String(d.linked.lic)===lic?"yes":"other"}).catch(function(){return "no"})}'
             'window.bgPick=function(i){var x=rows[i];if(!x)return;[].forEach.call(document.querySelectorAll(".bg-row"),function(b,j){b.classList.toggle("on",j===i)});'
             'var me=++n,multi=rows.length>1,lic=String(x.lic);$("bgs2").hidden=true;$("bgn").innerHTML="Checking your rating…";'
             'bpBadge.info(lic).then(function(d){if(me!==n)return;if(!d){$("bgn").textContent="We couldn’t find a rating for that license.";return}'
             'if(!d.earned){$("bgn").innerHTML="<b>"+esc(bpBadge.nice(d.dba||d.name))+" is at "+d.r.toFixed(1)+" stars.</b> The badge needs "+d.need.toFixed(1)+". <a href=\\"/?id=ca%3A"+lic+"&rep=1\\">See what the rating is made of</a>, or <a href=\\"/signup.html?utm_source=badge\\" data-t=\\"pro_signup_click\\">sign up free</a> to see how to raise it.";return}'
             '$("bgn").innerHTML="<b>You’ve earned it: "+d.r.toFixed(1)+" stars.</b>";pick=d;return mine(lic).then(function(m){if(me!==n)return;var nm=bpBadge.nice(d.dba||d.name);'
             'if(m==="yes"){$("bgs2").hidden=false;bgDraw();if(multi)$("bgs2").scrollIntoView({behavior:"smooth",block:"start"});return}'
             '$("bgn").innerHTML+=(m==="other"?" You’re logged in, but this license isn’t linked to your account. Link it under Settings, Find a Pro, then come back.<span class=\\"bg-go\\"><a class=\\"btn mint\\" href=\\"/app.html?portal=1\\">Open BuilderPro</a></span>":" Create a free account and the code is yours at the end.<span class=\\"bg-go\\"><a class=\\"btn mint\\" data-t=\\"pro_signup_click\\" href=\\"/signup.html?utm_source=badge&lic="+lic+"&business="+encodeURIComponent(nm)+"\\">Sign up and get my badge</a><a class=\\"btn line\\" href=\\"/app.html?portal=1\\">Log in</a></span>");'
             'bpBadge.code(d,"").then(function(c){if(me!==n)return;var w=document.createElement("div");w.className="bg-p";w.style.marginTop="16px";w.innerHTML=c.link;$("bgn").insertBefore(w,$("bgn").querySelector(".bg-go"));bpBadge()})})'
             '}).catch(function(){if(me===n)$("bgn").textContent="We couldn’t check the rating just now. Please try again."})};'
             'window.bgDraw=function(){if(!pick)return;var d=pick,st=(document.querySelector("input[name=bgst]:checked")||{}).value||"";'
             'bpBadge.code(d,st).then(function(c){if(pick!==d)return;$("bgp").innerHTML=c.link;$("bgc").value=c.code;$("bgv").href=c.url;bpBadge()})};'
             'window.bgCopy=function(b){var t=$("bgc");t.select();var ok=function(){b.lastChild.textContent="Copied";setTimeout(function(){b.lastChild.textContent="Copy the code"},1800)};'
             'if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t.value).then(ok,function(){try{document.execCommand("copy");ok()}catch(e){}});else{try{document.execCommand("copy");ok()}catch(e){}}};'
             'var l=(/[?&]lic=(\\d{3,8})/.exec(location.search)||[])[1];if(l){$("bgq").value=l;bgFind($("bgf"))}'
             '})();</script>')
    page('contractors-badge.html', 'BuilderPro badge for contractors rated 4.0 or higher',
         'California contractors rated 4.0 stars or more on BuilderPro earn a free website badge with their rating and active license. See if you qualify, then sign up free to get it.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html'), ('Free badge', '/contractors-badge.html')]), faq_ld(qa)], nav='pros')


def pricing():
    def plan(tag, name, who, price, items, cta, pop=False):
        return ('<div class="plan%s"><span class="tag">%s</span><h3>%s</h3><div class="who">%s</div><div class="pr">%s<small>%s</small></div><ul>%s</ul>'
                '<a class="btn %s" href="/signup.html?utm_source=contractors-pricing&plan=%s" data-t="pro_signup_click">%s</a></div>') % (
            ' pop' if pop else '', tag, name, who, price, ' / month' if price != '$0' else ' forever', ''.join(ok(i) for i in items), 'mint' if pop else 'line', name.lower(), cta)
    qa = [
        ('Does joining or paying make me rank higher?', 'No. Joining makes you more visible, with your own page, photos, projects and reviews. Where you land in the list depends on distance, license and insurance, experience, permits on record and homeowner reviews, and it works the same way for every contractor on every plan.'),
        ('Do I pay for leads from the website?', 'No. Calls from your listing are free on every plan, including Free.'),
        ('How does the 14-day trial work?', 'Sign up and add a card with Stripe. You\'re not charged today. Cancel before the trial ends and you pay nothing; otherwise your plan starts on day 15.'),
        ('Is there a setup fee or a contract?', 'No setup fee and no contract. Your business number, texting registration, training Lisa and importing your customers are part of the plan.'),
        ('Can I change plans later?', 'Yes, in one click. Your customers, jobs, photos and numbers stay right where they are.'),
    ]
    body = ('<section class="hero"><div class="wrap"><span class="kick"><span class="ms">sell</span>Pricing</span><h1>Start free. Upgrade when you grow.</h1>'
            '<p class="lead">The listing is free forever. Paid plans add Lisa, texting and the tools that run the business. No fee per lead, no contracts.</p></div></section>')
    body += '<section class="sec" style="padding-top:0"><div class="wrap"><div class="plans">'
    body += plan('', 'Free', 'Get found by homeowners and try the basics.', '$0', ['Your listing on BuilderPro', 'Quote requests and calls, no fee per lead', '30 contacts, 3 active jobs at a time', 'Calendar, estimates and invoices'], 'Get your free listing')
    body += plan('Just you', 'Solo', 'For the owner-operator.', '$49', ['Lisa AI receptionist, 100 call minutes', 'Your business number and texting', 'Missed-call text-back and automations', 'Unlimited contacts and jobs', 'Estimates, invoices and card payments', '1 login'], 'Start 14 days free')
    body += plan('Most popular', 'Crew', 'For a crew of a few.', '$129', ['Everything in Solo', '5 logins: crew app and time clock', '300 call minutes', 'Subcontractors and driving routes', 'Payroll checks and QuickBooks', 'Receipt scanning'], 'Start 14 days free', pop=True)
    body += plan('Growing team', 'Unlimited', 'For more crews and locations.', '$249', ['Everything in Crew', 'AI Team included', 'Instant-quote calculators included', '500 call minutes', 'Unlimited logins', 'Priority support'], 'Start 14 days free')
    body += '</div><div class="pills"><span><span class="ms">check</span>14 days free</span><span><span class="ms">check</span>No setup fee</span><span><span class="ms">check</span>No contracts, cancel any time</span><span><span class="ms">check</span>No extra charge if call minutes run out</span></div></div></section>'
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
    page('contractors-pricing.html', 'BuilderPro pricing · Free listing, plans from $49 a month',
         'BuilderPro pricing for contractors: a free listing with no fee per lead, and plans from $49 a month with an AI receptionist, estimates, jobs and payments. 14 days free, no contracts.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html'), ('Pricing', '/contractors-pricing.html')]), faq_ld(qa)], nav='price')


# ------------------------------------------------------------------ city pages
def search_form(q, near, label):
    return ('<form class="sq" action="/" method="get" role="search"><span class="ms" aria-hidden="true">search</span>'
            '<input name="s" value="%s" placeholder="Trade or company name" aria-label="What do you need?"><input class="loc" name="near" value="%s" placeholder="ZIP or city" aria-label="ZIP code or city">'
            '<button type="submit">%s</button></form>') % (E(q), E(near), E(label))


OKROW = '<div class="okrow"><span><span class="ms">check</span>No account needed</span><span><span class="ms">check</span>Call pros directly</span><span><span class="ms">check</span>Free to use</span></div>'


def facts_():
    """totals per city, trade and license class (tools/license-facts.py)"""
    return json.load(io.open(os.path.join(ROOT, 'data', 'ca-license-facts.json'), encoding='utf-8'))


def job_values(): return json.load(io.open(os.path.join(ROOT, 'data', 'job-values.json'), encoding='utf-8'))


def usd(v):
    """a round figure, so it doesn't look more exact than it is"""
    k = 5000 if v >= 100000 else 500 if v >= 10000 else 100
    return '$' + format(int(v / k + .5) * k, ',')


def pct(a, b): return '%d%%' % round(100.0 * a / b)
def cn(x): return format(x, ',')


KIND = {'roofers': ('Roofing', 'roofing'), 'plumbers': ('Plumbing', 'plumbing'), 'electricians': ('Electrical', 'electrical'), 'hvac': ('Heating and air', 'heating and air'),
        'solar': ('Solar', 'solar'), 'pools': ('Pool or spa', 'pool and spa'), 'general-contractors': ('Remodel or repair', 'remodel and repair')}
COSTS = '/guides/home-project-costs-california/'


def area_of(city, F):
    """which permit area a city is in, if we hold one"""
    return 'la' if city == 'LOS ANGELES' else 'sf' if city == 'SAN FRANCISCO' else {'San Diego': 'sdc', 'Marin': 'marin'}.get(F['county'].get(city), '')


def city_numbers(t, c, name, F, JV, co=0):
    """what the state's list says about this trade in this city, next to all of California"""
    slug, plural, one, q, cls, work = TR[t]
    n, yrs, ins, ex, new, zips = F['co' if co else 'city']['%s|%s' % (t, c)]; N, Y, INS, EX, NEW = F['trade'][t]
    must = EX * 50 < N   # the state requires a policy from everyone in this trade
    cards = [('Active licenses', cn(n), 'Out of %s in California.' % cn(N)),
             ('Half licensed longer than', '%d years' % yrs, 'Across California it\'s %d years.' % Y),
             ('Workers\' comp policy', 'Nearly all' if must else pct(ins, n), 'The state requires it for this trade, even with no crew.' if must else '%s in California. The rest say they have no employees.' % pct(INS, N)),
             ('New in the last year', cn(new), 'Licensed since December 2025.' if new else 'No new licenses here since December 2025.')]
    out = '<section class="sec"><div class="wrap"><h2>%s in %s by the numbers</h2><div class="fx">%s</div>' % (E(plural), E(name), ''.join('<div class="card"><small>%s</small><b>%s</b><p>%s</p></div>' % x for x in cards))
    px = []
    if zips: px.append('The most %s are based in ZIP %s <b>%s</b>.' % (E(plural.lower() if plural != 'HVAC contractors' else plural), 'code' if len(zips) == 1 else 'codes', ', '.join(zips)))
    if not must and ex: px.append('%s of the %s filed a form saying they have no employees. That\'s allowed, but if a crew shows up, ask who covers them if someone gets hurt.' % (cn(ex), cn(n)))
    k = KIND.get(t); a = {'SAN DIEGO': 'sdc', 'MARIN': 'marin'}.get(c, '') if co else area_of(c, F)
    if k and a and a in JV['kinds'][k[0]]:
        v = JV['kinds'][k[0]][a]
        px.append('The middle %s permit in %s says <b>%s</b>, and half fall between %s and %s. Real quotes often run higher. <a href="%s">What home projects cost</a>.' % (k[1], {'la': 'the City of Los Angeles', 'sf': 'San Francisco', 'sdc': 'San Diego County', 'marin': 'Marin County'}[a], usd(v[2]), usd(v[1]), usd(v[3]), COSTS))
    elif k: px.append('Wondering about price? See <a href="%s">what permits say home projects cost</a>.' % COSTS)
    return out + '<div class="px">%s</div><p class="note">Counted from the state license board\'s list of %s.</p></div></section>' % (''.join('<p>%s</p>' % x for x in px), datetime.date.fromisoformat(F['asof']).strftime('%B %-d, %Y'))


def pro_links():
    """who has a page of their own (tools/build-pros.py), and the ones with the most permits per trade and city"""
    f = os.path.join(ROOT, 'tools', 'data', 'pro-links.json.gz')
    return json.load(gzip.open(f, 'rt', encoding='utf-8')) if os.path.exists(f) else {'url': {}, 'busy': {}, 'hubs': []}


BIG = 150      # the cities that had pages first keep the lower bar
MIN_MORE = 8   # every other city, and every county


def live_pages(data, co=0):
    """the trade and city (or county) pages that get made"""
    big = set(data['cities'][:BIG])
    return {(p['t'], p['c']): p for p in data['pages'] if bool(p.get('co')) == bool(co) and p['t'] in TR and p['c'] not in OUT_OF_STATE
            and p['n'] >= (MIN_N if not co and p['c'] in big else MIN_MORE) and not (co and p['c'] == 'SAN FRANCISCO')}   # San Francisco the county is San Francisco the city


def co_slug(k): return city_slug(k) + '-county'


def cities_pages(data):
    cities = [c for c in data['cities'] if c not in OUT_OF_STATE]; links = pro_links(); F = facts_(); JV = job_values()
    pages = live_pages(data); cpages = live_pages(data, 1)
    county_of = {c: k.upper() for c, k in F['county'].items()}
    in_county = collections.defaultdict(list)
    for (t_, c_), p_ in pages.items():
        if county_of.get(c_): in_county[(t_, county_of[c_])].append((c_, p_['n']))
    for v in in_county.values(): v.sort(key=lambda x: (-x[1], x[0]))
    counties = sorted({k for _, k in cpages})
    made = []
    for (t, c, co), p in [((t, c, 0), p) for (t, c), p in pages.items()] + [((t, c, 1), p) for (t, c), p in cpages.items()]:
        slug, plural, one, q, cls, work = TR[t]
        cn = title_case(c) + (' County' if co else ''); cs = co_slug(c) if co else city_slug(c); n = p['n']
        kc = c if co else county_of.get(c, ''); khas = bool(kc) and (t, kc) in cpages
        near = title_case(in_county[(t, c)][0][0]) if co and in_county.get((t, c)) else cn   # the search takes a city or ZIP
        path = 'ca/%s/%s/index.html' % (slug, cs)
        rows = []
        for lic, name, zip_, ph, issued, wc, bonded, exp, classes in p['rows']:
            yrs = YEAR - issued if issued else 0
            nm = title_case(name); tel = re.sub(r'\D', '', ph or '')
            labels = [CA_LABEL[x] for x in classes if x in CA_LABEL][:3]
            prof = '/?s=%s&near=%s&id=ca:%s' % (q.replace(' ', '+'), near.replace(' ', '+'), lic)
            prof = links['url'].get(lic, prof)
            facts = ['Licensed %d %s' % (yrs, 'year' if yrs == 1 else 'years') if yrs else 'Newly licensed']
            if wc: facts.append('<span class="ok">Workers\' comp</span>')
            if bonded: facts.append('Bonded')
            if exp: facts.append('Active through %d' % exp)
            rows.append('<div class="it"><div><div class="s"><span class="ms">verified</span>Licensed in California · #%s</div><h3><a href="%s">%s</a></h3>'
                        '<div class="m">%s · %s%s</div><div class="x">%s</div></div><div class="a">%s<a class="btn line sm" href="%s">Details</a></div></div>' % (
                            E(lic), prof, E(nm), E(' · '.join(labels) or plural), E(cn), (' ' + E(zip_)) if zip_ else '', ' · '.join(facts),
                            ('<a class="btn mint sm" href="tel:%s" data-t="call_click" data-pro="ca:%s"><span class="ms">call</span>Call</a>' % (tel, E(lic))) if phone(tel) else '', prof))
        other_trades = [TR[x] for x in TR if x != t and (x, c) in (cpages if co else pages)]
        nearby = [x for x, _ in in_county.get((t, kc), []) if x != c][:None if co else 36]
        other_cities = [x for x in cities[:60] if x != c and (t, x) in pages and x not in nearby][:24]
        qa = [
            ('How many licensed %s are in %s, CA?' % (plural.lower(), cn), 'There are %s %s in %s with an active California contractor license, according to the Contractors State License Board\'s public list.' % (format(n, ','), plural.lower(), cn)),
            ('How do I check a %s\'s license in California?' % one, 'Look up their license number on the Contractors State License Board\'s website (cslb.ca.gov). Check that it\'s active, that it covers your kind of work, and whether they carry workers\' comp and a bond. Every listing on BuilderPro shows these facts.'),
            ('How much can a contractor ask for up front in California?', 'For most home improvement jobs, California law limits the down payment to 10% of the contract price or $1,000, whichever is less. Be wary of anyone asking for more before work starts.'),
            ('Do I need an account to contact a %s on BuilderPro?' % one, 'No. You can search, check a license and call without making an account.'),
        ]
        body = ('<section class="hero" style="padding-bottom:26px"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › <a href="/ca/%s/">%s</a> › %s</div>'
                '<h1>%s in %s, CA</h1><p class="lead">%s %s in %s have an active California license. Compare license, insurance and years in business, then call them yourself. No account needed.</p>'
                '%s%s</div></section>') % (slug, E(plural), E(cn), E(plural), E(cn), format(n, ','), E(plural.lower()), E(cn), search_form(q, near, 'Search'), OKROW)
        body += ('<section class="sec" style="padding-top:0"><div class="wrap"><h2>Longest-licensed %s in %s</h2><p class="sub">From the state license board, sorted by how long they\'ve held their license.</p>'
                 '<div class="res">%s</div><div class="more"><a class="btn mint" href="/?s=%s&near=%s">%s</a></div>'
                 '<p class="note">License facts come from the California Contractors State License Board\'s public list. Check a license before you hire.</p></div></section>') % (
            E(plural.lower()), E(cn), ''.join(rows), q.replace(' ', '+'), near.replace(' ', '+'), 'Search %s near %s' % (E(plural.lower()), E(near)) if co else 'See all %s %s in %s' % (format(n, ','), E(plural.lower()), E(cn)))
        jc = '' if co else job_cost_pages.links(globals(), slug, cs)
        if jc: body += '<section class="sec"><div class="wrap"><h2>What jobs cost in %s</h2><p class="sub">From the values on real %s permits, by year and neighborhood.</p><nav class="links">%s</nav></div></section>' % (E(cn), E(cn), jc)
        if '%s|%s' % (t, c) in F['co' if co else 'city']: body += city_numbers(t, c, cn, F, JV, co)
        busy = [] if co else links['busy'].get(slug + '|' + c, [])
        if len(busy) >= 3:
            body += ('<section class="sec"><div class="wrap"><h2>%s in %s with the most permits</h2><p class="sub">Based here, counted from Los Angeles, San Francisco, San Diego County and Marin County permit records.</p><div class="prs">%s</div>%s</div></section>') % (
                E(plural), E(cn), ''.join('<a class="pr" href="%s"><b>%s</b><span>%s permits on record</span></a>' % (u, E(nm), format(k, ',')) for nm, u, k, _ in busy),
                '<p class="lk"><a href="/ca/contractors/%s/">All contractors in %s with permits on record</a></p>' % (cs, E(cn)) if cs in links['hubs'] else '')
        body += ('<section class="sec"><div class="wrap narrow prose"><h2>How to hire a %s in %s</h2><ul>'
                 '<li><b>Check the license.</b> Make sure it\'s active and covers %s. <a href="/check.html">Check any contractor free</a>%s.</li>'
                 '<li><b>Ask about insurance.</b> A contractor with workers\' comp covers their crew if someone gets hurt at your home.</li>'
                 '<li><b>Get three quotes.</b> Call at least three, and compare them <a href="/?view=compare">side by side</a> without making an account.</li>'
                 '<li><b>Get it in writing.</b> The scope, the price, the start date and the payment schedule.</li>'
                 '<li><b>Keep the down payment small.</b> In California it\'s usually capped at 10%% of the price or $1,000, whichever is less.</li>'
                 '</ul></div></section>') % (E(one), E(cn), E(work), lic_link(t))
        body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
        if other_trades:
            body += '<section class="sec"><div class="wrap"><h2>Other pros in %s</h2><nav class="tchips">%s</nav></div></section>' % (E(cn), ''.join('<a href="/ca/%s/%s/">%s%s in %s</a>' % (x[0], cs, pic(x[3]), E(x[1]), E(cn)) for x in other_trades))
        lk = lambda L: ''.join('<a href="/ca/%s/%s/">%s</a>' % (slug, city_slug(x), E(title_case(x))) for x in L)
        if nearby or (khas and not co):
            kn = title_case(kc) + ' County'
            body += '<section class="sec"><div class="wrap"><h2>%s</h2><nav class="links">%s%s</nav></div></section>' % (
                '%s by city in %s' % (E(plural), E(kn)) if co else '%s near %s' % (E(plural), E(cn)), '<a href="/ca/%s/%s/"><b>All of %s</b></a>' % (slug, co_slug(kc), E(kn)) if khas and not co else '', lk(nearby))
        if co:
            oc = [k for k in counties if k != c and (t, k) in cpages]
            if oc: body += '<section class="sec"><div class="wrap"><h2>%s in other counties</h2><nav class="links">%s</nav></div></section>' % (E(plural), ''.join('<a href="/ca/%s/%s/">%s County</a>' % (slug, co_slug(k), E(title_case(k))) for k in oc))
        elif other_cities:
            body += '<section class="sec"><div class="wrap"><h2>%s in California\'s biggest cities</h2><nav class="links">%s</nav><p class="lk"><a href="/ca/%s/">Every city</a></p></div></section>' % (E(plural), lk(other_cities), slug)
        made.append(page(path, '%s in %s, CA · %s licensed · BuilderPro' % (plural, cn, format(n, ',')),
                         '%s licensed %s in %s, CA. Compare license, workers\' comp, bond and years in business, then call them yourself. No account needed.' % (format(n, ','), plural.lower(), cn),
                         body, kind='city_view', q=q, near=near, nav='city',
                         graph=[crumb([('BuilderPro', '/'), ('California', '/ca/'), (plural, '/ca/%s/' % slug), (cn, '/ca/%s/%s/' % (slug, cs))]), faq_ld(qa)]))
    # one trade, every city
    for slug, plural, one, q, cls, work in TRADES:
        cs = [(c, pages[(slug, c)]['n']) for c in cities if (slug, c) in pages]
        if not cs: continue
        body = ('<section class="hero"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › %s</div><h1>%s in California</h1>'
                '<p class="lead">Licensed %s for %s, by city and county. Pick yours, or search any ZIP code.</p>%s%s</div></section>'
                '<section class="sec" style="padding-top:0"><div class="wrap"><nav class="links">%s</nav></div></section>') % (
            E(plural), E(plural), E(plural.lower()), E(work), search_form(q, '', 'Search'), OKROW,
            ''.join('<a href="/ca/%s/%s/">%s <small>%d</small></a>' % (slug, city_slug(c), E(title_case(c)), n) for c, n in cs))
        ks = [(k, cpages[(slug, k)]['n']) for k in counties if (slug, k) in cpages]
        if ks: body += '<section class="sec"><div class="wrap"><h2>%s by county</h2><nav class="links">%s</nav></div></section>' % (E(plural), ''.join('<a href="/ca/%s/%s/">%s County <small>%s</small></a>' % (slug, co_slug(k), E(title_case(k)), format(n, ',')) for k, n in ks))
        body += state_numbers(slug, F, JV)
        made.append(page('ca/%s/index.html' % slug, '%s in California by city · BuilderPro' % plural,
                         'Find licensed %s in California by city. Compare license, insurance and years in business, then call them yourself. No account needed.' % plural.lower(),
                         body, kind='city_view', q=q, nav='city', graph=[crumb([('BuilderPro', '/'), ('California', '/ca/'), (plural, '/ca/%s/' % slug)])]))
    # California: every trade
    body = ('<section class="hero"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › California</div><h1>Licensed contractors in California</h1>'
            '<p class="lead">Every contractor with an active California license, by trade and city. No account needed.</p>%s%s</div></section>') % (search_form('', '', 'Search'), OKROW)
    for slug, plural, one, q, cls, work in TRADES:
        cs = [c for c in cities if (slug, c) in pages]
        if cs:
            body += '<section class="sec" style="padding:18px 0"><div class="wrap"><h2 class="th"><a href="/ca/%s/">%s%s</a></h2><nav class="links">%s</nav></div></section>' % (
                slug, pic(q), E(plural), ''.join('<a href="/ca/%s/%s/">%s</a>' % (slug, city_slug(c), E(title_case(c))) for c in cs[:16]))
    body += '<section class="sec"><div class="wrap"><div class="band"><div><h2>See who has real permits</h2><p>%s California contractors with city permits in their name: what they build, where, and since when.</p></div><div><a class="btn mint" href="/ca/contractors/">Browse contractors by city</a></div></div></div></section>' % format(len(links['url']), ',') if links['url'] else ''
    made.append(page('ca/index.html', 'Licensed contractors in California by trade and city · BuilderPro',
                     'Find licensed roofers, plumbers, electricians, HVAC and more in California, by city. License, insurance and years in business for every contractor. No account needed.',
                     body, nav='city', graph=[crumb([('BuilderPro', '/'), ('California', '/ca/')])]))
    # the homepage's "Popular in California" links
    pop = []
    for c in cities[:8]:
        for t in ('roofers', 'plumbers', 'electricians', 'hvac'):
            if (t, c) in pages: pop.append(['/ca/%s/%s/' % (t, city_slug(c)), '%s in %s' % (TR[t][1], title_case(c))])
    io.open(os.path.join(ROOT, 'assets', 'market', 'pop.json'), 'w', encoding='utf-8').write(json.dumps(pop[:28], indent=0))
    return made


def state_numbers(t, F, JV):
    slug, plural, one, q, cls, work = TR[t]; N, Y, INS, EX, NEW = F['trade'][t]; must = EX * 50 < N
    cards = [('Active licenses', format(N, ','), 'In all of California.'), ('Half licensed longer than', '%d years' % Y, 'The other half got theirs more recently.'),
             ('Workers\' comp policy', 'Nearly all' if must else pct(INS, N), 'The state requires it for this trade, even with no crew.' if must else 'The rest say they have no employees.'), ('New in the last year', format(NEW, ','), 'Licensed since December 2025.')]
    px = ''
    k = KIND.get(t)
    if k:
        a, v = next(((a, JV['kinds'][k[0]][a]) for a in ('sf', 'la', 'sdc', 'marin') if a in JV['kinds'][k[0]]), None)
        px = '<p>The middle %s permit in %s says <b>%s</b>, and half fall between %s and %s. <a href="%s">What home projects cost</a>.</p>' % (k[1], {'la': 'the City of Los Angeles', 'sf': 'San Francisco', 'sdc': 'San Diego County', 'marin': 'Marin County'}[a], usd(v[2]), usd(v[1]), usd(v[3]), COSTS)
    return ('<section class="sec"><div class="wrap"><h2>%s in California by the numbers</h2><div class="fx">%s</div><div class="px">%s<p>Before you hire, <a href="/check.html">check the contractor free</a>%s.</p></div>'
            '<p class="note">Counted from the state license board\'s list of %s.</p></div></section>') % (E(plural), ''.join('<div class="card"><small>%s</small><b>%s</b><p>%s</p></div>' % x for x in cards), px, lic_link(t), datetime.date.fromisoformat(F['asof']).strftime('%B %-d, %Y'))


# ------------------------------------------------------------------ what home projects cost, from permits
COST_ROWS = [('Roofing', 'Roofing', 'roofers'), ('Remodel or repair', 'Remodel or repair', 'general-contractors'), ('Addition', 'Addition', 'general-contractors'), ('Heating and air', 'Heating and air', 'hvac'),
             ('Electrical', 'Electrical work', 'electricians'), ('Plumbing', 'Plumbing work', 'plumbers'), ('Solar', 'Solar', 'solar'), ('Pool or spa', 'Pool or spa', 'pools')]


def costs():
    """guides/home-project-costs-california/: the values written on permits (data/job-values.json)"""
    JV = job_values(); K = JV['kinds']; ar = [('la', 'City of Los Angeles'), ('sf', 'San Francisco'), ('sdc', 'San Diego County'), ('marin', 'Marin County')]
    asof = datetime.date.fromisoformat(JV['as_of']).strftime('%B %Y'); total = sum(K[k][a][0] for k, _, _ in COST_ROWS for a, _ in ar if a in K[k])
    h1 = 'What home projects cost in California, from real permits'
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/guides/">Hiring guides</a></div><h1>%s</h1><p class="lead">We counted the job value written on %s California building permits from 2021 to 2026. Use these to spot a quote that is far off.</p></div></section>') % (h1, format(total, ','))
    body += '<section class="sec s0"><div class="wrap narrow prose gd">'
    for k, label, t in COST_ROWS:
        rows = [(n, K[k][a]) for a, n in ar if a in K[k]]
        body += '<h2 id="%s">%s</h2><div class="ntw"><table class="ntb"><thead><tr><th>Where</th><th>Middle permit</th><th>Half fall between</th><th>Permits</th></tr></thead><tbody>%s</tbody></table></div><p><a href="/ca/%s/">Find %s near you</a></p>' % (
            t if k != 'Addition' else 'additions', label, ''.join('<tr><td>%s</td><td><b>%s</b></td><td>%s to %s</td><td>%s</td></tr>' % (n, usd(v[2]), usd(v[1]), usd(v[3]), format(v[0], ',')) for n, v in rows), t, E(TR[t][1].lower() if t != 'hvac' else TR[t][1]))
    body += '</div></section><section class="sec"><div class="wrap"><h2>One job at a time</h2><p class="sub">Prices by year and neighborhood, and how long each job takes, in Los Angeles and San Francisco.</p><nav class="links">%s</nav></div></section><section class="sec"><div class="wrap narrow prose gd">' % job_cost_pages.links(globals())
    body += ('<h2>Why your quote may be higher</h2><ul><li>A permit value is what the contractor wrote on the application. It often leaves out design, finishes, permit fees and profit.</li>'
             '<li>Small permits pull the middle down. A “remodel or repair” can be one window or a whole kitchen.</li><li>Where a city doesn\'t say what a building is used for, some permits here are for shops and offices.</li>'
             '<li>We only hold permits for the four places shown, so other parts of California can be higher or lower.</li></ul>'
             '<h2>How to use this</h2><ul><li>Get three written quotes for the same work, then compare them to each other first and to these numbers second.</li><li>A quote far below the range is as much a warning as one far above it. Ask what is left out.</li>'
             '<li>Whatever the price, the most a contractor can ask for up front on a home improvement job is usually $1,000 or 10%, whichever is less. <a href="/guides/contractor-down-payment-california/">How the deposit rule works</a>.</li></ul>'
             '<p class="note">From city and county permit records through ' + asof + ', by the kind of work on the permit. Marin County permit data is used under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License</a>. These are not quotes. You may use these numbers with credit and a link to BuilderPro.</p></div></section>')
    body += '<section class="sec"><div class="wrap"><div class="band"><div><h2>Got a quote? Check who sent it</h2><p>License, insurance, bond, permits and any state board action, free and with no account.</p></div><div><a class="btn mint" href="/check.html">Check a contractor</a></div></div></div></section>'
    v = K['Roofing']['sf']; r = K['Remodel or repair']['la']; h = K['Heating and air']['sf']; p = K['Pool or spa']['la']
    qa = [('How much does a roof cost in San Francisco?', 'The middle roofing permit there from 2021 to 2026 says %s, and half fall between %s and %s. The final price is often higher than the permit value.' % (usd(v[2]), usd(v[1]), usd(v[3]))),
          ('How much does a heating or AC job cost?', 'In San Francisco the middle heating and air permit says %s, and half fall between %s and %s.' % (usd(h[2]), usd(h[1]), usd(h[3]))),
          ('How much does a pool cost in Los Angeles?', 'The middle pool or spa permit in the City of Los Angeles says %s, and half fall between %s and %s. That usually covers the pool itself, not the yard around it.' % (usd(p[2]), usd(p[1]), usd(p[3]))),
          ('Is the permit value the same as the price?', 'No. It is the value stated on the permit application, and it is often lower than the contract price.')]
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa) + NTB
    desc = 'What a roof, remodel, addition, AC, electrical, plumbing, solar or pool job costs in California, from the values on %s real building permits.' % format(total, ',')
    return page('guides/home-project-costs-california/index.html', h1 + ' · BuilderPro', desc, body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Hiring guides', '/guides/'), (h1, COSTS)]),
        {'@type': 'Article', 'headline': h1, 'description': desc, 'datePublished': '2026-12-29', 'dateModified': '2026-12-29', 'author': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}, 'publisher': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}, 'mainEntityOfPage': SITE + COSTS}, faq_ld(qa)])


NTB = ('<style>.ntw{overflow-x:auto}.ntb{width:100%;border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums}.ntb th,.ntb td{padding:10px;text-align:right;border-bottom:1px solid var(--line2);white-space:nowrap}'
       '.ntb th:first-child,.ntb td:first-child{text-align:left;white-space:normal}.ntb th{font-weight:600;color:var(--mut);font-size:13px}@media(max-width:560px){.ntb{font-size:14px}.ntb th,.ntb td{padding:9px 6px}.ntb th:last-child,.ntb td:last-child{display:none}}</style>')


# ------------------------------------------------------------------ every trade's contractor pages in one list
def trades_hub():
    """contractors-by-trade.html: the way to the 44 trade, calculator and compare pages, which nothing linked to"""
    T = [('Roofing', 'roofing', 'roofers', '', 'roof-estimator-tool'), ('HVAC', 'hvac', 'hvac', 'hvac', 'hvac-cost-calculator'), ('Plumbing', 'plumbing', 'plumbing', 'plumbing', ''), ('Electrical', 'electrical', 'electrical', 'electrical', ''),
         ('Painting', 'painting', 'painting', 'painting', 'painting-cost-calculator'), ('Landscaping', 'landscaping', 'landscaping', 'landscaping', 'landscaping-cost-calculator'), ('Concrete', 'concrete', 'concrete', 'concrete', ''), ('Remodeling', 'remodeling', 'remodeling', 'remodeling', '')]
    cards = ''
    for name, a, b, m, calc in T:
        li = [('%s-crm-software' % a, '%s software' % name), ('%s-lead-generation' % a, 'Getting %s leads' % (name if name == 'HVAC' else name.lower())), ('ai-receptionist-for-%s' % b, 'AI receptionist'), ('missed-call-text-back' + ('-for-' + m if m else ''), 'Missed call text back')] + ([(calc, 'Cost calculator')] if calc else [])
        for f, _ in li: assert os.path.exists(os.path.join(ROOT, f + '.html')), f
        cards += '<div class="card"><h3>%s</h3><ul>%s</ul></div>' % (name, ''.join('<li><a href="/%s.html">%s</a></li>' % x for x in li))
    more = [('compare', 'Compare BuilderPro with the others'), ('jobber-alternative', 'Jobber alternative'), ('housecall-pro-alternative', 'Housecall Pro alternative'), ('servicetitan-alternative', 'ServiceTitan alternative'),
            ('pool-cost-calculator', 'Pool cost calculator'), ('countertop-cost-calculator', 'Countertop cost calculator'), ('trim-carpentry-cost-calculator', 'Trim carpentry cost calculator')]
    for f, _ in more: assert os.path.exists(os.path.join(ROOT, f + '.html')), f
    body = ('<section class="hero"><div class="wrap"><h1>BuilderPro for your trade</h1><p class="lead">What BuilderPro does for each trade, plus free cost calculators you can use with customers.</p></div></section>'
            '<section class="sec" style="padding-top:0"><div class="wrap"><div class="grid2">%s</div></div></section><section class="sec"><div class="wrap"><h2>Compare and calculate</h2><nav class="links">%s</nav></div></section>') % (cards, ''.join('<a href="/%s.html">%s</a>' % x for x in more))
    page('contractors-by-trade.html', 'Contractor software by trade · BuilderPro', 'BuilderPro for roofing, HVAC, plumbing, electrical, painting, landscaping, concrete and remodeling contractors, with free cost calculators for each trade.', body, nav='trade')


# ------------------------------------------------------------------ homeowner guides (facts checked 2026-12-26 against the statutes linked on each page)
LAW = 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=BPC&sectionNum=%s'
def ref(sec):
    if ' ' in sec:
        c, n = sec.split(' '); return '<a href="%s" target="_blank" rel="noopener">%s %s</a>' % ((LAW % n).replace('BPC', c), {'CIV': 'Civil Code', 'CCP': 'Code of Civil Procedure', 'HSC': 'Health and Safety Code'}[c], n)
    return '<a href="%s" target="_blank" rel="noopener">Business and Professions Code %s</a>' % (LAW % sec, sec)
GUIDES = [
    ('check-a-contractor-license-california', 'How to check a contractor\'s license in California',
     'Check a California contractor\'s license in two minutes: what active means, which license covers your job, and what the bond and workers\' comp lines tell you.',
     'It takes two minutes and it\'s free. Do it before you sign anything or hand over a deposit.',
     [('Get the license number', ['Ask for it. Licensed contractors have to put it on their ads and contracts, so nobody serious will mind.', 'No number? Search the company name on <a href="/check.html">our contractor check</a> or on the state\'s own site, <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>.']),
      ('Look at four things', ['<b>Status.</b> It should say active. Expired or suspended means they can\'t legally do the job right now.', '<b>Name.</b> The business on the license should match the business on your quote. If it doesn\'t, ask why.', '<b>Classification.</b> A C-39 covers roofing, C-10 electrical, C-36 plumbing, C-20 heating and air. A class B general contractor runs jobs with several trades.', '<b>Bond and workers\' comp.</b> Both are listed on the record. <a href="/guides/contractor-bond-and-workers-comp/">What they mean for you</a>.']),
      ('When a license isn\'t needed', ['Small jobs under $1,000 in total can be done without a license, but only if the work needs no building permit and the person has no help and doesn\'t advertise as a contractor. Splitting a bigger job into small bills doesn\'t count. (' + "%s" + ')']),
      ('Then look at their work', ['A license says they\'re allowed to work. Permits show what they\'ve really done. <a href="/ca/contractors/">Browse contractors with permits on record</a>, or open anyone\'s report from the search.'])], ['7048'],
     [('Is it free to check a license?', 'Yes, on the state\'s site and on BuilderPro. You don\'t need an account.'), ('What does "suspended" mean?', 'The state has paused the license. Common reasons are a lapsed bond or missing workers\' comp. They can\'t take on work until it\'s fixed.')]),
    ('contractor-down-payment-california', 'How much can a contractor ask for up front in California?',
     'California caps the down payment on home improvement jobs at 10% of the price or $1,000, whichever is less. How the rule works, with examples.',
     'For a home improvement job, the most they can ask for up front is $1,000 or 10% of the contract price, whichever is less.',
     [('What that means in dollars', ['A $5,000 job: 10% is $500, so $500 is the most.', 'A $10,000 job: 10% is $1,000, so $1,000 is the most.', 'A $60,000 remodel: still $1,000.']),
      ('After the down payment', ['Payments follow the work. The law says a contractor can\'t collect for work that isn\'t done yet or materials that haven\'t been delivered.', 'Your contract should list each payment: how much, and what has to be finished first. (' + "%s" + ')']),
      ('If they ask for more', ['Point to the rule and ask them to change the contract. Many will.', 'If they won\'t, walk away. A deposit you can\'t get back is your biggest risk.', 'You can report it to the state license board at <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>.'])], ['7159'],
     [('Do special-order materials change the limit?', 'The limit on the down payment stays the same. Materials can be billed once they\'re delivered.'), ('Are there exceptions?', 'A small number of contractors file a special bond with the state that lets them ask for more. It shows on their license record, so check there first.')]),
    ('cancel-home-improvement-contract-california', 'Can you cancel a contract with a contractor in California?',
     'You usually have 3 business days to cancel a home improvement contract in California, 5 if you\'re 65 or older, and 7 after a declared disaster. How to do it.',
     'Usually yes, for a few days after you sign. You don\'t have to give a reason.',
     [('How long you have', ['<b>Three business days</b> for most home improvement contracts.', '<b>Five business days</b> if you\'re 65 or older.', '<b>Seven business days</b> when the work repairs a home damaged in a declared disaster. (' + "%s" + ')']),
      ('How to cancel', ['Do it in writing, before midnight on the last day. The contract should come with a notice of cancellation form you can use.', 'Keep a copy, and proof of when you sent it: a photo, an email or a mail receipt.', 'The contractor has to return what you paid within 10 days of getting your notice.']),
      ('When it doesn\'t apply', ['Some urgent repairs are treated differently when you called the contractor out yourself. The state\'s <a href="https://www.cslb.ca.gov/Resources/GuidesAndPublications/HomeImprovementContractsConsumerGuide.pdf" target="_blank" rel="noopener">guide to home improvement contracts</a> explains the exceptions.', 'After the window closes, what you owe depends on the contract. For a large job, talk to a lawyer first.'])], ['7159'],
     [('Does Saturday count as a business day?', 'Rules on counting days have details, so don\'t cut it close. Send your notice as early as you can.'), ('Does the contract have to be in writing?', 'For home improvement work, get everything in writing: the scope, price, dates and payment schedule.')]),
    ('contractor-bond-and-workers-comp', 'Contractor bond and workers\' comp: what they mean for homeowners',
     'What a California contractor\'s $25,000 bond covers, why workers\' comp matters at your house, and what "exempt" means on a license record.',
     'Two lines on a license record that are easy to skip. Here\'s what each one does for you.',
     [('The bond', ['Every licensed contractor in California has to keep a $25,000 bond on file. (' + "%s" + ')', 'It isn\'t insurance for your project. It\'s a limited pot of money that people harmed by a contractor breaking the license law can claim from, and everyone shares the same $25,000.', 'So treat it as a minimum, not as protection for a $100,000 remodel.']),
      ('Workers\' comp', ['It pays when a worker gets hurt on the job. Without it, an injury at your house can turn into your problem.', 'Concrete, heating and air, asbestos, roofing and tree service contractors must carry it even if they have no employees.', 'Others can file as exempt when they have no employees. The state plans to end that exemption on January 1, 2028. (' + "%s" + ')']),
      ('If the record says exempt', ['It means they told the state they work alone.', 'Ask who will be at your house. If a crew shows up, ask to see a current workers\' comp certificate.']),
      ('Ask for liability insurance too', ['General liability covers damage to your home. It isn\'t on most license records, so ask for a certificate from their insurer.'])], ['7071.6', '7125'],
     [('Where do I see this for a contractor?', 'Search them on <a href="/">BuilderPro</a> and open the report. The insurer and bond company are listed when the state has them.'), ('Does an active license mean they\'re insured?', 'Not fully. It means the bond is on file and workers\' comp is on file or they claimed the exemption. Liability insurance is separate.')]),
    ('contractor-walked-off-job-california', 'Contractor walked off the job? What to do in California',
     'Your contractor stopped showing up or did bad work. The steps to take in California: records, a state complaint, the $25,000 bond and small claims court, with the deadlines.',
     'Leaving a job without a legal reason can cost a contractor their license. Here is the order to do things in, and how long you have.',
     [('First, stop and write it down', ['Don\'t pay for work that isn\'t done. After the deposit, a contractor can\'t ask for more than the value of the work done or materials delivered. (%s)', 'Take dated photos of everything. Save the contract, texts, checks and card receipts.', 'Write to the contractor: what is unfinished, and a date to come back by. Keep a copy.', 'Get one or two licensed contractors to price what it takes to finish or fix the job. You\'ll need that number later.']),
      ('File a complaint with the state', ['Walking off without a legal excuse is grounds for discipline (%s). So is poor workmanship (%s), and not finishing for the price in the contract (%s).', 'You generally have 4 years for problems you can see and 10 years for hidden structural ones. (%s) Sooner is better.', 'It\'s free. File at <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>.']),
      ('Claim on their bond', ['Licensed contractors carry a $25,000 bond. (%s) Other claims can use only $7,500 of it, and the rest is kept for people fixing up the home they live in.', 'The bond company is named on the license record. Open the contractor\'s report on <a href="/check.html">our contractor check</a> to find the bond, then write to that company.', 'A lawsuit on the bond has to be filed within 2 years after the license period in which the problem happened. (%s)']),
      ('Small claims court', ['A person can ask for up to $12,500, and no lawyer is needed. The <a href="https://selfhelp.courts.ca.gov/small-claims-california" target="_blank" rel="noopener">state courts\' guide</a> walks you through it.', 'If you name the bond company too, the most a judge can order it to pay is $8,125. (%s)', 'If you lost more than that, talk to a lawyer before you file.'])], ['7159.5', '7107', '7109', '7113', '7091', '7071.6', '7071.11', 'CCP 116.220'],
     [('Can I hire someone else to finish the job?', 'Usually, but take photos and write to the first contractor before new work covers the old. Your contract may also say how it can be ended, so read that part first.'), ('What if they weren\'t licensed?', 'There is no license bond to claim on, but you may be able to get back what you paid. See our guide on unlicensed contractors.')]),
    ('hired-unlicensed-contractor-california', 'Hired an unlicensed contractor in California? Know your rights',
     'In California an unlicensed contractor usually can\'t sue you for payment, and you may be able to get your money back. The rules, the $1,000 exception and the deadline.',
     'On most home jobs, someone who needed a license and didn\'t have one can\'t sue you for payment, and you can sue to get back what you paid.',
     [('What the law says', ['Contracting without a license is a crime unless an exception applies. The customer counts as a victim, even if they knew. (%s)', 'They can\'t sue for payment unless they were licensed the whole time they did the work. (%s)', 'You can sue to get back everything you paid them. That is in the same law.']),
      ('The deadline is short', ['A 2020 appeals court decision gave customers one year, counted from when the contractor finished or stopped the work. Talk to a lawyer early if a lot of money is involved.', 'A person can ask for up to $12,500 in <a href="https://selfhelp.courts.ca.gov/small-claims-california" target="_blank" rel="noopener">small claims court</a>.']),
      ('When a license isn\'t needed', ['The whole job, labor and materials, is under $1,000, it needs no permit, and it isn\'t part of a bigger job.', 'The person also can\'t have anyone working for them on it, and can\'t advertise as a contractor. (%s)']),
      ('What to do now', ['Look up the name and number on <a href="/check.html">our contractor check</a>. A license that belongs to someone else, or has expired, matters just as much as having none.', 'Stop paying, and keep every text, receipt and photo.', 'Report it at <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>.'])], ['7028', '7031', '7048'],
     [('What if their license expired halfway through?', 'The law asks whether they were licensed the whole time they did the work, but courts can excuse some short lapses. Ask a lawyer about your dates.'), ('Did this law change in 2027?', 'A change that starts January 1, 2027 softens the rule for public, commercial and larger residential projects, and some shared housing such as condos. Law firms that reviewed it say smaller home projects keep the old rule.')]),
    ('mechanics-lien-homeowner-california', 'Can a contractor put a lien on your house in California?',
     'Yes, and so can subcontractors and suppliers you never hired. How a mechanics lien works in California, the deadlines, and the release forms that protect you.',
     'Yes. So can a subcontractor or supplier you never met, even if you already paid your contractor. Release forms are how you protect yourself.',
     [('How you end up with one', ['You pay the contractor. The contractor doesn\'t pay the roofer or the lumber yard. They can then put a claim on your home.', 'Subcontractors and suppliers must first send you a preliminary notice, normally within 20 days of starting. (%s, %s) It isn\'t a lien. It tells you who to get releases from.', 'The contractor you hired doesn\'t have to send you that notice.']),
      ('Get a release every time you pay', ['Ask for a <b>conditional</b> release with each bill. It counts only once the payment is received. (%s)', 'After the payment clears, get the <b>unconditional</b> one. (%s)', 'For the last payment there are two final versions. (%s, %s) The law sets the wording of all four, so use those forms.', 'Your contractor has to give you releases for work you\'ve already paid for if you ask, and you can hold further payments until they do. (%s)']),
      ('The deadlines they face', ['The contractor you hired has 90 days after the work is completed to record a lien, or 60 days if you record a notice of completion. (%s)', 'For subcontractors and suppliers it\'s 90 days, or 30 after that notice. (%s)', 'After recording, they have 90 days to file a lawsuit. Without one, the lien generally expires. (%s)']),
      ('Getting an old lien off', ['If they didn\'t sue in time, write and ask them to release it. If they don\'t, you can ask a court to remove it, at least 10 days after you send that notice. (%s, %s)', 'If a lawsuit was filed, get a lawyer.'])],
     ['CIV 8200', 'CIV 8204', 'CIV 8132', 'CIV 8134', 'CIV 8136', 'CIV 8138', '7159.5', 'CIV 8412', 'CIV 8414', 'CIV 8460', 'CIV 8480', 'CIV 8482'],
     [('I got a preliminary notice. Is something wrong?', 'No. It\'s routine and protects their right to be paid. Keep it, and get a release from that company when you pay.'), ('Can an unlicensed contractor put a lien on my house?', 'The lien rules are for people who can legally charge for the work, and an unlicensed contractor generally can\'t. If one records a lien anyway, talk to a lawyer.')]),
    ('owner-builder-permit-california', 'Your contractor wants you to pull the permit. Should you?',
     'If you pull the permit as an owner-builder in California, you become the responsible party on record. What you sign, what it can cost you, and what to say instead.',
     'Usually not. If you sign as the owner-builder, you become the person responsible for the job on the city\'s record.',
     [('What you\'d be signing', ['The owner-builder form is signed under penalty of perjury. It says you are the responsible party on the permit. (%s)', 'The state\'s own form warns that unlicensed people often ask owners to do this, because it makes it look like you are doing the work yourself.', 'If a worker without a license gets hurt, you may be liable, and your homeowner\'s insurance may not cover it.']),
      ('What to say instead', ['"Please pull the permit under your license." The form itself says that is how an owner limits the risk.', 'Contractors who skip permits on purpose face discipline from the state, and working without one is presumed to be on purpose. (%s)', 'If they won\'t, look up their license on <a href="/check.html">our contractor check</a> before you go any further.']),
      ('When it does make sense', ['You\'re really doing the work yourself, or running the job and hiring each licensed trade directly.', 'Then you\'re the one who schedules inspections, fixes what fails and answers for the people working there.'])], ['HSC 19825', '7090'],
     [('How do I know if a permit was pulled?', 'Ask for the permit number and look it up with your city or county building department. It should show the contractor\'s license number.'), ('Can I see permits a contractor pulled before?', 'Often. Our reports show permits from Los Angeles, San Francisco, San Diego County and Marin County.')]),
    ('contractor-raising-price-california', 'Can a contractor raise the price after you sign?',
     'In California a change to a home improvement contract should be in writing and signed before the extra work starts. What a change order must say and what to do if there wasn\'t one.',
     'Not on their own. A change to a home improvement contract should be written down and signed by both of you before the extra work starts.',
     [('What a change order must say', ['What extra work is being done.', 'How much it adds to or takes off the price.', 'How it changes the payment schedule or the finish date. (%s covers all three, for home improvement contracts over $500.)']),
      ('If the bill is just higher', ['Not finishing the job for the price in the contract, or a signed change to it, is grounds for discipline. (%s)', 'Ask for the signed change order that explains the difference. If there isn\'t one, say so in writing.', 'Pay what you agreed to and don\'t dispute, and ask for a release for that part. See <a href="/guides/mechanics-lien-homeowner-california/">how liens work</a>.']),
      ('If you said yes out loud', ['You may still owe something. The law lets a contractor ask a court for the fair value of extra work even when the paperwork is missing.', 'Offer what the work is worth, get a second price from another contractor, and put your offer in writing.']),
      ('Before you sign', ['Ask what could change the price: rot, old wiring, soil. Have them write down how each would be charged.', 'Ask for prices for the main materials you haven\'t picked yet.'])], ['7159', '7113'],
     [('Can they stop work until I agree to pay more?', 'If they leave without a legal reason, that can be abandonment, which the state can discipline them for. Read our guide on contractors who walk off.'), ('Do rising material prices count?', 'Only if your contract says the price can move. Read that part closely before signing.')]),
    ('contractor-background-check-california', 'Contractor background check in California: how to do it free',
     'Run a free background check on a California contractor: license, state discipline, workers\' comp, bond and permits. What public records show and what they leave out.',
     'You can check most of what matters in a few minutes, for free. Start with the name or license number on their quote.',
     [('What you can check for free', ['<b>License.</b> Active, expired, suspended or revoked, and which kinds of work it covers.', '<b>State discipline.</b> Citations, suspensions and revocations. The state keeps a citation public for 5 years after it is resolved, many suspensions for 7, and a full revocation for good. (%s)', '<b>Workers\' comp and bond.</b> Whether both are on file with the state.', '<b>Permits.</b> What they have really built, where and how recently.', 'The box above puts these in one report for any contractor on California\'s license list.']),
      ('What about a criminal check?', ['People who apply for a contractor license have to give fingerprints for a criminal record check. (%s) The state doesn\'t publish the results.', 'It doesn\'t mean everyone who comes to your house was checked. Ask who will be working there, and whether the company screens them.', 'Our report covers public business records. It doesn\'t include criminal or credit history, and it isn\'t for deciding on a job applicant or a tenant.']),
      ('Do these three things yourself', ['Match the name on the license to the name on the quote and on the check you write.', 'Ask to see the license card and a photo ID.', 'Call two recent customers and ask one question: "Would you hire them again?"'])], ['7124.6', '7069'],
     [('Is a contractor background check really free?', 'Yes. The state\'s license records are public, and our report is free with no account. Paid services mostly add criminal and credit history.'), ('Can I check a handyman?', 'Only if they have a license. Without one there is no state record to look up, and they can\'t legally take a job of $1,000 or more, or one that needs a permit.')]),
    ('is-my-contractor-legit-california', 'Is this contractor legit? 7 things to check in California',
     'How to tell if a contractor is legit before you pay anything: 7 checks that take about 10 minutes, the warning signs, and a free license lookup for California.',
     'Seven checks, about ten minutes. Do them before you hand over a deposit.',
     [('The 7 checks', ['<b>The license is active.</b> Look it up with the box above. Don\'t rely on a photo of a card.', '<b>The name matches.</b> The license, the quote and the name on the payment should be the same business.', '<b>It covers your job.</b> A painter\'s license doesn\'t cover a roof.', '<b>Workers\' comp makes sense.</b> If the record says they have no employees and a crew shows up, ask who covers them.', '<b>The deposit is legal.</b> At most $1,000 or 10% of the price, whichever is less. (%s)', '<b>It\'s in writing.</b> Price, scope, payment schedule, and start and finish dates. (%s)', '<b>They\'ll pull the permit.</b> Under their own license, not your name. <a href="/guides/owner-builder-permit-california/">Why that matters</a>.']),
      ('Warning signs', ['Today-only prices, or a truck that was "just in the neighborhood".', 'Cash only, or payment to a person instead of the business.', 'They won\'t give a license number, or it belongs to someone else.', 'They want a big deposit "for materials".']),
      ('If something doesn\'t match', ['Ask. Some of it has a simple answer, like a business that changed its name.', 'If the answer is vague, get another quote. <a href="/ca/">Find licensed pros by city</a>.', 'Already paid? Read <a href="/guides/contractor-walked-off-job-california/">what to do when a contractor walks off</a>.'])], ['7159.5', '7159'],
     [('Does an active license mean they do good work?', 'No. It means the state allows them to work. Permits, past customers and photos of recent jobs tell you about the work.'), ('They\'re licensed in another state. Is that okay?', 'Not for work here. They need a California license unless the job is small enough to be exempt.')]),
    ('contractor-complaints-california', 'How to look up complaints against a contractor in California',
     'Where to find complaints and state discipline against a California contractor, what the state makes public and for how long, and why a clean record isn\'t the whole story.',
     'The state shows serious complaints and any discipline on a contractor\'s record. Most ordinary complaints never appear.',
     [('Where to look', ['Type the name or license number above. Our report shows the discipline we have on file and gives you the license number.', 'Then open the license on the state board\'s own site, <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>. It is the official record and the most up to date.', 'Search the business name with your county\'s court records to see lawsuits.']),
      ('What the state makes public', ['A complaint shows once the board finds a likely violation serious enough for discipline, or sends it for formal action.', 'Citations stay up for 5 years after they are resolved.', 'Cases that end in a suspension generally stay up for 7 years. A full revocation stays for good.', 'Complaints settled in the contractor\'s favor aren\'t shown. (%s covers all of this.)']),
      ('How to read what you find', ['One old citation on a company with hundreds of jobs is different from two in the last year. Look at dates.', 'A suspension is often about a lapsed bond or insurance. They still can\'t work until it\'s fixed.', 'No complaints can also mean a brand new company. Check how long they\'ve been licensed.']),
      ('How to file one', ['Write to the contractor first and keep a copy.', 'File free at <a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>. You generally have 4 years for problems you can see. (%s)'])], ['7124.6', '7091'],
     [('Can I see every complaint ever made?', 'No. Complaints that were dismissed, settled or still at an early stage aren\'t public.'), ('Are online reviews enough?', 'They help, but they can be faked in both directions. Use them next to the license record and permits.')]),
    ('verify-contractor-insurance-california', 'How to verify a contractor\'s insurance in California',
     'How to check that a California contractor really has workers\' comp and liability insurance: what the license record shows, who to call, and what to ask for in writing.',
     'The license record shows workers\' comp. Liability insurance usually isn\'t on it, so you have to ask, then call the insurer.',
     [('Check workers\' comp', ['It\'s on the license record. Use the box above to see if they have a policy or say they have no employees.', 'Roofers, and concrete, heating and air, asbestos and tree service contractors have to carry it even if they work alone. (%s)', 'If the record says "exempt" but there\'s a crew at your house, ask for proof of who covers them.']),
      ('Check liability insurance', ['California doesn\'t make every contractor carry it. Contractors set up as an LLC must have at least $1 million. (%s)', 'For home improvement contracts over $500, the contract has to say whether they carry it, and name the insurer if they do. (%s)', 'Ask for a certificate of insurance sent to you by the insurance agent, not a copy from the contractor.', 'Call the agent, using a number you looked up yourself. Ask if the policy is active and covers your kind of job.']),
      ('The bond isn\'t insurance', ['The $25,000 bond is a small safety net if they break the license law. It doesn\'t pay for damage to your house the way liability insurance does. <a href="/guides/contractor-bond-and-workers-comp/">More on the bond</a>.'])], ['7125', '7071.19', '7159'],
     [('What does liability insurance pay for?', 'Usually damage they cause to your property, or injuries to people who don\'t work for them. It normally doesn\'t pay to redo bad work.'), ('Should I be listed on their policy?', 'For a bigger job, ask the agent to add you as an "additional insured". It\'s common, and often free or cheap for the contractor.')]),
]


GDATE = {k: '2026-12-27' for k in ('contractor-walked-off-job-california', 'hired-unlicensed-contractor-california', 'mechanics-lien-homeowner-california', 'owner-builder-permit-california', 'contractor-raising-price-california')}
CHECKBOX = ('contractor-background-check-california', 'is-my-contractor-legit-california', 'contractor-complaints-california', 'verify-contractor-insurance-california')   # the check box sits right on these
GDATE.update({k: '2026-12-28' for k in CHECKBOX})

# added 2026-12-29: every rule below was read on the state license board's or the courts' own pages that day
CSLBC = '<a href="https://www.cslb.ca.gov/Consumers/Hire_A_Contractor/Home_Improvement_Contracts/What_Is_A_Contract.aspx" target="_blank" rel="noopener">Contractors State License Board</a>'
GUIDES += [
    ('home-improvement-contract-california', 'What has to be in a home improvement contract in California',
     'California requires a written contract for home improvement jobs over $500. What it must include, how payments and changes work, and what to check before you sign.',
     'Any home improvement job over $500 needs a written contract. Read it for five things before you sign.',
     [('What the contract must have', ['<b>It has to be in writing.</b> The ' + CSLBC + ' says a written contract is required for all home improvement projects over $500. (%s)', '<b>A completion date.</b> The contract has to give a date the work will be done by.', '<b>A written payment schedule.</b> It should list each payment, what it is for and when it is due.', '<b>Your right to cancel.</b> The contract has to tell you about your right to cancel. <a href="/guides/cancel-home-improvement-contract-california/">How cancelling works</a>.', '<b>The license number.</b> Match it to the business name with <a href="/check.html">our contractor check</a> before you sign.']),
      ('How the payments are limited', ['The down payment can\'t be more than $1,000 or 10% of the contract price, whichever is less. <a href="/guides/contractor-down-payment-california/">More on the deposit rule</a>. (%s)', 'After that, a payment can\'t be more than the value of the work already done. You shouldn\'t be paying ahead of the job.']),
      ('Changes need paper too', ['Any change to the work or the price needs a written change order, signed by you both before the change is made.', 'If the price starts climbing with nothing in writing, read <a href="/guides/contractor-raising-price-california/">what to do when a contractor raises the price</a>.']),
      ('Before you sign', ['Get every promise in the contract. If a warranty on labor or materials is offered, the state board says to get it in writing.', 'Don\'t sign a contract with blank spaces, and keep a signed copy.'])], ['7159', '7159.5'],
     [('Does a small job need a written contract?', 'Home improvement jobs over $500 do. For smaller jobs it is still worth getting the price and the work in writing.'), ('Can I change my mind after signing?', 'Often, yes. Most home improvement contracts come with a three-day right to cancel, and five days if you are 65 or older. There are exceptions, so check the cancellation notice in your contract.'), ('Can the contractor ask for half up front?', 'No. On a home improvement job the down payment is capped at $1,000 or 10% of the price, whichever is less.')]),
    ('compare-contractor-bids-california', 'How to compare contractor bids',
     'Get at least three written bids and compare them line by line. What a good bid includes, why the cheapest one can cost more, and what to check on each contractor.',
     'Get at least three written bids for the same job, then compare what each one really includes.',
     [('Get three bids for the same job', ['The state license board tells homeowners to <a href="https://www.cslb.ca.gov/Consumers/Hire_A_Contractor/Finding_The_Right_Contractor.aspx" target="_blank" rel="noopener">get at least three written bids</a>.', 'Give every contractor the same description of the work, the same materials and the same finish. Bids for different jobs can\'t be compared.', 'Not sure what the job should cost? See <a href="/guides/home-project-costs-california/">what home projects cost in California</a>, taken from permit records.']),
      ('Read each bid line by line', ['<b>Materials.</b> Brand, grade and amount. "Roofing materials" tells you nothing. A named shingle line does.', '<b>What is left out.</b> Permits, hauling away debris, patching and paint are common gaps.', '<b>Who pulls the permit.</b> It should be the contractor, in their own name.', '<b>Dates.</b> When they can start and when they will finish.', '<b>Payments.</b> The deposit is capped by law at $1,000 or 10%, whichever is less. A bid that asks for more is a warning sign.']),
      ('Check each contractor, not only the price', ['Look up every bidder on <a href="/check.html">our contractor check</a>: license status, workers\' comp, bond, permits on record and any state board action.', 'Make sure the license class covers your job. <a href="/licenses/">What each California license covers</a>.', 'Ask how many jobs like yours they did in the last year, then look at their permit record to see if it matches.']),
      ('When one bid is far lower', ['Ask what is different. It may leave something out, use cheaper materials, or skip the permit.', 'A very low bid from someone with no workers\' comp and a crew is cheaper for a reason. <a href="/guides/contractor-bond-and-workers-comp/">What workers\' comp means for you</a>.'])], [],
     [('How many bids should I get?', 'At least three, in writing. That is the state license board\'s advice to homeowners.'), ('Should I take the lowest bid?', 'Only if it covers the same work and materials as the others and the contractor checks out. A low bid that leaves things out usually costs more by the end.'), ('Is a bid the same as a contract?', 'No. A bid is an offer. For a home improvement job over $500 you still need a written contract before work starts.')]),
    ('small-claims-contractor-california', 'Taking a contractor to small claims court in California',
     'In California you can sue a contractor in small claims court for up to $12,500 without a lawyer. What to try first, what to bring, and the other ways to get your money back.',
     'If a contractor owes you money, small claims court lets you ask for up to $12,500. Try two things first.',
     [('First, put it in writing', ['Send the contractor a short, dated letter or email: what was agreed, what went wrong and what you want by which date. Keep a copy.', 'Gather the contract, change orders, payment records, messages and dated photos. You will need them whatever happens next.']),
      ('File a complaint with the state board', ['It is free. The Contractors State License Board takes complaints for up to four years from the date of the problem. <a href="/guides/contractor-complaints-california/">How complaints work</a>.', 'A complaint can push a licensed contractor to fix the work or settle, and it goes on their record if the board takes action.']),
      ('Small claims court', ['A person can sue for up to $12,500. A business can sue for up to $6,250. The <a href="https://selfhelp.courts.ca.gov/small-claims-california" target="_blank" rel="noopener">California courts\' guide</a> walks through each step.', 'It is built for people without lawyers. You tell the judge what happened and show your papers.', 'Sue the name on the license. Look the contractor up on <a href="/check.html">our contractor check</a> to get the exact business name and license number.', 'Bring the contract, proof of what you paid, photos, and a written estimate from another licensed contractor for fixing or finishing the work.']),
      ('The contractor\'s bond', ['Every licensed contractor has to carry a $25,000 license bond. If they broke the license law and harmed you, you can make a claim against it.', 'The bond is shared by everyone with a claim against that contractor, so it may not cover the whole loss. <a href="/guides/contractor-bond-and-workers-comp/">What the bond does and doesn\'t do</a>.'])], [],
     [('How much can I sue a contractor for in small claims?', 'Up to $12,500 if you are a person, or $6,250 if you are suing as a business.'), ('Do I need a lawyer?', 'No. Small claims court is set up for people to speak for themselves.'), ('What if the contractor was not licensed?', 'You still have options, and often more of them. See our guide on hiring an unlicensed contractor.')]),
]
GDATE.update({k: '2026-12-29' for k in ('home-improvement-contract-california', 'compare-contractor-bids-california', 'small-claims-contractor-california')})
CHECKFORM = ('<form class="sq" action="/check.html" method="get" role="search"><span class="ms" aria-hidden="true">search</span><input name="q" required minlength="3" maxlength="80" autocomplete="off" placeholder="Business name or license #" aria-label="Business name or license number"><button type="submit">Check</button></form>'
             '<div class="okrow"><span><span class="ms">check</span>Free</span><span><span class="ms">check</span>No account needed</span></div>')


def guides():
    made = []
    for slug, h1, desc, lead, secs, laws, qa in GUIDES:
        n = iter(laws); html_ = ''
        for t, items in secs:
            items = [re.sub('%s', lambda m: ref(next(n)), x) for x in items]
            html_ += '<h2>%s</h2><ul>%s</ul>' % (E(t), ''.join('<li>%s</li>' % x for x in items))
        assert next(n, None) is None, slug
        path = 'guides/%s/index.html' % slug
        body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/guides/">Hiring guides</a></div><h1>%s</h1><p class="lead">%s</p>%s</div></section>'
                '<section class="sec s0"><div class="wrap narrow prose gd">%s<p class="note">Checked December 2026 against the state law linked above. This is general information, not legal advice.</p></div></section>'
                '<section class="sec"><div class="wrap"><div class="band"><div><h2>Check a contractor before you sign</h2><p>License, insurance, bond, permits and any state board action, free and with no account.</p></div><div><a class="btn mint" href="/check.html">Check a contractor</a></div></div></div></section>'
                '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>'
                '<section class="sec"><div class="wrap"><h2>More guides</h2><div class="prs">%s</div></div></section>') % (E(h1), E(lead), CHECKFORM if slug in CHECKBOX else '', html_, faq_html(qa), ''.join('<a class="pr" href="/guides/%s/"><b>%s</b></a>' % (g[0], E(g[1])) for g in GUIDES if g[0] != slug))
        made.append(page(path, h1 + ' · BuilderPro', desc, body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Hiring guides', '/guides/'), (h1, '/guides/%s/' % slug)]),
            {'@type': 'Article', 'headline': h1, 'description': desc, 'datePublished': GDATE.get(slug, '2026-12-26'), 'dateModified': GDATE.get(slug, '2026-12-26'), 'author': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}, 'publisher': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}, 'mainEntityOfPage': SITE + '/guides/%s/' % slug}, faq_ld(qa)]))
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › Hiring guides</div><h1>Hiring a contractor in California</h1><p class="lead">Short guides to the rules that protect you, in plain words.</p></div></section>'
            '<section class="sec s0"><div class="wrap"><div class="grid2">%s</div></div></section>') % (''.join('<div class="card"><h3><a href="/guides/%s/">%s</a></h3><p>%s</p></div>' % (g[0], E(g[1]), E(g[2])) for g in GUIDES) + '<div class="card"><h3><a href="/guides/california-contractor-numbers/">California contractor licenses, by the numbers</a></h3><p>How many are active, how many are suspended and why, by trade and county.</p></div><div class="card"><h3><a href="/guides/home-project-costs-california/">What home projects cost in California</a></h3><p>Roofs, remodels, AC, pools and more, from the values on real permits. See <a href="/guides/kitchen-remodel-cost-los-angeles/">kitchens</a>, <a href="/guides/bathroom-remodel-cost-los-angeles/">bathrooms</a>, <a href="/guides/adu-cost-los-angeles/">ADUs</a> and <a href="/guides/swimming-pool-cost-los-angeles/">pools</a>.</p></div><div class="card"><h3><a href="/licenses/">Which license does your job need?</a></h3><p>Every California contractor license type and what it covers.</p></div>')
    made.append(page('guides/index.html', 'Guides to hiring a contractor in California · BuilderPro', 'Plain guides for California homeowners: check a license, know the deposit limit, stop a lien, change or cancel a contract, and what to do if the job goes wrong.', body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Hiring guides', '/guides/')])]))
    return made


SCANS = [
    ('', 'Scan a contractor\'s truck to check their license',
     'Point your phone at a contractor\'s truck and see their California license, insurance, bond and permit history. Free, no account, no typing.',
     'See a contractor\'s truck on your street? Take one photo. We read the business name and license number off it and open their report.',
     'truck',
     [('Stand where the lettering is flat to you', 'The side door or the tailgate usually has the name, the phone number and the license number together. Shoot it straight on, not at an angle.'),
      ('Fill the photo with the lettering', 'Two or three steps back is enough. If the license number is small, take a second photo of just that line.'),
      ('Watch the glare', 'Glossy paint and wraps reflect the sun. Move a step to the side until the lettering is easy to read on your screen.')],
     [('Do I need the license number in the photo?', 'No, but it helps. A license number has exactly one answer in the state\'s list. With only a name, we show the closest matches and you pick the one in the right city.'),
      ('The truck has no license number on it. What now?', 'Scan it anyway: the business name is often enough. If nothing comes up, ask the contractor for their license number and type it into the check. A contractor who won\'t give you one is worth a second thought.'),
      ('Is it okay to photograph a contractor\'s truck?', 'The lettering on a work truck is advertising: it is there to be read. We read only the business name, license number, phone and city. We don\'t read license plates and we don\'t keep the photo.'),
      ('Does it work outside California?', 'Not yet. The report comes from California\'s contractor license list and California permit records.')]),
    ('yard-sign', 'Scan a contractor\'s yard sign',
     'Saw a contractor\'s sign on a neighbor\'s lawn? Take a photo and see that contractor\'s California license, insurance, bond and permits before you call.',
     'A yard sign says a contractor is working nearby. A photo of it tells you whether they\'re licensed, insured and pulling permits.',
     'yard sign',
     [('Get the whole sign in', 'Yard signs are small, so get close: the sign should fill most of the photo.'),
      ('Look for the small print', 'The license number is often along the bottom edge. If it\'s there, make sure it isn\'t cut off or hidden by grass.'),
      ('Banners and fence signs work too', 'A banner on a job-site fence or scaffolding reads the same way. Take the photo from the sidewalk; there\'s no need to go onto the property.')],
     [('The sign only has a name and a phone number. Is that enough?', 'Usually. We look the name up in the state\'s license list and show the closest matches. Pick the one whose city fits, and check the license number with the contractor when you call.'),
      ('Why check a contractor a neighbor already hired?', 'A neighbor hiring them tells you they showed up. The report tells you what you can\'t see from the street: whether the license is active, whether workers\' comp and the bond are on file, and whether they pull permits.'),
      ('Can I compare two signs on my street?', 'Yes. Open each contractor\'s report, then use Compare to see them side by side.'),
      ('Do you keep my photo?', 'No. The photo is sent to our AI reader to copy the lettering and is not kept.')]),
    ('business-card', 'Scan a contractor\'s business card, flyer or quote',
     'Got a card, door hanger, flyer or written quote from a contractor? Take a photo and see their California license, insurance, bond and permits in one free report.',
     'Someone knocked, left a flyer or handed you a quote. Before you call back, take a photo of it and see who they are in the state\'s records.',
     'card',
     [('Lay it flat in good light', 'Put the card or page on a table near a window. Hold the phone straight above it so the whole thing is in the photo.'),
      ('Quotes: photograph the top of the first page', 'The letterhead has the business name and license number. You don\'t need to photograph the prices or your own address.'),
      ('Check the number against the name', 'When we find the license number, we show the business the state has it under. If that isn\'t the business on the card, ask why before you go further.')],
     [('The number on the card belongs to a different business. What does that mean?', 'Sometimes a business trades under another name, and the state lists both. Sometimes someone is using a license that isn\'t theirs. Ask the contractor, and check the name on the state board\'s own site, which the report links to.'),
      ('There\'s no license number on the flyer.', 'Scan it anyway, or type the business name into the check. If no license comes up, ask for the number. In California, a job over $1,000 in labor and materials needs a licensed contractor.'),
      ('Do you read my address or the prices on a quote?', 'No. We copy only the contractor\'s business name, license number, phone and city, and the photo is not kept. You can also photograph just the letterhead.'),
      ('Is this a background check?', 'It is a check of public business records: the license, insurance and bond filings, permits and state board actions. It is not a criminal or credit check.')]),
]


def scan_pages():
    """scan/: the "scan a truck, sign or card" pages. Each opens the scanner (check.html?scan=1, site/market.html BPM.scan)."""
    made = []
    go = '<a class="btn mint" href="/check.html?scan=1" ><span class="ms">photo_camera</span>Open the scanner</a>'
    for slug, h1, desc, lead, thing, tips, qa in SCANS:
        path = 'scan/%sindex.html' % (slug + '/' if slug else '')
        url = '/scan/%s' % (slug + '/' if slug else '')
        steps = [('photo_camera', 'Take a photo', 'Open the scanner and photograph the %s. On a computer, choose a photo you already took.' % thing),
                 ('document_scanner', 'We read the lettering', 'An AI reader copies the business name, license number, phone and city from your photo. It reads nothing about people or license plates, and the photo is not kept.'),
                 ('verified_user', 'See their report', 'We look them up in California\'s license list and open the report: license, workers\' comp, bond, permits and a score out of 100.')]
        body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/check.html">Check a contractor</a>%s</div><h1>%s</h1><p class="lead">%s</p>'
                '<p style="margin-top:22px">%s</p><div class="okrow"><span><span class="ms">check</span>Free</span><span><span class="ms">check</span>No account needed</span><span><span class="ms">check</span>The photo is not kept</span></div></div></section>'
                % (' › <a href="/scan/">Scan</a>' if slug else '', E(h1), E(lead), go))
        body += '<section class="sec s0"><div class="wrap"><h2>How it works</h2><div class="grid3">%s</div></div></section>' % ''.join(
            '<div class="card"><span class="ic"><span class="ms">%s</span></span><h3>%d. %s</h3><p>%s</p></div>' % (ic, i + 1, E(t), E(p)) for i, (ic, t, p) in enumerate(steps))
        body += '<section class="sec"><div class="wrap narrow prose gd"><h2>Getting a photo we can read</h2><ul>%s</ul>' % ''.join('<li><b>%s.</b> %s</li>' % (E(t), E(p)) for t, p in tips)
        body += ('<h2>What the report shows</h2><ul><li><b>License.</b> Whether it is active, suspended or revoked, how long they have held it, and which kinds of work it covers.</li>'
                 '<li><b>Insurance and bond.</b> Whether workers\' comp and the contractor bond are on file with the state.</li>'
                 '<li><b>Permits.</b> Building permits that public records list under their license, where we have them.</li>'
                 '<li><b>State board action.</b> Suspensions and other flags the state has put on the license.</li></ul>'
                 '<h2>What it can\'t do</h2><ul><li>It reads lettering. A logo with no words, or a name too far away to read, won\'t work: type the name instead.</li>'
                 '<li>A business name alone can match more than one company. Check the city, and confirm the license number with the contractor.</li>'
                 '<li>The report is public business records. It is not a criminal or credit check, and it can\'t tell you how good their work is.</li></ul>'
                 '<p class="note">License facts come from the California Contractors State License Board\'s public list. For today\'s status, the report links to the state board\'s own page.</p></div></section>')
        body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Rather type it?</h2><p>Enter the business name or license number and get the same report.</p></div><div>%s</div></div></div></section>' % CHECKFORM
                 + '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
                 + '<section class="sec"><div class="wrap"><h2>More ways to scan</h2><div class="prs">%s<a class="pr" href="/guides/check-a-contractor-license-california/"><b>How to check a contractor\'s license in California</b></a></div></div></section>'
                 % ''.join('<a class="pr" href="/scan/%s"><b>%s</b></a>' % (g[0] + '/' if g[0] else '', E(g[1])) for g in SCANS if g[0] != slug))
        cr = [('BuilderPro', '/'), ('Check a contractor', '/check.html')] + ([('Scan', '/scan/')] if slug else []) + [(h1, url)]
        made.append(page(path, h1 + ' · BuilderPro', desc, body, kind='more', graph=[crumb(cr),
            {'@type': 'HowTo', 'name': h1, 'description': desc, 'step': [{'@type': 'HowToStep', 'position': i + 1, 'name': t, 'text': p} for i, (ic, t, p) in enumerate(steps)]}, faq_ld(qa)]))
    return made


def numbers():
    """guides/california-contractor-numbers/: counts from the state license record that others can quote (data/ca-numbers.json)"""
    d = json.load(io.open(os.path.join(ROOT, 'data', 'ca-numbers.json'), encoding='utf-8'))
    n = lambda x: '{:,}'.format(x)
    pc = lambda a, b: '%.1f%%' % (100.0 * a / b)
    asof = datetime.date.fromisoformat(d['asof']).strftime('%B %-d, %Y')
    tot, clear = d['total'], d['clear']; susp = tot - clear; wc = d['wc']
    def bars(rows, top, fmt):   # one hue, value written beside each bar, so no legend or axis is needed
        return '<ul class="nb">%s</ul>' % ''.join('<li><span>%s</span><i style="--w:%.1f" title="%s"></i><b>%s</b></li>' % (E(r[0]), 100.0 * r[1] / top, E(fmt(r)), E(fmt(r))) for r in rows)
    tiles = [(n(clear), 'licenses in good standing'), (n(susp), 'licenses suspended right now (%s)' % pc(susp, tot)),
             (pc(wc['exempt'], clear), 'of active contractors say they have no employees'), (n(d['age']['new5']), 'active licenses issued in the last 5 years')]
    cls = sorted(d['cls'], key=lambda r: -1.0 * r[2] / r[1])
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/guides/">Hiring guides</a></div><h1>California contractor licenses, by the numbers</h1>'
            '<p class="lead">How many California contractors are licensed, how many are suspended and why, counted from the Contractors State License Board\'s public record of %s.</p></div></section>' % asof)
    body += '<section class="sec s0"><div class="wrap"><div class="fx">%s</div></div></section>' % ''.join('<div class="card"><b class="nt">%s</b><small>%s</small></div>' % (a, E(b)) for a, b in tiles)
    body += ('<section class="sec"><div class="wrap narrow prose"><h2>Why licenses get suspended</h2><p>%s of the %s licenses in the state\'s current list are suspended. Most suspensions are about paperwork a contractor must keep in force, and they are lifted once it is fixed. '
             'While a license is suspended the contractor can\'t legally take or work on a job.</p>%s'
             '<p class="note">A further %s active licenses carry a notice that a workers\' comp suspension is pending.</p></div></section>') % (
                 n(susp), n(tot), bars(d['susp'], d['susp'][0][1], lambda r: '%s · %s' % (n(r[1]), pc(r[1], susp))), n(wc['pending']))
    body += ('<section class="sec"><div class="wrap narrow prose"><h2>Workers\' comp: about half say they have no employees</h2><p>A California contractor with employees must carry workers\' compensation insurance. One who works alone can file an exemption instead. '
             'Of %s active licenses, %s have an exemption on file and %s have a policy. An exemption is legal, but if a crew shows up from a contractor who filed one, ask who those workers are covered by.</p>%s</div></section>') % (
                 n(clear), n(wc['exempt']), n(wc['insured']), bars([('Exemption on file (no employees)', wc['exempt']), ('Workers\' comp policy', wc['insured']), ('Other (leasing firm, self-insured, out of state)', wc['other'])], wc['insured'], lambda r: '%s · %s' % (n(r[1]), pc(r[1], clear))))
    top = max(1.0 * r[2] / r[1] for r in cls)
    body += ('<section class="sec"><div class="wrap narrow prose"><h2>Suspended share by trade</h2><p>The share of each license class that is suspended right now. A contractor can hold more than one class.</p><ul class="nb">%s</ul></div></section>') % ''.join(
        '<li><span>%s</span><i style="--w:%.1f" title="%s of %s"></i><b>%s</b></li>' % (E(r[0]), 100.0 * (1.0 * r[2] / r[1]) / top, n(r[2]), n(r[1]), pc(r[2], r[1])) for r in cls)
    body += ('<section class="sec"><div class="wrap narrow prose"><h2>By county</h2><p>The 19 counties with the most licensed contractors.</p><div class="ntw"><table class="ntb"><thead><tr><th>County</th><th>Licenses</th><th>Suspended</th><th>Active, no employees</th></tr></thead><tbody>%s</tbody></table></div></div></section>') % ''.join(
        '<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>' % (E(c), n(t), pc(s_, t), pc(x, t - s_)) for c, t, s_, x in d['county'])
    body += ('<section class="sec"><div class="wrap narrow prose"><h2>Using these numbers</h2><p>You are welcome to quote them. Please credit <b>BuilderPro</b> and link to this page: <code>%s/guides/california-contractor-numbers/</code></p>'
             '<p>Source: the Contractors State License Board\'s public license list as of %s, which holds %s active and suspended licenses. Expired, cancelled and revoked licenses are not in that list and are not counted here. '
             'We also hold %s building permits tied to %s contractors, from city and county permit records.</p></div></section>') % (SITE, asof, n(tot), n(d['permits']), n(d['permit_pros']))
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Check one contractor</h2><p>License, insurance, bond, permits and any state board action, free and with no account.</p></div><div><a class="btn mint" href="/check.html">Check a contractor</a></div></div></div></section>'
             '<style>.nt{font-size:30px!important;letter-spacing:-.03em!important;font-variant-numeric:tabular-nums}.nb{list-style:none;padding:0!important;margin:18px 0;display:grid;gap:9px;font-variant-numeric:tabular-nums}'
             '.nb li{display:grid;grid-template-columns:minmax(0,210px) minmax(0,1fr) auto;gap:12px;align-items:center;margin:0;font-size:14.5px}.nb i{display:block;height:14px;width:calc(1%*var(--w));min-width:3px;background:#16C79A;border-radius:0 4px 4px 0}'
             '.nb b{font-weight:600;color:var(--ink);font-size:13.5px;white-space:nowrap}.ntw{overflow-x:auto}.ntb{width:100%;border-collapse:collapse;font-size:14.5px;font-variant-numeric:tabular-nums}.ntb th,.ntb td{padding:9px 10px;text-align:right;border-bottom:1px solid var(--line2)}'
             '.ntb th:first-child,.ntb td:first-child{text-align:left}.ntb th{font-weight:600;color:var(--mut);font-size:13px}.prose code{font-size:13.5px;background:var(--mint-s);padding:2px 7px;border-radius:7px;overflow-wrap:anywhere}'
             '@media(max-width:640px){.nb li{grid-template-columns:1fr auto}.nb li span{grid-column:1/-1}}</style>')
    h1 = 'California contractor licenses, by the numbers'
    desc = '%s California contractor licenses are active and %s are suspended as of %s. Why licenses get suspended, workers\' comp exemptions, and counts by trade and county.' % (n(clear), n(susp), asof)
    return page('guides/california-contractor-numbers/index.html', h1 + ' · BuilderPro', desc, body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Hiring guides', '/guides/'), (h1, '/guides/california-contractor-numbers/')]),
        {'@type': 'Dataset', 'name': 'California contractor license counts', 'description': desc, 'url': SITE + '/guides/california-contractor-numbers/', 'dateModified': d['asof'], 'creator': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'},
         'isBasedOn': 'https://www.cslb.ca.gov/', 'spatialCoverage': 'California, United States'}])


def not_found():
    """404.html: GitHub Pages shows it for any address that isn't there"""
    page('404.html', 'Page not found · BuilderPro', 'That page isn\'t here. Search for a licensed contractor instead.',
         '<section class="hero"><div class="wrap"><h1>That page isn\'t here.</h1><p class="lead">It may have moved. Search for a contractor by trade or company name, or start from one of these.</p>%s<nav class="tchips"><a href="/check.html">Check a contractor</a><a href="/ca/">Pros by city</a><a href="/guides/">Hiring guides</a><a href="/contractors.html">For contractors</a></nav></div></section>' % search_form('', '', 'Search'))
    p = os.path.join(ROOT, '404.html'); s = io.open(p, encoding='utf-8').read()
    s = re.sub(r'<link rel="canonical"[^>]*>', '<meta name="robots" content="noindex">', s, count=1)
    s = s.replace('/assets/market/pages.css', '/assets/market/pages.css')
    io.open(p, 'w', encoding='utf-8').write(s)


def sitemap_extra(paths):
    """the city and contractor pages for tools/seo.py's sitemap"""
    # the day a page last changed: the ones this run left alone keep theirs
    f = os.path.join(ROOT, 'data', 'pages-sitemap.json'); was = {x[0]: x[1] for x in json.load(io.open(f, encoding='utf-8'))} if os.path.exists(f) else {}
    today = datetime.date.today().isoformat(); rows = [(SITE + '/' + p.replace('index.html', ''), p) for p in sorted(paths)]
    io.open(f, 'w', encoding='utf-8').write(json.dumps([[u, today if p in WROTE or u not in was else was[u], '0.7'] for u, p in rows]))


if __name__ == '__main__':
    import sys
    VER = hashlib.md5(open(os.path.join(ROOT, 'assets', 'market', 'pages.css'), 'rb').read()).hexdigest()[:8]   # by content, so a page only changes when it really does
    ANON = anon()
    how(); pricing(); badge()   # contractors.html is the whole contractor homepage now (tools/build-home.py)
    data = json.load(io.open(os.path.join(ROOT, 'data', 'ca-city-pages.json'), encoding='utf-8'))
    trades_hub()
    made = cities_pages(data) + guides() + scan_pages() + [numbers(), costs()] + license_pages.build(globals()) + job_cost_pages.build(globals()) + es_pages.build(globals())
    not_found()
    sitemap_extra(made)
    print('pages: 3 contractor pages, %d California pages' % len(made))
