> Copied from the Android project (`LssGreenBelt/CONTENT_REVIEW.md`). File paths such as `app/src/main/assets/` refer to that project; the same two JSON files are in `data/` here.

# Content review: source JSON vs. Gary Jing's book

Source: `lean_six_sigma_green_belt_learning_content.json` (shipped unchanged as `app/src/main/assets/source_content.json`; all 32 answer keys re-checked).
Book: Gary Jing, *Lean Six Sigma for Beginners* (ASQ Quality Press, 2025). Page numbers below are the book's.

Nothing in the source file was edited. Everything below lives in `app/src/main/assets/extra_content.json` and can be reverted by deleting the matching entry.

## 1. Conflicts with the book (changes applied)

| Item | Issue | What the app does |
|---|---|---|
| GB-03 quiz ("In which phase is a Gage R&R study normally performed?" Answer: Measure) | The book covers MSA / gage R&R in Chapter 11 and files it under **Analyze** (also in the DMAIC roadmap, Fig. 1.1, p. 3). A learner using the book would see a contradiction. Many syllabi do teach MSA in Measure, so the question is not wrong in general, but it is ambiguous against this book. | Question excluded (`excluded_questions`). Replaced by a book-based question, GB-03-q3 ("In which DMAIC phase does the book cover MSA?" Answer: Analyze). |
| GB-12 to GB-15 filed under level 3 "Measure" | The book places Data Visualization (Ch. 9), SPC (Ch. 10), MSA (Ch. 11) and Capability Analysis (Ch. 12) in the **Analyze** phase (Preface, p. ix; table of contents). | Moved to section 4 "Analyze" (`level_overrides`). Delete that block to restore the source layout. |
| GB-31 reference (missing) | Book covers only X-bar/R, I-MR, P and C charts, in Ch. 10, p. 66. | Reference added; other charts flagged as beyond the book. |
| GB-32 reference ("Chapter 24; ... Chapter 3") | Savings (hard/soft/cost avoidance) are in **Chapter 3, pp. 18-19**. Chapter 24 covers report and presentation skills only. It does not cover closure, lessons learned or financial validation. | Reference corrected. |
| GB-18 to GB-22 references (missing) | The book covers these in Ch. 13 (pp. 77-80), Ch. 14 (pp. 81-84) and Ch. 15 (pp. 85-90). | References added. |

## 2. Source questions kept as written (minor wording notes)

All 32 source questions have the correct answer according to the book or standard practice. These are small wording points you may want to tidy up:

- **GB-06**: option B is the best of the four, but it has no WHERE/WHEN, which the book lists as part of a good problem statement.
- **GB-07**: the explanation says "kept satisfied and appropriately informed". The book's wording for high influence / low interest is just "Keep satisfied" ("Keep informed" is the low influence / high interest bucket).
- **GB-09**: the book describes SIPOC per process step; "high-level view" is common-practice wording, not the book's.
- **GB-22**: distractor A ("DOE always requires fewer observations") can mislead because the book calls DOE more efficient than OFAT. In the book's own Fig. 15.1 DOE uses 4 runs against 3 for OFAT.
- **GB-23**: the topic list includes PDCA, which the book covers in Ch. 1 (p. 3), not Ch. 16. GB-29 pages are 113-115.

## 3. Topics in the source that the book does not cover

The book is practice-focused and, by its own Preface, light on statistics. These source items are exam material beyond the book, and the app labels them "Partly beyond the book" or "Beyond the book":

- GB-04: DPU, DPO, DPMO, FTY, RTY, COPQ
- GB-08: VOB / Voice of the Process, Data Collection Plan, sampling, attribute vs. variable data
- GB-09: Process Cycle Efficiency
- GB-14: Attribute Agreement Analysis
- GB-16: probability distributions, Central Limit Theorem, confidence intervals
- GB-17: sampling theory (whole topic)
- GB-18: Type I/II errors, power, one/two-tailed tests
- GB-19: paired t-test, Mann-Whitney, Kruskal-Wallis
- GB-27: Little's Law
- GB-31: NP, U, X-bar/S, CUSUM, EWMA
- GB-32: ROI formula, financial validation, lessons learned

Questions on these topics are marked "(Beyond the book.)" in their explanations. Check them against your certification provider's current Body of Knowledge.

## 4. Added questions

`extra_content.json` adds 92 practice questions so that each topic has 3 or 4 questions (31 source questions plus 92 added = 123). The adaptive review needs more than one question per topic to work. Every added question was checked against the book text, including the arithmetic (for example the C-E matrix total of 252, Cp = 2.0, takt time = 2 min, RTY = 0.36). Questions that go beyond the book are marked as such.
