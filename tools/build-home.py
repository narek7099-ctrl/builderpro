#!/usr/bin/env python3
"""Make the homepage (index.html) from the app (app.html).

app.html is the source: the whole BuilderPro app plus the marketing site it
opens over (site/assemble.py splices the marketing regions into it). The
homepage is the same page without the app:

  * every <!--app-only--> ... <!--/app-only--> region is dropped (the portal's
    markup, its scripts and styles, the Supabase library, the noindex tag)
  * a forwarder goes first in <head>: any address that belongs to the app
    (?portal=1, a customer's #est= / #sign= / #pay= / #home= link, Find a pro,
    a password-reset or invite link, the store app) goes on to app.html with
    everything after the address kept
  * a few small stand-ins for what the marketing code borrowed from the app:
    Log in opens app.html, and the page-scroll lock

Never edit index.html by hand; edit app.html (or site/*) and run:
    python3 site/assemble.py      (which runs this, then tools/seo.py)
"""
import runpy, io, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'app.html')
OUT = os.path.join(ROOT, 'index.html')

# Kept in step with what the app reads: the query keys and hash routes below.
# the cube clips are blue: turned to the site's green, on the contractor homepage only
MINT_EXTRA = ('<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap">\n<style>.hero_video{filter:hue-rotate(-52deg) saturate(.85)}'
              # the page itself on the site's neutral grey, with only a faint green light in one corner
              'body.dl{background:#eef1f6 radial-gradient(70% 55% at 85% 10%,rgba(22,199,154,.06),transparent 60%) fixed}</style>\n')
FORWARD = r"""<script>
/* Built by tools/build-home.py from app.html: the homepage is app.html without
   the app. Addresses that belong to the app go on to it, keeping the rest of
   the address (customer links, sign-in links, the store app). */
(function(){try{
  var q=location.search,h=location.hash,o=/[#&](access_token|error)=/.test(h);
  /* back from Google or Apple: a homeowner's sign-up finishes here, a contractor's on the sign-up page */
  if(o&&sessionStorage.getItem('bpHoOAuth'))return;
  if(o&&sessionStorage.getItem('bpSuOAuth'))return location.replace('/signup.html'+h);
  if(/[?&](portal|app|aiteam|connected|mail|mailstart|google|add|found|pro|bpframe)=|[?&]source=(app|pwa)\b/i.test(q)
    ||/^#(home|est|sign|pay|inv|payouts|qb)\b/i.test(h)
    ||/[#&](sign|est|home|pay|inv|access_token|error|error_code)=|[#&]type=(recovery|invite|signup|magiclink)/i.test(h))
    location.replace('/app.html'+q+h);
  /* older homeowner links: the search is their portal now, so they open here */
  else if(/^#my\b/i.test(h)){
    var t=/[?&]add=([a-f0-9]{40,64})/i.exec(h);
    location.replace('/?view='+(/tab=account/.test(h)?'account':'projects'+(t?'&save='+t[1].toLowerCase():'')));
  }
  else if(/^#(pros|find-a-pro)\b/i.test(h)){
    var g=function(k){var x=new RegExp('[?&]'+k+'=([^&]*)').exec(h);return x?x[1]:'';},n=g('zip')||g('loc');
    location.replace(g('pro')?'/?id='+g('pro'):'/?'+(g('q')?'s='+g('q')+'&':'')+'near='+n);
  }
}catch(e){}})();
</script>
"""

STANDINS = r"""<script>
/* Stand-ins for the few app pieces the marketing code uses (tools/build-home.py) */
var BP_URL="https://ttzwzouhiwdwamuimhpo.supabase.co";
var BP_ANON="__ANON__";
function bpSyncLock(){var open=document.querySelector('.modal-ov.open');document.body.style.overflow=open?'hidden':'';}
window.bpSyncLock=bpSyncLock;
window.addEventListener('pageshow',bpSyncLock);
function bpOpenPortal(){location.href='/app.html?portal=1';}
window.bpOpenPortal=bpOpenPortal;
</script>
"""


def strip_notes(s):
    """the notes to ourselves stay in site/market.html: the page people download goes without them"""
    s = re.sub(r'<!--(?!\[if).*?-->\n?', '', s, flags=re.S)
    keep = lambda m: '' if '`' not in m.group(0) else m.group(0)
    return re.sub(r'^[ \t]*/\*(?:(?!\*/).)*\*/[ \t]*\n', keep, s, flags=re.S | re.M)


