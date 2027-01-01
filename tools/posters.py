#!/usr/bin/env python3
"""Draws the ten home-project posters behind the sign-in card: assets/app/posters/<name>.svg
   usage: python3 tools/posters.py <ArchivoBlack.ttf>   (needs fonttools; titles become outlines)
   Our own drawings, plain shapes only. Colours: greens, sand, clay, sun; no purple, little blue."""
import math, pathlib, random, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
F = TTFont(sys.argv[1]); GS = F.getGlyphSet(); CM = F.getBestCmap(); UPM = F['head'].unitsPerEm
OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets/app/posters'; OUT.mkdir(parents=True, exist_ok=True)
W, H = 300, 420
R = random.Random(7)
n = lambda v: ('%.1f' % v).rstrip('0').rstrip('.')

def title(t, y, fill, w=248):
    adv = sum(GS[CM[ord(c)]].width for c in t); s = min(w / adv, 58 / UPM); x = (W - adv * s) / 2; d = ''
    for c in t:
        g = GS[CM[ord(c)]]; p = SVGPathPen(GS, ntos=n); g.draw(TransformPen(p, (s, 0, 0, -s, x, y))); d += p.getCommands(); x += g.width * s
    return f'<path fill="{fill}" d="{d}"/>'
def rect(x, y, w, h, f, r=0, x2=''): return f'<rect x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" fill="{f}"' + (f' rx="{n(r)}"' if r else '') + f'{x2}/>'
def circ(x, y, r, f, e=''): return f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}" fill="{f}"{e}/>'
def ell(x, y, a, b, f, e=''): return f'<ellipse cx="{n(x)}" cy="{n(y)}" rx="{n(a)}" ry="{n(b)}" fill="{f}"{e}/>'
def path(d, f='none', e=''): return f'<path d="{d}" fill="{f}"{e}/>'
def line(d, c, w, e=''): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"{e}/>'
def poly(p, f): return f'<path d="M' + 'L'.join(f'{n(x)} {n(y)}' for x, y in p) + f'Z" fill="{f}"/>'
def sky(a, b, i='s'): return f'<defs><linearGradient id="{i}" x2="0" y2="1"><stop stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs><rect width="{W}" height="{H}" fill="url(#{i})"/>'
def leaf(x, y, L, a, f, w=.3, v=None):
    c, s = math.cos(a), math.sin(a); P = lambda u, k: f'{n(x + u*c - k*s)} {n(y + u*s + k*c)}'
    o = path(f'M{P(0,0)}Q{P(L*.45, L*w)} {P(L,0)}Q{P(L*.45,-L*w)} {P(0,0)}Z', f)
    return o + (line(f'M{P(0,0)}L{P(L*.85,0)}', v, 1.3) if v else '')
def plant(x, y, L, cols, k=7, spread=2.4, w=.2, v=None):
    return ''.join(leaf(x, y, L * (.78 + .22 * math.cos((i/(k-1)-.5)*3)), -math.pi/2 + (i/(k-1)-.5)*spread, cols[i % len(cols)], w, v) for i in range(k))
def person(x, y, s, shirt, legs='#2E4A40', skin='#B9764F', hat='#F6C445'):
    g = lambda a: n(a * s)
    return f'<g transform="translate({n(x)} {n(y)})">' + rect(-4*s, 12*s, 3.6*s, 15*s, legs, 1.4*s) + rect(.6*s, 12*s, 3.6*s, 15*s, legs, 1.4*s) + rect(-5*s, -1*s, 10*s, 15*s, shirt, 3.6*s) + line(f'M{g(4)} {g(2)}L{g(10)} {g(8)}', skin, n(2.8*s)) + line(f'M{g(-4)} {g(2)}L{g(-8)} {g(10)}', skin, n(2.8*s)) + circ(0, -6*s, 4.2*s, skin) + path(f'M{g(-5.6)} {g(-7)}A{g(5)} {g(5.4)} 0 0 1 {g(5.6)} {g(-7)}Z', hat) + '</g>'
