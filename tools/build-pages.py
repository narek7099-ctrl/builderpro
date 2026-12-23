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
  1. in SQL:  grant execute on function public.ca_city_pages(jsonb) to anon;
  2. curl -s -X POST "$BP_URL/rest/v1/rpc/ca_city_pages" -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
       -H "Content-Type: application/json" -d '{"trades": <TRADES below as {slug: classes}>}' -o data/ca-city-pages.json
  3. in SQL:  revoke execute on function public.ca_city_pages(jsonb) from anon;
Then: python3 tools/build-pages.py (site/assemble.py runs it too).

Every page counts visits and clicks (phone taps, contractor sign-up clicks) through market_track, like the search.
"""
import datetime, html, io, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://builderpro-os.com'
E = html.escape
YEAR = datetime.date.today().year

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
var on=/[?&]track=1\b/.test(location.search)||(!/^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname)&&!navigator.webdriver);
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
            '<link href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap" rel="stylesheet">',
            '<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..600,0..1,0&display=block" rel="stylesheet">',
            '<link rel="stylesheet" href="/assets/market/pages.css?v=%s">' % VER]
    if depth:  # pages at the root get the share image from tools/seo.py, like every other page there
        head.append('<meta property="og:site_name" content="BuilderPro"><meta property="og:image" content="%s/assets/og/default.png"><meta name="twitter:image" content="%s/assets/og/default.png">' % (SITE, SITE))
    if graph: head.append(ld({'@context': 'https://schema.org', '@graph': graph}))
    head.append('</head>')
    pro_side = nav in ('pros', 'how', 'price')
    links = ([('/', 'Find a pro', 'find'), ('/contractors.html', 'For contractors', 'pros'), ('/contractors-how-it-works.html', 'How it works', 'how'), ('/contractors-pricing.html', 'Pricing', 'price')]
             if pro_side else [('/', 'Find a pro', 'find'), ('/?match=1', 'AI match', 'ai'), ('/ca/', 'Pros by city', 'city'), ('/?view=saved', 'Saved pros', 'saved')])
    navh = ''.join('<a class="tl%s%s" href="%s"%s>%s%s</a>' % (' on' if k == nav else '', ' ai' if k == 'ai' else '', h, ' data-t="pro_cta"' if k in ('pros', 'how', 'price') else '', '<span class="ms">auto_awesome</span>' if k == 'ai' else '', t) for h, t, k in links)
    right = ('<a class="tl hm" href="/app.html">Log in</a><a class="btn mint sm" href="/signup.html?utm_source=contractors-%s" data-t="pro_signup_click">Get your free listing</a>' % nav
             if pro_side else '<a class="tl hm" href="/contractors.html" data-t="pro_cta">For contractors</a><a class="btn mint sm" href="/">Search pros</a>')
    top = ('<header class="top"><div class="wrap top-in"><a class="brand" href="/"><img src="/assets/brand/logo-mark-64.png" alt="" width="28" height="28"><b>Builder<i>Pro</i></b></a>'
           '<nav class="nav" aria-label="Main">%s</nav>%s</div></header>' % (navh, right))
    foot = ('<footer class="ft"><div class="wrap"><div class="ft-g">'
            '<div><span class="ft-brand"><img src="/assets/brand/logo-mark-64.png" alt="" width="24" height="24">BuilderPro</span><p>Find a licensed contractor in California. Free for homeowners, and no account needed.</p></div>'
            '<nav aria-label="Homeowners"><b>Homeowners</b><a href="/">Search pros</a><a href="/?view=saved">Saved pros</a><a href="/ca/">Pros by city</a><a href="/app.html#my">My projects</a></nav>'
            '<nav aria-label="Contractors"><b>Contractors</b><a href="/contractors.html" data-t="pro_cta">For contractors</a><a href="/contractors-how-it-works.html" data-t="pro_cta">How it works</a><a href="/contractors-pricing.html" data-t="pro_cta">Pricing</a><a href="/app.html">Contractor log in</a></nav>'
            '<nav aria-label="Company"><b>BuilderPro</b><a href="mailto:support@builderpro-os.com">Contact us</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="tel:+18184531111">818-453-1111</a></nav>'
            '</div><div class="ft-b"><span>© BuilderPro · California</span><span>License facts come from the California Contractors State License Board\'s public list.</span></div></div></footer>')
    attrs = ' data-k="%s"' % kind + (' data-q="%s"' % E(q) if q else '') + (' data-near="%s"' % E(near) if near else '')
    doc = '\n'.join(head) + '\n<body%s>\n%s\n<main>\n%s\n</main>\n%s\n%s\n</body>\n</html>\n' % (attrs, top, body, foot, TRACK.replace('__ANON__', ANON))
    out = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    io.open(out, 'w', encoding='utf-8').write(doc)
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
        ('Am I already listed?', 'Probably. Every California contractor with an active license is on BuilderPro from the state license board\'s public list. Claim your listing to add photos, reviews and services, and to take quote requests online.'),
        ('Why don\'t homeowners need an account?', 'Because sign-up walls lose people. Homeowners search, call and ask for quotes with just their name and number, so more of them actually reach you.'),
        ('What happens when someone asks me for a quote?', 'Their name, phone, the job and the details land in your BuilderPro Contacts as a new lead, and you get a notification. Call or text them back from the app.'),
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
             '<div class="card"><span class="ic"><span class="ms">money_off</span></span><h3>No pay-per-lead</h3><p>Calls and quote requests from your listing are free. We don\'t sell the same lead to five contractors.</p></div>'
             '<div class="card"><span class="ic"><span class="ms">person_off</span></span><h3>No sign-up wall for homeowners</h3><p>Homeowners call you or ask for a quote with just a name and number. Fewer hoops means more of them reach you.</p></div>'
             '<div class="card"><span class="ic"><span class="ms">verified</span></span><h3>Your license, front and center</h3><p>Connect your California license and your listing shows it as verified, with your years in business, insurance and bond.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">notifications_active</span></span><h3>Leads land in your app</h3><p>Every request goes straight into your BuilderPro Contacts with the job details, and your phone buzzes.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">photo_library</span></span><h3>Photos and reviews</h3><p>Show your work and your reviews from BuilderPro and Yelp, so homeowners pick you before they call.</p></div>'
             '<div class="card"><span class="ic b"><span class="ms">insights</span></span><h3>See what your listing does</h3><p>How often you showed up in searches, how many people opened your page, tapped your number and asked for a quote.</p></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>You\'re probably already listed</h2><p>Every California contractor with an active license is on BuilderPro, from the state license board\'s public list. '
             'Homeowners can already find you and call the number on your license. Claim your listing to add photos, reviews and services, and to get quote requests online.</p>'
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
             '<div class="step"><div><h3>Claim or create your listing</h3><p>Sign up with your business name and license number. If you\'re licensed in California, we match you to your state license, so your listing shows as verified with your years in business, insurance and bond.</p><small>Free. No card needed.</small></div></div>'
             '<div class="step"><div><h3>Homeowners find you</h3><p>They search by trade and ZIP code, like "roofing near 93720". You show up with your license facts, photos, services and reviews, on the map and in the list. BuilderPro pros are shown first, above contractors who haven\'t joined yet.</p><small>They don\'t need an account to search, call you or ask for a quote.</small></div></div>'
             '<div class="step"><div><h3>They call you or ask for a quote</h3><p>A tap on your number calls you directly. A quote request asks for their name, phone, the job and the details, and lands in your BuilderPro Contacts as a new lead, with a notification on your phone.</p><small>Their request goes to you, not to a list of contractors. No fee per lead.</small></div></div>'
             '<div class="step"><div><h3>You win the job</h3><p>Call or text them back from the app. Send a good, better and best estimate, then a contract they sign on their phone. On paid plans, Lisa answers when you can\'t and texts back missed calls.</p></div></div>'
             '<div class="step"><div><h3>Run it and get paid</h3><p>The job gets a project page the homeowner can follow: the schedule, photos as the work goes, the agreement and the payments. Send invoices, take card payments and see the profit on every job.</p></div></div>'
             '<div class="step"><div><h3>Get reviewed, get found again</h3><p>A review request goes out the day the job wraps. Reviews show on your listing, so the next homeowner picks you.</p></div></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="grid2">'
             '<div class="card"><span class="ic"><span class="ms">home</span></span><h3>What the homeowner sees</h3><ul>%s</ul></div>'
             '<div class="card"><span class="ic b"><span class="ms">smartphone</span></span><h3>What you see in BuilderPro</h3><ul>%s</ul></div>'
             '</div></div></section>') % (
        ''.join(ok(x) for x in ['A search with your listing, your license and your reviews', 'Your number, one tap to call', 'A short quote form: no account, no password', 'A project page once they hire you']),
        ''.join(ok(x) for x in ['New quote requests in Contacts, with the job details', 'Calls answered by Lisa on paid plans', 'Estimates, contracts, jobs, invoices and payments', 'How often your listing was seen, opened and called']))
    body += ('<section class="sec"><div class="wrap narrow"><h2>Going live with the full system</h2><p class="sub">On a paid plan we set it up with you. Think days, not months.</p><div class="steps">'
             '<div class="step"><div><h3>Day 1: kickoff call</h3><p>We learn your services, prices, hours and service area.</p></div></div>'
             '<div class="step"><div><h3>Day 2: Lisa learns your business</h3><p>Your AI receptionist is trained on your trade and the way you work.</p></div></div>'
             '<div class="step"><div><h3>Day 3: your customers and open jobs come in</h3><p>We import what you have, so nothing gets lost.</p></div></div>'
             '<div class="step"><div><h3>Day 4: live on your line</h3><p>Business texting needs carrier approval, which usually takes a few days. Your 14-day trial covers it.</p></div></div>'
             '</div></div></section>')
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Start with the free listing</h2><p>Upgrade when you want Lisa, texting and the AI tools. Your contacts and jobs stay where they are.</p></div>'
             '<div><a class="btn mint" href="/signup.html?utm_source=contractors-how" data-t="pro_signup_click">Get your free listing</a> <a class="btn line" href="/contractors-pricing.html" data-t="pro_cta">See pricing</a></div></div></div></section>')
    page('contractors-how-it-works.html', 'How BuilderPro works for contractors · BuilderPro',
         'How homeowners find you on BuilderPro, how quote requests reach you with no fee per lead, and how BuilderPro runs the job from estimate to paid invoice.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html'), ('How it works', '/contractors-how-it-works.html')])], nav='how')


def pricing():
    def plan(tag, name, who, price, items, cta, pop=False):
        return ('<div class="plan%s"><span class="tag">%s</span><h3>%s</h3><div class="who">%s</div><div class="pr">%s<small>%s</small></div><ul>%s</ul>'
                '<a class="btn %s" href="/signup.html?utm_source=contractors-pricing&plan=%s" data-t="pro_signup_click">%s</a></div>') % (
            ' pop' if pop else '', tag, name, who, price, ' / month' if price != '$0' else ' forever', ''.join(ok(i) for i in items), 'mint' if pop else 'line', name.lower(), cta)
    qa = [
        ('Do I pay for leads from the website?', 'No. Calls and quote requests from your listing are free on every plan, including Free.'),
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
    body += '</div><div class="pills"><span><span class="ms">check</span>14 days free</span><span><span class="ms">check</span>No setup fee</span><span><span class="ms">check</span>No contracts, cancel any time</span><span><span class="ms">check</span>Extra call minutes $0.25 each</span></div></div></section>'
    body += ('<section class="sec"><div class="wrap"><h2>Add-ons</h2><p class="sub">Add to any paid plan.</p><div class="addons">'
             '<div class="addon"><div><b>AI Team</b><span>Sales, client care and office assistants. Included on Unlimited.</span></div><span class="p">$49/mo</span></div>'
             '<div class="addon"><div><b>Calculators</b><span>Instant-quote calculators for your website. Included on Unlimited.</span></div><span class="p">$29/mo</span></div>'
             '<div class="addon"><div><b>Website</b><span>We build and host your site, with your calculators and Lisa built in.</span></div><span class="p">$49/mo</span></div>'
             '</div></div></section>')
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
    page('contractors-pricing.html', 'BuilderPro pricing · Free listing, plans from $49 a month',
         'BuilderPro pricing for contractors: a free listing with no fee per lead, and plans from $49 a month with an AI receptionist, estimates, jobs and payments. 14 days free, no contracts.',
         body, kind='pro_cta', graph=[crumb([('BuilderPro', '/'), ('For contractors', '/contractors.html'), ('Pricing', '/contractors-pricing.html')]), faq_ld(qa)], nav='price')


# ------------------------------------------------------------------ city pages
def search_form(q, near, label):
    return ('<form class="sq" action="/" method="get" role="search"><span class="ms" aria-hidden="true">search</span>'
            '<input name="s" value="%s" aria-label="What do you need?"><input class="loc" name="near" value="%s" aria-label="ZIP code or city">'
            '<button type="submit">%s</button></form>') % (E(q), E(near), E(label))


OKROW = '<div class="okrow"><span><span class="ms">check</span>No account needed</span><span><span class="ms">check</span>Call pros directly</span><span><span class="ms">check</span>Free quotes</span></div>'


def cities_pages(data):
    cities = data['cities']
    pages = {(p['t'], p['c']): p for p in data['pages'] if p['n'] >= MIN_N and p['t'] in TR}
    made = []
    for (t, c), p in pages.items():
        slug, plural, one, q, cls, work = TR[t]
        cn = title_case(c); cs = city_slug(c); n = p['n']
        path = 'ca/%s/%s/index.html' % (slug, cs)
        rows = []
        for lic, name, zip_, ph, issued, wc, bonded, exp, classes in p['rows']:
            yrs = YEAR - issued if issued else 0
            nm = title_case(name); tel = re.sub(r'\D', '', ph or '')
            labels = [CA_LABEL[x] for x in classes if x in CA_LABEL][:3]
            prof = '/?s=%s&near=%s&id=ca:%s' % (q.replace(' ', '+'), cn.replace(' ', '+'), lic)
            facts = ['Licensed %d %s' % (yrs, 'year' if yrs == 1 else 'years') if yrs else 'Newly licensed']
            if wc: facts.append('<span class="ok">Workers\' comp</span>')
            if bonded: facts.append('Bonded')
            if exp: facts.append('Active through %d' % exp)
            rows.append('<div class="it"><div><div class="s"><span class="ms">verified</span>Licensed in California · #%s</div><h3><a href="%s">%s</a></h3>'
                        '<div class="m">%s · %s%s</div><div class="x">%s</div></div><div class="a">%s<a class="btn line sm" href="%s">Details</a></div></div>' % (
                            E(lic), prof, E(nm), E(' · '.join(labels) or plural), E(cn), (' ' + E(zip_)) if zip_ else '', ' · '.join(facts),
                            ('<a class="btn mint sm" href="tel:%s" data-t="call_click" data-pro="ca:%s"><span class="ms">call</span>Call</a>' % (tel, E(lic))) if phone(tel) else '', prof))
        other_trades = [TR[x] for x in TR if x != t and (x, c) in pages]
        other_cities = [x for x in cities if x != c and (t, x) in pages]
        qa = [
            ('How many licensed %s are in %s, CA?' % (plural.lower(), cn), 'There are %d %s in %s with an active California contractor license, according to the Contractors State License Board\'s public list.' % (n, plural.lower(), cn)),
            ('How do I check a %s\'s license in California?' % one, 'Look up their license number on the Contractors State License Board\'s website (cslb.ca.gov). Check that it\'s active, that it covers your kind of work, and whether they carry workers\' comp and a bond. Every listing on BuilderPro shows these facts.'),
            ('How much can a contractor ask for up front in California?', 'For most home improvement jobs, California law limits the down payment to 10%% of the contract price or $1,000, whichever is less. Be wary of anyone asking for more before work starts.'),
            ('Do I need an account to contact a %s on BuilderPro?' % one, 'No. You can search, call and ask for quotes without making an account. Your name and number only go to the pros you ask.'),
        ]
        body = ('<section class="hero" style="padding-bottom:26px"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › <a href="/ca/%s/">%s</a> › %s</div>'
                '<h1>%s in %s, CA</h1><p class="lead">%d %s in %s have an active California license. Compare license, insurance and years in business, then call them or ask for free quotes. No account needed.</p>'
                '%s%s</div></section>') % (slug, E(plural), E(cn), E(plural), E(cn), n, E(plural.lower()), E(cn), search_form(q, cn, 'Search'), OKROW)
        body += ('<section class="sec" style="padding-top:0"><div class="wrap"><h2>Longest-licensed %s in %s</h2><p class="sub">From the state license board, sorted by how long they\'ve held their license.</p>'
                 '<div class="res">%s</div><div class="more"><a class="btn mint" href="/?s=%s&near=%s">See all %d %s in %s</a></div>'
                 '<p class="note">License facts come from the California Contractors State License Board\'s public list. Check a license before you hire.</p></div></section>') % (
            E(plural.lower()), E(cn), ''.join(rows), q.replace(' ', '+'), cn.replace(' ', '+'), n, E(plural.lower()), E(cn))
        body += ('<section class="sec"><div class="wrap narrow prose"><h2>How to hire a %s in %s</h2><ul>'
                 '<li><b>Check the license.</b> Make sure it\'s active and covers %s. Each listing above links to the state\'s record.</li>'
                 '<li><b>Ask about insurance.</b> A contractor with workers\' comp covers their crew if someone gets hurt at your home.</li>'
                 '<li><b>Get three quotes.</b> On BuilderPro you can ask up to three pros at once, without making an account.</li>'
                 '<li><b>Get it in writing.</b> The scope, the price, the start date and the payment schedule.</li>'
                 '<li><b>Keep the down payment small.</b> In California it\'s usually capped at 10%% of the price or $1,000, whichever is less.</li>'
                 '</ul></div></section>') % (E(one), E(cn), E(work))
        body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
        if other_trades:
            body += '<section class="sec"><div class="wrap"><h2>Other pros in %s</h2><nav class="tchips">%s</nav></div></section>' % (E(cn), ''.join('<a href="/ca/%s/%s/">%s%s in %s</a>' % (x[0], cs, pic(x[3]), E(x[1]), E(cn)) for x in other_trades))
        if other_cities:
            body += '<section class="sec"><div class="wrap"><h2>%s in other cities</h2><nav class="links">%s</nav></div></section>' % (E(plural), ''.join('<a href="/ca/%s/%s/">%s</a>' % (slug, city_slug(x), E(title_case(x))) for x in other_cities))
        made.append(page(path, '%s in %s, CA · %d licensed · BuilderPro' % (plural, cn, n),
                         '%d licensed %s in %s, CA. Compare license, workers\' comp, bond and years in business, then call or get free quotes. No account needed.' % (n, plural.lower(), cn),
                         body, kind='city_view', q=q, near=cn, nav='city',
                         graph=[crumb([('BuilderPro', '/'), ('California', '/ca/'), (plural, '/ca/%s/' % slug), (cn, '/ca/%s/%s/' % (slug, cs))]), faq_ld(qa)]))
    # one trade, every city
    for slug, plural, one, q, cls, work in TRADES:
        cs = [(c, pages[(slug, c)]['n']) for c in cities if (slug, c) in pages]
        if not cs: continue
        body = ('<section class="hero"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › %s</div><h1>%s in California</h1>'
                '<p class="lead">Licensed %s for %s, by city. Pick yours, or search any ZIP code.</p>%s%s</div></section>'
                '<section class="sec" style="padding-top:0"><div class="wrap"><nav class="links">%s</nav></div></section>') % (
            E(plural), E(plural), E(plural.lower()), E(work), search_form(q, '', 'Search'), OKROW,
            ''.join('<a href="/ca/%s/%s/">%s <small>%d</small></a>' % (slug, city_slug(c), E(title_case(c)), n) for c, n in cs))
        made.append(page('ca/%s/index.html' % slug, '%s in California by city · BuilderPro' % plural,
                         'Find licensed %s in California by city. Compare license, insurance and years in business, then call or get free quotes. No account needed.' % plural.lower(),
                         body, kind='city_view', q=q, nav='city', graph=[crumb([('BuilderPro', '/'), ('California', '/ca/'), (plural, '/ca/%s/' % slug)])]))
    # California: every trade
    body = ('<section class="hero"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › California</div><h1>Licensed contractors in California</h1>'
            '<p class="lead">Every contractor with an active California license, by trade and city. No account needed to call or get quotes.</p>%s%s</div></section>') % (search_form('', '', 'Search'), OKROW)
    for slug, plural, one, q, cls, work in TRADES:
        cs = [c for c in cities if (slug, c) in pages]
        if cs:
            body += '<section class="sec" style="padding:18px 0"><div class="wrap"><h2 class="th"><a href="/ca/%s/">%s%s</a></h2><nav class="links">%s</nav></div></section>' % (
                slug, pic(q), E(plural), ''.join('<a href="/ca/%s/%s/">%s</a>' % (slug, city_slug(c), E(title_case(c))) for c in cs[:16]))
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


def sitemap_extra(paths):
    """the city and contractor pages for tools/seo.py's sitemap"""
    today = datetime.date.today().isoformat()
    io.open(os.path.join(ROOT, 'data', 'pages-sitemap.json'), 'w', encoding='utf-8').write(json.dumps(
        [[SITE + '/' + p.replace('index.html', ''), today, '0.7'] for p in sorted(paths)]))


if __name__ == '__main__':
    import sys
    VER = datetime.date.today().strftime('%Y%m%d') + ('-' + sys.argv[1] if len(sys.argv) > 1 else '')
    ANON = anon()
    how(); pricing()   # contractors.html is the whole contractor homepage now (tools/build-home.py)
    data = json.load(io.open(os.path.join(ROOT, 'data', 'ca-city-pages.json'), encoding='utf-8'))
    made = cities_pages(data)
    sitemap_extra(made)
    print('pages: 3 contractor pages, %d California pages' % len(made))
