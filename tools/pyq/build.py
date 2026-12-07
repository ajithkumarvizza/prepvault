#!/usr/bin/env python3
"""Builds the UGC NET previous-year paper content from official UGC NET Bureau PDFs.

    python3 tools/pyq/build.py --cache <dir> [--subjects 01,08,30,87] [--paper2-cycles keyed|all]

Steps
 1. inventory.py: reads every official cycle page and answer-key page (ugcnetonline.in).
 2. writes data/catalog/ugc-official-catalog.json: one record per official paper PDF
    (cycle x subject x paper), with its source URL and whether an official key exists.
 3. for the selected papers: downloads the PDF (and key PDF), parses English questions,
    attaches the official key, copies the PDFs to assets/pyq/ugc/ and writes
    data/pyq/ugc/<paperId>.json.
 4. writes tools/pyq/build-report.json with per-paper parse statistics.

Nothing is generated: question text and options come from the PDF, answers only from the
official key. Questions the parser is unsure about carry `flags`; the app then shows the
original page next to the question.
"""
import argparse, json, os, re, shutil, sys, time, urllib.request, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import inventory, parse_paper as P

UA = {'User-Agent': 'Mozilla/5.0 (offline study app content pipeline)'}
P1_PREF = ['W', 'P', 'A', None, 'X', 'Q', 'B']


