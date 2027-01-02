#!/usr/bin/env python3
"""A public page for every contractor with real permits on record, for Google and for homeowners. Re-runnable.

  ca/pro/<name>-<license>/index.html     one contractor: license, insurance, permits by year and kind, areas, similar pros
  ca/contractors/<city>/index.html       every one of them in a city, by trade (cities with 3 or more)
  ca/contractors/index.html              every city, and the pros in smaller towns
  data/pros-sitemap.json                 for tools/seo.py (sitemap-pros.xml)

Who gets a page (public.pro_page_rows, supabase/migrations/20261230_pro_pages.sql): an active license, a bond, no open
suspension or discipline record, 3 or more permits, the latest in 2021 or later. One-person businesses only when they
trade under a business name, so no page is just a person's name. Everyone else is still in the live search. A page with
nothing of its own to say is what Google calls thin, and it would drag the good ones down.

Take a page down: add the license number to site/pro-pages-hide.txt and run this again.
Refresh the data: grant execute on pro_page_rows and zip_city_list to anon, pull them (keyset on lic), revoke, gzip into
tools/data/. This is not run by site/assemble.py: the pages only change when the data or this file does.
"""
import collections, datetime, gzip, html, io, json, os, re, runpy, shutil, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import license_pages, job_cost_pages

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = runpy.run_path(os.path.join(ROOT, 'tools', 'build-pages.py'), run_name='lib')
SITE, E, LABEL, TR, PICS, phone, ld, crumb, city_slug = (B[k] for k in ('SITE', 'E', 'CA_LABEL', 'TR', 'PICS', 'phone', 'ld', 'crumb', 'city_slug'))
names = runpy.run_path(os.path.join(ROOT, 'tools', 'pro_names.py'))
nice, cityname, split_dba = names['nice'], names['cityname'], names['split_dba']

# license class -> (what they are, city-page trade, search words, schema.org type)
KIND = {
    'C39': ('Roofing contractor', 'roofers', 'roofing', 'RoofingContractor'), 'C36': ('Plumber', 'plumbers', 'plumbing', 'Plumber'),
    'C10': ('Electrician', 'electricians', 'electrical', 'Electrician'), 'C20': ('HVAC contractor', 'hvac', 'hvac', 'HVACBusiness'),
    'C46': ('Solar installer', 'solar', 'solar', 'HomeAndConstructionBusiness'), 'C53': ('Pool contractor', 'pools', 'pool', 'HomeAndConstructionBusiness'),
    'C33': ('Painting contractor', 'painters', 'painting', 'HousePainter'), 'C27': ('Landscaping contractor', 'landscapers', 'landscaping', 'HomeAndConstructionBusiness'),
    'C8': ('Concrete contractor', 'concrete', 'concrete', 'HomeAndConstructionBusiness'), 'C15': ('Flooring contractor', 'flooring', 'flooring', 'HomeAndConstructionBusiness'),
    'C17': ('Window and glass contractor', 'windows-doors', 'windows and doors', 'HomeAndConstructionBusiness'), 'C13': ('Fence contractor', 'fencing', 'fencing', 'HomeAndConstructionBusiness'),
    'C16': ('Fire protection contractor', '', 'fire protection', 'HomeAndConstructionBusiness'), 'C7': ('Low voltage contractor', '', 'low voltage', 'HomeAndConstructionBusiness'),
    'C45': ('Sign contractor', '', 'signs', 'HomeAndConstructionBusiness'), 'C11': ('Elevator contractor', '', 'elevators', 'HomeAndConstructionBusiness'),
    'C4': ('Boiler contractor', '', 'boilers', 'HomeAndConstructionBusiness'), 'C54': ('Tile contractor', '', 'tile', 'HomeAndConstructionBusiness'),
    'C2': ('Insulation contractor', '', 'insulation', 'HomeAndConstructionBusiness'), 'C29': ('Masonry contractor', '', 'masonry', 'HomeAndConstructionBusiness'),
    'C21': ('Demolition contractor', '', 'demolition', 'HomeAndConstructionBusiness'), 'C38': ('Refrigeration contractor', '', 'refrigeration', 'HVACBusiness'),
    'B': ('General contractor', 'general-contractors', 'general contractor', 'GeneralContractor'), 'B2': ('Remodeling contractor', 'general-contractors', 'remodeling', 'GeneralContractor'),
    'A': ('General engineering contractor', '', 'general engineering', 'GeneralContractor'),
}
WORK = {'Electrical': 'C10', 'Plumbing': 'C36', 'Heating and air': 'C20', 'Roofing': 'C39', 'Solar': 'C46', 'Pool or spa': 'C53', 'Fire sprinklers': 'C16'}
AREA = collections.OrderedDict([('la', 'City of Los Angeles'), ('sf', 'City of San Francisco'), ('sdc', 'San Diego County'), ('marin', 'Marin County')])
THIN = {'la': (2023, 'The City of Los Angeles publishes this permit file only up to May 2023, so the lighter years are incomplete here, not quieter.'),
        'marin': (2022, 'Marin County\'s newer permits rarely name a license, so the lighter years are incomplete here, not quieter.')}
