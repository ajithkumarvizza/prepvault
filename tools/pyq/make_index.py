#!/usr/bin/env python3
"""Decides which parsed papers ship with the app and writes the content index.

    python3 tools/pyq/make_index.py [--prune]

A paper ships only if every question printed in the booklet is present (parsed or added in
review). Papers that are incomplete are NOT shipped; their catalogue record says
'parse-incomplete' so the import page reports them as failed instead of hiding them.
--prune deletes the JSON and PDFs of papers that do not ship (they stay in the build cache).

Writes
  data/pyq/index.json                  list of shipped papers (loaded by js/content-loader.js)
  data/catalog/ugc-official-catalog.json  import / verification status per catalogue record
  data/catalog/pyq-catalog.json        NTA-era availability notes (research of 2026-12-07)
"""
import json, os, sys, glob, hashlib
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DATA = os.path.join(ROOT, 'data/pyq/ugc')
ASSETS = os.path.join(ROOT, 'assets/pyq/ugc')
CAT = os.path.join(ROOT, 'data/catalog/ugc-official-catalog.json')
NTA_CAT = os.path.join(ROOT, 'data/catalog/pyq-catalog.json')
RESEARCHED = '2026-12-07'


def duration(rec, info):
    return info.get('durationMin') or None


def main():
    prune = '--prune' in sys.argv
    cat = json.load(open(CAT))
    # The official archive occasionally links one PDF from two columns (e.g. a Paper II file
    # also under Paper III). Keep one record per paper id and note the double listing.
    seen, unique = {}, []
    for p in cat['papers']:
        if p['id'] in seen:
            first = seen[p['id']]
            if p.get('sourceUrl') != first.get('sourceUrl'):
                first.setdefault('alsoListedAt', []).append(p['sourceUrl'])
            first['archiveNote'] = 'The official archive lists this paper more than once (the same file appears in another column).'
            continue
        seen[p['id']] = p; unique.append(p)
    cat['papers'] = unique
    recs = {p['id']: p for p in cat['papers']}
    report = json.load(open(os.path.join(HERE, 'build-report.json')))
    attempted = {r['id']: r for r in report}
    shipped = []
    for f in sorted(glob.glob(os.path.join(DATA, '*.json'))):
        d = json.load(open(f))
        pid = d['paperId']
        rec = recs.get(pid)
        qs = d['questions']
        expected = d['info'].get('questions')
        nums = sorted(q['number'] for q in qs)
        complete = bool(expected) and nums == list(range(1, expected + 1))
        if not complete:
            if rec:
                rec.update(importStatus='parse-incomplete', verificationStatus='not-verified',
                           importNote=f'Text extraction recovered {len(qs)} of {expected or "?"} questions; the paper is not shipped as a test until every question is present.')
            if prune:
                os.remove(f)
                for ext in ('.pdf', '-key.pdf'):
                    p = os.path.join(ASSETS, pid + ext)
                    if os.path.exists(p): os.remove(p)
            continue
        verified = sum(1 for q in qs if q.get('verification') == 'verified-against-pdf')
        keyed = sum(1 for q in qs if q.get('keyStatus') in ('official', 'dropped'))
        vstatus = 'verified' if verified == len(qs) else ('verification-pending')
        pdf = f'assets/pyq/ugc/{pid}.pdf'
        key_pdf = f'assets/pyq/ugc/{pid}-key.pdf' if os.path.exists(os.path.join(ROOT, f'assets/pyq/ugc/{pid}-key.pdf')) else None
        attempt = d.get('attemptAny')
        marks_each = 2
        upd = dict(importStatus='imported', verificationStatus=vstatus, totalQuestions=len(qs), attemptAny=attempt,
                   maxMarks=(attempt or len(qs)) * marks_each, durationMin=duration(rec, d['info']),
                   questionCount=len(qs), verifiedQuestions=verified, keyedQuestions=keyed,
                   missingKeyQuestions=len(qs) - keyed, pdfPath=pdf, keyPdfPath=key_pdf,
                   answerKeyStatus=(rec or {}).get('answerKeyStatus'), importNote=None,
                   name=f"UGC NET {d['catalog']['cycle']} — {d['catalog']['paper']}" + ('' if d['catalog']['paperCode'] == 'I' else f" — {d['catalog']['subjectName']}"))
        if rec:
            rec.update(upd)
        h = hashlib.sha256(open(f, 'rb').read()).hexdigest()[:12]
        shipped.append({'id': pid, 'path': f'data/pyq/ugc/{pid}.json', 'hash': h, 'questions': len(qs), 'verified': verified, 'keyed': keyed})
    # every catalogue record has a name and an import status the import page understands
    for rec in cat['papers']:
        rec.setdefault('name', f"UGC NET {rec['cycle']} — {rec['paper']}" + ('' if rec['paperCode'] == 'I' else f" — {rec['subjectName']}"))
        if rec['id'] in attempted and attempted[rec['id']]['status'] == 'failed-download':
            rec.update(importStatus='failed', availability='official-link-broken',
                       importNote='The official archive lists this paper, but its link does not return a PDF (checked ' + RESEARCHED + ').')
        elif rec.get('importStatus') == 'not-imported':
            rec['importStatus'] = 'source-available'
        rec.setdefault('verificationStatus', 'not-verified')
        rec['origin'] = 'catalog'
    cat['researchedOn'] = RESEARCHED
    # long strings shared by every record live once in `defaults` (the loader merges them back)
    defaults = cat.get('defaults', {})
    for k in ('authority', 'copyrightStatus', 'materialType', 'examId'):
        vals = {r.get(k) for r in cat['papers'] if k in r}
        if len(vals) == 1:
            defaults[k] = vals.pop()
            for r in cat['papers']: r.pop(k, None)
    lang2 = 'As published (most subjects English & Hindi; language papers in that language)'
    defaults['language'] = lang2
    for r in cat['papers']:
        if r.get('language') == lang2: r.pop('language')
        for k in [k for k, v in r.items() if v is None or v == []]: r.pop(k)
    cat['defaults'] = defaults
    json.dump(cat, open(CAT, 'w'), ensure_ascii=False, separators=(',', ':'))
    iv = hashlib.sha256(json.dumps(shipped).encode()).hexdigest()[:12]
    json.dump({'version': iv, 'papers': shipped}, open(os.path.join(ROOT, 'data/pyq/index.json'), 'w'), indent=1)
    cv = hashlib.sha256(open(CAT, 'rb').read()).hexdigest()[:12]
    # the content loader re-applies a manifest file only when its version changes
    mp = os.path.join(ROOT, 'data/content-manifest.json')
    man = json.load(open(mp))
    for f in man['files']:
        if f['path'] == 'data/pyq/index.json': f['version'] = iv
        if f['path'] == 'data/catalog/ugc-official-catalog.json': f['version'] = cv

    # NTA era (December 2018 onwards): research result
    nta = json.load(open(NTA_CAT))
    for p in nta['papers']:
        if p['examId'] != 'ugc-net':
            continue
        if p.get('researchLevel') == 'shift':  # subject/shift records researched individually (official final-key links); keep as written
            continue
        p.update(availability='not-permanently-public', importStatus='not-publicly-available', answerKeyStatus='official-key-notices-only',
                 sourceUrl='https://ugcnet.nta.nic.in/archive/', copyrightStatus='National Testing Agency',
                 researchNote=('Researched ' + RESEARCHED + ': the NTA UGC NET archive (ugcnet.nta.nic.in/archive) lists public notices for provisional and final '
                               'answer keys. In NTA computer-based tests the question paper and recorded responses were shown only inside each candidate\'s '
                               'login during the answer-key challenge window; NTA keeps no permanent public question-paper archive, so this paper cannot be bundled. '
                               'If you saved your own copy from your candidate login, import it under Content Import with its source.'))
    nta['researchedOn'] = RESEARCHED
    nta['disclaimer'] = ('UGC NET December 2018 onwards (NTA) and RBI Grade B: no official question papers are publicly archived; see each record. '
                         'UGC NET June 2009 to July 2018 official papers are listed separately in ugc-official-catalog.json.')
    json.dump(nta, open(NTA_CAT, 'w'), ensure_ascii=False, indent=1)
    nv = hashlib.sha256(open(NTA_CAT, 'rb').read()).hexdigest()[:12]
    for f in man['files']:
        if f['path'] == 'data/catalog/pyq-catalog.json': f['version'] = nv
    json.dump(man, open(mp, 'w'), indent=2)
    print(f'shipped {len(shipped)} papers, {sum(s["questions"] for s in shipped)} questions, {sum(s["verified"] for s in shipped)} verified')


if __name__ == '__main__':
    main()
