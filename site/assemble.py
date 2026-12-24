#!/usr/bin/env python3
"""Splice the marketing site into app.html, then make the homepage. Re-runnable.

app.html also carries the estimator, the model sites, the plan modal, the
Lisa chat and the whole portal. Those are left byte-for-byte. Only two
regions are replaced, each bracketed by markers once this has run once:

  <!-- site:top -->    ... <!-- /site:top -->     nav, menu, drawer, hero .. Lisa
  <!-- site:bottom --> ... <!-- /site:bottom -->  pricing .. footer, </main>

On a file that has never been spliced, the legacy anchors are used instead
(the skip link .. <section id="estimator">, and the pricing section .. </main>).
The plan modal inside the bottom region is carried forward unchanged.

The head gets the fonts, site.css and present.css; the scripts are the vendored
GSAP, site.js and present.js (the presentation-style scrolling and new nav; no
Lenis). The version query on site assets is bumped every run so browsers fetch
the new files.
"""
import re, sys, pathlib, datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'app.html'   # the app; the homepage (index.html) is made from it below
SITE = ROOT / 'site'
VER = datetime.date.today().strftime('%Y%m%d') + ('-' + sys.argv[1] if len(sys.argv) > 1 else '')

html = SRC.read_text(encoding='utf-8')

def region(s, start, end, incl_end):
    i = s.index(start)
    j = s.index(end, i) + (len(end) if incl_end else 0)
    return i, j

# ---------- top ----------
if '<!-- site:top -->' in html:
    a, b = region(html, '<!-- site:top -->', '<!-- /site:top -->', True)
else:
    a, b = region(html, '<a class="dl-skip"', '<section id="estimator">', False)
top = (SITE / 'body-top.html').read_text(encoding='utf-8').rstrip('\n')
html = html[:a] + top + '\n' + html[b:].lstrip('\n')

# ---------- bottom ----------
if '<!-- site:bottom -->' in html:
    a, b = region(html, '<!-- site:bottom -->', '<!-- /site:bottom -->', True)
else:
    a = html.index('<section id="pricing"')
    a = html.rindex('<!-- ===== PRICING ===== -->', 0, a)
    b = html.index('</main>', a) + len('</main>')
old = html[a:b]
m = re.search(r'<!-- plan modal -->.*?</div>\n</div>', old, flags=re.S)
assert m, 'plan modal not found in the bottom region'
bottom = (SITE / 'body-bottom.html').read_text(encoding='utf-8').rstrip('\n').replace('__PLAN_MODAL__', m.group(0))
html = html[:a] + bottom + html[b:]

# ---------- head ----------
# the app's own typeface on the website too (2026-12-23); this link sits outside the app-only parts, so index.html keeps it
fontshare = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700;800&display=swap">'
if fontshare not in html:
    k = html.index('<link href="https://fonts.googleapis.com/css2?family=Geist')
    html = html[:k] + fontshare + '\n' + html[k:]
html = re.sub(r'<link rel="stylesheet" href="site/site\.css(\?v=[^"]*)?">(\n<link rel="stylesheet" href="site/present\.css[^"]*">)?',
              '<link rel="stylesheet" href="site/site.css?v=%s">\n<link rel="stylesheet" href="site/present.css?v=%s">' % (VER, VER), html, count=1)
html = re.sub(r'\{"imports":\{"three":"\./site/vendor/three\.module\.min\.js(\?v=[^"]*)?"\}\}',
              '{"imports":{"three":"./site/vendor/three.module.min.js?v=%s"}}' % VER, html, count=1)

# ---------- scripts ----------
# no Lenis: site/present.js moves the page one slide at a time itself
scripts = ''.join('<script src="site/vendor/%s?v=%s"></script>\n' % (f, VER) for f in ('gsap.min.js', 'ScrollTrigger.min.js', 'SplitText.min.js'))
scripts += '<script src="site/site.js?v=%s"></script>\n' % VER
scripts += '<script src="site/present.js?v=%s"></script>\n' % VER
html = re.sub(r'(<script src="site/vendor/(lenis|gsap|ScrollTrigger|SplitText)\.min\.js[^"]*"></script>\n)+<script src="site/site\.js[^"]*"></script>\n(<script src="site/present\.js[^"]*"></script>\n)?', scripts, html, count=1)
assert 'site/site.js?v=' + VER in html, 'script block not found'

