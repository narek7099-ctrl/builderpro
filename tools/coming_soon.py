#!/usr/bin/env python3
"""Coming soon (2026-11-29): forward the marketing pages to the homepage.

While site/COMING_SOON exists, every marketing page at the top of the site
(trade pages, calculators, comparisons, help) gets one marked line first in
its <head> that sends the visitor to / (the coming-soon page). Remove the flag
file and run site/assemble.py: the line comes out again and every page is
back as it was. Pages that must keep working are left alone: the app, sign-up,
legal pages (stores and payment companies link to them), the offline page and
internal tools. Run by site/assemble.py after tools/seo.py.
"""
import glob, io, os, re, runpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ON = os.path.exists(os.path.join(ROOT, 'site', 'COMING_SOON'))
KEEP = {'index.html', 'app.html', 'preview.html', 'signup.html', 'privacy.html', 'terms.html', 'data-deletion.html',
        'offline.html', 'doc.html', 'command.html', 'web-os.html', 'test-ai.html', 'test-system.html',
        # the website's contractor pages (2026-12-12, tools/build-pages.py) are live
        'contractors.html', 'contractors-how-it-works.html', 'contractors-pricing.html',
        # the contractor check's own page (2026-12-17, tools/build-home.py)
        'check.html'}
LINE = '<script data-soon>/* coming soon: tools/coming_soon.py */location.replace("/")</script>\n'
MARK = re.compile(r'<script data-soon>.*?</script>\n?')


def green(s):
    """the site's green in place of the old blue (tools/mintify.py), for the marketing pages and their nav stylesheet"""
    return runpy.run_path(os.path.join(ROOT, 'tools', 'mintify.py'))['mint'](s)


def run():
    changed = 0
    for f in sorted(glob.glob(os.path.join(ROOT, '*.html'))):
        name = os.path.basename(f)
        if name in KEEP:
            continue
        s = io.open(f, encoding='utf-8').read()
        t = MARK.sub('', s)
        if ON:
            m = re.search(r'<head[^>]*>\n?', t)
            if not m:
                continue
            t = t[:m.end()] + LINE + t[m.end():]
        if 'mkt-nav.css' in t: t = green(t)
        if t != s:
            io.open(f, 'w', encoding='utf-8').write(t)
            changed += 1
    return changed


if __name__ == '__main__':
    print('coming soon %s: %d marketing pages updated' % ('ON' if ON else 'off', run()))
