#!/usr/bin/env python3
"""Render every diagram in diagrams.py to docs/bpmn/<id>.bpmn and docs/bpmn/<id>.svg. Exit code 1 on any problem."""
import sys
import xml.dom.minidom
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bpmn_gen import Layout, to_bpmn, to_svg, validate  # noqa: E402
from diagrams import DIAGRAMS  # noqa: E402

OUT = Path(__file__).resolve().parent.parent.parent / 'docs' / 'bpmn'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    problems = []
    for d in DIAGRAMS:
        problems += validate(d)
        svg, layout = to_svg(d)
        problems += layout.check()
        bpmn = to_bpmn(d, layout)
        xml.dom.minidom.parseString(bpmn.encode('utf-8'))     # well-formedness
        (OUT / f'{d.id}.svg').write_text(svg, encoding='utf-8')
        (OUT / f'{d.id}.bpmn').write_text(bpmn, encoding='utf-8')
    for p in problems:
        print('PROBLEM', p)
    print(f'{len(DIAGRAMS)} diagrams written to {OUT}; {len(problems)} problems')
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())