ODBL = 'Contains information from the County of Marin\'s building permit data, which is made available here under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License (ODbL)</a>.'
KINDTXT = {'Heating and air': 'heating and air', 'New building': 'new buildings', 'Addition': 'additions', 'Remodel or repair': 'remodels and repairs', 'Other': 'other work',
           'Pool or spa': 'pools and spas', 'Fire sprinklers': 'fire sprinklers', 'Electrical': 'electrical work', 'Plumbing': 'plumbing', 'Roofing': 'roofing', 'Solar': 'solar', 'Demolition': 'demolition'}
MON = 'January February March April May June July August September October November December'.split()
plural = lambda n, one, many=None: '%s %s' % (format(n, ','), one if n == 1 else many or one + 's')
def with_note(t, note): return E(t) + note if note else t


def lic_note(cls):
    """links to what each of their licenses covers (/licenses/)"""
    got = [c for c in cls if license_pages.url(c)][:4]
    return ' See what ' + ('a ' if got[0] != 'A' else 'an ') + ', '.join('<a href="%s">%s</a>' % (license_pages.url(c), license_pages.BY[c]['c']) for c in got) + ' license covers.' if got else ''


def day(s, d=True): y, m, x = s.split('-'); return '%s %s%s' % (MON[int(m) - 1], '%d, ' % int(x) if d else '', y)
def usd(n):
    n = int(n)
    return '$%s' % format(int(round(n, -2)) if n >= 1000 else n, ',') if n < 100000 else '$%s' % format(int(round(n, -3)), ',') if n < 1e6 else '$%.1f million' % (n / 1e6)
def a_an(w): return ('an ' if w[0].lower() in 'aeiou' or w.startswith('HVAC') else 'a ') + (w if w.startswith('HVAC') else w[0].lower() + w[1:])


