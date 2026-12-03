#!/usr/bin/env python3
"""Build docs/documentation.html: PRODUCT_DOCUMENTATION.md + CHANGELOG.md with the BPMN SVGs embedded inline.
Needs the `markdown` package (pip install markdown). The generated HTML is committed, so readers do not need it."""
import re
import sys
from pathlib import Path

import markdown

DOCS = Path(__file__).resolve().parent.parent.parent / 'docs'
CSS = """
body{font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1c2420;background:#f6f7f5;margin:0}
main{max-width:980px;margin:0 auto;padding:24px 18px 80px}
h1{font-size:1.9rem} h2{margin-top:2.2em;border-bottom:2px solid #1F8A4C;padding-bottom:.2em} h3{margin-top:1.8em}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:.93rem;background:#fff}
th,td{border:1px solid #dfe4e0;padding:6px 9px;text-align:left;vertical-align:top} th{background:#e3f3ea}
code{background:#e8eee9;padding:1px 5px;border-radius:4px;font-size:.9em} pre code{display:block;padding:10px;overflow:auto}
.diagram{background:#fff;border:1px solid #dfe4e0;border-radius:10px;padding:8px;margin:14px 0;overflow-x:auto}
.diagram svg{max-width:100%;height:auto;display:block}
hr{border:0;border-top:1px solid #dfe4e0;margin:2em 0} a{color:#1F8A4C}
@media print{body{background:#fff}.diagram{break-inside:avoid}}
"""


def render(md_text):
    html = markdown.markdown(md_text, extensions=['tables', 'fenced_code', 'sane_lists'])

    def inline(m):
        svg = (DOCS / m.group(1)).read_text(encoding='utf-8')
        return f'<div class="diagram" role="group">{svg}</div>'

    html = re.sub(r'<p><img alt="[^"]*" src="(bpmn/[^"]+\.svg)" ?/?></p>', inline, html)
    html = html.replace('href="CHANGELOG.md"', 'href="#changelog"')
    return html


def main():
    main_md = (DOCS / 'PRODUCT_DOCUMENTATION.md').read_text(encoding='utf-8')
    log_md = (DOCS / 'CHANGELOG.md').read_text(encoding='utf-8')
    body = render(main_md) + '<hr><section id="changelog">' + render(log_md) + '</section>'
    page = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>Learning Hub: product documentation</title><style>{CSS}</style></head><body><main>{body}</main></body></html>')
    left = re.findall(r'<img [^>]*bpmn/', page)
    if left:
        sys.exit(f'{len(left)} diagram image(s) were not inlined')
    (DOCS / 'documentation.html').write_text(page, encoding='utf-8')
    print('documentation.html written,', page.count('<svg'), 'diagrams inlined')


if __name__ == '__main__':
    main()
