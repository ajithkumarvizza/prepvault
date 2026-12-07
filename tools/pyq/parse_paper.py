#!/usr/bin/env python3
"""Parses an official UGC NET (UGC/CBSE era, 2009-2018) bilingual question booklet PDF into
structured English questions, and parses the official answer-key PDF.

    python3 parse_paper.py paper.pdf [key.pdf]      -> JSON on stdout

The text comes only from the PDF. Nothing is invented: when a question cannot be parsed
cleanly it is kept with `flags` describing the problem, so the app can show the original
page instead and the question can be corrected by hand.
"""
import json, re, subprocess, sys

WORDS = set()
try:
    WORDS = {w.strip().lower() for w in open('/usr/share/dict/american-english', encoding='utf-8', errors='ignore') if w.strip().isalpha()}
except OSError:
    pass

FOOTER = [
    re.compile(r'^[A-Z]{1,2}-?\d{2,5}(?:-\d{1,3})?(?:-[IVX]+)?$'),     # W-00, P-00018, J-00-14, D-0009
    re.compile(r'^!.*!$'),                                             # !J-00018-PAPER-I-SET-P!
    re.compile(r'^\d{1,2}$'),                                          # page number
    re.compile(r'^P\.?\s*T\.?\s*O\.?$', re.I),
    re.compile(r'^Paper[- ]*[IV]+$', re.I),
    re.compile(r'^\(?Space for Rough Work\)?$', re.I),
    re.compile(r'^Rough Work$', re.I),
    re.compile(r'^\[?Turn over\]?$', re.I),
]
PASSAGE_START = re.compile(r'^(?:Read the|Study the|Answer the|Consider the following (?:table|data|passage|graph|chart)|Given below is|The (?:following )?(?:table|graph|chart|pie|bar) |Questions? (?:No\.?\s*)?\d+\s*(?:to|-|–|and)\s*\d+|Directions?\s*[:(]|Answer questions)', re.I)


def english_ratio(text):
    toks = re.findall(r'[A-Za-z]{3,}', text)
    if not toks:
        return 0.0, 0
    hits = sum(1 for t in toks if t.lower() in WORDS or t.lower().rstrip('s') in WORDS)
    return hits / len(toks), hits


def is_english_line(s):
    if not s:
        return False
    non_ascii = sum(1 for ch in s if ord(ch) > 126 and ch not in '’‘“”–—…•`')
    if non_ascii / len(s) >= 0.08:
        return False
    if re.match(r'^(\d{1,3}\s*[.)]|\([A-Da-d1-4ivx]{1,3}\))\s', s):
        return True  # question-number and option lines are kept even with proper nouns
    toks = re.findall(r'[A-Za-z]{3,}', s)
    if len(toks) >= 3:
        r, _ = english_ratio(s)
        return r >= 0.3
    return True


def _page_sizes(pdf):
    out = subprocess.run(['pdfinfo', '-f', '1', '-l', '999', pdf], capture_output=True, text=True).stdout
    return [(float(w), float(h)) for w, h in re.findall(r'Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)', out)]


def pages_of(pdf, mode='raw'):
    if mode == 'columns':
        pages = []
        for n, (w, h) in enumerate(_page_sizes(pdf), start=1):
            half = []
            for x in (0, int(w / 2)):
                half.append(subprocess.run(['pdftotext', '-enc', 'UTF-8', '-f', str(n), '-l', str(n), '-r', '72', '-x', str(x), '-y', '0', '-W', str(int(w / 2) + 1), '-H', str(int(h) + 1), pdf, '-'], capture_output=True, text=True).stdout.replace('\f', ''))
            pages.append('\n'.join(half))
        return pages
    args = ['pdftotext', '-enc', 'UTF-8'] + (['-layout'] if mode == 'layout' else []) + [pdf, '-']
    t = subprocess.run(args, capture_output=True, text=True).stdout
    pages = t.split('\f')
    if mode == 'layout':
        pages = ['\n'.join(re.sub(r'[ \t]{2,}', '  ', l).strip() for l in pg.split('\n')) for pg in pages]
    return pages


