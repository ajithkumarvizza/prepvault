# PrepVault: offline exam preparation for UGC NET and RBI Grade B

PrepVault is an offline-first Progressive Web App for preparing for **UGC NET** (Paper 1 and Paper 2) and **RBI Grade B**. It is a static site with no backend and no cloud database. Each student's progress, results and notes are stored in their own browser (IndexedDB) on their own device. It can be hosted free on GitHub Pages and installed like an app on phones and computers.

## Features

| Area | What it does |
|---|---|
| Learning | Syllabus Explorer (subject → unit → chapter → topic), study notes with highlights and personal notes, a formula & shortcut library, bookmarks, and a current-affairs notebook |
| Previous-year papers | 33 official UGC NET papers (2009–2018, 1,875 questions) with original PDFs and official answer keys where they were published, plus a catalogue of every official paper with its source |
| Practice | Practice & Preparation Centre: Beginner, Moderate and High levels with 10 tests each per topic; a question bank; descriptive answer practice; interview preparation |
| Examination | A computer-based test simulator: timer, question palette, mark for review, clear response, auto-save, resume, sectional timing and negative marking |
| Analytics | Detailed results, exam history with comparison and export, performance analytics, weak-area analysis, level analytics, PYQ trends, cut-off comparison and exam readiness |
| Revision & planning | Mistake Notebook, spaced-repetition Revision Centre (1/3/7/14/30 days) and a generated 7-day study planner |
| App | Single-user login, User Guide & Help Centre, backup and restore (optional encryption), offline use, installable PWA, light and dark themes |

## Technology

HTML5, CSS3 and vanilla JavaScript (ES modules), with no framework and no build step. IndexedDB through Dexie, Chart.js, PDF.js and Lucide icons, all bundled in `assets/vendor/` (no CDN). A service worker and web app manifest provide offline use and installation. Node.js is needed only for the developer tools and tests, not to run the app.

## Quick start (local)

```bash
cd NET_Pro
node tools/set-credentials.mjs                    # choose the login (once)
python3 -m http.server 8765 --bind 127.0.0.1      # any static server works
# open http://127.0.0.1:8765/
```

Use `http://` from `localhost`/`127.0.0.1`, or HTTPS. Opening `index.html` as a file (`file://`) does not work, because ES modules, service workers and the login's Web Crypto need a proper origin.

## Deploy to GitHub Pages

The repository includes `.github/workflows/deploy.yml`. Every push to `main`:
1. runs the unit tests and `tools/validate.mjs`, which checks imports, routes, paths, the manifest, data files, guide links, and that no login configuration was committed;
2. builds `_site/` with `tools/build-site.mjs`: it copies only the app files (not tools, tests or docs), adds the login from the `PREPVAULT_AUTH_CONFIG` secret, and regenerates the offline cache list so each deployment gets a new cache version;
3. publishes `_site/` with GitHub's official Pages actions.

If any check fails, nothing is published and the live site stays as it was. Pull requests are validated but never deployed.

**One-time setup**

1. Create the repository on GitHub. GitHub Pages on a free account needs a **public** repository.
2. Push the code (commands below).
3. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Set the site login. In the project folder, with the GitHub CLI (`gh`) logged in, run:
   ```bash
   node tools/set-credentials.mjs --github
   ```
   This stores only the salted verifier as the repository secret `PREPVAULT_AUTH_CONFIG`. Without the secret, the site deploys but stays locked with "Login has not been set up".
5. Start the deployment: **Actions → Deploy to GitHub Pages → Run workflow**, or push a commit. The site is published at `https://<user>.github.io/<repository>/`.

**First push**

```bash
git init -b main                       # only if this is not yet a Git repository
git add .
git commit -m "PrepVault: initial commit"
git remote add origin https://github.com/<user>/<repository>.git
git push -u origin main
```

**Updating the site later**

```bash
git status                             # review what changed
node --test "tests/*.test.mjs" && node tools/validate.mjs
git add -A && git commit -m "Describe the change"
git push                               # the workflow validates and redeploys
```

Open copies of the app show **"A new version of PrepVault is available"** with a **Reload** button. Nothing changes under a student until they choose to reload, and a test in progress is saved either way. Students' data is not affected by deployments.