def download(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 2000:
        return True
    try:
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
    except Exception as e:  # noqa: BLE001
        print('  download failed', url, e, file=sys.stderr)
        return False
    if not data.startswith(b'%PDF'):
        print('  not a PDF (broken official link)', url, file=sys.stderr)
        open(path + '.broken', 'w').write(url)
        return False
    open(path, 'wb').write(data)
    time.sleep(0.4)  # be gentle with the official server
    return True


def subject_map():
    d = json.load(open(os.path.join(ROOT, 'data/syllabus/ugc-p2.json')))
    return {s['code'].zfill(2): s for s in d['subjects']}


def paper_id(cycle, paper, code, set_):
    if paper == 'I':
        return f"{cycle}-p1-{(set_ or 'm').lower()}"
    return f"{cycle}-p{len(paper)}-{code.zfill(3)}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--subjects', default='01,08,30,87')
    ap.add_argument('--paper2-cycles', default='keyed', choices=['keyed', 'all', 'none'])
    ap.add_argument('--skip-paper1', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    pages_dir = os.path.join(a.cache, 'pages'); os.makedirs(pages_dir, exist_ok=True)
    pdf_dir = os.path.join(a.cache, 'pdf'); os.makedirs(pdf_dir, exist_ok=True)
    inv_path = os.path.join(a.cache, 'inventory.json')
    inventory.main(pages_dir, inv_path)
    inv = json.load(open(inv_path))
    smap = subject_map()
    wanted = {c.zfill(2) for c in a.subjects.split(',') if c}

    out_q = os.path.join(ROOT, 'data/pyq/ugc'); os.makedirs(out_q, exist_ok=True)
    out_pdf = os.path.join(ROOT, 'assets/pyq/ugc'); os.makedirs(out_pdf, exist_ok=True)

    catalog, report = [], []
    for c in inv['cycles']:
        keyed = bool(c['keys'])
        # one catalogue record per paper; Paper I sets collapse into one record with alternates
        p1 = [p for p in c['papers'] if p['paper'] == 'I']
        p1.sort(key=lambda p: P1_PREF.index(p['set']) if p['set'] in P1_PREF else 9)
        records = []
        if p1:
            records.append(('I', '00', 'General Paper on Teaching & Research Aptitude', p1[0], [p['set'] for p in p1]))
        for p in c['papers']:
            if p['paper'] in ('II', 'III'):
                records.append((p['paper'], p['code'], p['subject'], p, []))
        for paper, code, subject, p, sets in records:
            key = next((k for k in c['keys'] if k['paper'] == paper and k['code'] == code and (paper != 'I' or k['set'] == p['set'])), None)
            pid = paper_id(c['cycleId'], paper, code, p['set'])
            s = smap.get(code.zfill(2)) if paper != 'I' else None
            rec = {
                'id': pid, 'examId': 'ugc-net', 'cycleId': c['cycleId'], 'cycle': c['label'], 'year': c['year'], 'month': c['month'],
                'paper': f'Paper {paper}', 'paperCode': paper, 'subjectCode': code, 'subjectName': subject,
                'subjectId': 'ugc-p1' if paper == 'I' else (s['id'] if s else None),
                'set': p['set'], 'otherSets': [x for x in sets if x != p['set']],
                'language': 'English & Hindi (bilingual booklet)' if paper == 'I' else 'As published (most subjects English & Hindi; language papers in that language)',
                'authority': 'UGC NET Bureau (conducted by UGC until June 2014; by CBSE from December 2014 to July 2018)',
                'sourceUrl': p['url'], 'sourcePage': c['pageUrl'],
                'answerKeyUrl': key['url'] if key else None, 'answerKeyPage': key['page'] if key else None,
                'answerKeyStatus': 'official-final-revised' if key else 'not-available-on-official-archive',
                'availability': 'official-paper-available',
                'importStatus': 'not-imported', 'verificationStatus': 'not-verified',
                'materialType': 'official-original',
                'copyrightStatus': 'Official public document published by the UGC NET Bureau. Reproduced for personal, non-commercial study with attribution.',
            }
            catalog.append(rec)
            selected = (paper == 'I' and not a.skip_paper1) or (paper in ('II', 'III') and code.zfill(2) in wanted and (a.paper2_cycles == 'all' or (a.paper2_cycles == 'keyed' and keyed)))
            if not selected:
                continue
            qpdf = os.path.join(pdf_dir, pid + '.pdf')
            if not download(p['url'], qpdf):
                rec['availability'] = 'official-link-broken'
                rec['researchNote'] = 'The official archive lists this paper, but the link does not return a PDF.'
                report.append({'id': pid, 'status': 'failed-download'}); continue
            kpdf = None
            if key:
                kpdf = os.path.join(pdf_dir, pid + '-key.pdf')
                if not download(key['url'], kpdf):
                    kpdf = None
            res = P.parse(qpdf)
            kmap = P.parse_key(kpdf)[0] if kpdf else {}
            qs = res['questions']
            expected = res['info'].get('questions')
            issues = list(res['issues'])
            if kpdf and len(kmap) < len(qs):
                issues.append(f'key has {len(kmap)} answers for {len(qs)} questions')
            questions = []
            for q in qs:
                ans = kmap.get(q['number'])
                labels = q['optionLabels'] or ['A', 'B', 'C', 'D']
                opts = [{'id': 'ABCD'[i], 'label': labels[i], 'text': t} for i, t in enumerate(q['options'])]
                item = {
                    'id': f"{pid}-q{q['number']:03d}", 'number': q['number'], 'page': q['page'],
                    'examId': 'ugc-net', 'subjectId': rec['subjectId'], 'paperId': pid, 'year': c['year'], 'cycle': c['label'],
                    'type': 'mcq', 'text': q['text'], 'options': opts, 'passage': q.get('passage'),
                    'answer': [] if not ans or ans == '*' else ans.split(','),
                    'acceptAny': bool(ans and ',' in ans),
                    'keyStatus': 'dropped' if ans == '*' else ('official' if ans else 'unverified'),
                    'answerKeyType': 'official-final' if ans else 'not-officially-verified',
                    'flags': q['flags'],
                    'source': {
                        'type': 'official-key-verified' if ans else 'official-original',
                        'label': f"UGC NET {c['label']}, {rec['paper']}{' (' + subject + ')' if paper != 'I' else ''}, Set {p['set'] or '—'}, Q.{q['number']}",
                        'url': p['url'], 'keyUrl': key['url'] if key else None, 'page': q['page'],
                    },
                    'verification': 'unreviewed', 'difficulty': None, 'explanation': None,
                }
                questions.append(item)
            # Pre-2014 booklets: 60 questions of which any 50 are answered (100 marks)
            attempt = res['info'].get('attemptAny')
            meta = {
                'paperId': pid, 'catalog': rec, 'info': res['info'], 'parseMode': res.get('mode'), 'issues': issues,
                'attemptAny': attempt, 'questions': questions,
                'answerKey': {'id': pid + '-key', 'paperId': pid, 'type': 'official-final-revised', 'url': key['url'] if key else None,
                              'versions': [{'label': 'Revised (after grievances) key as published on the UGC NET Bureau archive', 'url': key['url'] if key else None, 'answers': kmap}]} if key else None,
            }
            json.dump(meta, open(os.path.join(out_q, pid + '.json'), 'w'), ensure_ascii=False, indent=0)
            shutil.copyfile(qpdf, os.path.join(out_pdf, pid + '.pdf'))
            if kpdf:
                shutil.copyfile(kpdf, os.path.join(out_pdf, pid + '-key.pdf'))
            flagged = sum(1 for q in questions if q['flags'])
            report.append({'id': pid, 'status': 'imported', 'questions': len(questions), 'expected': expected, 'keyed': bool(kmap), 'keyAnswers': len(kmap), 'flagged': flagged, 'issues': issues, 'mode': res.get('mode')})
            print(f"{pid}: {len(questions)}/{expected} questions, key {len(kmap)}, flagged {flagged} {issues}", file=sys.stderr)

    json.dump({'source': inv['source'], 'researchedOn': time.strftime('%Y-%m-%d'), 'papers': catalog}, open(os.path.join(ROOT, 'data/catalog/ugc-official-catalog.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(report, open(os.path.join(HERE, 'build-report.json'), 'w'), indent=1)
    print(f'catalogue: {len(catalog)} papers; imported: {sum(1 for r in report if r["status"] == "imported")}', file=sys.stderr)


if __name__ == '__main__':
    main()