def cover_info(pages):
    cover = ' '.join(pages[:2])
    info = {}
    m = re.search(r'Number of Questions in this Booklet\s*:?\s*(\d+)', cover, re.I)
    if m:
        info['questions'] = int(m.group(1))
    m = re.search(r'Maximum Marks\s*:?\s*(\d+)', cover, re.I)
    if m:
        info['maxMarks'] = int(m.group(1))
    m = re.search(r'Time\s*:?\s*(\d+)\s*(?:\S+\s*)?(hour|hours|minutes)', cover, re.I)
    if m:
        n = int(m.group(1)); info['durationMin'] = n * 60 if m.group(2).lower().startswith('hour') else n
    m = re.search(r'Time\s*:\s*(\d+)\s*(?:1/4|¼)', cover)
    if m:
        info['durationMin'] = int(m.group(1)) * 60 + 15
    m = re.search(r'attempt any\s*(\w+)\s*\((\d+)\)|answer any\s*(\w+)\s*\((\d+)\)|any (?:fifty|50) \((\d+)\)', cover, re.I)
    if m:
        info['attemptAny'] = int(next(g for g in m.groups()[1::2] if g) if any(m.groups()[1::2]) else 50)
    return info


def english_lines(pages):
    """Yields (page_no, line) for English content lines, skipping the cover and Hindi pages."""
    for pno, page in enumerate(pages, start=1):
        raw_lines = [l.strip() for l in page.split('\n')]
        r, hits = english_ratio(' '.join(seg for l in raw_lines for seg in l.split('  ') if seg.strip() and sum(ord(c) > 126 for c in seg) / len(seg) < 0.08))
        if hits < 12:
            continue  # Hindi page, blank or rough-work page
        if re.search(r'Instructions for the Candidates', page, re.I) and pno <= 2:
            continue  # cover page
        segs = []
        for l in raw_lines:
            if '  ' in l:  # layout mode: keep only the English column segments of a mixed line
                l = '  '.join(seg for seg in l.split('  ') if seg.strip() and is_english_line(seg.strip())).strip()
            segs.append(l)
        lines = [l for l in segs if is_english_line(l)]
        # strip footers anywhere (they appear at page bottoms, sometimes mid-stream in extraction order)
        lines = [l for l in lines if not any(p.match(l) for p in FOOTER)]
        for l in lines:
            yield pno, l


QSTART = re.compile(r'^(\d{1,3})\s*[.)]\s*(.*)$')


def split_questions(lines, expected):
    """State machine over English lines; accepts only the next expected question number."""
    questions, cur, nxt = [], None, 1
    pending_passage = None
    i = 0
    while i < len(lines):
        pno, l = lines[i]
        m = QSTART.match(l)
        if m and int(m.group(1)) == nxt:
            rest = m.group(2).strip()
            # the number must be followed by real English text (on this line or the next lines)
            follow = rest
            j = i + 1
            while not follow and j < len(lines) and j < i + 4:
                nl = lines[j][1]
                if QSTART.match(nl) and not re.match(r'^\d{1,3}\s*[.)]\s*\S', nl):
                    j += 1; continue
                follow = nl; j += 1
            if follow and re.search(r'[A-Za-z]{3,}', follow) and not re.match(r'^\(?[A-D1-4]\)', follow):
                if cur:
                    questions.append(cur)
                cur = {'number': nxt, 'page': pno, 'lines': [rest] if rest else [], 'passage': None}
                if pending_passage:
                    cur['passage'] = pending_passage
                nxt += 1
                i += 1
                continue
        if cur is not None:
            cur['lines'].append(l)
        i += 1
    if cur:
        questions.append(cur)
    return questions


OPT = re.compile(r'\(([A-D]|[1-4])\)')
NOT_OPTION_AFTER = re.compile(r'^[ \t]*(?:and \(|and [RB]\b|is (?:true|false|correct)|are (?:true|false|correct)|alone|both are)', re.I)
NOT_OPTION_BEFORE = re.compile(r'(?:Both|Assertion|Statement|Neither|either|Reason|nor|[a-z,] and|[a-z] that|[a-z] than)[ \t]*$')


def _markers(text):
    out = []
    for m in OPT.finditer(text):
        before, after = text[max(0, m.start() - 20):m.start()], text[m.end():m.end() + 20]
        if NOT_OPTION_AFTER.match(after) or NOT_OPTION_BEFORE.search(before):
            continue
        out.append((m.start(), m.end(), m.group(1)))
    return out