def load():
    gz = lambda f: json.load(gzip.open(os.path.join(ROOT, 'tools', 'data', f), 'rt', encoding='utf-8'))
    hide = set(re.findall(r'^\s*(\d+)', io.open(os.path.join(ROOT, 'site', 'pro-pages-hide.txt'), encoding='utf-8').read(), re.M))
    zips = gz('zip-city.json.gz'); out = []
    for x in gz('pro-rows.json.gz'):
        if x['lic'] in hide or not x.get('act'): continue
        a = x['act']; a['last'] = a.get('last') or x['l1']; trade, legal = split_dba(x['name'], x.get('dba'))
        kinds = sorted(((k, n) for k, n in a['k'].items() if n), key=lambda t: (t[0] == 'Other', -t[1]))
        cls = x['cls'] or []
        top = max(((n, WORK[k]) for k, n in a['k'].items() if k in WORK and WORK[k] in cls), default=(0, ''))
        c = top[1] if top[0] >= .4 * a['n'] else 'B' if 'B' in cls else next((k for k in cls if k in KIND and k != 'A'), 'A' if 'A' in cls else '')
        kind = KIND.get(c) or ((LABEL.get(cls[0]) + ' contractor') if cls and cls[0] in LABEL else 'Licensed contractor', '', '', 'HomeAndConstructionBusiness')
        areas = [AREA[k] for k in AREA if k in x['src'] or (k == 'la' and 'la2' in x['src'])]
        years = {int(y): n for y, n in a['y'].items()}
        p = dict(x, nm=nice(trade), legal=nice(legal) if legal else '', cn=cityname(x['city']), ca=bool(re.match(r'9[0-6]', x['zip'] or '')), kind=kind, kinds=kinds, areas=areas,
                 years=years, n=a['n'], since=sum(n for y, n in years.items() if y >= 2024), yrs=(TODAY - datetime.date.fromisoformat(x['iss'])).days // 365 if x['iss'] else 0)
        slug = re.sub(r'[^a-z0-9]+', '-', p['nm'].lower().replace("'", '').replace('&', ' and ')).strip('-')[:60].strip('-')
        p['url'] = '/ca/pro/%s-%s/' % (slug or 'contractor', x['lic'])
        # a city's file that ends early must not read as the end of their work (the same rule as ACT_THIN in site/market.html)
        p['thin'] = next((t for k, t in THIN.items() if (a.get('s') or {}).get(k, 0) >= .5 * a['n']), None)
        p['zones'] = [(z, zips.get(z, ''), n) for z, n in sorted(a.get('z', {}).items(), key=lambda t: -t[1]) if zips.get(z)]
        out.append(p)
    return out


CSSV = None
WROTE = set()
def shell(path, title, desc, body, graph, attrs, nav_city=True, img='h-pro'):
    url = SITE + path
    t = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
         '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s">\n'
         '<meta property="og:type" content="website"><meta property="og:site_name" content="BuilderPro"><meta property="og:title" content="%s"><meta property="og:description" content="%s"><meta property="og:url" content="%s"><meta property="og:image" content="%s/assets/og/%s.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">\n'
         '<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#FFFFFF"><meta name="color-scheme" content="light">\n'
         '<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/assets/app/apple-touch-icon.png">\n'
         '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&display=swap" rel="stylesheet">\n'
         '<link rel="stylesheet" href="/assets/market/pages.css"><link rel="stylesheet" href="/assets/market/pro.css">\n%s\n</head>\n') % (
        E(title), E(desc), url, E(title), E(desc), url, SITE, img, ld({'@context': 'https://schema.org', '@graph': graph}))
    t += ('<body%s>\n<header class="top"><div class="wrap top-in"><a class="brand" href="/"><img src="/assets/brand/logo-mark-64.png" alt="" width="28" height="28"><b>Builder<i>Pro</i></b></a>'
          '<nav class="nav" aria-label="Main"><a class="tl" href="/">Find a pro</a><a class="tl" href="/check.html">Check a contractor</a><a class="tl on" href="/ca/">Pros by city</a></nav>'
          '<a class="tl hm" href="/contractors.html" data-t="pro_cta">For contractors</a><a class="btn mint sm" href="/">Search pros</a></div></header>\n<main>\n%s\n</main>\n'
          '<footer class="ft"><div class="wrap"><div class="ft-g"><div><span class="ft-brand"><img src="/assets/brand/logo-mark-64.png" alt="" width="24" height="24">BuilderPro</span><p>Find a licensed contractor in California. Free for homeowners, and no account needed.</p></div>'
          '<nav aria-label="Homeowners"><b>Homeowners</b><a href="/">Search pros</a><a href="/check.html">Check a contractor</a><a href="/ca/">Pros by city</a><a href="/ca/contractors/">Contractors with permits</a></nav>'
          '<nav aria-label="Contractors"><b>Contractors</b><a href="/contractors.html" data-t="pro_cta">For contractors</a><a href="/contractors-pricing.html" data-t="pro_cta">Pricing</a><a href="/app.html">Log in</a></nav>'
          '<nav aria-label="Company"><b>BuilderPro</b><a href="mailto:support@builderpro-os.com">Contact us</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav></div>'
          '<div class="ft-b"><span>© BuilderPro · California</span><span>Facts come from public records. BuilderPro is not a government agency.</span></div></div></footer>\n'
          '<script src="/assets/market/pt.js" defer></script>\n</body>\n</html>\n') % (attrs, body)
    f = os.path.join(ROOT, path.strip('/'), 'index.html')
    os.makedirs(os.path.dirname(f), exist_ok=True)
    if not os.path.exists(f) or io.open(f, encoding='utf-8').read() != t: io.open(f, 'w', encoding='utf-8').write(t); WROTE.add(path); return 1
    return 0


def pic(q):
    d = PICS.get(q) or PICS['general contractor']
    return '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true">%s</svg>' % d.replace(' id="hv"', '')
def join(xs): xs = list(xs); return xs[0] if len(xs) == 1 else ', '.join(xs[:-1]) + ' and ' + xs[-1]
def where(p): return p['cn'] + (', CA' if p['ca'] else '')