# the hero module import in site.js carries its own version query
js = SITE / 'site.js'
js.write_text(re.sub(r"'\./hero3d\.js(\?v=[^']*)?'", "'./hero3d.js?v=%s'" % VER, js.read_text(encoding='utf-8')), encoding='utf-8')

# ---------- portal styles: one file (2026-11-24) ----------
# The portal's 31 stylesheets load as one file, portal/app.css, built here from the
# list in portal/css-bundle.txt in the same order (so the cascade is unchanged).
# Edit the separate files as before; this rebuilds the bundle and its version.
import hashlib
LIST = ROOT / 'portal' / 'css-bundle.txt'
link_re = re.compile(r'<link rel="stylesheet" href="(portal/[a-z0-9-]+\.css)(\?v=[^"]*)?">\n?')
if not LIST.exists():
    files = [m.group(1) for m in link_re.finditer(html)]
    assert files, 'no portal stylesheet links found'
    LIST.write_text('# portal stylesheets, in load order, bundled into portal/app.css by site/assemble.py\n' + '\n'.join(files) + '\n', encoding='utf-8')
    first = link_re.search(html).start()
    html = link_re.sub('', html)
    html = html[:first] + '<link rel="stylesheet" href="portal/app.css" data-bundle>\n' + html[first:]
files = [l.strip() for l in LIST.read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')]
def squeeze(css):
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)          # comments
    css = re.sub(r'\s+', ' ', css)                          # runs of spaces and newlines
    css = re.sub(r'\s*([{};])\s*', r'\1', css)              # around braces and semicolons
    return css.strip()
parts = []
for f in files:
    src = (ROOT / f).read_text(encoding='utf-8')
    # '@top' (portal/pjs.css) is a long #bpx chain, so a fresh stylesheet can win over the old stacked ones
    src = re.sub(r'@top(?=[\s.:#\[])', '#bpx' * 18, src)
    # '@al' (portal/applook.css): a longer chain in the app layout only; .al-x keeps tools/corners.py off it
    src = re.sub(r'@al(?=[\s.:#\[])', '#bpx' * 22 + '.bp-m:not(.al-x)', src)
    # '@dk' (portal/deskapp.css): the same, for the computer layout only
    src = re.sub(r'@dk(?=[\s.:#\[])', '#bpx' * 22 + ':not(.bp-m):not(.al-x)', src)
    # '@uf' (portal/unify.css): the last word, computer and phone alike
    src = re.sub(r'@uf(?=[\s.:#\[>])', '#bpx' * 26, src)
    parts.append('/* ' + f + ' */\n' + squeeze(src))
bundle = '\n'.join(parts) + '\n'
# sharp corners unless Settings -> Appearance says Rounded (tools/corners.py)
import sys as _sys; _sys.path.insert(0, str(ROOT / 'tools')); import corners as _corners
bundle += _corners.build(bundle + '\n'.join(re.findall(r'<style[^>]*>(.*?)</style>', html, flags=re.S)))
# a few things stay rounded in the sharp look (portal/corners-keep.css): the dashboard's buttons and the switches
_keep = (ROOT / 'portal' / 'corners-keep.css').read_text(encoding='utf-8')
bundle += '/* portal/corners-keep.css */\n' + squeeze(_keep.replace('@keep', _corners.NOT + ' ' + '#bpx' * 20)) + '\n'
(ROOT / 'portal' / 'app.css').write_text(bundle, encoding='utf-8')
h = hashlib.sha1(bundle.encode('utf-8')).hexdigest()[:10]
html, n = re.subn(r'<link rel="stylesheet" href="portal/app\.css(\?v=[^"]*)?" data-bundle>', '<link rel="stylesheet" href="portal/app.css?v=%s" data-bundle>' % h, html)
assert n == 1, 'bundle link not found'
print('portal styles:', len(files), 'files ->', len(bundle), 'bytes, version', h)

SRC.write_text(html, encoding='utf-8')
print('assembled:', len(html), 'bytes, version', VER)

# the homepage is app.html without the app, then the search and sharing tags
import runpy
runpy.run_path(str(ROOT / 'tools' / 'build-pages.py'), run_name='__main__')   # contractor + city pages, and the homepage's city links
runpy.run_path(str(ROOT / 'tools' / 'build-home.py'), run_name='__main__')
runpy.run_path(str(ROOT / 'tools' / 'seo.py'), run_name='__main__')
runpy.run_path(str(ROOT / 'tools' / 'coming_soon.py'), run_name='__main__')