def palm(x, y, h, t, g, s=1):
    o = path(f'M{n(x-3*s)} {n(y)}Q{n(x+6*s)} {n(y-h*.5)} {n(x-1*s)} {n(y-h)}L{n(x+3*s)} {n(y-h)}Q{n(x+12*s)} {n(y-h*.5)} {n(x+4*s)} {n(y)}Z', t)
    for i, a in enumerate((-2.95, -2.45, -1.9, -1.25, -.7, -.2, .35, 2.8)): o += leaf(x+1*s, y-h, 42*s*(1 if i % 2 else .88), a, g[i % len(g)], .19)
    return o
P = {}

# ROOFS: clay tiles in the last sun
o = sky('#FFE3AE', '#F7A071') + circ(212, 128, 44, '#FFF3D0') + circ(212, 128, 62, '#FFF3D0', ' opacity=".3"')
o += path('M0 262Q60 200 130 240T300 214V420H0Z', '#8FB58C') + path('M0 286Q90 236 180 268T300 258V420H0Z', '#5F9276')
o += palm(40, 290, 118, '#7A5A3E', ['#1F6B52', '#2C8465']) + palm(74, 296, 78, '#7A5A3E', ['#2C8465', '#1F6B52'], .74)
o += poly([(222, 214), (252, 214), (252, 300), (222, 300)], '#FFF0D6') + rect(216, 206, 42, 11, '#C4512E', 2)
o += '<defs><clipPath id="r"><path d="M-10 420L96 252H300V420Z"/></clipPath></defs><g clip-path="url(#r)">' + rect(-10, 250, 320, 180, '#B9472A')
for j in range(8):
    for i in range(-1, 14):
        x = i * 25 + (j % 2) * 12.5; y = 250 + j * 22; c = ['#DB6A42', '#CF5C37', '#E47C50', '#D66540'][(i * 3 + j * 5) % 4]
        o += path(f'M{n(x)} {y}h24v13a12 12 0 0 1-24 0Z', c)
o += '</g>' + line('M96 251H304', '#F19A6D', 7) + person(150, 224, 1, '#16A37F') + line('M160 232l10-8', '#6B4A33', 3) + rect(166, 218, 10, 6, '#5F6B66', 1.5)
P['roofs'] = o + title('ROOFS', 78, '#A23C1E')

# KITCHENS
o = rect(0, 0, W, H, '#F8EBD2') + rect(0, 196, W, 92, '#FFF9EC')
for j in range(4):
    for i in range(13): o += rect(i*25 - (j % 2)*12.5 + 1, 197 + j*23, 23, 21, ['#DDEFE4', '#CBE6D8', '#EAF5EC', '#D4EBDF'][(i*7+j*3) % 4], 2)
o += rect(20, 178, 118, 9, '#B9784B', 2) + ''.join(rect(30+i*20, 178-h, 13, h, c, 3) for i, (h, c) in enumerate(((26, '#E58A5B'), (34, '#1F8F70'), (22, '#F3C14B'), (30, '#CF5C37'))))
o += plant(124, 178, 34, ['#2C8465', '#5DAE86'], 6, 2.6, .22)
for x in (196, 252): o += line(f'M{x} 0V{118 if x == 196 else 142}', '#7A5A3E', 2) + path(f'M{x-22} {146 if x == 196 else 170}a22 26 0 0 1 44 0Z', '#F3B63A') + ell(x, 146 if x == 196 else 170, 22, 4, '#FFE9AE')
o += rect(0, 286, W, 12, '#C98C5C') + rect(0, 298, W, 122, '#1F8F70')
for i in range(4): o += rect(8 + i*73, 308, 66, 100, '#2AA583', 5) + rect(16 + i*73, 316, 50, 84, '#1F9777', 4) + rect(34 + i*73, 322, 14, 4, '#FCE3A6', 2)
o += path('M206 286v-22q0-15 15-15t15 15', 'none', ' stroke="#8A979A" stroke-width="6" stroke-linecap="round"') + rect(186, 282, 62, 6, '#DDE5E2', 2)
o += ell(74, 285, 34, 5, '#A86A3F') + path('M42 264h64q-3 22-32 22t-32-22Z', '#FFFFFF') + ''.join(circ(56+i*13, 260-(i % 2)*4, 9, c) for i, c in enumerate(('#F09A3E', '#F3C14B', '#E9753F', '#F09A3E')))
P['kitchens'] = o + rect(0, 338, W, 82, '#17805F') + title('KITCHENS', 396, '#FCE9BE')

