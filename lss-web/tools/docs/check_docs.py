#!/usr/bin/env python3
"""Documentation consistency: every diagram is embedded, every embedded image exists, every `path` in backticks exists."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
DOCS = ROOT / 'docs'
problems = []

md = (DOCS / 'PRODUCT_DOCUMENTATION.md').read_text(encoding='utf-8')
used = set(re.findall(r'\]\(bpmn/([\w-]+)\.svg\)', md))
have = {p.stem for p in (DOCS / 'bpmn').glob('*.svg')}
have_bpmn = {p.stem for p in (DOCS / 'bpmn').glob('*.bpmn')}
for d in sorted(have - used):
    problems.append(f'diagram {d} is not used in the document')
for d in sorted(used - have):
    problems.append(f'document embeds missing diagram {d}')
for d in sorted(have ^ have_bpmn):
    problems.append(f'{d} has only one of .svg/.bpmn')
for d in sorted(have):
    s = d.split('-')[0]
    if f'### {s}.' not in md:
        problems.append(f'no story section for {d}')

SKIP = ('data/rag-index.json', 'rag-index.json', 'http', '#/', '<', '(', 'localStorage', 'lss-export', 'lss.sqlite')
for path in sorted(set(re.findall(r'`([\w./-]+\.(?:js|py|json|md|sql|html|css|bpmn|svg|kt))`', md))):
    if any(path.startswith(x) for x in SKIP):
        continue
    candidates = [ROOT / path, DOCS / path, DOCS / 'analytics' / path, ROOT / 'tools' / path, ROOT / 'tools' / 'docs' / path, ROOT / 'js' / path, ROOT / 'data' / path]
    if not any(c.exists() for c in candidates):
        problems.append(f'mentioned file not found: {path}')

for link in re.findall(r'\]\(([\w./-]+\.md|[\w./-]+/)\)', md):
    if not ((DOCS / link).exists() or (DOCS / link).resolve().exists()):
        problems.append(f'broken link: {link}')

for p in problems:
    print('PROBLEM', p)
print(f'{len(used)} diagrams embedded, {len(problems)} problems')
sys.exit(1 if problems else 0)
