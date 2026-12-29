"""/licenses/: which California contractor license covers which job, one page per license type.

Wording: tools/data/license-types.json (checked against the state's rules, see "src" in each row).
Numbers: data/ca-license-facts.json (tools/license-facts.py). tools/build-pages.py calls build().
"""
import datetime, io, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_f = os.path.join(ROOT, 'tools', 'data', 'license-types.json')
_d = json.load(io.open(_f, encoding='utf-8'))
TYPES, OTHER = _d['types'], _d['other']
BY = {t['c'].replace('-', ''): t for t in TYPES}
FOR_TRADE = {'roofers': 'C39', 'plumbers': 'C36', 'electricians': 'C10', 'hvac': 'C20', 'general-contractors': 'B', 'painters': 'C33', 'landscapers': 'C27', 'concrete': 'C8', 'flooring': 'C15',
             'windows-doors': 'C17', 'solar': 'C46', 'pools': 'C53', 'tree-service': 'C49', 'fencing': 'C13'}
CITY_TRADE = dict({v: k for k, v in FOR_TRADE.items()}, B2='general-contractors')


def slug(t): return re.sub(r'[^a-z0-9]+', '-', (t['c'] + ' ' + t['t']).lower()).strip('-')
def url(code): return '/licenses/%s/' % slug(BY[code]) if code in BY else ''
def lic_link(trade):
    c = FOR_TRADE.get(trade)
    return ', and see <a href="%s">what a %s license covers</a>' % (url(c), BY[c]['c']) if c in BY else ''