**How it works under a repository subpath.** The app uses only relative paths and hash routes (`…/repository/#/history`), so deep links and refreshes need no server rewrites. The manifest's `start_url` and `scope` are relative (`./`), and the service worker is registered from the app folder, so its scope is `/<repository>/`. `404.html` redirects a mistyped path such as `/<repository>/history` to `#/history`. `.nojekyll` stops GitHub from processing the files.

## Your data on each device

- Each browser on each device has its own separate storage. A phone and a laptop do **not** share data, and there is **no automatic sync**.
- To move data, use **Backup & Restore**: download a backup on one device and restore it on the other (merge or replace).
- Deploying a new version never resets or migrates anyone's data except through the app's own database migrations (`js/database.js`, additive only).
- Clearing site data, private/incognito windows and some browsers' storage clean-up can erase local data. Back up regularly. **Storage → Request persistence** asks the browser to keep it.
- Nothing from IndexedDB is ever uploaded to GitHub or anywhere else.

## Login (single user)

PrepVault has exactly one login. There is no sign-up, registration, guest access or password recovery.

**Set or change the login** (run in the project folder, in your own terminal):

```bash
node tools/set-credentials.mjs                      # local copy: asks for username and password (hidden input)
node tools/set-credentials.mjs --session-hours 24   # also sets how long a login lasts (default 12 h)
node tools/set-credentials.mjs --github             # GitHub Pages site: stores it as the PREPVAULT_AUTH_CONFIG secret
node tools/set-credentials.mjs --disable            # remove the local login; the app stays locked
```

The committed `js/auth-config.js` is always the "not configured" template. Locally, the tool marks your configured copy `skip-worktree`, so Git does not pick it up, and the workflow refuses to deploy if a configuration is ever committed. The local login and the GitHub Pages login are separate; they can use the same or different passwords.

Until credentials are set, the app shows the login page with a "Login has not been set up" message and nothing else opens. The command writes `js/auth-config.js`, which holds only a random salt and a PBKDF2-SHA-256 verifier (600,000 iterations) of the username and password together. The username and password are not stored anywhere. Changing them signs out every session. The command also regenerates `sw-precache.js`.

**How it works.** `js/auth.js` is the central module. `js/app.js` shows the login page (`js/login.js`) before the database, content or any page module loads. A router guard re-checks the session on every navigation, and the session is also re-checked every 30 seconds, when the tab becomes visible and when another tab logs out. A session is a small record in localStorage (`pv.auth.session`) with an absolute expiry and a fingerprint of the current credentials. It contains no password. Logging out removes only that record. IndexedDB data is never touched. After 5 wrong attempts, logins pause for 30 seconds, doubling up to 15 minutes.

**Security limits. Read this.** PrepVault is a frontend-only, offline app, and GitHub Pages is **public static hosting**. Every file of the site, including the login verifier, can be downloaded by anyone who knows the address. The login is therefore a basic access restriction for everyday use. It is not strong authentication:
- Anyone who can open the browser's developer tools on this device can read the source, forge a session record, change the lock-out counter or read IndexedDB directly. The login does not encrypt data.
- The verifier is public to anyone who can download the site. A weak password can be brute-forced offline, so use a long, unique password.
- The study content (notes, questions, papers) is part of the public site and can be read without logging in by anyone who downloads the files. Only each student's own progress is private, because it never leaves their browser.
- Real protection needs credentials checked by a trusted server, or a native app using the operating system's authentication. Either one changes the architecture (backend or native wrapper) and has not been added.
- On a shared computer, also use a separate OS user account. Use encrypted backups.
- Web Crypto needs a secure context: serve over HTTPS or open from `localhost`/`127.0.0.1`.

## Run it

See **Quick start** above. Any static file server works.

```bash
cd NET_Pro
python3 -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/
```

After the first visit the app works fully offline. It can be installed from the browser menu with "Install app" or "Add to Home screen".

To deploy somewhere other than GitHub Pages (Netlify, nginx and so on), run `PREPVAULT_AUTH_CONFIG='…' node tools/build-site.mjs` and upload `_site/`. Serve it over HTTPS so the service worker and login can work.

## After changing any file

Regenerate the service-worker precache list:

```bash
node tools/gen-precache.mjs
```

This writes `sw-precache.js` with a content hash. The hash changes the cache name, so installed copies update. The deploy workflow regenerates it for the published files anyway, so a stale local copy cannot break a deployment.

