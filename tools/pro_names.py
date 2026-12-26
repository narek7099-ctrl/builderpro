"""Company names as people write them. The state list is all capitals: "T N T CONSTRUCTION INC", "ED'S ELECTRIC"."""
import re
KEEP = {'LLC', 'HVAC', 'II', 'III', 'IV', 'USA', 'LP', 'LLP', 'AC', 'ADU', 'US', 'LA', 'SF', 'JR'}
LOWER = {'of', 'and', 'the', 'for', 'in', 'by', 'on', 'at', 'to', 'de', 'dba'}
VOWEL = re.compile(r'[AEIOU]|..Y')


def word(w):
    u = w.upper()
    if u == 'JR': return 'Jr'
    if u in KEEP: return u
    if 2 <= len(u) <= 4 and u.isalpha() and not VOWEL.search(u) and u not in ('MR', 'MRS', 'DR', 'ST', 'LTD', 'BLDG', 'MFG', 'MT', 'SR', 'CTR', 'PLBG', 'HTG', 'SVC', 'MC', 'BY', 'MY', 'SKY', 'DRY', 'FLY', 'TY', 'CRTN'): return u
    w = re.sub(r"[A-Za-z]+", lambda m: m.group(0)[0].upper() + m.group(0)[1:].lower(), w)
    w = re.sub(r'(\d)(St|Nd|Rd|Th)\b', lambda m: m.group(1) + m.group(2).lower(), w)
    w = re.sub(r"'(S|T|Ll|Re|Ve)\b", lambda m: m.group(0).lower(), w)
    return re.sub(r'\bMc([a-z])', lambda m: 'Mc' + m.group(1).upper(), w)


def nice(s):
    s = re.sub(r'\s+', ' ', str(s or '')).strip(' ,.-')
    s = re.sub(r'(?<=\w) - (?=\w)', '-', s)
    s = re.sub(r"(?<![\w&'])((?:[A-Za-z] )+[A-Za-z])(?![\w'])(?! ?&)", lambda m: '\x01' + m.group(1).replace(' ', '') + '\x01', s)   # T N T -> TNT
    s = re.sub(r"\b([A-Za-z]) S (?=[A-Z])", lambda m: m.group(0), s)
    out = []
    for i, w in enumerate(s.split(' ')):
        if '\x01' in w: out.append(w.replace('\x01', '').upper())
        elif i and w.lower() in LOWER: out.append(w.lower())
        else: out.append(word(w))
    return re.sub(r'\s*,\s*', ', ', ' '.join(out)).replace(', Inc', ' Inc').replace(', LLC', ' LLC')


def cityname(c):
    return ' '.join(x.lower() if i and x.lower() in ('of', 'del', 'de', 'la') and x.lower() != 'la' else x[:1].upper() + x[1:].lower() for i, x in enumerate(re.sub(r'\s+', ' ', c or '').strip().split(' ')))


def split_dba(name, dba):
    """(the name they trade under, the legal name when it's different)"""
    m = re.match(r'(.{3,}?)\s+D\s?/?B\s?/?A\s+(.{3,})$', name or '', re.I)
    if m: return m.group(2), m.group(1)
    return (dba, name) if dba and dba.strip().upper() != (name or '').strip().upper() else (name, '')
