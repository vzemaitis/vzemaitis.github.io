-- SQLite schema for analysing exports of the LSS Green Belt Trainer.
-- Created by tools/import_to_sqlite.py. Timestamps are ISO-8601 UTC text.

CREATE TABLE IF NOT EXISTS categories (
  category_id   TEXT PRIMARY KEY,          -- lesson id, e.g. GB-15
  section_level INTEGER NOT NULL,
  section_name  TEXT NOT NULL,
  title         TEXT NOT NULL,
  coverage      TEXT                       -- book | partial | beyond
);
CREATE TABLE IF NOT EXISTS questions (
  question_id TEXT PRIMARY KEY,            -- e.g. GB-15-q2
  category_id TEXT NOT NULL REFERENCES categories(category_id),
  text        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS question_state (
  question_id    TEXT PRIMARY KEY REFERENCES questions(question_id),
  box            INTEGER, attempts INTEGER, correct INTEGER, lapses INTEGER,
  last_at TEXT, due_at TEXT, last_wrong_at TEXT,
  recent_history TEXT                      -- last answers, oldest first, 1 = correct
);
CREATE TABLE IF NOT EXISTS answers (
  answer_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  answered_at TEXT NOT NULL,
  question_id TEXT NOT NULL REFERENCES questions(question_id),
  category_id TEXT NOT NULL,
  correct     INTEGER NOT NULL CHECK (correct IN (0, 1)),
  kind        TEXT NOT NULL                -- quiz | review | mistakes
);
CREATE TABLE IF NOT EXISTS events (
  event_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  type        TEXT NOT NULL,               -- quiz | review | mistakes | case
  title TEXT, category_id TEXT, case_id TEXT,
  correct INTEGER, total INTEGER, score REAL, passed INTEGER
);
CREATE TABLE IF NOT EXISTS category_progress (
  category_id TEXT PRIMARY KEY REFERENCES categories(category_id),
  lesson_done INTEGER, quizzes_taken INTEGER, best_score REAL, passed INTEGER
);
CREATE TABLE IF NOT EXISTS case_attempts (
  attempt_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id      TEXT NOT NULL,
  case_title   TEXT,
  attempted_at TEXT NOT NULL,
  score REAL, points INTEGER, max_points INTEGER,
  source TEXT,                             -- library | ai
  answer_text TEXT
);
CREATE TABLE IF NOT EXISTS case_tag_scores (
  case_id TEXT NOT NULL, attempted_at TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(category_id),
  earned INTEGER, available INTEGER
);
CREATE TABLE IF NOT EXISTS activity (
  activity_id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  kind TEXT NOT NULL,                      -- ai_request | export
  ok INTEGER,                              -- 1 success, 0 failure (AI requests)
  total_ms INTEGER,                        -- measured in the browser
  server_embed_ms INTEGER, server_generate_ms INTEGER, server_total_ms INTEGER, attempts INTEGER, model TEXT,
  http_status INTEGER, error_code TEXT, message TEXT, case_id TEXT, info TEXT
);