# GARDENS
o = sky('#CDECD9', '#F6F2C8') + circ(76, 150, 26, '#FFD766') + path('M0 200Q70 140 150 190T300 160V420H0Z', '#8CCB9A') + path('M0 236Q90 190 190 236T300 220V420H0Z', '#54AD80') + path('M0 280Q110 240 300 286V420H0Z', '#2F8A66')
o += path('M223 220C220 244 176 250 152 276C124 306 138 330 112 362C96 382 78 400 66 420H176C186 396 196 380 194 354C192 326 178 312 194 286C210 262 240 250 241 220Z', '#F7DFAF') + poly([(196, 168), (232, 142), (268, 168)], '#D2603A') + rect(203, 168, 58, 52, '#FFF4DE') + rect(222, 186, 19, 34, '#1F8F70', 9)
for x, y, s in ((36, 262, 26), (274, 250, 30), (286, 300, 24), (120, 226, 15)): o += circ(x, y, s, '#1F7759') + circ(x-s*.28, y-s*.28, s*.6, '#3B9A74')
for i in range(26):
    x, y = R.uniform(196, 296), R.uniform(320, 372); o += line(f'M{n(x)} {n(y)}v16', '#1B6B50', 2) + circ(x, y, R.uniform(4, 7), R.choice(['#F7A24A', '#FFD766', '#F07F5A', '#FFF4DE'])) + circ(x, y, 1.8, '#8F4A20')
o += plant(8, 424, 150, ['#17634B', '#1F7D5E', '#2C9A74'], 8, 2.5, .15, '#5CB891') + plant(286, 436, 110, ['#1F7D5E', '#2C9A74'], 7, 2.2, .17, '#5CB891')
P['gardens'] = o + title('GARDENS', 78, '#12533F')

# POOLS, from above
o = rect(0, 0, W, H, '#F6DDB0')
for j in range(9):
    for i in range(7): o += rect(i*50 - (j % 2)*25 + 1.5, j*50 + 1.5, 47, 47, ['#F9E5C0', '#F3D7A4', '#F7DFB4'][(i*2+j) % 3], 3)
o += path('M62 120h176a26 26 0 0 1 26 26v130q0 40-46 44t-62 40-66 40a54 54 0 0 1-54-54V146a26 26 0 0 1 26-26Z', '#FFFBF0') + path('M70 132h160a22 22 0 0 1 22 22v116q0 34-42 38t-62 38-60 42a44 44 0 0 1-40-44V154a22 22 0 0 1 22-22Z', '#41C4B4') + path('M70 132h160a22 22 0 0 1 22 22v24q-60 26-102 4T48 188v-34a22 22 0 0 1 22-22Z', '#6FD8C6')
for x, y, w in ((74, 214, 40), (150, 200, 54), (92, 250, 60), (180, 244, 44), (70, 300, 46), (134, 290, 36), (76, 344, 40), (196, 278, 30)): o += line(f'M{x} {y}q{w/4} -7 {w/2} 0t{w/2} 0', '#D6FBF1', 3, ' opacity=".85"')
o += circ(206, 170, 24, '#F07F5A') + circ(206, 170, 10, '#41C4B4') + ''.join(path(f'M206 170L{n(206+24*math.cos(a))} {n(170+24*math.sin(a))}A24 24 0 0 1 {n(206+24*math.cos(a+.52))} {n(170+24*math.sin(a+.52))}Z', '#FFF4DE') for a in [i*math.pi/3 for i in range(6)]) + circ(206, 170, 11, '#5ECFBE')
def brolly(x, y, r, a, b): return circ(x+6, y+8, r, '#C99B5C', ' opacity=".35"') + ''.join(path(f'M{x} {y}L{n(x+r*math.cos(i*math.pi/4))} {n(y+r*math.sin(i*math.pi/4))}A{r} {r} 0 0 1 {n(x+r*math.cos((i+1)*math.pi/4))} {n(y+r*math.sin((i+1)*math.pi/4))}Z', a if i % 2 else b) for i in range(8)) + circ(x, y, 4, '#8F5A30')
o += rect(206, 366, 26, 48, '#FFFFFF', 6) + rect(210, 370, 18, 14, '#16A37F', 4) + brolly(262, 366, 42, '#FFD15C', '#FFF7E2')
o += plant(6, 430, 74, ['#1F7D5E', '#2C9A74'], 9, 3, .16) + plant(300, 96, 60, ['#2C9A74', '#1F7D5E'], 11, 6, .16)
P['pools'] = o + title('POOLS', 84, '#0F7A66')

