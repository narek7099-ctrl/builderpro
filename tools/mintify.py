#!/usr/bin/env python3
"""The contractor homepage in the site's new colors (2026-12-14, owner: "make the website less full of blue and
more of the new theme"). The contractor homepage shares site/site.css and site/present.css with app.html, so
instead of changing those, tools/build-home.py writes recolored copies (site/site.mint.css, site/present.mint.css)
and points /contractors.html and /preview.html at them. The app keeps its own colors.

The recolor: every saturated blue becomes the same shade of the site's mint green (every blue hue becomes the mint's hue,
163; alpha stays, mid tones get darker so the green isn't neon), and the dark navy used for text and the dark buttons becomes the site's
neutral ink. Greys stay greys.
"""
import colorsys, re

HEX = re.compile(r'#([0-9a-fA-F]{6})\b')
RGB = re.compile(r'rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*[0-9.]+\s*)?\)')
INK = (22, 25, 29)
GREEN = 163 / 360.0   # the hue of the site's mint (#16C79A, #0B8A69)


def remap(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r / 255.0, g / 255.0, b / 255.0)
    if not (195 / 360.0 <= h <= 240 / 360.0) or s < 0.4:
        return None
    if l < 0.2:   # navy: text, dark buttons, shadows
        return INK
    # green looks far brighter than blue at the same lightness: mid tones go darker (#006fff -> about the
    # site's #0B8A69), pale tints stay pale
    l2 = l if l >= 0.8 else l * 0.6 if l <= 0.5 else l * (0.6 + 0.4 * (l - 0.5) / 0.3)
    r2, g2, b2 = colorsys.hls_to_rgb(GREEN, l2, min(1.0, s * 0.85))
    return tuple(int(round(x * 255)) for x in (r2, g2, b2))


def mint(css):
    def hx(m):
        v = m.group(1); c = remap(int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16))
        return m.group(0) if c is None else '#%02x%02x%02x' % c
    def rg(m):
        c = remap(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if c is None: return m.group(0)
        a = m.group(4)
        return ('rgba(%d,%d,%d%s)' % (c + (a.replace(' ', ''),))) if a else 'rgb(%d,%d,%d)' % c
    return RGB.sub(rg, HEX.sub(hx, css))


if __name__ == '__main__':
    for t in ('#006fff', '#003db8', '#b4d2f9', '#e6f0ff', '#001530', 'rgba(0,111,255,.10)', 'rgba(0,21,48,.06)', 'rgba(41,115,211,.1)', '#edf2f6', '#6b7a90'):
        print(t, '->', mint(t))
