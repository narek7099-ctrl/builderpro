"""guides/<job>-cost-<city>/: what one kind of home job costs in one city, from data/job-costs.json (tools/job-costs.py).

Los Angeles roof, window, deck, foundation, siding and stair permits carry token values (a "middle roof" of $5,100), so
those jobs only have a San Francisco page. Everything a page says is counted from the permits; nothing is estimated.
"""
import datetime, io, json, os, re

CITY = {'san-francisco': ('San Francisco', 'San Francisco', 'SAN FRANCISCO'), 'los-angeles': ('Los Angeles', 'the City of Los Angeles', 'LOS ANGELES')}
# slug: (what people call it, in a sentence, trade page, which permits were counted, cities)
JOBS = [
    ('kitchen-remodel', 'Kitchen remodel', 'a kitchen remodel', 'general-contractors', 'the work is a kitchen remodel, with no bathroom or addition in the same permit', ('san-francisco', 'los-angeles')),
    ('bathroom-remodel', 'Bathroom remodel', 'a bathroom remodel', 'general-contractors', 'the work is a bathroom remodel, with no kitchen or addition in the same permit. Some cover more than one bathroom', ('san-francisco', 'los-angeles')),
    ('kitchen-and-bath-remodel', 'Kitchen and bathroom remodel', 'a kitchen and bathroom remodel together', 'general-contractors', 'one permit covers both a kitchen and a bathroom', ('san-francisco', 'los-angeles')),
    ('roof-replacement', 'Roof replacement', 'a new roof', 'roofers', 'the work is reroofing', ('san-francisco',)),
    ('window-replacement', 'Window replacement', 'replacing windows', 'windows-doors', 'the work is replacing windows. One permit can be a single window or a whole house', ('san-francisco',)),
    ('adu', 'ADU', 'an ADU', 'general-contractors', 'the work is an ADU (an accessory dwelling unit, or granny flat), leaving out garage conversions', ('los-angeles', 'san-francisco')),
    ('garage-conversion', 'Garage conversion', 'a garage conversion', 'general-contractors', 'a garage is converted to living space, often an ADU', ('los-angeles', 'san-francisco')),
    ('room-addition', 'Room addition', 'a room addition', 'general-contractors', 'the work is an addition to the house, from one room to a whole floor', ('los-angeles', 'san-francisco')),
    ('swimming-pool', 'Swimming pool', 'a swimming pool', 'pools', 'it is a pool or spa permit', ('los-angeles',)),
    ('deck', 'Deck', 'a deck', 'general-contractors', 'the work is a deck, new or repaired', ('san-francisco',)),
    ('foundation', 'Foundation repair', 'foundation work', 'general-contractors', 'the work is foundation repair, replacement, bolting or retrofit', ('san-francisco',)),
    ('siding-and-stucco', 'Siding and stucco', 'siding or stucco work', 'general-contractors', 'the work is siding or stucco, from a patch to a whole house', ('san-francisco',)),
    ('stairs', 'Stair replacement', 'replacing or repairing stairs', 'general-contractors', 'the work is replacing or repairing stairs, mostly outside ones', ('san-francisco',)),
]
NAME = {j[0]: j for j in JOBS}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def data(): return json.load(io.open(os.path.join(ROOT, 'data', 'job-costs.json'), encoding='utf-8'))
def url(job, city): return '/guides/%s-cost-%s/' % (job, city)


def span(d):
    """days as people say them"""
    if d <= 0: return 'the same day'
    if d == 1: return '1 day'
    if d < 21: return '%d days' % d
    if d < 75: return '%d weeks' % round(d / 7)
    return '%d months' % round(d / 30.4)


LAST = {'Sunland-E LaTuna Cyn-Lakevw Ter-Shadow Hls-Tujunga': 'Sunland, Tujunga, Lake View Terrace, Shadow Hills'}
def area(s):
    """a city's planning area name, as people read it"""
    return re.sub(r'\s*-\s*', ', ', LAST.get(s, s)).replace('/', ', ')