## Tests

```bash
node --test "tests/*.test.mjs"
```

These are unit tests for:
- the evaluation engine: marking, negative marks, dropped questions, numerical tolerance, multi-select, "ungraded" for questions with no verified key, and "attempt any N" papers;
- the PDF question and answer-key parser;
- Practice Centre allocation: no question repeated across tests, gaps never padded, frozen tests stay fixed, and level recommendations.
- login: credential verification (matches the setup tool), exact username, session expiry and tampering, credential-change sign-out, lock-out timing and safe post-login redirects.

## Structure

| Path | Purpose |
|---|---|
| `index.html` | App shell (sidebar, top bar, bottom nav), with a CSP that allows scripts from the app's own origin only |
| `404.html`, `.nojekyll` | GitHub Pages helpers: redirect mistyped paths into the app; skip Jekyll processing |
| `.github/workflows/deploy.yml` | Validate → build → deploy to GitHub Pages |
| `js/auth.js`, `js/login.js`, `js/auth-config.js` | Single-user login: verification and sessions, the login page, the (uncommitted) verifier |
| `js/guide/`, `modules/guide/` | User Guide & Help Centre content, feature catalogue, contextual help |
| `tools/build-site.mjs`, `tools/validate.mjs`, `tools/set-credentials.mjs`, `tools/gen-precache.mjs` | Deployment build, pre-deploy checks, login setup, offline cache list |
| `js/router.js` | Hash router that lazily loads page modules from `modules/` |
| `js/database.js` | Dexie schema. **Migrations: add a new `db.version(n)` block and never remove a table** |
| `js/content-loader.js` | Seeds bundled content from `data/content-manifest.json`, with per-file versions. It never overwrites user-imported or edited records |
| `js/*-engine.js` | Evaluation, examination (test assembly and attempts), weak-area, revision (spaced repetition 1/3/7/14/30 days) and analytics engines |
| `js/practice-engine.js` | Practice & Preparation Centre: Beginner/Moderate/High × 10 tests per topic, deterministic non-overlapping allocation, gap reports, generation requests, level recommendations, performance snapshots |
| `js/pyq-meta.js` | One vocabulary for paper status, availability, answer-key status and material type |
| `js/backup-manager.js` | JSON backup with a SHA-256 checksum, optional AES-256-GCM encryption (PBKDF2), validation, and merge or replace restore |
| `js/pdf-importer.js` | PDF.js text extraction, question/option/answer-key detection and topic suggestion |
| `modules/**` | One file per page |
| `data/exam-config/exams.json` | Exams, tracks and **versioned exam patterns** (also editable in Settings → Exam patterns) |
| `data/syllabus/*.json` | Syllabus hierarchy (Subject → Unit → Chapter → Topic → Subtopic) |
| `data/catalog/ugc-official-catalog.json` | Every official UGC NET Bureau paper, June 2009 – July 2018 (2,933 records: cycle × subject × paper), with its source URL, answer-key status and import status |
| `data/catalog/pyq-catalog.json` | NTA-era UGC NET cycles and RBI Grade B records. None of these papers is publicly available, and each record says why |
| `data/pyq/index.json`, `data/pyq/ugc/*.json` | Bundled official papers: questions, options, passages, official keys with version history, explanations and topic tags |
| `assets/pyq/ugc/*.pdf` | The original official question-paper and answer-key PDFs (cached offline when first opened, or all at once from Import management) |
| `tools/pyq/` | The pipeline that builds the PYQ content (see below) |
| `docs/PYQ-COVERAGE.md` | Year-wise and subject-wise coverage report, generated from the data |
| `data/content/SCHEMA.md` | JSON schemas for importing questions, materials and syllabi |

## Content integrity

