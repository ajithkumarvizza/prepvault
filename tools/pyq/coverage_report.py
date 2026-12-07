#!/usr/bin/env python3
"""Writes docs/PYQ-COVERAGE.md: year-wise and subject-wise coverage of previous-year papers,
computed from data/catalog/*.json and data/pyq/ugc/*.json (nothing is estimated).

    python3 tools/pyq/coverage_report.py
"""
import json, os, glob, collections
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))


def main():
    cat = json.load(open(os.path.join(ROOT, 'data/catalog/ugc-official-catalog.json')))
    nta = json.load(open(os.path.join(ROOT, 'data/catalog/pyq-catalog.json')))
    papers = {}
    for f in glob.glob(os.path.join(ROOT, 'data/pyq/ugc/*.json')):
        d = json.load(open(f)); papers[d['paperId']] = d
    recs = cat['papers']
    L = []
    w = L.append
    w('# Previous-year paper coverage\n')
    w(f"Generated from the bundled catalogue (researched {cat.get('researchedOn')}). Every number is counted from the records; nothing is estimated.\n")
    tq = sum(len(p['questions']) for p in papers.values())
    keyed = sum(1 for p in papers.values() for q in p['questions'] if q['keyStatus'] in ('official', 'dropped'))
    ver = sum(1 for p in papers.values() for q in p['questions'] if q.get('verification') == 'verified-against-pdf')
    st = collections.Counter(r['importStatus'] for r in recs)
    w('## Summary\n')
    w('| Measure | Count |\n|---|---:|')
    for k, v in [('UGC NET Bureau paper records (June 2009 – July 2018, cycle × subject × paper)', len(recs)),
                 ('Official PDF available on the archive', sum(1 for r in recs if r.get('availability') == 'official-paper-available')),
                 ('Official link broken', sum(1 for r in recs if r.get('availability') == 'official-link-broken')),
                 ('Imported and bundled as tests', st['imported']),
                 ('Attempted but text extraction incomplete (not shipped)', st['parse-incomplete']),
                 ('Source available, not yet imported', st['source-available']),
                 ('Bundled questions', tq), ('… with an official answer (or dropped in the official key)', keyed),
                 ('… without an official key ("Answer not officially verified")', tq - keyed),
                 ('… text and options checked against the official PDF', ver),
                 ('NTA-era UGC NET records (Dec 2018 onwards): not publicly available', sum(1 for p in nta['papers'] if p['examId'] == 'ugc-net')),
                 ('RBI Grade B records: not published by RBI', sum(1 for p in nta['papers'] if p['examId'] == 'rbi-grade-b'))]:
        w(f'| {k} | {v:,} |')
    w('\n## Year-wise (cycle)\n')
    w('| Cycle | Records | Official key published | Paper I bundled | Paper II/III bundled | Bundled questions | Official-key questions | Incomplete | Broken links |\n|---|---:|---|---|---:|---:|---:|---:|---:|')
    cycles = collections.OrderedDict()
    for r in sorted(recs, key=lambda r: (r['year'], r['month'])):
        cycles.setdefault(r['cycleId'], []).append(r)
    for cid, rs in cycles.items():
        imp = [r for r in rs if r['importStatus'] == 'imported']
        p1 = [r for r in imp if r['paperCode'] == 'I']
        qs = [q for r in imp for q in papers[r['id']]['questions']]
        k = sum(1 for q in qs if q['keyStatus'] in ('official', 'dropped'))
        haskey = any(r.get('answerKeyUrl') for r in rs)
        w(f"| {rs[0]['cycle']} | {len(rs)} | {'yes' if haskey else 'no'} | {'yes (set ' + (p1[0].get('set') or '—') + ')' if p1 else 'no'} | {len(imp) - len(p1)} | {len(qs)} | {k} | {sum(1 for r in rs if r['importStatus'] == 'parse-incomplete')} | {sum(1 for r in rs if r['importStatus'] == 'failed')} |")
    w('\n## Subject-wise\n')
    w('Papers bundled per subject, and how many official papers exist for it on the archive.\n')
    w('| Code | Subject | Records on archive | Bundled | Bundled questions | Incomplete |\n|---|---|---:|---:|---:|---:|')
    subj = collections.OrderedDict()
    for r in sorted(recs, key=lambda r: (r['subjectCode'].zfill(3), r['subjectName'])):
        subj.setdefault(r['subjectCode'].zfill(2), []).append(r)
    for code, rs in subj.items():
        imp = [r for r in rs if r['importStatus'] == 'imported']
        qn = sum(len(papers[r['id']]['questions']) for r in imp)
        w(f"| {code} | {rs[0]['subjectName']} | {len(rs)} | {len(imp)} | {qn} | {sum(1 for r in rs if r['importStatus'] == 'parse-incomplete')} |")
    w('\n## Bundled papers\n')
    w('| Paper | Questions | Official key | Checked against PDF | Reviewer key concerns |\n|---|---:|---:|---:|---:|')
    for pid in sorted(papers):
        d = papers[pid]; qs = d['questions']
        w(f"| {d['catalog']['cycle']} · {d['catalog']['paper']}{'' if d['catalog']['paperCode'] == 'I' else ' · ' + d['catalog']['subjectName']} | {len(qs)} | {sum(1 for q in qs if q['keyStatus'] in ('official', 'dropped'))} | {sum(1 for q in qs if q.get('verification') == 'verified-against-pdf')} | {sum(1 for q in qs if q.get('keyConcern'))} |")
    w('\n## Not available\n')
    w('- **UGC NET December 2018 onwards (NTA, computer-based):** question papers with recorded responses were shown only inside candidate logins during the answer-key challenge; the NTA archive lists answer-key notices but no permanent public papers.')
    w('- **RBI Grade B:** RBI does not publish question papers or answer keys. Memory-based material is never presented as official.')
    w('- **Official keys for December 2014 – July 2018** are not on the UGC NET archive (the CBSE NET site that hosted them is unreachable), so those papers show "Answer not officially verified" and are not graded.')
    w('- **December 2010 Paper I** and **December 2013 Paper II English**: the official links are broken.')
    open(os.path.join(ROOT, 'docs/PYQ-COVERAGE.md'), 'w').write('\n'.join(L) + '\n')
    print('wrote docs/PYQ-COVERAGE.md')


if __name__ == '__main__':
    main()
