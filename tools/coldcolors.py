"""The old blue theme, turned into the cold theme (2026-12-09).

Most of the portal's stylesheets were written for the blue theme and the cold
theme sits on top of them. Whatever slipped through (a hover, a focus ring, a
dark-mode rule, a rarely seen screen) still showed blue. site/assemble.py runs
recolor() over the bundled styles and recolor_page() over app.html, so every
saturated blue becomes the matching mint or cold neutral:

  strong blues (the old accent)      -> mint #16C79A
  ... used as text                   -> dark mint #0F8A6C (light mint #3FD9B0 in dark mode)
  dark blues (links, text)           -> dark mint #0F8A6C / #0B6E56
  navy ink                           -> dark cold gray #1F2125
  light blues                        -> the same lightness in mint
  near-white blue tints              -> cold neutral of the same lightness
  see-through dark blues (shadows)   -> see-through #1D1F23
  white text on a fill that was blue -> #1F2125, like the app's mint buttons

Blue also stood for "needs attention" (warnings, late, behind, failed), since
the app shows no red. Those must not turn mint, the color for good, so a blue
whose rule, variable or nearby code names a warning becomes slate instead:
#5B6472 (text #41474E; #AEB6C2 in dark mode).

Slate grays (#64748B, #98A2B3, ...) are cool but barely saturated; they stay.
Other companies' brand blues stay as they are.
"""
import colorsys
import re

KEEP = {'4285F4', '1877F2', '0A66C2', '1DA1F2', '0077B5'}
TEXT_PROPS = {'color', '-webkit-text-fill-color', 'caret-color', 'text-decoration-color'}

def _blue(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    return 195 <= h * 360 <= 255 and s >= 0.35 and l > 0.08, h, l, s

WARN = re.compile(r'warn|\berr|[-._]err|\bbad|[-._]bad|[-._]late\b|amber|overdue|danger|fail|alert|risk|[-._]red\b|behind|stale', re.I)

def _map(r, g, b, alpha, text=False, dark=False, warn=False):
    ok, h, l, s = _blue(r, g, b)
    if not ok:
        return None
    if alpha is not None and alpha < 1 and l < 0.42 and not text:
        return (29, 31, 35)                                  # a shadow
    if warn and l <= 0.88:
        if alpha is not None and alpha < 1:
            return (91, 100, 114)
        if text:
            return (174, 182, 194) if dark else (65, 71, 78)
        if l < 0.30:
            return (47, 52, 59)
        return (91, 100, 114) if l <= 0.62 else (174, 182, 194)
    if text and 0.30 <= l <= 0.62:
        return (63, 217, 176) if dark else (15, 138, 108)    # readable mint text
    if 0.40 <= l <= 0.60 and s >= 0.5:
        return (22, 199, 154)                                # the accent
    if 0.30 <= l < 0.40:
        return (15, 138, 108)
    if l < 0.22:
        return (31, 33, 37)                                  # navy ink -> dark cold gray
    if l < 0.30:
        return (11, 110, 86)
    if l > 0.88:
        r2, g2, b2 = colorsys.hls_to_rgb(216 / 360, l, 0.22)  # a cold near-white
    else:
        r2, g2, b2 = colorsys.hls_to_rgb(164 / 360, l, min(s, 0.62))
    return tuple(round(x * 255) for x in (r2, g2, b2))

_COLOR = re.compile(r'#([0-9a-fA-F]{6})\b(?![0-9a-fA-F])|#([0-9a-fA-F]{3})\b(?![0-9a-fA-F-])'
                    r'|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)')
_PROP = re.compile(r'(?:^|[;{"\'\s(])([a-z-]+)\s*:[^;{}:"\']*$')

def _sub(text, dark=False, short_hex=True, warn=False):
    def one(m):
        prop = _PROP.search(text, max(0, m.start() - 160), m.start())
        is_text = bool(prop) and prop.group(1) in TEXT_PROPS
        is_text = is_text or bool(prop and re.match(r'--[\w-]*-t$', prop.group(1)))
        seg = text[max(0, m.start() - 160):m.start()]
        seg = seg[seg.rfind('}') + 1:]
        cut = max(seg.rfind(';'), seg.rfind('{'))
        near = (seg[:seg.rfind('{')] if '{' in seg else '') + ' ' + seg[cut + 1:]   # the selector and this declaration
        is_warn = warn or bool(WARN.search(near))
        if m.group(1) or m.group(2):
            if m.group(2) and not short_hex:
                return m.group(0)
            h = m.group(1) or ''.join(c * 2 for c in m.group(2))
            if h.upper() in KEEP:
                return m.group(0)
            out = _map(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), None, is_text, dark, is_warn)
            return m.group(0) if out is None else '#%02X%02X%02X' % out
        a = m.group(6)
        out = _map(int(m.group(3)), int(m.group(4)), int(m.group(5)), float(a) if a else None, is_text, dark, is_warn)
        if out is None:
            return m.group(0)
        return 'rgba(%d,%d,%d,%s)' % (out + (a,)) if a else 'rgb(%d,%d,%d)' % out
    return _COLOR.sub(one, text)

_WHITE = re.compile(r'(?<![-\w])(color\s*:\s*)(#fff\b|#ffffff\b|white\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))', re.I)
_BG = re.compile(r'(?<![-\w])background(?:-color|-image)?\s*:([^;]*)', re.I)

def _block(m):
    sel, body = m.group(1), m.group(2)
    dark = 'dark' in sel
    new = _sub(body, dark, warn=bool(WARN.search(sel)))
    if new != body and not dark:
        was = [b.group(1) for b in _BG.finditer(body)]
        now = [b.group(1) for b in _BG.finditer(new)]
        if was != now and any('#16C79A' in n or '22,199,154)' in n for n in now):
            new = _WHITE.sub(lambda w: w.group(1) + '#1F2125', new)
    return sel + '{' + new + '}'

def recolor(css):
    """A stylesheet: rule by rule, so text colors and dark-mode rules are known."""
    return re.sub(r'([^{}]*)\{([^{}]*)\}', _block, css)

def recolor_page(html):
    """Style blocks as stylesheets; elsewhere (inline styles, scripts, svg) six-digit and rgb() colors only."""
    out, last = [], 0
    for m in re.finditer(r'(<style[^>]*>)(.*?)(</style>)', html, flags=re.S):
        out.append(_sub(html[last:m.start()], short_hex=False))
        out.append(m.group(1) + recolor(m.group(2)) + m.group(3))
        last = m.end()
    out.append(_sub(html[last:], short_hex=False))
    return ''.join(out)