def _norm(o):
    return re.sub(r'[^a-z0-9]', '', o.lower())


def split_options(block):
    """Picks the option chain: the last run of four adjacent markers (A-D or 1-4) with
    non-empty texts; an earlier identical run (the bilingual echo or a re-typeset copy)
    is treated as the same options. Falls back to the last ordered chain."""
    text = '\n'.join(block)
    marks = _markers(text)
    chains = []
    for labels in (['A', 'B', 'C', 'D'], ['1', '2', '3', '4']):
        for i in range(len(marks) - 3):
            if [marks[i + k][2] for k in range(4)] == labels:
                ch = marks[i:i + 4]
                nxt = marks[i + 4][0] if i + 4 < len(marks) else len(text)
                opts = [text[ch[k][1]:(ch[k + 1][0] if k < 3 else nxt)].strip() for k in range(4)]
                if all(opts):
                    chains.append((ch[0][0], opts, labels, ch))
    if chains:
        chains.sort(key=lambda c: c[0])
        pos, opts, labels, ch = chains[-1]
        for c in chains[:-1]:
            if [_norm(o) for o in c[1]] == [_norm(o) for o in opts] or all(_norm(a).startswith(_norm(b)[:12]) or _norm(b).startswith(_norm(a)[:12]) for a, b in zip(c[1], opts)):
                pos, opts, labels = c[0], c[1], c[2]
                break
        # the last option must not run into an echo of the options
        last = opts[-1]
        m = OPT.search(last)
        if m and _norm(last[m.end():]).startswith(_norm(opts[0])[:8] or '#'):
            opts = opts[:-1] + [last[:m.start()].strip()]
        return text[:pos].strip(), opts, labels
    # fallback: last ordered chain anywhere
    for labels in (['A', 'B', 'C', 'D'], ['1', '2', '3', '4']):
        chain, want = [], 3
        for s_, e_, g in reversed(marks):
            if want >= 0 and g == labels[want]:
                chain.append((s_, e_, g)); want -= 1
        if len(chain) == 4:
            chain.reverse()
            opts = [text[chain[k][1]:(chain[k + 1][0] if k < 3 else len(text))].strip() for k in range(4)]
            return text[:chain[0][0]].strip(), opts, labels
    return text.strip(), [], None


def tidy(s):
    s = re.sub(r'[ \t]+', ' ', s)
    # join wrapped lines, but keep list-like lines (a), (i), A., List, Code on their own line
    out = []
    for line in s.split('\n'):
        line = line.strip()
        if not line:
            continue
        if out and not re.match(r'^(\(?[a-zivx]{1,4}[).]|[A-Z]\.|List|Set|Code|Column|Statement|Assertion|Reason|\(\w\))', line) and not re.search(r'[:?]$', out[-1]):
            out[-1] += ' ' + line
        else:
            out.append(line)
    return '\n'.join(out).replace(' ,', ',').replace(' ?', ' ?').strip()


FIGURE = re.compile(r'\b(table|figure|diagram|graph|chart|venn|pie|bar diagram|histogram|following data|map)\b', re.I)


def extract_trailing_passage(opts):
    """If the last option swallowed a passage/table heading for the next questions, cut it off."""
    if not opts:
        return opts, None
    last = opts[-1].split('\n')
    for k, line in enumerate(last):
        if k > 0 and PASSAGE_START.match(line):
            return opts[:-1] + ['\n'.join(last[:k])], '\n'.join(last[k:])
    return opts, None


def parse(pdf):
    best = None
    for mode in ('raw', 'layout', 'columns'):
        res = parse_mode(pdf, mode)
        score = len(res['questions']) * 10 - sum(len(q['flags']) * (3 if q['flags'] and q['flags'][0] in ('options-not-detected', 'option-text-check') else 1) for q in res['questions'])
        res['mode'] = mode
        if best is None or score > best[0]:
            best = (score, res)
    return best[1]


