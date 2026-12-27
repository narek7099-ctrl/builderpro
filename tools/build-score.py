#!/usr/bin/env python3
"""The BuilderPro Score is worked out in one place: site/market.html. The sign-up page shows contractors their own
score too, so this copies the same functions (and whatever they use) into assets/market/score.js. Never edit that
file by hand: change market.html, then run this. The build fails if a piece is missing."""
import re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
src = (R / 'site/market.html').read_text().split('\n')
start = re.compile(r'^(?:function (\w+)|var (\w+))')
decl, names, cur = {}, {}, None
for ln in src:
    m = start.match(ln)
    if m: cur = m.group(1) or m.group(2); decl[cur] = [ln]; names[cur] = cur; more = re.findall(r'[,;]\s*(?:var\s+)?([A-Z][A-Z_0-9]*)\s*=\s', ln) if m.group(2) else []; [names.__setitem__(x, cur) for x in more if x not in names]; continue
    if cur is None: continue
    if ln[:1] in (' ', '}', ']', ')') and ln.strip(): decl[cur].append(ln)
    else: cur = None
want, todo = [], ['bscore', 'brate', 'lcPro', 'fmtTel', 'recFlags']
while todo:
    n = todo.pop()
    if n in want: continue
    assert n in decl, n
    want.append(n); body = re.sub(r"'(?:\\.|[^'\\])*'", "''", '\n'.join(decl[n]))
    body = re.sub(r'/\*.*?\*/', '', body, flags=re.S)
    for w in set(re.findall(r'(?<![.\w$])([A-Za-z_$][\w$]*)', body)):
        if w in names and names[w] not in want: todo.append(names[w])
order = [n for n in decl if n in want]
out = "/* Made by tools/build-score.py from site/market.html: do not edit. */\nwindow.BPScore=(function(){'use strict';\n" + '\n'.join('\n'.join(decl[n]) for n in order)
i = next(i for i, l in enumerate(src) if 'p.facts = r.facts || null; p.asOf' in l)
out += "\nfunction fromReport(r){" + (src[i] + src[i + 1]).strip()[len('else { '):].replace(' REP[id] = p; }', ' return p;').replace('p.rank = both[2] && both[2].src ? both[2] : null;', '') + "}\nreturn {parts:BS,score:bscore,rate:brate,flags:recFlags,from:fromReport,badge:4};})();   /* badge: the stars a contractor needs to earn the website badge */\n"
assert 'return p;' in out and 'both[' not in out
(R / 'assets/market/score.js').write_text(out)
print('score.js', len(out), 'bytes:', ' '.join(order))
