#!/usr/bin/env python3
"""Builds an inventory of every official UGC NET question paper and answer key PDF
listed on the UGC NET Bureau archive (https://ugcnetonline.in/previous_question_papers.php).

Usage:  python3 tools/pyq/inventory.py <cache_dir> <out_json>

Only official public pages are read. Nothing is fabricated: a paper or key appears in the
inventory only if the official page links to it.
"""
import html, json, os, re, sys, urllib.request, urllib.parse

BASE = 'https://ugcnetonline.in/'
UA = {'User-Agent': 'Mozilla/5.0 (offline study app content pipeline)'}

# cycle page -> (cycle id, label, year, month, key page(s))
CYCLES = [
    ('question_papers_june2009.php', 'ugc-2009-06', 'June 2009', 2009, 6, []),
    ('question_papers_dec2009.php', 'ugc-2009-12', 'December 2009', 2009, 12, []),
    ('question_papers_june2010.php', 'ugc-2010-06', 'June 2010', 2010, 6, []),
    ('question_papers_dec2010.php', 'ugc-2010-12', 'December 2010', 2010, 12, []),
    ('question_papers_june2011.php', 'ugc-2011-06', 'June 2011', 2011, 6, []),
    ('question_papers_dec2011.php', 'ugc-2011-12', 'December 2011', 2011, 12, []),
    ('question_papers_june2012.php', 'ugc-2012-06', 'June 2012', 2012, 6, ['Updated_keys_june2012.php']),
    ('question_papers_december2012.php', 'ugc-2012-12', 'December 2012', 2012, 12, ['Updated_keys_dec2012.php']),
    ('question_papers_june2013.php', 'ugc-2013-06', 'June 2013 (30 June 2013)', 2013, 6, ['Updated_keys_june2013_3006.php']),
    ('question_papers_june2013_reconducted_08092013.php', 'ugc-2013-06r', 'June 2013 (re-conducted 8 September 2013)', 2013, 9, ['Updated_keys_june2013_0809.php', 'Updated_keys_june2013_0809_delhi_ranchi.php']),
    ('question_papers_december2013.php', 'ugc-2013-12', 'December 2013', 2013, 12, ['Updated_keys_december2013.php']),
    ('question_papers_june2014.php', 'ugc-2014-06', 'June 2014', 2014, 6, ['Updated_keys_june2014.php']),
    ('question_papers_dec2014.php', 'ugc-2014-12', 'December 2014', 2014, 12, []),
    ('question_papers_june2015.php', 'ugc-2015-06', 'June 2015', 2015, 6, []),
    ('question_papers_dec2015.php', 'ugc-2015-12', 'December 2015', 2015, 12, []),
    ('question_papers_July 2016.php', 'ugc-2016-07', 'July 2016', 2016, 7, []),
    ('question_papers_jan2017.php', 'ugc-2017-01', 'January 2017', 2017, 1, []),
    ('question_papers_nov2017.php', 'ugc-2017-11', 'November 2017', 2017, 11, []),
    ('question_papers_july2018.php', 'ugc-2018-07', 'July 2018', 2018, 7, []),
]


def fetch(page, cache):
    path = os.path.join(cache, page.replace(' ', '_'))
    if not os.path.exists(path):
        url = BASE + urllib.parse.quote(page)
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            open(path, 'wb').write(r.read())
    return open(path, encoding='latin-1').read()


def clean(s):
    s = re.sub(r'<[^>]+>', ' ', s)
    return re.sub(r'\s+', ' ', html.unescape(s)).replace('\xa0', ' ').strip()


def pdf_url(href):
    href = html.unescape(href)
    if href.startswith('showPdf.php?p1='):
        href = href[len('showPdf.php?p1='):]
    href = urllib.parse.unquote(href)
    return BASE + urllib.parse.quote(href)


SET_RE = re.compile(r'(?:Set[-_ ]?([A-Z])\b|\b([A-Z]) Set\b|Set ([A-Z])\.pdf)', re.I)


def parse_rows(src):
    """Yields (code, subject, column_index, href) for every PDF link in the subject table."""
    rows = re.findall(r'<tr[^>]*>(.*?)</tr>', src, re.S | re.I)
    code = subject = None
    for row in rows:
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.S | re.I)
        if len(cells) < 3:
            continue
        c0, c1 = clean(cells[0]), clean(cells[1])
        if re.fullmatch(r'\d{2,3}', c0):
            code, subject = c0, c1
        for ci, cell in enumerate(cells):
            for href in re.findall(r'href="([^"]+\.pdf)"', cell, re.I):
                if code is not None:
                    yield code, subject, ci, href


def paper_of(ci, code, href=''):
    name = urllib.parse.unquote(href).split('/')[-1].upper().replace('%20', ' ')
    if code == '00':
        return 'I'
    if re.search(r'PAPER[-_ ]*III|[-_ ]III(?:[-_ .(]|$)', name):
        return 'III'
    if re.search(r'PAPER[-_ ]*II(?!I)|[-_ ]II(?:[-_ .(]|$)', name):
        return 'II'
    return {2: 'I', 4: 'II', 6: 'III'}.get(ci, '?')


def set_of(href):
    name = urllib.parse.unquote(href).split('/')[-1]
    pats = [r'SET[-_ ]?([A-Z])(?![A-Za-z])', r'\(([WXYZ])\)', r'SET[-_ ]?\(([A-Z])\)', r'^([WXYZ])-00', r'\b([A-D])\1{3}\b', r'\b([PQRS]) Set\b', r'Set ([A-Z])\.pdf']
    for pat in pats:
        m = re.search(pat, name, re.I if pat.startswith('SET') else 0)
        if m:
            return m.group(1).upper()
    return None


def main(cache, out):
    os.makedirs(cache, exist_ok=True)
    inv = []
    for page, cid, label, year, month, key_pages in CYCLES:
        src = fetch(page, cache)
        papers = []
        for code, subject, ci, href in parse_rows(src):
            papers.append({'code': code, 'subject': subject, 'paper': paper_of(ci, code, href), 'set': set_of(href), 'url': pdf_url(href)})
        keys = []
        for kp in key_pages:
            ksrc = fetch(kp, cache)
            for code, subject, ci, href in parse_rows(ksrc):
                full = href if href.startswith('http') else BASE + urllib.parse.quote(urllib.parse.unquote(href))
                keys.append({'code': code, 'subject': subject, 'paper': paper_of(ci, code, href), 'set': set_of(href), 'url': full, 'page': BASE + kp})
        inv.append({'cycleId': cid, 'label': label, 'year': year, 'month': month, 'pageUrl': BASE + urllib.parse.quote(page),
                    'keyPages': [BASE + k for k in key_pages], 'papers': papers, 'keys': keys})
        print(f'{cid}: {len(papers)} paper PDFs, {len(keys)} key PDFs', file=sys.stderr)
    json.dump({'source': BASE + 'previous_question_papers.php', 'cycles': inv}, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