def build():
    s = io.open(SRC, encoding='utf-8').read()
    anon = re.search(r'var BP_ANON="([^"]+)"', s).group(1)
    n = s.count('<!--app-only-->')
    assert n and n == s.count('<!--/app-only-->'), 'app-only markers are unbalanced in app.html'
    s = re.sub(r'<!--app-only-->.*?<!--/app-only-->\n?', '', s, flags=re.S)
    assert 'id="bpx"' not in s and 'CLIENT PORTAL ====' not in s, 'app code is still in the homepage'
    head = '<head>\n'
    assert head in s
    s = s.replace(head, head + FORWARD, 1)
    # the stand-ins go right before the first marketing script that needs them
    k = s.index('<script>\n/* ---- basics ---- */')
    s = s[:k] + STANDINS.replace('__ANON__', anon) + s[k:]
    # Coming soon (2026-11-29): while site/COMING_SOON exists, the homepage is
    # site/coming-soon.html (customer and sign-in links still go on to the app),
    # and the full homepage is kept at /preview.html, out of search results.
    # The website (2026-12-10): homeowners search for contractors on site/market.html, which is now the
    # homepage. The contractor homepage is kept at /preview.html (noindex) as before.
    market = os.path.join(ROOT, 'site', 'market.html')
    if os.path.exists(market):
        # the contractor homepage in the site's mint colors (tools/mintify.py): recolored copies of its stylesheets
        mintify = runpy.run_path(os.path.join(ROOT, 'tools', 'mintify.py'))['mint']
        for name in ('site', 'present'):
            css = io.open(os.path.join(ROOT, 'site', name + '.css'), encoding='utf-8').read()
            io.open(os.path.join(ROOT, 'site', name + '.mint.css'), 'w', encoding='utf-8').write(
                '/* generated by tools/build-home.py from site/%s.css with tools/mintify.py: edit that file, not this one */\n' % name + mintify(css))
        s_site = s
        s = mintify(s.replace('href="site/site.css?', 'href="site/site.mint.css?').replace('href="site/present.css?', 'href="site/present.mint.css?'))
        assert 'site.mint.css' in s and 'present.mint.css' in s
        s = s.replace('</head>', MINT_EXTRA + '<style>\n' + io.open(os.path.join(ROOT, 'site', 'contractors-clean.css'), encoding='utf-8').read() + '</style>\n</head>', 1)
        full = s.replace('<head>\n', '<head>\n<meta name="robots" content="noindex">\n', 1)
        io.open(os.path.join(ROOT, 'preview.html'), 'w', encoding='utf-8').write(full)
        # For contractors (2026-12-14, owner: "our old site with the cube ... for contractors put it here. No like
        # literally i wanted the whole site to be here"): /contractors.html is the whole contractor homepage, for
        # search engines too. "Find a pro" goes to the homeowner search, and the hero is #top, not #home (a reload
        # on #home would be sent on to the app as a customer link).
        ctr = s
        for a, b in (('<link rel="canonical" href="https://builderpro-os.com/">', '<link rel="canonical" href="https://builderpro-os.com/contractors.html">'),
                     ('<title>BuilderPro. Simple software for growing contractors.</title>', '<title>BuilderPro for contractors. Simple software for growing contractors.</title>'),
                     ('href="/app.html#pros"', 'href="/"'), ('id="home"', 'id="top"'), ('href="#home"', 'href="#top"')):
            assert a in ctr, a
            ctr = ctr.replace(a, b)
        io.open(os.path.join(ROOT, 'contractors.html'), 'w', encoding='utf-8').write(ctr)
        s = s_site
        page = strip_notes(io.open(market, encoding='utf-8').read())
        assert '<head>\n' in page and "BP_ANON = '__ANON__'" in page
        s = page.replace('<head>\n', '<head>\n' + FORWARD, 1).replace("BP_ANON = '__ANON__'", "BP_ANON = '%s'" % anon, 1)
        # photo and video slots (2026-12-11): every file in assets/market/media/ fills the slot named
        # after it (trade-roofing.jpg -> 'trade-roofing'; home-film.poster.jpg -> 'home-film.poster')
        mdir = os.path.join(ROOT, 'assets', 'market', 'media')
        got = {}
        if os.path.isdir(mdir):
            for f in sorted(os.listdir(mdir)):
                stem, ext = os.path.splitext(f)
                if ext.lower() in ('.jpg', '.jpeg', '.png', '.webp', '.avif', '.mp4', '.webm', '.mov') and re.match(r'^[a-z0-9.-]+$', stem):
                    got[stem] = '/assets/market/media/' + f
        assert 'var MEDIA = {}/*media*/;' in s
        s = s.replace('var MEDIA = {}/*media*/;', 'var MEDIA = %s;' % json.dumps(got, separators=(',', ':')), 1)
        print('website photo/video slots filled: %d' % len(got))
        # "Popular in California" links to the city pages (tools/build-pages.py writes the list)
        pop = os.path.join(ROOT, 'assets', 'market', 'pop.json')
        links = json.load(io.open(pop, encoding='utf-8')) if os.path.exists(pop) else []
        assert 'var POP = []/*pop*/;' in s
        s = s.replace('var POP = []/*pop*/;', 'var POP = %s;' % json.dumps(links, separators=(',', ':')), 1)
        # the homepage's default search, built in (tools/snap-home.py writes it), so pros show the moment it opens
        snap = os.path.join(ROOT, 'assets', 'market', 'home-snap.json')
        hs = json.dumps(json.load(io.open(snap, encoding='utf-8')), separators=(',', ':')).replace('</', '<\\/') if os.path.exists(snap) else 'null'
        assert 'var HOME_SNAP = null/*home*/;' in s
        s = s.replace('var HOME_SNAP = null/*home*/;', 'var HOME_SNAP = %s;' % hs, 1)
        print('index.html: the contractor search (site/market.html); contractor homepage kept at preview.html')
        # the contractor check's own page (2026-12-17): the same app, opened on its check view, with its own head
        chk = s
        for a, b in (('<title>BuilderPro · Find a licensed contractor near you</title>', '<title>Check a contractor: free California license check · BuilderPro</title>'),
                     ('<link rel="canonical" href="https://builderpro-os.com/">', '<link rel="canonical" href="https://builderpro-os.com/check.html">'),
                     ('<meta property="og:url" content="https://builderpro-os.com/">', '<meta property="og:url" content="https://builderpro-os.com/check.html">'),
                     ('<meta property="og:title" content="BuilderPro · Find a licensed contractor near you">', '<meta property="og:title" content="Check a contractor: free California license check · BuilderPro">'),
                     ('<meta property="og:image" content="https://builderpro-os.com/assets/og/default.png">', '<meta property="og:image" content="https://builderpro-os.com/assets/og/h-check.jpg">')):
            assert chk.count(a) == 1, a
            chk = chk.replace(a, b)
        chk, n_d = re.subn(r'<meta name="description" content="[^"]*">', '<meta name="description" content="Check any California contractor before you hire: license status, workers\' comp, bond, permits and state board action in one free report. Search by name or license number.">', chk, count=1)
        chk, n_o = re.subn(r'<meta property="og:description" content="[^"]*">', '<meta property="og:description" content="Free report on any California contractor: license, insurance, bond and permit history from public records.">', chk, count=1)
        assert n_d == 1 and n_o == 1
        # what people ask about checking a contractor: in the page itself, so search engines that don't run scripts read it too
        more = io.open(os.path.join(ROOT, 'site', 'check-more.html'), encoding='utf-8').read()
        qa = re.findall(r'<details><summary>(.*?)</summary><p>(.*?)</p></details>', more, re.S); assert len(qa) >= 5
        plain = lambda t: re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', t)).replace('&amp;', '&').strip()
        url = 'https://builderpro-os.com/check.html'
        graph = [{'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'BuilderPro', 'item': 'https://builderpro-os.com/'}, {'@type': 'ListItem', 'position': 2, 'name': 'Check a contractor', 'item': url}]},
                 {'@type': 'WebApplication', 'name': 'Contractor check', 'url': url, 'applicationCategory': 'UtilitiesApplication', 'operatingSystem': 'Web', 'isAccessibleForFree': True, 'areaServed': 'California, United States',
                  'description': 'Free report on any California contractor: license, workers\' comp, bond, permits and state board action.', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'},
                  'publisher': {'@type': 'Organization', 'name': 'BuilderPro', 'url': 'https://builderpro-os.com/'}},
                 {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': plain(q), 'acceptedAnswer': {'@type': 'Answer', 'text': plain(a)}} for q, a in qa]}]
        assert chk.count('<footer class="ft">') == 1
        chk = chk.replace('<footer class="ft">', more + '<footer class="ft">').replace('</head>', '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@graph': graph}, ensure_ascii=False, separators=(',', ':')) + '</script>\n</head>', 1)
        io.open(os.path.join(ROOT, 'check.html'), 'w', encoding='utf-8').write(chk)
    elif os.path.exists(os.path.join(ROOT, 'site', 'COMING_SOON')):
        full = s.replace('<head>\n', '<head>\n<meta name="robots" content="noindex">\n', 1)
        io.open(os.path.join(ROOT, 'preview.html'), 'w', encoding='utf-8').write(full)
        soon = io.open(os.path.join(ROOT, 'site', 'coming-soon.html'), encoding='utf-8').read()
        assert '<head>\n' in soon
        s = soon.replace('<head>\n', '<head>\n' + FORWARD, 1)
        print('index.html: COMING SOON page (full homepage kept at preview.html)')
    elif os.path.exists(os.path.join(ROOT, 'preview.html')):
        os.remove(os.path.join(ROOT, 'preview.html'))
    io.open(OUT, 'w', encoding='utf-8').write(s)
    return n, len(s)


if __name__ == '__main__':
    n, size = build()
    print('index.html: %d app-only regions removed, %d KB' % (n, size // 1024))
