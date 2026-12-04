#!/usr/bin/env python3
"""Load a lss-export.json (Export data page) into a SQLite file for analysis.

Usage: python3 tools/import_to_sqlite.py lss-export.json lss.sqlite
Re-running replaces the previous contents (the export is a full snapshot). Standard library only.
"""
import json
import sqlite3
import sys
from pathlib import Path

TABLES = ['categories', 'questions', 'question_state', 'answers', 'events', 'category_progress', 'case_attempts', 'case_tag_scores', 'activity']


def main(src, dst):
    data = json.loads(Path(src).read_text(encoding='utf-8'))
    if data.get('app') != 'lss-green-belt-web' or data.get('schema_version') != 1:
        sys.exit('Not a supported export file (expected app=lss-green-belt-web, schema_version=1).')
    schema = (Path(__file__).resolve().parent.parent / 'docs' / 'analytics' / 'schema.sql').read_text(encoding='utf-8')
    con = sqlite3.connect(dst)
    try:
        for t in reversed(TABLES):
            con.execute(f'DROP TABLE IF EXISTS {t}')
        con.executescript(schema)
        for t in TABLES:
            rows = data.get(t, [])
            if not rows:
                continue
            cols = [c for c in rows[0].keys()]
            con.executemany(
                f'INSERT INTO {t} ({",".join(cols)}) VALUES ({",".join("?" * len(cols))})',
                [[None if r[c] == '' else r[c] for c in cols] for r in rows])
        con.commit()
        for t in TABLES:
            print(f'{t:18} {con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]:>5} rows')
    finally:
        con.close()


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
