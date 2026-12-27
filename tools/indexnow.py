#!/usr/bin/env python3
"""Tell Bing, DuckDuckGo, Yahoo and the others that use IndexNow which pages exist or changed.
Free, no account: the key is the name of a text file at the top of the site (public on purpose).
  python3 tools/indexnow.py            every page in the sitemaps
  python3 tools/indexnow.py --changed  only pages changed in the last commit on main
Run it after the pages are live."""
import glob, json, os, re, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOST = 'builderpro-os.com'
key = next(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(ROOT, '*.txt')) if re.fullmatch(r'[0-9a-f]{32}\.txt', os.path.basename(f)))
urls = []
for f in sorted(glob.glob(os.path.join(ROOT, 'sitemap-*.xml'))):
    urls += re.findall(r'<loc>([^<]+)</loc>', open(f, encoding='utf-8').read())
if '--changed' in sys.argv:
    out = subprocess.run(['git', 'diff', '--name-only', 'origin/main~1', 'origin/main'], cwd=ROOT, capture_output=True, text=True).stdout.split()
    want = set('https://%s/%s' % (HOST, re.sub(r'index\.html$', '', p)) for p in out if p.endswith('.html'))
    want.add('https://%s/' % HOST) if 'index.html' in out else None
    urls = [u for u in urls if u in want]
print(len(urls), 'pages')
for i in range(0, len(urls), 10000):
    body = json.dumps({'host': HOST, 'key': key, 'keyLocation': 'https://%s/%s.txt' % (HOST, key), 'urlList': urls[i:i + 10000]}).encode()
    req = urllib.request.Request('https://api.indexnow.org/indexnow', data=body, headers={'Content-Type': 'application/json; charset=utf-8'})
    try: print(i, urllib.request.urlopen(req, timeout=60).status)
    except Exception as e: print(i, 'failed', getattr(e, 'code', ''), e)