def parse_mode(pdf, mode):
    pages = pages_of(pdf, mode)
    info = cover_info(pages_of(pdf, 'raw'))
    lines = list(english_lines(pages))
    expected = info.get('questions')
    raw = split_questions(lines, expected)
    questions, carry = [], None
    for q in raw:
        stem, opts, labels = split_options(q['lines'])
        opts, passage_next = extract_trailing_passage(opts)
        flags = []
        stem_clean = stem
        pm = None
        for k, line in enumerate(stem.split('\n')):
            if k > 0 and PASSAGE_START.match(line):
                pm = k; break
        if len(opts) != 4:
            flags.append('options-not-detected')
        if FIGURE.search(stem) or (carry and FIGURE.search(carry)):
            flags.append('refers-to-table-or-figure')
        if any(re.search(r'\((?:[B-D]|[2-4])\)', o) for o in opts):
            flags.append('option-text-check')
        if any(len(o) > 400 for o in opts):
            flags.append('long-option-check')
        if len(stem) < 12:
            flags.append('short-stem-check')
        item = {
            'number': q['number'], 'page': q['page'], 'text': tidy(stem_clean),
            'options': [tidy(o) for o in opts], 'optionLabels': labels, 'flags': flags,
        }
        if carry:
            item['passage'] = tidy(carry)
        questions.append(item)
        if passage_next:
            carry = passage_next
            m = re.search(r'(\d+)\s*(?:to|-|–|and)\s*(\d+)', passage_next)
            item['_passageRange'] = [int(m.group(1)), int(m.group(2))] if m else None
        elif carry and questions:
            # keep carrying the passage only within its stated range
            rng = next((x.get('_passageRange') for x in reversed(questions) if x.get('_passageRange')), None)
            if not rng or q['number'] >= rng[1]:
                carry = None
    for q in questions:
        q.pop('_passageRange', None)
    issues = []
    if expected and len(questions) != expected:
        issues.append(f'parsed {len(questions)} of {expected} questions')
    nums = [q['number'] for q in questions]
    if nums != list(range(1, len(nums) + 1)):
        issues.append('numbering gap')
    return {'info': info, 'questions': questions, 'issues': issues}


def parse_key(pdf):
    """Returns {number: 'A'|'B'|'C'|'D'|'*'|'A,B'} from an official key PDF."""
    t = subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', pdf, '-'], capture_output=True, text=True).stdout
    key = {}
    if '| QNO | KEY |' in t.upper().replace('  ', ' ') or re.search(r'\|\s*QNO\s*\|\s*KEY\s*\|', t, re.I):
        # legend codes, e.g. "6==>C/D ARE CORRECT": a digit in the key cell stands for several answers
        legend = {m.group(1): ','.join(re.findall(r'[A-D]', m.group(2)))
                  for m in re.finditer(r'(\d)\s*==>\s*([A-D](?:\s*[/,&]\s*[A-D])+)\s*ARE\s+CORRECT', t, re.I)}
        for m in re.finditer(r'\|\s*(\d{1,3})\s*\|\s*([A-D](?:\s*[,&/]\s*[A-D])*|\*|X|\d)\s*(?=\|)', t):
            a = m.group(2).upper().replace(' ', '').replace('&', ',').replace('/', ',')
            if a.isdigit():
                if a not in legend:
                    continue
                a = legend[a]
            key.setdefault(int(m.group(1)), '*' if a == 'X' else a)
        return key, t
    for m in re.finditer(r'(?<![\d.])(\d{1,3})\s+([A-D](?:\s*(?:,|&|/|or)\s*[A-D])*|[A-D]{2,4}|\*|X|Dropped|Deleted)(?![A-Za-z])', t, re.I):
        n = int(m.group(1)); a = m.group(2).upper().replace(' ', '')
        if re.fullmatch(r'[A-D]{2,4}', a):  # "AB" = A or B accepted
            a = ','.join(a)
        if a in ('X', 'DROPPED', 'DELETED'):
            a = '*'
        a = re.sub(r'(?:&|/|OR)', ',', a)
        if n not in key:
            key[n] = a
    return key, t


if __name__ == '__main__':
    res = parse(sys.argv[1])
    if len(sys.argv) > 2:
        k, _ = parse_key(sys.argv[2])
        res['key'] = k
    json.dump(res, sys.stdout, indent=1, ensure_ascii=False)
