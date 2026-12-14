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
import io, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'app.html')
OUT = os.path.join(ROOT, 'index.html')

# Kept in step with what the app reads: the query keys and hash routes below.
FORWARD = r"""<script>
/* Built by tools/build-home.py from app.html: the homepage is app.html without
   the app. Addresses that belong to the app go on to it, keeping the rest of
   the address (customer links, sign-in links, the store app). */
(function(){try{
  var q=location.search,h=location.hash;
  if(/[?&](portal|app|aiteam|connected|mail|mailstart|google|add|found|pro|bpframe)=|[?&]source=(app|pwa)\b/i.test(q)
    ||/^#(home|est|sign|pay|inv|my|pros|find-a-pro|payouts|qb)\b/i.test(h)
    ||/[#&](sign|est|home|pay|inv|access_token|error|error_code)=|[#&]type=(recovery|invite|signup|magiclink)/i.test(h))
    location.replace('/app.html'+q+h);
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
        full = s.replace('<head>\n', '<head>\n<meta name="robots" content="noindex">\n', 1)
        io.open(os.path.join(ROOT, 'preview.html'), 'w', encoding='utf-8').write(full)
        # For contractors (2026-12-14, owner: "our old site with the cube ... for contractors put it here. No like
        # literally i wanted the whole site to be here"): /contractors.html is the whole contractor homepage, for
        # search engines too. "Find a pro" goes to the homeowner search, and the hero is #top, not #home (a reload
        # on #home would be sent on to the app as a customer link).
        ctr = s
        for a, b in (('<link rel="canonical" href="https://builderpro-os.com/">', '<link rel="canonical" href="https://builderpro-os.com/contractors.html">'),
                     ('<title>BuilderPro OS. Simple software for growing contractors.</title>', '<title>BuilderPro for contractors. Simple software for growing contractors.</title>'),
                     ('href="/app.html#pros"', 'href="/"'), ('id="home"', 'id="top"'), ('href="#home"', 'href="#top"')):
            assert a in ctr, a
            ctr = ctr.replace(a, b)
        io.open(os.path.join(ROOT, 'contractors.html'), 'w', encoding='utf-8').write(ctr)
        page = io.open(market, encoding='utf-8').read()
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