# PAINT
o = rect(0, 0, W, H, '#FBE7C4') + path('M0 0H300V252q-12 26-24 4-8-20-20 8-10 38-22 4-8-26-22-2-10 28-22-8-12-22-22 12-8 42-20 8-10-30-22-6-12 34-24 2-8-24-22 4-10 30-20-4-12-24-24 0-10 20-20-2-10-20-16 0Z', '#F2B33D')
o += path('M0 0H300V150H0Z', '#F6BF52', ' opacity=".6"') + rect(0, 372, W, 48, '#D39A62') + ''.join(line(f'M0 {y}H300', '#BC824C', 1.6) for y in (388, 404))
o += line('M84 384L118 176M176 384L142 176', '#9C6438', 8) + ''.join(line(f'M{n(118-(y-176)*.163)} {y}H{n(142+(y-176)*.163)}', '#B97B49', 6) for y in range(206, 372, 34)) + line('M190 384L148 186', '#7E4F2B', 5)
o += rect(108, 166, 44, 13, '#7E4F2B', 4) + person(130, 140, 1.25, '#16A37F', '#F4F7F2', '#8A5638', '#FFFFFF') + line('M142 148L190 118', '#6C7A76', 3.4) + rect(182, 98, 46, 18, '#FFF8E6', 8) + rect(182, 98, 46, 9, '#F2B33D', 5)
o += rect(214, 332, 52, 50, '#DDE7E2', 5) + ell(240, 333, 26, 7, '#F2B33D') + path('M216 334q4 28 10 8 4-10 9 4 3 10 6-10Z', '#F2B33D') + line('M214 334Q240 296 266 334', '#94A39D', 2.6) + rect(28, 344, 42, 38, '#DDE7E2', 5) + ell(49, 345, 21, 6, '#1F8F70') + path('M30 346q3 20 9 4 5 16 8-2Z', '#1F8F70')
P['paint'] = o + title('PAINT', 78, '#8E4B14')

# SOLAR
o = sky('#FFF1C2', '#FFD27A')
for i in range(16): a = i*math.pi/8; o += path(f'M150 176L{n(150+330*math.cos(a-.09))} {n(176+330*math.sin(a-.09))}L{n(150+330*math.cos(a+.09))} {n(176+330*math.sin(a+.09))}Z', '#FFE39B')
o += circ(150, 176, 56, '#F79A3E') + circ(150, 176, 44, '#FBB24E') + path('M0 290Q70 236 150 272T300 246V420H0Z', '#79BE8E') + path('M0 312Q120 272 300 304V420H0Z', '#3F9A73')
o += poly([(16, 400), (74, 284), (284, 284), (300, 316), (300, 420), (16, 420)], '#C9603B') + line('M74 284H286', '#E98C62', 6)
for r in range(3):
    for c in range(5):
        y0, y1 = 294 + r*36, 326 + r*36; sh = lambda x, y: x - (y-294)*.34
        x0 = 88 + c*38; q = [(sh(x0, y0), y0), (sh(x0+34, y0), y0), (sh(x0+34, y1), y1), (sh(x0, y1), y1)]
        o += poly(q, '#0F5A4C') + poly([q[0], ((q[0][0]+q[1][0])/2, y0), ((q[3][0]*2+q[2][0])/3, y1), q[3]], '#1C7A67')
        o += line(f'M{n(sh(x0+17,y0))} {y0}L{n(sh(x0+17,y1))} {y1}M{n(sh(x0,y0+16))} {y0+16}L{n(sh(x0+34,y0+16))} {y0+16}', '#8FD8C2', 1.1)
