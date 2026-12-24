"""One accent (owner, 2026-12-24: "make the software color theme consistent, every section").

The app had 267 shades of blue next to the brand mint. This turns every one into the green of the same
lightness, in app.html and portal/*, light and dark. Greys, the ink, red, amber and other companies'
logo colours stay. Safe to run again:  python3 tools/mintcolors.py [--dry]
"""
import colorsys, glob, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = [os.path.join(ROOT, 'app.html')] + sorted(glob.glob(os.path.join(ROOT, 'portal', '*.css')) + glob.glob(os.path.join(ROOT, 'portal', '*.js')))
FILES = [f for f in FILES if not f.endswith('portal/app.css')]          # rebuilt from the rest
KEEP = {'#4285f4', '#1877f2', '#0866ff', '#1a73e8', '#635bff', '#006aff'}  # Google, Facebook, Stripe...
FIXED = {'#001530': '#1F2125'}
# lines that offer a choice of colours, or draw a sky, keep their blue
SKIP = re.compile(r'PJ_COLORS=|var COLORS = \[\[|keep-blue')

def lum(r, g, b):
    f = lambda c: c / 12.92 if c <= .03928 else ((c + .055) / 1.055) ** 2.4
    return .2126 * f(r) + .7152 * f(g) + .0722 * f(b)

def green(r, g, b):
    """the same lightness to the eye, in the brand's green"""
    h, l, s = colorsys.rgb_to_hls(r, g, b); hue = h * 360
    if not 196 <= hue <= 268: return None
    if s < (.5 if l > .85 else .34) or l < .1: return None
    want = lum(r, g, b); sat = .5 if l > .85 else .84 if l < .62 else .46
    lo, hi = 0., 1.
    for _ in range(24):
        m = (lo + hi) / 2
        if lum(*colorsys.hls_to_rgb(162 / 360, m, sat)) < want: lo = m
        else: hi = m
    return colorsys.hls_to_rgb(162 / 360, (lo + hi) / 2, sat)

def fix(src):
    n = [0]
    def hx(m):
        k = m.group(0).lower()
        if k in KEEP: return m.group(0)
        if k in FIXED: n[0] += 1; return FIXED[k]
        t = green(*[int(k[i:i + 2], 16) / 255 for i in (1, 3, 5)])
        if not t: return m.group(0)
        n[0] += 1; return '#%02X%02X%02X' % tuple(round(x * 255) for x in t)
    def rg(m):
        c = [int(m.group(i)) for i in (2, 3, 4)]
        if c == [0, 21, 48]: n[0] += 1; return m.group(1) + '31,33,37'
        if max(c) > 255: return m.group(0)
        t = green(*[x / 255 for x in c])
        if not t: return m.group(0)
        n[0] += 1; return m.group(1) + ','.join(str(round(x * 255)) for x in t)
    out = []
    for line in src.split('\n'):
        if not SKIP.search(line):
            line = re.sub(r'#[0-9a-fA-F]{6}(?![0-9a-fA-F\w])', hx, line)
            line = re.sub(r'(rgba?\(\s*)(\d+)\s*,\s*(\d+)\s*,\s*(\d+)', rg, line)
        out.append(line)
    return '\n'.join(out), n[0]

if __name__ == '__main__':
    tot = 0
    for f in FILES:
        s = open(f, encoding='utf-8').read(); o, n = fix(s); tot += n
        if n and '--dry' not in sys.argv: open(f, 'w', encoding='utf-8').write(o)
    print('changed', tot)
