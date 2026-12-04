# Learning Hub (Lean Six Sigma Green Belt trainer): product documentation

Version 0.5.1, 3 December 2026. This document describes how the product works, why it changed, and what the process looked like before (AS-IS) and after (TO-BE) each change. Every story has a text description and BPMN diagrams (`docs/bpmn/*.bpmn`, openable in bpmn.io or Camunda Modeler; the same diagrams are embedded here as SVG).

Companion files: [CHANGELOG.md](CHANGELOG.md), [CONTENT_REVIEW.md](CONTENT_REVIEW.md), [AI_INTEGRATION.md](AI_INTEGRATION.md), [analytics/](analytics/), [../README.md](../README.md).

## How this record was made

It was reconstructed from the working session in which the product was built (requests, decisions, errors and fixes) and then checked against the code, the tests and file timestamps. Where something could not be verified, it is marked **(not verified)**. Version numbers and dates were assigned retroactively: the dates come from file timestamps and the session, not from a release process.

## 1. Product overview

| Item | Description |
|---|---|
| Purpose | Learn and practise for the Lean Six Sigma (LSS) Green Belt certification, and (later) other IT and analytics courses. |
| Users | A self-learner (the product owner), and an interviewer who is shown the product as a Business Analyst portfolio piece. |
| Delivery | Static website: HTML, CSS and plain JavaScript. No server, no build step, no account. Progress is stored in the browser (localStorage). |
| Courses | Lean Six Sigma (live). CompTIA Security+, CompTIA Network+ and SQL show "Coming Soon!". |
| Content | 6 sections, 32 lessons, 123 quiz questions, 10 business cases. |
| Languages | English only (product owner's requirement). |

### 1.1 Modules

| File | Responsibility | Touches the screen? |
|---|---|---|
| `data/source_content.json` | The product owner's course data (primary source, never edited). | no |
| `data/extra_content.json` | Corrections, lesson notes and extra questions found by checking the source against the book. | no |
| `data/content-data.js` | Both JSON files wrapped for the browser (`tools/build-data.py`). | no |
| `js/content.js` | Merges source and extra content into sections, lessons and questions. | no |
| `js/store.js` | Saves and loads the learner's state (localStorage, with an in-memory fallback) and writes the technical activity log. | no |
| `js/engine.js` | Spaced repetition, weak-topic detection, review queue, progress %, quiz session rules. | no |
| `js/cases.js` | The 10 business cases, case scoring, case selection and case validation. | no |
| `js/config.js` | `AI_ENDPOINT` and timeout (dev override via localStorage). | no |
| `js/ai.js` | Asks the case generator for an AI case, validates it, falls back to a built-in case. | no |
| `worker/src/*` | Cloudflare Worker: retrieval (RAG), Gemini calls, case validation, limits. | no |
| `tools/rag/*` | Course chunker, offline index builder, mock Gemini, key checker. | no |
| `tools/test_ai.mjs` | 59 checks of the AI path. | no |
| `js/stats.js` | Statistics, mistakes and case statistics derived from the state. | no |
| `js/export.js` | Flat tables, CSV and JSON for analysis. | no |
| `js/app.js` | Screens, navigation (hash routes), menu, events. | yes |
| `tools/test.js` | Automated tests of everything above except the screens. | no |
| `tools/import_to_sqlite.py` | Loads an export into SQLite. | no |
| `tools/docs/*` | Generates the BPMN diagrams and the HTML version of this document. | no |

Logic modules have no access to the screen, so they run unchanged in Node for testing.

### 1.2 Screens and routes

| Route | Screen |
|---|---|
| `#/` | Learning Hub (course cards) |
| `#/lss` | Lean Six Sigma home: course progress, next lesson, smart review, sections |
| `#/section/:level` | Lessons of a section with progress |
| `#/lesson/:id` | Lesson notes, reference table, formulas, start quiz |
| `#/quiz`, `#/result` | Quiz session and its result |
| `#/cases`, `#/case`, `#/case-result` | Test my skills: list, one case, result |
| `#/stats`, `#/history`, `#/mistakes`, `#/log`, `#/export` | Statistics area (tabs); `#/log` is the Activity log |

The hamburger menu (top left) contains Learning Hub, Course, Test my skills, Statistics, History, Mistakes (with a badge of open mistakes), Activity log, Export data and Reset progress.

## 2. Operating principles

### 2.1 Course content

- The product owner's JSON is the primary source and is never modified. Everything that differs from it lives in `extra_content.json` and can be reverted by deleting the matching entry.
- Question ids are `<lesson>-q0` for the source question and `-q1`, `-q2`... for added ones.
- Result of the book check: 1 source question excluded (GB-03, ambiguous against the book), 4 lessons moved from Measure to Analyze (GB-12 to GB-15), references added or corrected for GB-18 to GB-22, GB-31 and GB-32, and 92 questions added. Totals: 31 source plus 92 added = 123 questions. Items beyond the book are labelled "Beyond the book".
- Lessons per section: Foundations 4, Define 3, Measure 4, Analyze 11, Improve 7, Control 3 (32 in total).
- Full findings: [CONTENT_REVIEW.md](CONTENT_REVIEW.md) (copied from the Android project).

### 2.2 Spaced repetition (per question)

Every answered question sits in a Leitner box from 0 to 5.

| Event | Effect |
|---|---|
| Correct answer, question is due | Box +1 (max 5); next review after 1, 3, 7, 14 or 30 days (box 0 means now) |
| Correct answer, question is not yet due | No box change (no credit for cramming) |
| Wrong answer | Box -2 (min 0) and due immediately; lapse counted |

Only the first attempt at a question in a session is recorded. The state keeps the last 8 results per question.

### 2.3 Weak-topic detection (per lesson)

1. Each answered question gets a recency-weighted accuracy: starting from the first result, `value = 0.6 * latest + 0.4 * value`.
2. Topic accuracy is the mean over its answered questions.
3. Weakness = `((1 - accuracy) * results + 0.5 * 2) / (results + 2)`, which pulls a topic with little data towards 0.5.
4. A topic is **weak** at weakness 0.45 or higher.

### 2.4 Review queue and mixing

- Ranking score of an answered question = 0.40 x due component + 0.35 x topic weakness + 0.20 x box gap + 0.05 x lapses. The due component is 0 if not due, else 0.6 plus 0.4 x how overdue it is (capped at one interval). Box gap = 1 - min(1, box / 3). Lapses count up to 3.
- **Smart review**: top 10 by score, at most 4 per topic, filled up from the rest if the cap leaves gaps.
- **Mixed into new lessons**: up to 2 questions with score of at least 0.35 from other topics, one per topic. They do not count towards passing the lesson.

### 2.5 Quiz session rules

A wrong answer is put back after two other questions and must be answered correctly before the session ends. Only first attempts count as learning data. A lesson is **passed** with a first-try score of at least 65% (2 of 3, or 3 of 4).

### 2.6 Progress

- Lesson progress = 25% for reading the lesson (a lesson counts as read when its quiz is started) + 75% for the mean question mastery (box / 3, capped at 100%).
- Section progress and course progress are the means of their lessons' progress. Because mastery needs correct answers on spaced days, 100% takes several days by design.
- Streak: consecutive calendar days with at least one answered question or finished case.

### 2.7 Test my skills (business cases)

| Rule | Description |
|---|---|
| Case | A realistic situation, a facts table, 2 multiple-choice decisions (1 point each, with an explanation), and a written task with 5 key points and a model answer. |
| Flow | Read, decide twice (explanation shown after each), write an approach (at least 20 characters), compare with the model answer, tick the key points covered, see the result. |
| Score | (correct decisions + ticked key points) / 7. Key points are **self-assessed**; the app does not grade free text. |
| Skill areas | Every decision and key point carries lesson ids (`tags`), so each attempt yields points earned and available per lesson. |
| Selection | The first unseen case in library order; once all are done, the case with the lowest latest score (older attempt first on a tie). The learner can also start any case from the list. |
| Result | Score ring, missed decisions with the reason, missed key points, and links to the matching lessons. |

The ten cases:

| Id | Title | Industry | Phase | Level | Main tools |
|---|---|---|---|---|---|
| CASE-01 | The afternoon discharge bottleneck | Healthcare | Define, Measure | 1 | Problem statement, swim lane, RACI, data collection |
| CASE-02 | Complaints in the contact centre | Telecommunications | Measure, Analyze | 1 | Pareto, fishbone, 5 Whys, FMEA |
| CASE-03 | Cereal bags that are not quite right | Food manufacturing | Analyze | 2 | Cp and Cpk, gage R&R, control charts |
| CASE-04 | Pickers who walk 7 kilometres a day | Logistics | Improve | 1 | Eight wastes (Motion), spaghetti diagram, 5S, kaizen |
| CASE-05 | Invoices with the wrong PO number | Finance | Measure, Improve | 2 | FMEA (RPN), mistake-proofing, control plan |
| CASE-06 | The 95-minute changeover | Beverage manufacturing | Improve | 2 | Takt time, quick changeover (SMED) |
| CASE-07 | Claims that wait for Friday | Insurance | Measure, Improve | 2 | Little's Law (beyond the book), flow and pull, value stream |
| CASE-08 | Three stores, three opinions about queues | Retail | Measure, Analyze | 2 | Voice of the customer, ANOVA |
| CASE-09 | Moulded housings that are too weak | Plastics manufacturing | Analyze, Improve | 3 | Design of experiments |
| CASE-10 | The improvement that faded away | Metal components | Control | 3 | Control plan, change management, standard work |

### 2.8 Statistics, history and mistakes

- **Statistics**: course progress, lessons passed, questions answered, accuracy, streak, questions due, progress per section, weak topics, and business-case results (average score, skill areas weakest first, recurring gaps).
- **History**: a chronological log of lesson quizzes, smart reviews, mistake practice and business cases (latest 500 events), with a filter.
- **Mistakes**: a question is an *open* mistake when its latest first attempt was wrong, and *resolved* when it was wrong before but right last time. Each shows the correct answer, the explanation and a link to the lesson. "Practice open mistakes" starts a session of up to 10.

### 2.9 Storage and export

- State is kept in the browser under the key `lss-green-belt.web.v1`: question states, lesson states, streak, events, answers (latest 5,000 first-try answers), case attempts, the text of AI-generated cases (`aiCases`, latest 30) and a technical activity log (`activity`, latest 300). If storage is blocked it is kept in memory only.
- **Export data** offers one JSON file or 9 CSV files. `tools/import_to_sqlite.py` loads the JSON into SQLite (schema in `docs/analytics/schema.sql`, 9 sample queries in `queries.sql`).
- No personal data is collected. The product makes no network calls unless the AI case generator is configured; then only weak-topic ids and titles and recent case ids are sent.

### 2.9a Activity log

The **Activity log** screen (`#/log`) shows, newest first: AI case requests, exports, and the finished quizzes, reviews and cases (the learning events of History). For every AI request it records the total time measured in the browser, whether it succeeded, and on failure the error code, HTTP status and message. The Worker adds its own timings in the response header `X-LSS-Timing` (embedding time, generation time over all attempts, number of attempts, total time, model); the page can read it because the Worker lists it in `Access-Control-Expose-Headers`. A summary shows request count, successes, failures, median time of successful requests and the slowest. Filters: All, AI requests, Learning, Other. The technical entries are in `state.activity` (latest 300) and in the export table `activity`. Nothing leaves the browser: the log is not sent anywhere. The Worker's own log (`npx wrangler tail`) additionally prints the real error of a failed request, which is never shown to the learner.

### 2.10 AI case generation (Gemini + RAG)

`js/ai.js` calls the case generator (a Cloudflare Worker) only when `AI_ENDPOINT` in `js/config.js` is set (default `null`). The request carries the learner's weak topics (id and title) and recent case ids. The Worker embeds a query, retrieves the 8 most similar course chunks (max 3 per lesson, small boost for weak lessons) from the offline index `data/rag-index.json`, asks Gemini for one case as JSON restricted to those excerpts, validates it (one retry) and returns it. The browser validates again. On any failure or a 60-second timeout, the next built-in case is used with a note. The key lives only as a Worker secret. The RAG source is course content only, not the e-book. AI cases are kept in `state.aiCases` (latest 30). Full setup and limits: [AI_INTEGRATION.md](AI_INTEGRATION.md).

## 3. User stories: AS-IS, TO-BE and changes

Each story lists the request, what the process looked like before, what it looks like now, and what changed.

---

### S1. Duolingo-style Lean Six Sigma trainer (Android)

**Request (30 Nov 2026, translated from Lithuanian).** Build a Duolingo-style Android app that helps learn LSS. The JSON file is the main information source; the e-book PDF is used to check that questions are accurate and not misleading. The app has sections, each with categories and lessons, a quiz at the end of every lesson, % progress for the whole course and for each section, and an algorithm that detects which topics are hard from the quiz answers and repeats them. Everything in English.

**Acceptance criteria**

| Id | Requirement | Where it is met |
|---|---|---|
| R1.1 | JSON is the primary source | `source_content.json` kept unchanged |
| R1.2 | Questions checked against the e-book | Book check and `extra_content.json` (section 2.1) |
| R1.3 | Sections, categories, lessons | 6 sections, 32 lessons |
| R1.4 | Quiz at the end of each lesson | Quiz per lesson, pass mark 65% |
| R1.5 | % progress for course and section | Section 2.6 |
| R1.6 | Weak topics detected and repeated | Sections 2.2 to 2.5 |
| R1.7 | All in English | All screens and content |

**AS-IS.** There was no app. The learner read the e-book and the JSON content and tested themselves ad hoc, with no record of which topics were weak. This AS-IS is inferred from the request (not observed).

![S1-1 AS-IS](bpmn/S1-1.svg)

**TO-BE.** The learner studies lesson by lesson. Each quiz mixes in up to two weak or due questions from earlier topics, wrong answers return within the session, and the app updates the Leitner boxes, topic weakness and progress after each quiz.

![S1-2 TO-BE learning loop](bpmn/S1-2.svg)

The weak-topic algorithm also drives "Smart review":

![S1-4 TO-BE smart review](bpmn/S1-4.svg)

The content was checked against the book before use:

![S1-3 TO-BE content pipeline](bpmn/S1-3.svg)

**What changed:** from unstructured self-study to a guided course with measured progress and automatic repetition of weak topics.

**Decisions.** The source JSON was left untouched; corrections are layered on top. A draft content file written from general knowledge early in the session was discarded once the real JSON and book had been read.

**Verification.** The engine (Kotlin) compiled and passed 29 behaviour checks. **(not verified)** The Android screens and the Gradle build were never built or run (no Android SDK or network in the build environment); the owner was told to expect small fixes on the first Android Studio build.

---

### S2. From Android to a website

**Request (1 Dec 2026, translated).** Rebuild the app for Windows or computer instead of Android. What is the cheapest suitable option? (1) AI integration will be added to the project later. (2) It should be easy to access and show in interviews as a Business Analyst portfolio piece. Follow-up: rebuild the code as a website.

**Decision.** A static website (HTML, CSS, JavaScript): no cost to build or host, no install step, a link can be shared with an interviewer, and a server-side AI proxy can be added later. No other option was built; a detailed comparison of alternatives is not part of this record.

**AS-IS.** To run the app, the owner had to install Android Studio, build the project and run it on an Android device or emulator. It worked on Android only.

![S2-1 AS-IS](bpmn/S2-1.svg)

**TO-BE.** The owner publishes a static folder to free hosting (or double-clicks `index.html`). Anyone opens the URL in a browser, on a computer or a phone. Progress is saved in that browser.

![S2-2 TO-BE](bpmn/S2-2.svg)

**What changed**

- The engine, content merge and statistics were re-implemented in JavaScript (`engine.js`, `content.js`, `stats.js`) with the same rules as the Kotlin version, and the same content files.
- Storage moved from the phone to the browser (`store.js`).
- A new interface (`index.html`, `css/styles.css`, `js/app.js`) with light and dark themes, keyboard answers (1 to 4, Enter) and a layout that works on phones.

**Verification.** `tools/test.js` checks content counts, the scheduler, weak topics, progress, streaks, quiz sessions and statistics. **A real defect was caught:** the port made a wrongly answered question due again only after its box interval, instead of immediately; it was fixed and a test was added (see the changelog). A separate browser click-through (Playwright) covered the main flows; it is not part of the repository.

---

### S3. Hamburger menu and "Test my skills" (10 business cases)

**Request (1 Dec 2026, sent again on 2 Dec; translated).** Add a "sandwich" (hamburger) menu zone to reach another function, "Test my skills". The function would call an AI through an API to create a realistic situation that tests how well the learner can apply LSS knowledge to solve or find business problems. The AI API will come later, so instead create 10 business cases that the app presents one at a time to test how the learner uses LSS strategies.

**AS-IS.** The learner finished a lesson, answered recall multiple-choice questions and saw a score and weak topics. Applying LSS to a business problem was never tested.

![S3-1 AS-IS](bpmn/S3-1.svg)

**TO-BE.** The menu leads to Test my skills. The app picks the next case (unseen first, then the weakest). The learner reads the situation, makes two scored decisions, writes an approach, compares it with a model answer, ticks the key points covered, and gets a result linked to lessons.

![S3-2 TO-BE](bpmn/S3-2.svg)

**What changed**

- New module `js/cases.js` with the ten cases (table in section 2.7), scoring and selection; a hamburger menu and the Test my skills screens in `app.js`.
- Case facts that are calculations were checked: Pareto share (65%), Cp/Cpk (1.11 and 0.89), RPN (336), takt time (0.5 min), Little's Law (480), 2^3 treatment combinations (8).
- Case content was written from the book's topics, not copied from it. **(not verified)** Not every key point was checked against the book page by page; the Little's Law item is outside the book and is marked so. The owner should review wording before an interview.

**Limitations.** Written answers are compared by the learner, not graded by the app, so the score depends on honest self-assessment.

---

### S4. Statistics, history and mistakes

**Request (1 Dec 2026, translated).** In the new menu, add a function that accumulates and shows statistics and the history of tests and mistakes.

**AS-IS.** After a quiz the learner saw only a score and progress %. Past results and wrong answers were not kept in a form the learner could browse.

![S4-1 AS-IS](bpmn/S4-1.svg)

**TO-BE.** Every finished quiz, review or case is logged and saved. The learner opens Statistics, History or Mistakes and the app derives the views from the saved data. Open mistakes can be practised directly.

![S4-2 TO-BE](bpmn/S4-2.svg)

**What changed**

- `stats.js` derives overview, per-section figures, weak topics, open and resolved mistakes, and business-case skill areas and gaps.
- An event log (`state.events`, latest 500) and a case-attempt record (`state.cases`).
- Screens: Statistics (overview), History (with filter) and Mistakes (with "Practice open mistakes").

**Verification.** Automated tests cover mistake classification (open to resolved after a later correct answer), overview figures and case statistics; the click-through confirmed that history persists after a reload and is cleared by Reset.

---

### S5. AI hook for generated cases (prepared; superseded by S9)

**Request (1 Dec 2026, translated).** "Test my skills" should later call an AI through an API to generate cases; the API will come later.

**AS-IS.** A fixed set of cases only; no variety or personalisation.

![S5-1 AS-IS](bpmn/S5-1.svg)

**TO-BE (prepared).** When an AI endpoint is configured, the app sends the learner's weak topics to a proxy. The proxy (which holds the API key) returns one case. The app validates it and falls back to a built-in case if the case is invalid, late or the call fails. Today the endpoint is not set, so the built-in cases are always used.

![S5-2 TO-BE](bpmn/S5-2.svg)

**What changed:** a case format that is validated by code (`cases.validate`), `js/ai.js` with timeout and fallback, and the guide `docs/AI_INTEGRATION.md`.

**(not verified)** No AI service or proxy exists yet, so the network path has not been run; only the fallback and the validation are tested.

---

### S6. Learning Hub with four courses

**Request (2 Dec 2026, translated).** Make the main menu "Learning Hub" with choices for courses: 1. Lean Six Sigma, 2. CompTIA Security+, 3. CompTIA Network+, 4. SQL. Courses the owner will study in the future will be available from it; LSS is available now and the others show "Coming Soon!".

**AS-IS.** The app opened directly on the Lean Six Sigma course; there was no place for other courses.

![S6-1 AS-IS](bpmn/S6-1.svg)

**TO-BE.** The app opens on the Learning Hub with four cards. The Lean Six Sigma card shows overall progress and opens the course. The other three cards are marked "Coming Soon!" and are not links.

![S6-2 TO-BE](bpmn/S6-2.svg)

**What changed**

- Route `#/` is now the Hub; the Lean Six Sigma home moved to `#/lss` (breaking change for old bookmarks to the course home).
- The menu has a Learning Hub entry; Course, Test my skills, Statistics and the rest are grouped under "Lean Six Sigma". Statistics, History and Mistakes still cover Lean Six Sigma only.
- Page title and logo changed to Learning Hub (LH).
- Adding a course later means adding it to the course list in `app.js` and giving it its own content and screens.

**Verification.** The click-through checks the four cards, the three "Coming Soon!" chips and that only one card is a link.

---

### S7. Database recommendation and data export

**Request (2 Dec 2026, translated).** Which database would be best to keep for free on a computer or in the cloud like Google Drive, and in which format, so that analysis can be done from it? Then: "Add it" (the export).

**Recommendation.** SQLite: a single file, free, no server, readable by DB Browser for SQLite, Python, Excel or Power BI, and a real SQL database that can also serve the future SQL course. Keep the live file on the computer and use Google Drive only for backups (a database file in a synced folder, or edited from two places, can be corrupted). CSV is the simple exchange format. For syncing between devices later, a hosted database (for example Supabase or Cloudflare D1) would be needed. **(not verified)** The hosted options were named, not tried.

**AS-IS.** Data existed only in the browser, behind the built-in Statistics page.

![S7-1 AS-IS](bpmn/S7-1.svg)

**TO-BE.** The app also logs every first-try answer. From Export data the learner downloads JSON or CSV, imports the JSON into SQLite with one command, and analyses it with SQL or pandas.

![S7-2 TO-BE](bpmn/S7-2.svg)

**What changed**

- `state.answers`: every first-try answer with time, question id, result and kind (latest 5,000). Answers given before this change are not in the log (the question states still hold their summary).
- `js/export.js` builds 8 tables (9 since S10, which adds `activity`): `categories`, `questions`, `question_state`, `answers`, `events`, `category_progress`, `case_attempts`, `case_tag_scores`. CSV files carry a BOM so Excel reads them as UTF-8.
- `tools/import_to_sqlite.py`, `docs/analytics/schema.sql` and 9 sample queries (accuracy by section, weakest lessons, hardest questions, learning curve, case skill areas, knowledge versus application gap, reviews due).

**Verification.** Unit tests cover the tables, CSV escaping and old saved states. An end-to-end run in a browser downloaded the JSON and a CSV, the importer loaded them into SQLite, and all 9 sample queries ran against the result.

---

### S8. This documentation

**Request (2 Dec 2026, translated).** Create documentation from this conversation that shows working principles, change logs and AS-IS to TO-BE changes, in text and in BPMN diagrams, for every story and change.

**What was built.** This document, `CHANGELOG.md`, and 20 BPMN 2.0 diagrams generated from one specification (`tools/docs/diagrams.py`) into `.bpmn` and `.svg` files, plus `documentation.html` (this document with diagrams embedded, for reading without a viewer).

**Verification.** The generator checks diagram structure (one start, at least one end, no dangling flows, labelled gateway branches), file well-formedness, that every flow reference resolves, and that nodes, labels and flows do not overlap. `tools/docs/check_docs.py` checks that every diagram is used in this document and every file path mentioned exists. **(not verified)** The `.bpmn` files were not opened in a BPMN modeler (no network access here); they follow BPMN 2.0 with diagram interchange and should open in bpmn.io or Camunda Modeler.

To regenerate: `python3 tools/docs/build_bpmn.py`, then `python3 tools/docs/build_docs.py` (needs the `markdown` package).

---

### S9. Gemini and RAG: cases generated from the course material

**Request (2-3 Dec 2026, translated).** Integrate an LLM API and connect the learning material through RAG. First OpenAI was named; then the owner asked to switch to Google AI Studio (Gemini) because it has a free API with low limits.

**Decisions (asked of the owner).** Server part: Cloudflare Workers. RAG source: course content only. First feature: "Test my skills" cases generated from the material. Tutor chat, grading of written answers and mistake explanations were not chosen and are not built. OpenAI was dropped for the free tier.

**AS-IS.** The prepared hook of S5 (diagram S5-2): only a stub, no generator, no material linked; built-in cases only.

**TO-BE.** The generation flow is in S9-1. The index is built offline (S9-2) with the owner's own key and published with the site; the Worker retrieves from it, so the Worker needs no database.

![S9-1 TO-BE](bpmn/S9-1.svg)

![S9-2 TO-BE](bpmn/S9-2.svg)

**What changed:** `js/config.js`, `js/ai.js` (real call, validation, fallback with note), `aiCases` in the state, AI section on the Test my skills screen with lesson sources, `case_title` in the export, `worker/`, `tools/rag/`, `tools/test_ai.mjs`, a fix in `engine.js` (a wrongly answered question is due immediately).

**Verification.** `tools/test.js` (79 checks) and `tools/test_ai.mjs` (59 checks), plus a browser run against a mock Gemini server (generate, sources notice, scoring, statistics, history, export, fallback when the generator is down).

**(not verified)** Real Gemini calls, model names (`gemini-flash-latest` is an unconfirmed alias), request shapes (the client tries several), free-tier limits and data-use terms (visible only in the owner's account and Google's terms), wrangler deployment, the per-instance in-memory rate limit, and real embedding quality. Run `tools/rag/check_gemini.mjs` with your key first.

---

### S10. Activity log: response times and other activity

**Request (3 Dec 2026, translated).** Can the page also show the response times of these requests and logs of other activity? (Asked after "The case generator took too long" appeared with no way to tell where the time went.)

**AS-IS.** When an AI request failed or was slow, the learner saw one short message. The cause was visible only in the Worker's log (`wrangler tail`), and neither the time nor the failure was kept (diagram S10-1).

**TO-BE.** Every AI request is timed in the browser, and the Worker returns its own timings (S10-2). The result is saved as an Activity log entry whether it succeeded or failed, and shown on a new screen together with exports and finished learning activities.

![S10-1 AS-IS](bpmn/S10-1.svg)

![S10-2 TO-BE](bpmn/S10-2.svg)

**What changed:** `L.store.logActivity` and `state.activity`; `js/ai.js` records every request (time, outcome, code, status, message, Worker timings); the Worker measures embedding and generation time and returns them in `X-LSS-Timing`, and logs the real error to its own log; Activity log screen and menu entry; export table `activity` (9 tables now) with schema and two sample queries.

**Verification.** 8 new checks in `tools/test.js` (79 in total: log cap, successful and failed and unreachable requests, export columns) and 2 in `tools/test_ai.mjs` (59 in total: the timing header and the CORS expose header); a browser run against the mock Gemini confirmed that the timings reach the page across origins, the failed and successful requests appear, filters work, and the SQLite import and the new queries run.

**(not verified)** Timings with the real Gemini API; the median is only meaningful after several real requests. The log lives in one browser only.

## 4. Traceability

| Story | Main requirement | Main files | Checks |
|---|---|---|---|
| S1 | Course, quizzes, progress, weak-topic repetition, English | `data/*`, `engine.js`, `content.js` | `tools/test.js` (content, scheduler, weak topics, progress, sessions) |
| S2 | Run on a computer, free, shareable | `index.html`, `css/`, `js/` | `tools/test.js`, browser click-through |
| S3 | Menu, 10 cases, one at a time | `cases.js`, `app.js` | `tools/test.js` (case validity, scoring, selection) |
| S4 | Statistics, history, mistakes | `stats.js`, `app.js` | `tools/test.js` (stats), click-through |
| S5 | AI-ready cases (superseded by S9) | `ai.js`, `cases.validate` | `tools/test.js` (validation, fallback) |
| S6 | Learning Hub, Coming Soon! | `app.js`, `index.html`, `css/styles.css` | click-through |
| S7 | Analysable data, DB advice | `export.js`, `tools/import_to_sqlite.py`, `docs/analytics/` | `tools/test.js` (export), end-to-end import and queries |
| S8 | Documentation | `docs/`, `tools/docs/` | generator and `check_docs.py` |
| S9 | Gemini + RAG cases | `worker/`, `tools/rag/`, `ai.js`, `config.js` | `tools/test_ai.mjs`, mock browser run |
| S10 | Activity log, timings | `store.js`, `ai.js`, `app.js`, `export.js`, `worker/src/index.mjs` | `tools/test.js`, `tools/test_ai.mjs`, mock browser run |

## 5. Known limitations and backlog

- The Android screens and Gradle build were never built or run.
- Progress lives in one browser on one device; there is no sync or login. Clearing the browser data deletes it (use Export data as a backup).
- Business-case written answers are self-assessed.
- AI generation is built but untested against real Gemini and Cloudflare; the rate limit is best effort; generated cases can contain errors; the owner must build the index with their own key. Tutor chat, AI grading and mistake explanations are backlog.
- Statistics, History, Mistakes and Export cover Lean Six Sigma only until further courses exist.
- Case content and added questions should be reviewed by the product owner against the current certification Body of Knowledge, which may differ from the book.
- Do not publish the e-book or long excerpts from it (copyright).
