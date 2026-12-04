# LSS Green Belt Trainer (web)

Duolingo-style trainer for Lean Six Sigma Green Belt. Static website: plain HTML, CSS and JavaScript, no build step, no server, no account. Progress is stored in the browser (localStorage).

## Features
- Course of 6 sections / 32 lessons, with a quiz after every lesson and % progress for the course and each section.
- Weak-topic algorithm (Leitner spaced repetition + topic weakness score): weak topics return in "Smart review" and are mixed into new lesson quizzes.
- **Menu (hamburger, top left)**
  - **Test my skills**: 10 realistic business cases, shown one at a time. Two scored decisions, a written approach compared with a model answer, and a self-assessed key-point checklist. Each point is linked to a lesson.
  - **Statistics**: progress, accuracy, streak, weak topics, case skill areas and recurring gaps.
  - **History**: every quiz, review and case, with filters.
  - **Export data**: download everything as JSON or CSV for analysis; load it into SQLite with `tools/import_to_sqlite.py` (queries in `docs/analytics/`).
  - **Activity log**: every AI request with its response time (browser and Worker), failures with their reason, exports and finished activities.
  - **Mistakes**: open and resolved wrong answers with explanations, and a "Practice open mistakes" session.
- **AI cases (optional)**: Gemini + RAG over the course content through a Cloudflare Worker, off until you set it up. See `docs/AI_INTEGRATION.md`. Build the course index yourself with your own key.

## Documentation
- `docs/documentation.html` (open in a browser) or `docs/PRODUCT_DOCUMENTATION.md`: operating principles, user stories, AS-IS and TO-BE with BPMN diagrams, traceability.
- `docs/CHANGELOG.md`, `docs/bpmn/` (20 diagrams, `.bpmn` for bpmn.io / Camunda Modeler and `.svg`).
- Regenerate: `python3 tools/docs/build_bpmn.py && python3 tools/docs/build_docs.py && python3 tools/docs/check_docs.py`.

## Run
- Double-click `index.html`, or
- `python3 -m http.server 8000` and open http://localhost:8000

## Deploy (free)
Upload the folder to GitHub Pages, Cloudflare Pages or Netlify. No build command; publish directory is the project root.

## Tests
- `node tools/test.js && node tools/test_ai.mjs`: engine, content, statistics, case, export and AI-path checks (no dependencies, no real API calls).
- Browser click-through (Playwright) was run during development; it is not part of the repo.

## Editing content
- Course content: `data/source_content.json` (primary) and `data/extra_content.json` (notes and extra questions). After editing run `python3 tools/build-data.py` to regenerate `data/content-data.js`.
- Business cases: `js/cases.js` (`LIBRARY`). Tags must be lesson ids (GB-xx); `node tools/test.js` validates them.

## Notes
- Do not publish the Jing book PDF or long excerpts from it (copyright). The app contains only short paraphrased notes and questions.
- Never put an API key into this front-end code or `js/config.js`; it belongs only in the Worker secret.

## Analysing your data
1. Menu, Export data, Download JSON (`lss-export.json`).
2. `python3 tools/import_to_sqlite.py lss-export.json lss.sqlite`
3. Open `lss.sqlite` in DB Browser for SQLite, or use pandas. Sample queries: `docs/analytics/queries.sql`; schema: `docs/analytics/schema.sql`.
Keep the live `.sqlite` file on your computer; use Google Drive only for backup copies.
