-- Sample analysis queries (run in DB Browser for SQLite, `sqlite3 lss.sqlite < queries.sql`, or pandas.read_sql).

-- 1. Accuracy by section (first-try answers)
SELECT c.section_level, c.section_name, COUNT(*) AS answers, ROUND(100.0 * AVG(a.correct), 1) AS accuracy_pct
FROM answers a JOIN categories c USING (category_id)
GROUP BY c.section_level ORDER BY c.section_level;

-- 2. Weakest lessons (at least 5 answers)
SELECT c.category_id, c.title, COUNT(*) AS answers, ROUND(100.0 * AVG(a.correct), 1) AS accuracy_pct
FROM answers a JOIN categories c USING (category_id)
GROUP BY c.category_id HAVING COUNT(*) >= 5 ORDER BY accuracy_pct ASC LIMIT 10;

-- 3. Hardest questions (answered wrong most often)
SELECT q.question_id, c.title, COUNT(*) AS answers, SUM(1 - a.correct) AS wrong, q.text
FROM answers a JOIN questions q USING (question_id) JOIN categories c ON c.category_id = q.category_id
GROUP BY q.question_id HAVING wrong > 0 ORDER BY wrong DESC, answers DESC LIMIT 10;

-- 4. Learning curve: daily accuracy and volume
SELECT substr(answered_at, 1, 10) AS day, COUNT(*) AS answers, ROUND(100.0 * AVG(correct), 1) AS accuracy_pct
FROM answers GROUP BY day ORDER BY day;

-- 5. Does spaced review help? Accuracy by answer type
SELECT kind, COUNT(*) AS answers, ROUND(100.0 * AVG(correct), 1) AS accuracy_pct FROM answers GROUP BY kind;

-- 6. Business cases: average score per case and per attempt number
SELECT case_id, COUNT(*) AS attempts, ROUND(AVG(score), 2) AS avg_score, ROUND(MAX(score), 2) AS best FROM case_attempts GROUP BY case_id ORDER BY case_id;

-- 7. Business-case skill areas, weakest first (links cases to lessons)
SELECT c.category_id, c.title, SUM(t.earned) AS earned, SUM(t.available) AS available, ROUND(100.0 * SUM(t.earned) / SUM(t.available), 1) AS pct
FROM case_tag_scores t JOIN categories c USING (category_id)
GROUP BY c.category_id ORDER BY pct ASC, available DESC;

-- 8. Knowledge vs application gap: lesson accuracy against case skill score for the same topic
SELECT c.title,
       ROUND(100.0 * (SELECT AVG(correct) FROM answers a WHERE a.category_id = c.category_id), 1) AS quiz_accuracy_pct,
       ROUND(100.0 * SUM(t.earned) / SUM(t.available), 1) AS case_skill_pct
FROM case_tag_scores t JOIN categories c USING (category_id)
GROUP BY c.category_id ORDER BY quiz_accuracy_pct - case_skill_pct DESC;

-- 9. Reviews due now (spaced repetition)
SELECT q.question_id, c.title, s.box, s.due_at FROM question_state s
JOIN questions q USING (question_id) JOIN categories c ON c.category_id = q.category_id
WHERE s.due_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ORDER BY s.due_at LIMIT 20;

-- 10. AI request timings and failure reasons
SELECT date(occurred_at) AS day, COUNT(*) AS requests, SUM(ok) AS succeeded,
       ROUND(AVG(CASE WHEN ok = 1 THEN total_ms END) / 1000.0, 1) AS avg_seconds,
       MAX(total_ms) / 1000.0 AS slowest_seconds
FROM activity WHERE kind = 'ai_request' GROUP BY day ORDER BY day;
SELECT error_code, http_status, COUNT(*) AS n FROM activity WHERE kind = 'ai_request' AND ok = 0 GROUP BY error_code, http_status ORDER BY n DESC;