def row(p):
    return '<a class="pr" href="%s"><b>%s</b><span>%s%s%s</span></a>' % (
        p['url'], E(p['nm']), plural(p['n'], 'permit'), ', %s since 2024' % format(p['since'], ',') if p['since'] else '', '' if p['thin'] else ' · last in ' + p['act']['last'][:4])


def pro_page(p, similar, cities, citypages):
    nm, kind, a = p['nm'], p['kind'][0], p['act']; lic = p['lic']
    report, prof = '/?id=ca:%s&rep=1' % lic, '/?id=ca:%s' % lic
    tel = re.sub(r'\D', '', p['phone'] or ''); tel = tel if phone(tel) else ''
    labels = [LABEL[c] for c in p['cls'] if c in LABEL]
    y0, y1 = p['f1'][:4], a['last'][:4]
    kinds = [(k, n) for k, n in p['kinds']]
    main = [KINDTXT.get(k, k.lower()) for k, n in kinds if k != 'Other' and n >= .12 * p['n']][:3]
    lead = '%s is %s based in %s, licensed in California since %s. ' % (nm, a_an(kind), where(p), p['iss'][:4])
    lead += 'City and county records show %s in their name since %s%s%s.' % (plural(p['n'], 'permit'), y0, ', mostly for ' + join(main) if main else '', '' if p['thin'] else ', the latest in ' + day(a['last'], False))
    due = p['exp'] <= (TODAY + datetime.timedelta(60)).isoformat()   # the page may be read after this day, and the state list can lag a renewal
    facts = [('License', '#%s · %s' % (lic, 'Renewal due' if due else 'Active'), 'Issued %s. %s' % (day(p['iss']), 'Active when we read the state list, and due for renewal on %s. Check that it was renewed.' % day(p['exp']) if due else 'Runs through %s.' % day(p['exp']))),
             ('Workers\' comp', {'i': 'On file', 'x': 'Exempt'}.get(p['wc'], 'Not listed'),
              {'i': ('Insurer: %s.' % nice(p['wco'])) if p['wco'] else 'A policy is on file with the state.', 'x': 'They told the state they have no employees. Ask who will be working at your home.'}.get(p['wc'], 'The state list shows no policy. Ask to see one.')),
             ('Contractor bond', usd(p['bamt']) if p['bamt'] else 'On file', 'Filed with %s.' % nice(p['bco'])),
             ('Licensed for', labels[0] if labels else kind, ', '.join(labels[1:]) + '.' if len(labels) > 1 else 'The type of work their license covers.')]
    ys = p['years']; thin = p['thin']; cur = max(max(ys), thin[0]) if thin else TODAY.year
    span = list(range(max(min(ys), cur - 13), cur + 1)); mx = max(ys.get(y, 0) for y in span) or 1
    early = sum(n for y, n in ys.items() if y < span[0])
    bars = ''.join('<li%s style="--h:%d"><b>%s</b><i></i><span>%s</span></li>' % (' class="lt"' if thin and y >= thin[0] else '', max(2, round(100 * ys.get(y, 0) / mx)) if ys.get(y) else 0, format(ys[y], ',') if ys.get(y) else '', '’%02d' % (y % 100)) for y in span)
    km = kinds[0][1] if kinds else 1; km = max(n for _, n in kinds)
    kbars = ''.join('<li style="--w:%d%%"><span>%s</span><b>%s</b><i></i></li>' % (max(2, round(100 * n / km)), E(k), format(n, ',')) for k, n in kinds[:6])
    more = []
    if a.get('v50') and a.get('vn', 0) >= 5:
        lo, hi = usd(a.get('v25') or a['v50']), usd(a.get('v75') or a['v50'])
        more.append('<p>%s. Permit values are often lower than the final price, so use this to compare, not as a quote.</p>' % (
            'Half of their permits list a job value between <b>%s</b> and <b>%s</b>' % (lo, hi) if lo != hi else 'A typical permit lists a job value of about <b>%s</b>' % usd(a['v50'])))
    if (p['ins'] or {}).get('ok'):
        more.append('<p>City inspectors have signed off on their work <b>%s</b>.</p>' % plural(p['ins']['ok'], 'time'))
    zt = collections.OrderedDict()
    for z, c, n in p['zones']: zt.setdefault(cityname(c), [0, []]); zt[cityname(c)][0] += n; zt[cityname(c)][1].append(z)
    zones = sorted(zt.items(), key=lambda t: -t[1][0])[:10]
    cs = city_slug(p['city']); hub = cs in cities
    tslug = p['kind'][1]; tcity = (tslug, p['city'].upper()) in citypages
    crumbs = [('BuilderPro', '/'), ('California', '/ca/')] + ([(p['cn'], '/ca/contractors/%s/' % cs)] if hub else [('Contractors', '/ca/contractors/')]) + [(nm, p['url'])]
    qa = [('Is %s licensed?' % nm, 'Yes. License #%s was active on the state license board\'s list when we last read it on %s, and %s. <a href="https://www.cslb.ca.gov/%s" rel="nofollow noopener" target="_blank">Check it with the state</a> before you sign.' % (lic, day(p['asof']), ('it is due for renewal on ' if due else 'it runs through ') + day(p['exp']), lic)),
          ('What kind of work does %s do?' % nm, with_note('Their license covers %s.%s' % (join(l.lower() if l != 'HVAC' else l for l in labels[:6]) if labels else 'contracting work', ' Most of their permits are for %s.' % join(main) if main else ''), lic_note(p['cls']))),
          ('Where does %s work?' % nm, 'They\'re based in %s.%s' % (where(p), ' Their permits are mostly in %s.' % join([c for c, _ in zones[:4]]) if zones else ' Their permits are in %s.' % join(p['areas'])))]
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs">%s</div><div class="ph1">%s<div><h1>%s</h1><p class="ph2">%s in %s · License #%s</p></div></div><p class="lead">%s</p>'
            '<div class="acts"><a class="btn mint" rel="nofollow" href="%s">See the full report</a>%s<a class="btn line" rel="nofollow" href="%s">Reviews and contact</a><button class="btn line" type="button" data-share="__SH__" data-t="share" data-pro="ca:__LIC__"><span class="ms">ios_share</span><span>Send to someone</span></button></div></div></section>').replace('__SH__', E('The license, insurance and permit record for %s' % nm)).replace('__LIC__', lic) % (
        ' › '.join('<a href="%s">%s</a>' % (u, E(n)) for n, u in crumbs[:-1]), pic(p['kind'][2]), E(nm), E(kind), E(where(p)), lic, E(lead), report,
        '<a class="btn line" href="tel:%s" data-t="call_click" data-pro="ca:%s">Call %s</a>' % (tel, lic, phone(tel)) if tel else '', prof)
    body += '<section class="sec s0"><div class="wrap"><h2>License and insurance</h2><div class="fx">%s</div><p class="note">%sFrom the California Contractors State License Board, read %s.</p></div></section>' % (
        ''.join('<div class="card"><small>%s</small><b>%s</b><p>%s</p></div>' % (E(k), E(v), E(d)) for k, v, d in facts), 'Name on the license: %s. ' % E(p['legal']) if p['legal'] else '', day(p['asof']))
    body += ('<section class="sec"><div class="wrap"><h2>Permits on record</h2><p class="sub">%s from %s to %s.</p><div class="grid2"><div class="card"><h3>By year</h3><ol class="yb" style="--n:%d">%s</ol>%s</div><div class="card"><h3>By kind of work</h3><ul class="kb">%s</ul></div></div>'
             '<div class="px">%s</div><p class="note">From %s permit records. Work they did in other places isn\'t counted here.%s</p></div></section>') % (
        plural(p['n'], 'permit'), y0, y1, len(span), bars, ('<p class="note">%s</p>' % ' '.join((['Plus %s before %d.' % (format(early, ','), span[0])] if early else []) + ([thin[1]] if thin else []))) if early or thin else '', kbars, ''.join(more), join(p['areas']), ' ' + ODBL if 'Marin County' in p['areas'] else '')
    if zones:
        body += '<section class="sec"><div class="wrap"><h2>Where they work</h2><p class="sub">Places with the most permits%s.</p><ul class="zn">%s</ul></div></section>' % (
            ', out of %s ZIP codes' % format(a['zn'], ',') if a.get('zn', 0) > 1 else '', ''.join('<li><b>%s</b><span>%s · %s</span></li>' % (E(c), ', '.join(v[1][:3]), plural(v[0], 'permit')) for c, v in zones))
    body += '<section class="sec"><div class="wrap narrow"><h2>Questions</h2><div class="faq">%s</div></div></section>' % ''.join('<details><summary>%s</summary><p>%s</p></details>' % (E(q), t if '<a ' in t else E(t)) for q, t in qa)
    if similar:
        body += '<section class="sec"><div class="wrap"><h2>Similar contractors%s</h2><p class="sub">Compare at least three before you hire.</p><div class="prs">%s</div><p class="lk">%s</p></div></section>' % (
            ' in ' + E(p['cn']) if all(q['city'] == p['city'] for q in similar) else ' nearby', ''.join(row(q) for q in similar),
            ' · '.join((['<a href="/ca/contractors/%s/">All contractors in %s</a>' % (cs, E(p['cn']))] if hub else []) + (['<a href="/ca/%s/%s/">%s in %s</a>' % (tslug, cs, E(TR[tslug][1]), E(p['cn']))] if tcity else []) + ([job_cost_pages.links(B, tslug, cs).replace('</a><a', '</a> · <a').replace('">', '">Cost: ', 1)] if tslug and job_cost_pages.links(B, tslug, cs) else []) + ['<a href="/check.html">Check any contractor</a>']))
    body += ('<section class="sec"><div class="wrap"><div class="band"><div><h2>Is this your business?</h2><p>Claim it free to add photos, reviews and services, so homeowners see your side before they call. No fee per lead.</p></div>'
             '<div class="cl"><a class="btn mint" href="/signup.html?claim=1&amp;lic=%s&amp;utm_source=propage" data-t="pro_signup_click" data-pro="ca:%s">Claim this page</a><a href="/contractors-badge.html?lic=%s" data-t="pro_cta">Rated 4.0 or higher? Get your website badge</a><a href="mailto:support@builderpro-os.com?subject=Page%%20for%%20license%%20%s">Something wrong? Ask us to fix or remove it</a></div></div>'
             '<p class="note">%s hasn\'t joined or paid BuilderPro. This page is made from public records and isn\'t a recommendation.</p></div></section>') % (lic, lic, lic, lic, E(nm))
    biz = {'@type': p['kind'][3], '@id': SITE + p['url'] + '#biz', 'name': nm, 'url': SITE + p['url'], 'address': {'@type': 'PostalAddress', 'addressLocality': p['cn'], **({'addressRegion': 'CA'} if p['ca'] else {}), 'postalCode': p['zip'], 'addressCountry': 'US'},
           'identifier': {'@type': 'PropertyValue', 'name': 'California contractor license', 'value': lic}}
    if p['legal']: biz['legalName'] = p['legal']
    if tel: biz['telephone'] = '+1' + tel
    if zones: biz['areaServed'] = [c for c, _ in zones[:5]]
    title = '%s · %s in %s · License %s' % (nm, kind, p['cn'], lic)
    if len(title) > 75: title = '%s · %s · License %s' % (nm, p['cn'], lic)
    desc = '%s, %s in %s. License #%s, %s, %s. See insurance, areas and similar pros.' % (nm, kind[0].lower() + kind[1:] if not kind.startswith('HVAC') else kind, where(p), lic, 'active since %s' % p['iss'][:4], plural(p['n'], 'permit') + ' on record' + ('' if p['thin'] else ', latest ' + day(a['last'], False)))
    return shell(p['url'], title, desc, body, [crumb(crumbs), biz], ' data-k="profile_view" data-pro="ca:%s"' % lic, img='h-pro-' + p['kind'][1] if p['kind'][1] else 'h-pro')