P['solar'] = o + title('SOLAR', 78, '#A24D12')

# PATIOS at dusk
o = sky('#F6A77E', '#FCE0A8') + circ(226, 164, 26, '#FFF3D0') + path('M0 268L60 214L112 250L176 196L240 246L300 212V420H0Z', '#D98663') + path('M0 292Q120 256 300 290V420H0Z', '#5E9A78') + rect(0, 344, W, 76, '#F0C78E')
o += ''.join(line(f'M{x} 344L{n((x-150)*1.7+150)} 420', '#DDAE72', 2) for x in range(0, 330, 36)) + line('M0 362H300M0 388H300', '#DDAE72', 2)
o += rect(24, 122, 12, 236, '#8C5633') + rect(264, 122, 12, 236, '#8C5633') + rect(6, 112, 288, 13, '#A5683F', 2) + ''.join(rect(18+i*30, 100, 8, 30, '#8C5633', 1) for i in range(9))
o += line('M32 130Q92 176 150 138T268 130', '#6B4027', 2) + ''.join(circ(x, y, 9, '#FFE9A0', ' opacity=".45"') + circ(x, y, 4.6, '#FFF7D8') for x, y in ((54, 147), (80, 157), (106, 158), (132, 148), (172, 134), (200, 134), (228, 137), (252, 135)))
o += ell(150, 392, 66, 10, '#C99556', ' opacity=".5"') + ell(150, 326, 56, 11, '#FFFFFF') + rect(146, 326, 8, 60, '#D8DED9') + rect(124, 384, 52, 6, '#D8DED9', 3)
for d in (-1, 1): x = 150 + d*78; o += path(f'M{x-18} 300q0-16 18-16t18 16v44h-36Z', '#1F8F70') + rect(x-20, 340, 40, 9, '#2AA583', 4) + line(f'M{x-15} 349L{x-19} 392M{x+15} 349L{x+19} 392', '#7A4A2B', 4)
o += rect(140, 296, 20, 26, '#F07F5A', 4) + plant(150, 298, 30, ['#1F7D5E', '#54AD80'], 7, 2.4, .2) + rect(120, 312, 9, 11, '#FCE3A6', 2) + rect(174, 312, 9, 11, '#FCE3A6', 2)
o += rect(2, 366, 38, 36, '#C9603B', 4) + path('M12 366v-54a9 9 0 0 1 18 0v54Z', '#2C8465') + line('M12 344H3v-16M30 334h9v-14', '#2C8465', 8)
P['patios'] = o + title('PATIOS', 78, '#8C3A1C')

# DOORS
o = rect(0, 0, W, H, '#EFA583') + ''.join(rect((i*60) - (j % 2)*30, 100+j*22, 56, 18, ['#E99A77', '#F3AE8E'][(i+j) % 2], 2) for j in range(13) for i in range(6))
o += path('M74 372V212a76 76 0 0 1 152 0V372Z', '#FFF4DE') + path('M88 372V212a62 62 0 0 1 124 0V372Z', '#0F6B54') + path('M96 372V212a54 54 0 0 1 108 0V372Z', '#16A37F')
o += path('M104 206a46 46 0 0 1 92 0Z', '#FCE3A6') + line('M150 206V160M150 206L118 173M150 206L182 173', '#16A37F', 4) + ''.join(rect(x, y, 38, h, '#118667', 4) + rect(x+4, y+4, 30, h-8, '#1DB08A', 3) for x in (106, 156) for y, h in ((222, 58), (290, 70))) + circ(150, 288, 5, '#F6C445') + rect(138, 250, 24, 6, '#F6C445', 3)
o += rect(52, 372, 196, 16, '#F7DFAF', 2) + rect(32, 388, 236, 16, '#EBCB90', 2) + rect(0, 404, W, 16, '#DDB777') + rect(112, 364, 76, 9, '#B9784B', 2)
for x in (40, 260): o += plant(x, 336, 70, ['#17634B', '#2C9A74', '#3FAF86'], 9, 2.7, .16) + path(f'M{x-22} 332h44l-7 56h-30Z', '#FFF9EC') + rect(x-25, 328, 50, 9, '#F3E3C2', 3)
for x in (44, 256): o += line(f'M{x} 168v16', '#7A4A2B', 3) + path(f'M{x-11} 184h22l-4 30h-14Z', '#FFE9A0') + rect(x-13, 180, 26, 6, '#7A4A2B', 2) + rect(x-8, 213, 16, 4, '#7A4A2B', 2)
P['doors'] = o + title('DOORS', 74, '#7E2F17')

