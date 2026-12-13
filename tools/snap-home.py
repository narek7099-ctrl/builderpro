#!/usr/bin/env python3
"""Snapshot of the homepage's default search (every trade near Los Angeles), so the homepage shows
pros the moment it opens instead of waiting on the search server. The page still asks the server in the
background and swaps in anything newer. Re-run before a ship to keep it fresh:  python3 tools/snap-home.py
Writes assets/market/home-snap.json (build-home.py puts it in the page)."""
import json, os, re, ssl, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, 'app.html'), encoding='utf-8').read()
anon = re.search(r'var BP_ANON="([^"]+)"', src).group(1)
url = re.search(r"https://[a-z0-9]+\.supabase\.co", open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()).group(0)
body = json.dumps({'op': 'search', 'q': '', 'loc': 'Los Angeles', 'many': True}).encode()
req = urllib.request.Request(url + '/functions/v1/pros', data=body, method='POST',
                             headers={'Content-Type': 'application/json', 'apikey': anon, 'Authorization': 'Bearer ' + anon})
ca = '/root/.ccr/ca-bundle.crt'
ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
d = json.loads(urllib.request.urlopen(req, timeout=30, context=ctx).read())
assert d.get('ok') and (d.get('pros') or d.get('licensed')), 'search failed: %r' % str(d)[:200]
out = {'ok': True, 'pros': d.get('pros') or [], 'licensed': d.get('licensed') or []}
json.dump(out, open(os.path.join(ROOT, 'assets', 'market', 'home-snap.json'), 'w'), separators=(',', ':'))
print('home snapshot: %d BuilderPro pros, %d licensed' % (len(out['pros']), len(out['licensed'])))