ORDER = ['general-contractors', 'electricians', 'plumbers', 'hvac', 'roofers', 'solar', 'pools', 'painters', 'landscapers', 'concrete', 'flooring', 'windows-doors', 'fencing']
def city_hub(slug, ps, citypages, others):
    cn = ps[0]['cn']; wh = where(ps[0]); by = collections.defaultdict(list)
    for p in ps: by[p['kind'][1]].append(p)
    order = [t for t in ORDER if t in by] + ([''] if '' in by else [])
    nm = lambda t: TR[t][1] if t else 'Other trades'
    tot = sum(p['n'] for p in ps); recent = sorted(ps, key=lambda p: -p['n'])[:3]
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › <a href="/ca/contractors/">Contractors</a> › %s</div><h1>Contractors in %s</h1>'
            '<p class="lead">%s based in %s have an active license, a bond and permits on record: %s permits between them.%s</p><nav class="tchips">%s</nav></div></section>') % (
        E(cn), E(wh), plural(len(ps), 'contractor'), E(cn), format(tot, ','),
        ' The most on record: %s.' % join('%s (%s)' % (E(p['nm']), format(p['n'], ',')) for p in recent) if len(ps) >= 6 else '',
        ''.join('<a href="#%s">%s%s <small>%d</small></a>' % (t or 'other', pic(TR[t][3] if t else ''), E(nm(t)), len(by[t])) for t in order))
    for t in order:
        q = sorted(by[t], key=lambda p: (-p['n'], p['nm']))
        body += '<section class="sec ct" id="%s"><div class="wrap"><h2>%s in %s</h2><p class="sub">Most permits on record first.%s</p><div class="prs">%s</div></div></section>' % (
            t or 'other', E(nm(t)), E(cn), ' <a href="/ca/%s/%s/">See every licensed one</a>' % (t, slug) if (t, ps[0]['city'].upper()) in citypages else '', ''.join(row(p) for p in q))
    body += '<section class="sec"><div class="wrap"><p class="note">Permits come from the City of Los Angeles, the City of San Francisco, San Diego County and Marin County, so work done elsewhere isn\'t counted. Los Angeles\'s main file ends in May 2023. Licenses come from the state license board. Being listed isn\'t a recommendation.</p></div></section>'
    body += '<section class="sec"><div class="wrap"><h2>Other cities</h2><nav class="links">%s</nav></div></section>' % ''.join('<a href="/ca/contractors/%s/">%s <small>%d</small></a>' % (s, E(c), n) for s, c, n in others)
    path = '/ca/contractors/%s/' % slug
    lst = {'@type': 'ItemList', 'name': 'Contractors in %s' % wh, 'numberOfItems': len(ps), 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': p['nm'], 'url': SITE + p['url']} for i, p in enumerate(sorted(ps, key=lambda p: -p['n'])[:20])]}
    return shell(path, 'Contractors in %s · %d with permits on record · BuilderPro' % (wh, len(ps)), '%d licensed contractors in %s with real permits on record. Compare electricians, plumbers, HVAC, roofers and general contractors by recent work, license and insurance.' % (len(ps), wh),
                 body, [crumb([('BuilderPro', '/'), ('California', '/ca/'), ('Contractors', '/ca/contractors/'), (cn, path)]), lst], ' data-k="city_view" data-near="%s"' % E(cn), img='h-check')


def main():
    pros = load(); by = collections.defaultdict(list)
    for p in pros: by[city_slug(p['city'])].append(p)
    cities = {s for s, v in by.items() if len(v) >= 3}
    data = json.load(io.open(os.path.join(ROOT, 'data', 'ca-city-pages.json'), encoding='utf-8'))
    citypages = set(B['live_pages'](data))
    # similar: the same trade in the same city, each one linking to the next six, so every page is linked from others
    ring = collections.defaultdict(list); wide = collections.defaultdict(list)
    for p in sorted(pros, key=lambda p: (-p['n'], p['lic'])): ring[(p['kind'][0], p['city'])].append(p); wide[(p['kind'][0], (p['zip'] or '')[:3])].append(p)
    def sim(p):
        out = []
        for g in (ring[(p['kind'][0], p['city'])], wide[(p['kind'][0], (p['zip'] or '')[:3])]):
            i = next(k for k, q in enumerate(g) if q is p)
            out += [q for q in g[i + 1:] + g[:i] if q not in out][:6 - len(out)]
            if len(out) >= 6: break
        return out
    changed = sum(pro_page(p, sim(p), cities, citypages) for p in pros)
    big = sorted(((s, by[s][0]['cn'], len(by[s])) for s in cities), key=lambda t: (-t[2], t[0]))   # ties by name, so a rebuild with no new data changes nothing
    for s in cities: changed += city_hub(s, by[s], citypages, [t for t in big if t[0] != s][:40])
    az = sorted(big, key=lambda t: t[1]); small = sorted((p for s, v in by.items() if s not in cities for p in v), key=lambda p: (p['cn'], p['nm']))
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/ca/">California</a> › Contractors</div><h1>California contractors with permits on record</h1>'
            '<p class="lead">%s licensed, bonded contractors with real city permits in their name. Pick a city to see how much they\'ve done, what they do and where.</p></div></section>'
            '<section class="sec s0"><div class="wrap"><h2>By city</h2><nav class="links">%s</nav></div></section>'
            '<section class="sec"><div class="wrap"><h2>Smaller towns and out of the area</h2><nav class="links l2">%s</nav></div></section>') % (
        format(len(pros), ','), ''.join('<a href="/ca/contractors/%s/">%s <small>%d</small></a>' % (s, E(c), n) for s, c, n in az), ''.join('<a href="%s">%s <small>%s</small></a>' % (p['url'], E(p['nm']), E(p['cn'])) for p in small))
    changed += shell('/ca/contractors/', 'California contractors with permits on record, by city · BuilderPro', '%s licensed, bonded California contractors with real city permits in their name. Browse by city and compare recent work, license and insurance.' % format(len(pros), ','),
                     body, [crumb([('BuilderPro', '/'), ('California', '/ca/'), ('Contractors', '/ca/contractors/')])], ' data-k="city_view"', img='h-check')
    # pages whose contractor is gone from the data (or asked to be): out
    keep = {p['url'].split('/')[3] for p in pros}; gone = 0
    for base, ok in (('ca/pro', keep), ('ca/contractors', cities)):
        for d in os.listdir(os.path.join(ROOT, base)):
            if d != 'index.html' and d not in ok: shutil.rmtree(os.path.join(ROOT, base, d)); gone += 1
    # the day a page last changed: the ones this run left alone keep their day, so Google only re-reads what is new
    f = os.path.join(ROOT, 'data', 'pros-sitemap.json'); was = dict(json.load(io.open(f, encoding='utf-8'))) if os.path.exists(f) else {}
    urls = ['/ca/contractors/'] + ['/ca/contractors/%s/' % s for s in sorted(cities)] + [p['url'] for p in pros]
    io.open(f, 'w', encoding='utf-8').write(json.dumps([[u, PAGES_DAY if u in WROTE else was.get(u, PAGES_DAY)] for u in urls], separators=(',', ':')))
    # for tools/build-pages.py: who has a page, and the busiest per trade and city
    busy = collections.defaultdict(list)
    for p in sorted(pros, key=lambda p: (-p['n'], p['lic'])):
        k = p['kind'][1] + '|' + p['city'].upper()
        if p['kind'][1] and len(busy[k]) < 9: busy[k].append([p['nm'], p['url'], p['n'], p['since']])
    # the same by permits on one- and two-family homes, for the cost pages (tools/job_cost_pages.py): no office builders
    homes = collections.defaultdict(list)
    for p in sorted(pros, key=lambda p: (-(p.get('h') or 0), p['lic'])):
        k = p['kind'][1] + '|' + p['city'].upper()
        if p['city'].upper() in ('SAN FRANCISCO', 'LOS ANGELES') and p['kind'][1] and (p.get('h') or 0) >= 5 and p['since'] and len(homes[k]) < 6: homes[k].append([p['nm'], p['url'], p['h']])
    gzip.GzipFile(os.path.join(ROOT, 'tools', 'data', 'pro-links.json.gz'), 'wb', mtime=0).write(json.dumps({'url': {p['lic']: p['url'] for p in pros}, 'busy': busy, 'homes': homes, 'hubs': sorted(cities)}, separators=(',', ':')).encode())
    # the badge page (contractors-badge.html) looks a license's page up here, 100 small files by the number's last two digits
    sh = {}
    for p in pros: sh.setdefault(p['lic'][-2:].zfill(2), {})[p['lic']] = p['url'].split('/')[3]
    os.makedirs(os.path.join(ROOT, 'data', 'pro-url'), exist_ok=True)
    for k in ['%02d' % n for n in range(100)]:
        io.open(os.path.join(ROOT, 'data', 'pro-url', k + '.json'), 'w', encoding='utf-8').write(json.dumps(sh.get(k, {}), separators=(',', ':'), sort_keys=True))
    print('contractor pages: %d, city lists: %d, changed %d, removed %d' % (len(pros), len(cities), changed, gone))


PAGES_DAY = '2027-01-02'   # bump to the day of each run that changes pages
TODAY = datetime.date(2026, 12, 31)   # the day the data was read: ages and years on the pages count from here
if __name__ == '__main__': main()