def build(G):
    page, E, usd, TR, crumb, SITE, faq_html, faq_ld, NTB = (G[k] for k in ('page', 'E', 'usd', 'TR', 'crumb', 'SITE', 'faq_html', 'faq_ld', 'NTB'))
    D = data(); made = []; busy = G['pro_links']().get('homes', {}); asof = D['as_of']; when = datetime.date.fromisoformat(asof).strftime('%B %Y')
    y0, y1 = D['years']; short = lambda v: '$%dk' % round(v / 1000) if v >= 10000 else '$%.1fk' % (v / 1000)
    for slug, nm, a, trade, which, cities in JOBS:
        for c in cities:
            d = D['jobs'][slug][c]; cn, the, key = CITY[c]; n = d['n']; lo10, lo, mid, hi, hi90 = d['q']; N = format(n, ',')
            low = nm if nm == 'ADU' else nm[0].lower() + nm[1:]
            h1 = '%s cost in %s' % (nm, cn); u = url(slug, c)
            body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/guides/">Hiring guides</a> › <a href="%s">Costs</a></div><h1>%s</h1>'
                    '<p class="lead">The middle permit for %s in %s says <b>%s</b>. Half fall between %s and %s. We counted %s home permits issued from %d to %d.</p>'
                    '<div class="acts"><a class="btn mint" href="/ca/%s/%s/">Find %s in %s</a><a class="btn line" href="/check.html">Check a contractor</a></div></div></section>') % (
                G['COSTS'], E(h1), a, the, usd(mid), usd(lo), usd(hi), N, y0, y1, trade, c, E(TR[trade][1].lower()), cn)
            cards = [('Lower jobs', usd(lo10), 'One in ten permits is at or under this.'), ('Middle job', usd(mid), 'Half are under it and half are over.'), ('Bigger jobs', usd(hi90), 'One in ten permits is at or over this.')]
            if d['work']: cards.append(('Time to finish', 'About ' + span(d['work'][2]), 'From the permit to the city\'s final sign-off, for the middle job.'))
            body += ('<section class="sec s0"><div class="wrap"><div class="fx">%s</div><p class="note"><b>Plan for more than this.</b> A permit value is what was written on the application. It often leaves out finishes, appliances, design, permit fees and profit, so real quotes usually come in higher.</p></div></section>') % (
                ''.join('<div class="card"><small>%s</small><b>%s</b><p>%s</p></div>' % x for x in cards))
            ys = d['y']; mx = max(v[1] for v in ys.values()); ks = sorted(ys); f, l = ys[ks[0]][1], ys[ks[-1]][1]; ch = round(100 * (l - f) / f)
            trend = 'The middle value went from %s in %s to %s in %s%s.' % (usd(f), ks[0], usd(l), ks[-1], ', up %d%%' % ch if ch >= 3 else ', down %d%%' % -ch if ch <= -3 else ', about the same')
            body += '<section class="sec"><div class="wrap"><h2>By year</h2><p class="sub">%s</p><div class="card"><ol class="yb" style="--n:%d">%s</ol></div></div></section>' % (
                trend, len(ks), ''.join('<li style="--h:%d"><b>%s</b><i></i><span>%s</span></li>' % (max(4, round(100 * ys[y][1] / mx)), short(ys[y][1]), y) for y in ks))
            H = d['h']
            if len(H) >= 5:
                top = max(H, key=lambda h: h[3]); bot = min(H, key=lambda h: h[3])
                body += ('<section class="sec"><div class="wrap"><h2>By neighborhood</h2><p class="sub">Highest middle value: %s (%s). Lowest: %s (%s). The %d areas with the most of these permits are shown.</p>'
                         '<div class="ntw"><table class="ntb"><thead><tr><th>Area</th><th>Middle permit</th><th>Half fall between</th><th>Permits</th></tr></thead><tbody>%s</tbody></table></div></div></section>') % (
                    E(area(top[0])), usd(top[3]), E(area(bot[0])), usd(bot[3]), len(H), ''.join('<tr><td>%s</td><td><b>%s</b></td><td>%s to %s</td><td>%s</td></tr>' % (E(area(h[0])), usd(h[3]), usd(h[2]), usd(h[4]), format(h[1], ',')) for h in H))
            w = d['wait']; known = w and w[0] >= .6 * n; waits = ''
            if known:
                waits = ('%d%% of these permits were issued the day they were filed.' % w[4] if w[4] >= 50 else 'The middle permit took %s from filing to approval, and one in four took %s or longer.' % (span(w[2]), span(w[3])))
            if known or d['work']:
                body += '<section class="sec"><div class="wrap narrow prose"><h2>How long it takes</h2><ul>%s%s</ul></div></section>' % (
                    '<li><b>Getting the permit.</b> %s</li>' % waits if known else '',
                    '<li><b>Doing the work.</b> From the permit to the city\'s final sign-off, the middle job took %s. Half took between %s and %s. That counts any time spent waiting on inspections.</li>' % (span(d['work'][2]), span(d['work'][1]), span(d['work'][3])) if d['work'] else '')
            B = busy.get(trade + '|' + key, [])[:6]
            if B:
                body += '<section class="sec"><div class="wrap"><h2>%s in %s with the most home permits</h2><p class="sub">Permits on one- and two-family homes, for every kind of work they do, and active since 2024. It isn\'t a recommendation.</p><div class="prs">%s</div><p class="lk"><a href="/ca/%s/%s/">All licensed %s in %s</a></p></div></section>' % (
                    E(TR[trade][1]), cn, ''.join('<a class="pr" href="%s"><b>%s</b><span>%s home permits on record</span></a>' % (x[1], E(x[0]), format(x[2], ',')) for x in B), trade, c, E(TR[trade][1].lower()), cn)
            body += ('<section class="sec"><div class="wrap narrow prose"><h2>Before you sign</h2><ul><li>Get at least three written quotes for the same work and <a href="/guides/compare-contractor-bids-california/">compare them line by line</a>.</li>'
                     '<li>A quote far below these numbers is worth a question: what is left out?</li><li>The deposit on a home improvement job is usually capped at $1,000 or 10%, whichever is less. <a href="/guides/contractor-down-payment-california/">How the deposit rule works</a>.</li>'
                     '<li><a href="/check.html">Check the license, insurance and permits</a> of whoever you pick. It\'s free and needs no account.</li></ul></div></section>')
            qa = [('How much does %s cost in %s?' % (a, cn), 'The middle permit says %s, and half fall between %s and %s, based on %s home permits from %d to %d. The final price is usually higher than the permit value.' % (usd(mid), usd(lo), usd(hi), N, y0, y1))]
            if d['work']: qa.append(('How long does %s take in %s?' % (a, cn), 'From the permit to the final sign-off, the middle job took %s. Half took between %s and %s.' % (span(d['work'][2]), span(d['work'][1]), span(d['work'][3]))))
            if known: qa.append(('How long does it take to get the permit?', waits))
            qa.append(('Is the permit value the same as the price?', 'No. It is the value written on the permit application, and it is often lower than what the homeowner pays in the end.'))
            body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2>%s</div></section>' % faq_html(qa)
            rel = ['<a href="%s">%s in %s</a>' % (url(j[0], x), j[1], CITY[x][0]) for j in JOBS for x in j[5] if (j[0], x) != (slug, c) and (x == c or j[0] == slug)]
            body += ('<section class="sec"><div class="wrap"><h2>Other costs</h2><nav class="links">%s<a href="%s">All project costs</a></nav><p class="note">Counted from %s open building permit records, read %s: one- and two-family homes, where %s. Values of $501 or less are left out. '
                     'These are not quotes. You may use these numbers with credit and a link to this page.</p></div></section>') % (''.join(rel), G['COSTS'], {'san-francisco': 'the City of San Francisco\'s', 'los-angeles': 'the City of Los Angeles\'s'}[c], when, which) + NTB
            title = '%s: what %s permits say' % (h1, N)
            desc = '%s in %s: the middle permit says %s, and half fall between %s and %s. See prices by year and neighborhood%s.' % (nm, cn, usd(mid), usd(lo), usd(hi), ', and how long it takes' if d['work'] else '')
            org = {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}
            made.append(page(u.strip('/') + '/index.html', title, desc, body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Hiring guides', '/guides/'), ('Costs', G['COSTS']), (h1, u)]),
                {'@type': 'Article', 'headline': title, 'description': desc, 'datePublished': '2027-01-02', 'dateModified': asof, 'author': org, 'publisher': org, 'mainEntityOfPage': SITE + u}, faq_ld(qa)]))
    return made


def links(G, trade=None, city=None):
    """the way in from other pages: every cost page, or the ones for a trade page in one city"""
    return ''.join('<a href="%s">%s</a>' % (url(j[0], x), G['E']('%s in %s' % (j[1], CITY[x][0]))) for j in JOBS for x in j[5] if (not trade or j[3] == trade) and (not city or x == city))
