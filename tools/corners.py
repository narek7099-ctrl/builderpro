"""Sharp corners (2026-11-29), generated into the end of portal/app.css by site/assemble.py.

The owner wanted square corners instead of rounded ones. Radii are set in
about 1,300 places across the portal stylesheets, so instead of editing each
one, every rule that sets a border radius gets a copy here, scoped to
html:not([data-bpcorner=round]) (Settings -> Appearance -> Corners sets that
attribute for "Rounded"). The copy keeps the original's selectors, media
query and !important, so whichever rule won before still wins; it only
changes the value:
  - circles stay round: 50%, or a radius that is at least half the width
    or height the same rule sets (dots, avatars, knobs). Pills (999px on a
    chip or button) go square too (2026-11-29: "still some round sections").
  - 2px and under, 0 and inherit stay as they are
  - everything else becomes 0
"""
import re

NOT = 'html:not([data-bpcorner=round]):not(:has(>body.bp-home)):not(:has(>body.bp-signing))'  # homeowner pages and customer link pages (estimate, invoice, signing) stay rounded
# kept round on purpose (owner, 2026-11-29): the sign-in screen and the crew clock-in button
EXEMPT = re.compile(r'bpxLogin|bpxSetPw|\.lg-|\.ck-btn|\.chm-go|#ca-go|#chm-go')
RAD = re.compile(r'^(border(?:-(?:top|bottom)-(?:left|right))?-radius)$')


def split_top(s, sep=','):
    out, depth, cur, q = [], 0, '', None
    for ch in s:
        if q:
            cur += ch
            if ch == q: q = None
            continue
        if ch in '"\'': q = ch
        elif ch in '([': depth += 1
        elif ch in ')]': depth -= 1
        if ch == sep and depth == 0:
            out.append(cur); cur = ''
        else:
            cur += ch
    if cur.strip(): out.append(cur)
    return out


def parse(css, i=0):
    """returns (items, i): items are ('rule', sel, body) or ('at', prelude, items|None, raw)"""
    items = []
    n = len(css)
    while i < n:
        while i < n and css[i] in ' \n;': i += 1
        if i >= n: break
        if css[i] == '}': return items, i + 1
        # read a prelude up to { or ;
        j, q, depth = i, None, 0
        while j < n:
            ch = css[j]
            if q:
                if ch == q: q = None
            elif ch in '"\'': q = ch
            elif ch == '(': depth += 1
            elif ch == ')': depth -= 1
            elif depth == 0 and ch in '{;': break
            j += 1
        pre = css[i:j].strip()
        if j >= n: break
        if css[j] == ';':          # @import / @charset
            i = j + 1; continue
        if pre.startswith('@'):
            name = pre.split()[0] if ' ' in pre else pre.split('(')[0]
            if name in ('@media', '@supports', '@container', '@layer', '@document'):
                sub, k = parse(css, j + 1)
                items.append(('at', pre, sub)); i = k; continue
            # @keyframes, @font-face, @page...: skip the block
            depth, k, q = 0, j, None
            while k < n:
                ch = css[k]
                if q:
                    if ch == q: q = None
                elif ch in '"\'': q = ch
                elif ch == '{': depth += 1
                elif ch == '}':
                    depth -= 1
                    if depth == 0: break
                k += 1
            i = k + 1; continue
        # a style rule: body to the matching }
        k, q, depth = j + 1, None, 0
        while k < n:
            ch = css[k]
            if q:
                if ch == q: q = None
            elif ch in '"\'': q = ch
            elif ch == '{': depth += 1
            elif ch == '}':
                if depth == 0: break
                depth -= 1
            k += 1
        items.append(('rule', pre, css[j + 1:k])); i = k + 1
    return items, i


def px(v):
    m = re.fullmatch(r'(-?[\d.]+)px', v.strip())
    return float(m.group(1)) if m else None