def build(g):
    E, page, crumb, faq_html, faq_ld, usd, title_case, city_slug, SITE, CHECKFORM = (g[k] for k in ('E', 'page', 'crumb', 'faq_html', 'faq_ld', 'usd', 'title_case', 'city_slug', 'SITE', 'CHECKFORM'))
    F = g['facts_'](); n = lambda x: format(x, ','); pc = lambda a, b: '%d%%' % round(100.0 * a / b)
    asof = datetime.date.fromisoformat(F['asof']).strftime('%B %-d, %Y'); made = []
    pages = {tuple(k.split('|')) for k in F['city']}
    def name(t): return '%s %s' % (t['c'], t['t'])
    def card(t, extra=''): return '<div class="card"><h3><a href="/licenses/%s/">%s</a></h3><p>%s</p>%s</div>' % (slug(t), E(name(t)), E(t['s']), extra)
    for t in TYPES:
        k = t['c'].replace('-', ''); N, S, Y, INS, EX, NEW, cities, w = F['cls'][k]; must = EX * 50 < N
        a = 'an' if t['c'] == 'A' else 'a'; path = '/licenses/%s/' % slug(t); kind = t['t'].lower() if t['t'] not in ('HVAC',) else t['t']
        h1 = 'What %s %s license covers in California' % (a, t['c'])
        cards = [('Active licenses', n(N), 'In all of California.'), ('Suspended right now', pc(S, N + S), '%s licenses that include this type.' % n(S)), ('Half licensed longer than', '%d years' % Y, '%s were licensed in the last year.' % n(NEW) if NEW else 'None were added in the last year.'),
                 ('Workers\' comp policy', 'Nearly all' if must else pc(INS, N), 'The state requires it for this license, even with no crew.' if t.get('wc') else 'The rest mostly told the state they have no employees.')]
        sec = '<h2>What it covers</h2><p>%s</p><h2>Jobs that call for it</h2><ul>%s</ul>' % (E(t['s']), ''.join('<li>%s</li>' % E(x) for x in t['jobs']))
        if t.get('note'): sec += '<h2>Worth knowing</h2><ul>%s</ul>' % ''.join('<li>%s</li>' % x for x in t['note'])
        body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/licenses/">License types</a> › %s</div><h1>%s</h1><p class="lead">%s is the California license for %s work. Type a contractor\'s name or number to see if theirs includes it.</p>%s</div></section>'
                '<section class="sec s0"><div class="wrap"><div class="fx">%s</div><p class="note">Counted from the state license board\'s list of %s.</p></div></section><section class="sec"><div class="wrap narrow prose gd">%s</div></section>') % (
            E(t['c']), h1, E(t['c']), E(t.get('w', kind)), CHECKFORM, ''.join('<div class="card"><small>%s</small><b>%s</b><p>%s</p></div>' % c for c in cards), asof, sec)
        tr = CITY_TRADE.get(k)
        rows = ''.join('<li><b>%s</b><span>%s licenses</span></li>' % ('<a href="/ca/%s/%s/">%s</a>' % (tr, city_slug(c), E(title_case(c))) if tr and (tr, c) in pages else E(title_case(c)), n(x)) for c, x in cities[:10])
        body += '<section class="sec"><div class="wrap"><h2>Where the most %s contractors are based</h2><ul class="zn">%s</ul>%s</div></section>' % (E(t['c']), rows, '<p class="lk"><a href="/ca/%s/">Find one in your city</a></p>' % tr if tr else '<p class="lk"><a href="/">Search near your ZIP code</a></p>')
        held = [(BY[c], x) for c, x in w if c in BY][:4]
        if held: body += '<section class="sec"><div class="wrap"><h2>Licenses often held with it</h2><p class="sub">A contractor can hold more than one.</p><div class="grid2">%s</div></div></section>' % ''.join(card(o, '<p class="note">%s %s contractors hold both.</p>' % (n(x), t['c'])) for o, x in held)
        qa = [('How do I check if a contractor has %s %s license?' % (a, t['c']), 'Search their name or license number on <a href="/check.html">the contractor check</a>. The report lists every type of work their license covers. If the type you need isn\'t there, ask who will do that part and check that license too.'),
              ('Do I need a licensed contractor for a small job?', 'In California a job can be done without a license only if it totals less than $1,000 with labor and materials, needs no building permit, and the person has no help and doesn\'t advertise as a contractor. All of those have to be true.')]
        if t.get('qa'): qa = [tuple(x) for x in t['qa']] + qa
        body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s<p class="note">Checked December 2026 against <a href="%s" target="_blank" rel="noopener">%s</a>. This is general information, not legal advice.</p></div></section>' % (faq_html(qa), E(t['src']), 'Business and Professions Code %s' % t['law'] if t.get('law') else 'the state\'s rule')
        body += '<section class="sec"><div class="wrap"><h2>Other license types</h2><nav class="links">%s</nav></div></section>' % ''.join('<a href="/licenses/%s/">%s</a>' % (slug(o), E(name(o))) for o in TYPES if o is not t)
        made.append(page(path[1:] + 'index.html', '%s %s license in California: what it covers · BuilderPro' % (t['c'], t['t']), '%s contractors hold an active %s %s license in California. What it covers, which jobs call for it, and how to check that a contractor has one.' % (n(N), t['c'], t['t']),
                         body, kind='more', graph=[crumb([('BuilderPro', '/'), ('License types', '/licenses/'), (name(t), path)]), faq_ld(qa)]))
    qa = [('Can a general contractor do my roof or wiring?', 'A class B general contractor can run a job that takes in at least two unrelated trades besides framing. For a job that is only one trade, such as a roof, they need the license for that trade or a subcontractor who has it. Framing and carpentry are the exception.'),
          ('Can a contractor have more than one license type?', 'Yes. One license number can list several types. The report on BuilderPro shows all of them.'),
          ('How do I see which types a contractor has?', 'Search their name or license number on <a href="/check.html">the contractor check</a>.')]
    grp = lambda title, sub, ts: '<section class="sec"><div class="wrap"><h2>%s</h2><p class="sub">%s</p><div class="grid2">%s</div></div></section>' % (title, sub, ''.join(card(t, '<p class="note">%s active</p>' % n(F['cls'][t['c'].replace('-', '')][0])) for t in ts))
    top = [t for t in TYPES if t['c'].replace('-', '') in CITY_TRADE or t['c'][0] == 'A']; rest = [t for t in TYPES if t not in top]
    top.sort(key=lambda t: -F['cls'][t['c'].replace('-', '')][0])
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › License types</div><h1>Which contractor license does your job need?</h1><p class="lead">California gives out a different license for each kind of work. Find your job below, then check that your contractor\'s license includes it.</p>%s</div></section>' % CHECKFORM
            + grp('The ones homeowners need most', 'Sorted by how many contractors hold them.', top) + grp('Every other type', 'Specialty licenses for one kind of work.', rest)
            + '<section class="sec" id="c-61"><div class="wrap"><h2>C-61 limited specialty and extra certifications</h2><p class="sub">Narrow jobs have a D number under the C-61 license.</p><ul class="zn">%s</ul></div></section>' % ''.join('<li><div><b>%s %s</b><p class="note" style="margin:3px 0 0">%s</p></div><span>%s active</span></li>' % (E(o['c']), E(o['t']), E(o['s']), n(F['cls'][o['c'].replace('-', '')][0])) for o in OTHER)
            + '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s<p class="note">Counts are from the state license board\'s list of %s. This is general information, not legal advice.</p></div></section>' % (faq_html(qa), asof))
    made.append(page('licenses/index.html', 'California contractor license types: which one your job needs · BuilderPro', 'Every California contractor license type in plain words: C-10 electrical, C-36 plumbing, C-39 roofing, class B general and more. What each covers and how to check a contractor has it.',
                     body, kind='more', graph=[crumb([('BuilderPro', '/'), ('License types', '/licenses/')]), faq_ld(qa)]))
    return made