# DECKS in the trees
o = sky('#E9F6DC', '#BFE4C4') + ''.join(poly([(x, y), (x-w, y+h), (x+w, y+h)], c) + poly([(x, y+h*.34), (x-w*1.25, y+h*1.3), (x+w*1.25, y+h*1.3)], c) for x, y, w, h, c in ((30, 130, 28, 110, '#8CCB9A'), (92, 150, 22, 90, '#79BE8E'), (160, 120, 30, 118, '#8CCB9A'), (222, 146, 24, 92, '#79BE8E'), (280, 124, 30, 116, '#8CCB9A')))
o += path('M0 262Q150 232 300 262V320H0Z', '#4FA57C') + poly([(40, 300), (260, 300), (330, 420), (-30, 420)], '#B9784B')
for i in range(12):
    a, b = 40+i*220/12, 40+(i+1)*220/12; A, B = -30+i*30, -30+(i+1)*30; o += poly([(a+.6, 300), (b-.6, 300), (B-1.6, 420), (A+1.6, 420)], ['#D9965F', '#CF8A52', '#E0A26C'][i*2 % 3])
o += rect(34, 250, 232, 8, '#FFF4DE', 3) + ''.join(rect(40+i*17, 256, 4.5, 46, '#FFF4DE') for i in range(14)) + rect(30, 244, 11, 60, '#FFFFFF', 2) + rect(259, 244, 11, 60, '#FFFFFF', 2)
o += line('M104 330L92 388M148 330L160 388M100 368H150', '#0F6B54', 5) + poly([(98, 296), (150, 296), (156, 348), (94, 348)], '#1F9777') + rect(90, 344, 70, 12, '#2AB28C', 5) + rect(108, 312, 34, 26, '#FFD766', 6)
o += rect(196, 340, 44, 5, '#7A4A2B', 2) + line('M202 345L196 384M234 345L240 384', '#7A4A2B', 4) + path('M208 326h14v14h-14Z', '#FFFFFF') + line('M222 329q7 3 0 8', '#FFFFFF', 2.6) + plant(286, 410, 92, ['#17634B', '#1F7D5E', '#2C9A74'], 8, 2.4, .17, '#5CB891') + leaf(300, 96, 74, 2.7, '#2C9A74', .2) + leaf(300, 104, 70, 2.25, '#1F7D5E', .2)
P['decks'] = o + title('DECKS', 78, '#17634B')

# TILE
o = rect(0, 0, W, H, '#FFF6E2')
c4 = ['#16A37F', '#F07F5A', '#F3B63A', '#0F6B54']
for j in range(5):
    for i in range(5):
        x, y = i*60 + 30, 120 + j*60 + 30; a, b, c = ['#16A37F', '#D2603A', '#F3B63A'] if (i+j) % 2 else ['#D2603A', '#0F6B54', '#8CCB9A']
        o += rect(x-29, y-29, 58, 58, '#FFFBF0' if (i+j) % 2 else '#FBE9C6', 2) + ''.join(leaf(x, y, 28, k*math.pi/2+math.pi/4, a, .34) for k in range(4)) + ''.join(leaf(x, y, 21, k*math.pi/2, c, .3) for k in range(4)) + circ(x, y, 5.5, b) + ''.join(path(f'M{x+sx*29} {y+sy*29}h{-sx*13}a13 13 0 0 {1 if sx*sy > 0 else 0} {sx*13} {-sy*13}Z', b) for sx in (-1, 1) for sy in (-1, 1))
o += rect(0, 112, W, 8, '#0F6B54')
P['tile'] = o + title('TILE', 84, '#0F6B54', 200)

for k, v in P.items():
    (OUT / f'{k}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">{v}</svg>\n')
    print(k, (OUT / f'{k}.svg').stat().st_size)
