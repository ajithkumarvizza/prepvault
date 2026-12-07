#!/usr/bin/env python3
"""Merges human/AI verification reviews (tools/pyq/review/<paperId>.json) into the parsed
paper files (data/pyq/ugc/<paperId>.json).

    python3 tools/pyq/apply_review.py [paperId ...]

A review is a page-by-page check of the parsed text against the original PDF. It can:
  * correct question text, options and passages (transcription from the official PDF);
  * add questions the parser missed (again transcribed from the PDF);
  * classify each question (unit / chapter / topic, difficulty) and add an explanation.

It can NEVER set an official answer. `answer` comes only from the official key (build.py).
Where no official key exists, the reviewer's answer is stored as `suggestedAnswer` and the
app shows "Answer not officially verified" next to it; such questions are never graded.
Explanations are labelled as AI-drafted (`explanationSource`).
"""
import json, os, sys, glob
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
REVIEW = os.path.join(HERE, 'review')
DATA = os.path.join(ROOT, 'data/pyq/ugc')


def syllabus_ids():
    ids = {'topics': set(), 'chapters': set(), 'units': set()}
    for f in ('ugc-p1.json', 'ugc-p2.json'):
        d = json.load(open(os.path.join(ROOT, 'data/syllabus', f)))
        for s in d.get('subjects', [d]):
            for u in s.get('units', []):
                ids['units'].add(u['id'])
                for c in u.get('chapters', []):
                    ids['chapters'].add(c['id'])
                    for t in c.get('topics', []):
                        ids['topics'].add(t['id'])
    return ids


def clean_opts(opts):
    if not isinstance(opts, list):
        return None
    out = [str(o).strip() for o in opts]
    return out if len(out) >= 2 and all(out) else None


def apply(pid, ids):
    rp, dp = os.path.join(REVIEW, pid + '.json'), os.path.join(DATA, pid + '.json')
    if not (os.path.exists(rp) and os.path.exists(dp)):
        return None
    paper, review = json.load(open(dp)), json.load(open(rp))
    byno = {q['number']: q for q in paper['questions']}
    proto = paper['questions'][0]
    stats = {'reviewed': 0, 'verified': 0, 'added': 0, 'concerns': 0, 'badTopic': 0, 'suggested': 0}
    for r in review.get('questions', []):
        n = r.get('number')
        if not isinstance(n, int):
            continue
        q = byno.get(n)
        if q is None:
            if not (r.get('verified') and r.get('text') and clean_opts(r.get('options'))):
                continue
            # parser missed it; the reviewer transcribed it from the PDF
            q = {k: proto[k] for k in ('examId', 'subjectId', 'paperId', 'year', 'cycle', 'type')}
            q.update({'id': f"{pid}-q{n:03d}", 'number': n, 'page': r.get('page'), 'answer': [], 'acceptAny': False,
                      'keyStatus': 'unverified', 'answerKeyType': 'not-officially-verified', 'flags': ['added-in-review'],
                      'source': {**proto['source'], 'label': proto['source']['label'].rsplit('Q.', 1)[0] + f'Q.{n}', 'page': r.get('page')}})
            kmap = ((paper.get('answerKey') or {}).get('versions') or [{}])[-1].get('answers', {})
            ans = kmap.get(str(n)) or kmap.get(n)
            if ans:
                q['answer'] = [] if ans == '*' else ans.split(',')
                q['acceptAny'] = ',' in ans
                q['keyStatus'] = 'dropped' if ans == '*' else 'official'
                q['answerKeyType'] = 'official-final'
                q['source']['type'] = 'official-key-verified'
            paper['questions'].append(q); byno[n] = q; stats['added'] += 1
        stats['reviewed'] += 1
        if r.get('text'):
            q['text'] = r['text'].strip()
        opts = clean_opts(r.get('options'))
        if opts:
            labels = [o.get('label') for o in q.get('options', [])] if len(q.get('options', [])) == len(opts) else [None] * len(opts)
            q['options'] = [{'id': 'ABCDE'[i], 'label': labels[i] or 'ABCDE'[i], 'text': t} for i, t in enumerate(opts)]
        if 'passage' in r:
            q['passage'] = r['passage'] or None
        if r.get('type') in ('mcq', 'assertion-reason', 'match', 'sequence', 'comprehension', 'di', 'diagram'):
            q['type'] = r['type']
        if r.get('figure'):
            q['figureNote'] = 'This question refers to a figure or table in the original paper. Open the original page to see it.'
        for f, kind in (('topicId', 'topics'), ('chapterId', 'chapters'), ('unitId', 'units')):
            v = r.get(f)
            if v and v in ids[kind]:
                q[f] = v
            elif v:
                stats['badTopic'] += 1
        if r.get('difficulty') in ('easy', 'medium', 'hard'):
            q['difficulty'] = r['difficulty']
        has_key = q.get('keyStatus') in ('official', 'dropped')
        if r.get('explanation'):
            q['explanation'] = r['explanation'].strip()
            q['explanationSource'] = 'ai-drafted-official-key' if has_key else 'ai-drafted-unofficial'
        sug = [s for s in (r.get('suggestedAnswer') or []) if s in 'ABCDE']
        if not has_key and sug:
            q['suggestedAnswer'] = sug
            q['suggestedConfidence'] = r.get('suggestedConfidence')
            stats['suggested'] += 1
        else:
            q.pop('suggestedAnswer', None)
        if r.get('keyConcern'):
            q['keyConcern'] = r['keyConcern']; stats['concerns'] += 1
        if r.get('reviewNotes'):
            q['reviewNotes'] = r['reviewNotes']
        if r.get('verified'):
            q['verification'] = 'verified-against-pdf'
            q['flags'] = [f for f in q.get('flags', []) if f in ('added-in-review',)] + (['refers-to-table-or-figure'] if r.get('figure') else [])
            stats['verified'] += 1
    paper['questions'].sort(key=lambda q: q['number'])
    paper['review'] = {'by': review.get('reviewer'), 'pages': review.get('reviewedPages'), **stats}
    json.dump(paper, open(dp, 'w'), ensure_ascii=False, indent=0)
    return stats


def main():
    ids = syllabus_ids()
    pids = sys.argv[1:] or sorted(os.path.basename(p)[:-5] for p in glob.glob(os.path.join(REVIEW, '*.json')))
    for pid in pids:
        s = apply(pid, ids)
        print(pid, s if s is not None else 'skipped (missing review or paper)')


if __name__ == '__main__':
    main()