- **Previous-year papers come only from official documents.** The app bundles 33 UGC NET Bureau papers (1,875 questions): every Paper I from June 2009 to July 2018 except December 2010, whose official link is broken, plus 15 Paper II/III papers in Economics, Commerce, English and Computer Science. Each question's text and options were checked against the official PDF.
- **Answers come only from official keys.** The UGC NET Bureau published revised keys for June 2012 – June 2014 only, giving 1,185 keyed questions. The other 690 questions show **"Answer not officially verified"** and are not graded; any suggested answer is labelled unofficial. Where the reviewer doubts an official key, the official answer is still used and the concern is shown next to it. Dropped questions award marks as in the official key.
- **NTA-era (December 2018 onwards) UGC NET papers** were shown only in candidate logins, and **RBI Grade B** papers are not published. The library says so for each record. Memory-based material can be imported only under that label.
- Explanations, topic tags and suggested answers on previous-year questions were **drafted with AI** and are labelled so.
- Every question carries a source type: official original, official key-verified, memory-based, practice, or AI-generated.
- PYQ trend statistics use only **verified official** questions. Projections are labelled as estimates and their method is stated.
- The bundled study notes, practice questions, formulas, descriptive prompts and interview guidance were **drafted with AI** from the official syllabi. They are labelled as pending expert review.
- Cut-offs and current affairs are not bundled. The student records them with their source.
- Analytics use only recorded results. A topic is labelled only after at least 5 graded answers.

## Previous-year paper pipeline

```bash
python3 tools/pyq/build.py --cache <dir> --subjects 01,08,30,87 --paper2-cycles keyed   # inventory + download + parse + keys
python3 tools/pyq/apply_review.py                # merge page-by-page reviews (tools/pyq/review/*.json)
python3 tools/pyq/make_index.py --prune          # ship only complete papers, update catalogue + manifest versions
python3 tools/pyq/coverage_report.py             # docs/PYQ-COVERAGE.md
node tools/gen-precache.mjs
```

`build.py` reads only the official archive pages (ugcnetonline.in), downloads politely (one request at a time) and never invents content. A paper ships only if every printed question is present. A review may correct transcription, add a question the parser missed (transcribed from the PDF) and add explanations. It can never set an official answer.

**Copyright:** the bundled PDFs and question texts are official public documents of the UGC NET Bureau, reproduced for personal, non-commercial study with attribution and source links. Check the terms that apply to you before deploying publicly or commercially.

## Practice & Preparation Centre

Every topic has Beginner, Moderate and High levels (easy, medium and hard questions), each with Tests 01–10. Paper 2 subjects with units only work per unit. Tests hold 10, 20 or 30 questions and use only gradeable questions from the local bank. No question appears in two tests of the same topic and level. A test's question set is frozen when it is first started.

When the bank cannot fill a test, the test is shown as a gap and is never padded. The gap report exports a generation request that holds syllabus ids and counts only. Questions created for it must be labelled `ai-generated` (or `practice`), and the importer rejects any that claim an official or previous-year source. Levels are never locked; recommendations only suggest an order.

## Database schema v2

Version 2 adds `practiceTests`, `topicPerformance` and `difficultyPerformance`; every v1 table and record is kept. The other store names in the specification map onto existing tables:

| Requested store | Where it lives |
|---|---|
| importedQuestions, questionExplanations, questionSources | `questionBank` (each question carries its explanation, explanation source and source) |
| answerKeys (with version history) | `answerKeys.versions` |
| practiceTestQuestions | `practiceTests.questionIds` |
| testAttempts, testResults, importLogs | `examAttempts`, `examResults`, `importHistory` |
| mobileSettings | `appSettings` |
| paperVerification | `verification`, `keyConcern` and `reviewNotes` on each question; `review` and `verificationStatus` on each paper |

## Known limitations

- **UGC NET Paper 2:** all 83 subjects are listed. Unit outlines are included only for Economics, Commerce, English and Computer Science. Import the other syllabi as JSON from the official UGC syllabus PDFs (Content Import → Syllabus).
- **Previous-year coverage:** 2,868 official papers are listed with their source but not yet imported, mostly Paper II/III in other subjects. 32 papers were attempted but text extraction was incomplete, so they are not shipped. Extend `--subjects` and add reviews to bring more in.
- **Practice Centre:** the bank is far smaller than 30 tests × topic needs, so most levels show gaps. See the gap report.
- **OCR is not bundled.** Scanned PDFs with no text layer are detected. Run OCR elsewhere and paste the text into the importer.
- The **RBI DEPR and DSIM patterns** must be entered from the official notification (Settings → Exam patterns).
- Browsers show reminders only while the app is open.
- The optional PIN and the single-user login deter casual access. Neither one encrypts the database (see Login above).

## Future native app

The UI and engines are plain ES modules, and all storage goes through `js/database.js`. A Capacitor build can swap that layer for SQLite, migrating existing data through the same backup format.