def sharpen(val, half):
    imp = '!important' in val
    v = val.replace('!important', '').strip()
    if v in ('0', 'inherit', 'initial', 'unset') or '/' in v: return None
    parts = v.split()
    out, changed = [], False
    for p in parts:
        if p.endswith('%'):
            keep = float(p[:-1] or 0) >= 30
        else:
            n = px(p)
            if n is None:            # var(), calc(), em: square it
                keep = False
            else:
                keep = n <= 2 or (half is not None and n >= half - 0.5)
        if keep: out.append(p)
        else: out.append('0'); changed = True
    if not changed: return None
    return ' '.join(out) + (' !important' if imp else '')


# On a phone (#bpx.bp-m) the corners are soft instead of square (owner, 2026-12-04: "the app
# still feels off, make it cleaner"): the same rules again, with every radius capped at SOFT px
# rather than 0, so cards, buttons and fields share one small rounding; circles stay circles.
SOFT = 12


def soften(val, half):
    imp = '!important' in val
    v = val.replace('!important', '').strip()
    if v in ('0', 'inherit', 'initial', 'unset') or '/' in v: return None
    out = []
    for p in v.split():
        if p.endswith('%'):
            out.append(p if float(p[:-1] or 0) >= 30 else '0')
            continue
        n = 0.0 if p in ('0', '0px') else px(p)
        if n is None: out.append('%dpx' % SOFT)
        elif n <= 2 or (half is not None and n >= half - 0.5): out.append(p)
        else: out.append('%gpx' % min(n, SOFT))
    return ' '.join(out) + (' !important' if imp else '')


def phone_prefix(sel):
    out = []
    for s in split_top(sel):
        s = s.strip()
        if not s or EXEMPT.search(s) or re.match(r'(html|:root|body)(?![\w-])', s): continue
        if re.match(r'#bpx(?![\w-])', s): out.append(NOT + ' #bpx.bp-m' + s[4:])
        else: out.append(NOT + ' #bpx.bp-m ' + s)
    return ','.join(out)


def prefix(sel):
    out = []
    for s in split_top(sel):
        s = s.strip()
        if not s or EXEMPT.search(s): continue
        if re.match(r'html(?![\w-])', s): out.append(NOT + s[4:])
        elif s.startswith(':root'): out.append(NOT + s[5:])
        else: out.append(NOT + ' ' + s)
    return ','.join(out)


def copies(items, phone=False):
    res = []
    for it in items:
        if it[0] == 'at':
            sub = copies(it[2], phone)
            if sub: res.append(it[1] + '{' + ''.join(sub) + '}')
            continue
        _, sel, body = it
        if 'radius' not in body: continue
        decls = [d for d in split_top(body, ';') if ':' in d]
        props = {}
        for d in decls:
            k, v = d.split(':', 1); props[k.strip().lower()] = v.strip()
        # a circle only when the rule makes the box square (same width and height);
        # a pill sets a height alone, and goes square
        g = lambda k: px(props[k].replace('!important', '')) if k in props else None
        w, h = g('width') or g('min-width'), g('height') or g('min-height')
        half = min(w, h) / 2 if (w and h and abs(w - h) <= 2) else None
        new = []
        for d in decls:
            k, v = d.split(':', 1); k = k.strip().lower()
            if RAD.match(k):
                s = soften(v, half) if phone else sharpen(v, half)
                if s is not None: new.append(k + ':' + s)
        pre = (phone_prefix(sel) if phone else prefix(sel)) if new else ''
        if pre: res.append(pre + '{' + ';'.join(new) + '}')
    return res


def build(bundle):
    # the bundle opens each file with a /* portal/x.css */ line: drop comments first
    bundle = re.sub(r'/\*.*?\*/', '', bundle, flags=re.S)
    items, _ = parse(bundle)
    return ('/* tools/corners.py: sharp corners unless Appearance says Rounded */\n' + ''.join(copies(items)) + '\n'
            + '/* the phone: soft corners (SOFT px) instead of square */\n' + ''.join(copies(items, True)) + '\n')
