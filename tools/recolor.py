"""Palette B (owner, 2026-12-04: "it looks too vibe coded, stray away from basic colors").

One pass over the app's own colors (app.html, portal/*.css, portal/*.js), by rule:
  - cool light greys (the blue-grey #eef1f5 family)  -> warm greys at the same lightness
  - light blue tints (#e6f0ff, #ebf4ff ...)           -> calm cobalt tints
  - bright blues (#006fff, #0970f7, #2563eb ...)      -> calm cobalt #2456D3 family
  - mint (#16C79A and its shades)                     -> a deeper mint #139E7C family
  - the navy inks (#001530, #0f1729, #101828)         -> one navy ink #0E1B2E
  - black shadows rgba(0,0,0,a)                        -> navy-tinted rgba(14,27,46,a)
Main buttons go navy in portal/palette.css. Run once:  python3 tools/recolor.py [--dry]
"""
import colorsys, glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = [os.path.join(ROOT, 'app.html')] + sorted(glob.glob(os.path.join(ROOT, 'portal', '*.css')) + glob.glob(os.path.join(ROOT, 'portal', '*.js')))
FILES = [f for f in FILES if not f.endswith(('portal/app.css', 'portal/palette.css'))]   # app.css is rebuilt from the rest

FIXED = {'#001530': '#0E1B2E', '#0f1729': '#0E1B2E', '#101828': '#0E1B2E', '#0b1526': '#0E1B2E', '#0f1a2b': '#0E1B2E',
         '#dc2626': '#B54A3C'}   # the one red (avatars, errors) toned down to brick


def hexs(r, g, b): return '#%02X%02X%02X' % tuple(max(0, min(255, round(x * 255))) for x in (r, g, b))


def remap(h):
    k = h.lower()
    if k in FIXED: return FIXED[k]
    r, g, b = [int(k[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    hu, l, s = colorsys.rgb_to_hls(r, g, b); deg = hu * 360
    if s < 0.04: return None                                           # true greys, white, black
    if l >= 0.80 and s < 0.55 and 190 <= deg <= 240:                   # cool light grey -> warm grey
        return hexs(*colorsys.hls_to_rgb(42 / 360, l, 0.24 if l > 0.93 else 0.15))
    if l >= 0.80 and s >= 0.55 and 200 <= deg <= 232:                  # light blue tint -> cobalt tint
        return hexs(*colorsys.hls_to_rgb(223 / 360, l, 0.66))
    if 0.32 <= l < 0.80 and s >= 0.75 and 200 <= deg <= 232:           # bright blue -> calm cobalt
        return hexs(*colorsys.hls_to_rgb(223 / 360, l * 0.96, 0.71))
    if 0.30 <= l < 0.60 and s >= 0.6 and 150 <= deg <= 172:            # mint -> deeper mint
        return hexs(*colorsys.hls_to_rgb(165 / 360, l * 0.82, min(s, 0.79)))
    return None


HEX = re.compile(r'#[0-9a-fA-F]{6}(?![0-9a-fA-F\w])')
SHADOW = re.compile(r'rgba\(\s*0\s*,\s*0\s*,\s*0\s*,')
BLUE = re.compile(r'rgba\(\s*0\s*,\s*111\s*,\s*255\s*,')
MINT = re.compile(r'rgba\(\s*22\s*,\s*199\s*,\s*154\s*,')


def run(dry):
    total = 0; seen = {}
    for f in FILES:
        src = open(f, encoding='utf-8').read()
        def sub(m):
            n = remap(m.group(0))
            if n: seen[m.group(0).lower()] = n
            return n or m.group(0)
        out = HEX.sub(sub, src)
        out = SHADOW.sub('rgba(14,27,46,', out)
        out = BLUE.sub('rgba(36,86,211,', out)
        out = MINT.sub('rgba(19,158,124,', out)
        if out != src:
            total += 1
            if not dry: open(f, 'w', encoding='utf-8').write(out)
    print(('would change' if dry else 'changed'), total, 'files;', len(seen), 'colors remapped')
    return seen


if __name__ == '__main__':
    s = run('--dry' in sys.argv)
    if '--dry' in sys.argv:
        for a, b in sorted(s.items())[:400]: print(a, '->', b)
