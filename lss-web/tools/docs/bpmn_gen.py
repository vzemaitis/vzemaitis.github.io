#!/usr/bin/env python3
"""Tiny BPMN 2.0 generator: one diagram spec -> .bpmn (with diagram interchange) + .svg.

Supported elements: start / end events, tasks, exclusive gateways, sequence flows, one pool with lanes.
Layout is explicit (lane + column + optional vertical offset), routing is orthogonal. Standard library only.
"""
import textwrap
from xml.sax.saxutils import escape, quoteattr

COLW = 168          # column width
TASK_W = 140
GW = 50             # gateway size
EV = 36             # event diameter
LABEL_W = 34        # lane label strip
PAD_LEFT = 16
TITLE_H = 40
FONT = 13
LINE_H = 15


class N:
    def __init__(self, id, kind, label, lane, col, dy=0):
        assert kind in ('start', 'end', 'task', 'xor')
        self.id, self.kind, self.label, self.lane, self.col, self.dy = id, kind, label, lane, col, dy


class F:
    def __init__(self, src, dst, label=''):
        self.src, self.dst, self.label = src, dst, label


class D:
    def __init__(self, id, title, variant, lanes, nodes, flows):
        self.id, self.title, self.variant = id, title, variant   # variant: as-is | to-be
        self.lanes = lanes      # [(id, name, height)]
        self.nodes, self.flows = nodes, flows


def _wrap(text, width):
    return textwrap.wrap(text, width=width, break_long_words=False) or ['']


class Layout:
    def __init__(self, d):
        self.d = d
        self.ncols = int(max(n.col for n in d.nodes)) + 1
        self.x0, self.y0 = 10, TITLE_H
        self.w = LABEL_W + PAD_LEFT + self.ncols * COLW + 10
        self.lane_box = {}
        y = self.y0
        for lid, name, h in d.lanes:
            self.lane_box[lid] = (self.x0, y, self.w, h)
            y += h
        self.h = y - self.y0
        self.box, self.lines = {}, {}
        for n in d.nodes:
            lx, ly, lw, lh = self.lane_box[n.lane]
            cx = lx + LABEL_W + PAD_LEFT + (n.col + 0.5) * COLW
            cy = ly + lh / 2 + n.dy
            if n.kind == 'task':
                lines = _wrap(n.label, 19)
                assert len(lines) <= 5, f'{d.id}: label too long for task {n.id}: {n.label}'
                w, h = TASK_W, max(60, len(lines) * LINE_H + 16)
            elif n.kind == 'xor':
                lines, w, h = _wrap(n.label, 20), GW, GW
            else:
                lines, w, h = _wrap(n.label, 22), EV, EV
            self.box[n.id] = (cx - w / 2, cy - h / 2, w, h)
            self.lines[n.id] = lines
        self.by_id = {n.id: n for n in d.nodes}

    # --- geometry helpers
    def c(self, nid):
        x, y, w, h = self.box[nid]
        return x + w / 2, y + h / 2

    def label_boxes(self, nid):
        """Rectangles occupied by a node and by the text drawn outside it (events, gateways)."""
        n = self.by_id[nid]
        x, y, w, h = self.box[nid]
        if n.kind == 'task':
            return [(x, y, w, h)]
        k = len(self.lines[nid])
        tw = 128
        if n.kind == 'xor':
            return [(x, y, w, h), (x + w / 2 - 6 - tw, y - 8 - k * LINE_H, tw, k * LINE_H)]
        return [(x, y, w, h), (x + w / 2 - tw / 2, y + h, tw, 6 + k * LINE_H)]

    def route(self, f):
        s, t = self.by_id[f.src], self.by_id[f.dst]
        sx, sy, sw, sh = self.box[f.src]
        tx, ty, tw, th = self.box[f.dst]
        scx, scy, tcx, tcy = sx + sw / 2, sy + sh / 2, tx + tw / 2, ty + th / 2
        if abs(scx - tcx) < 1:                                   # same column: vertical
            if tcy > scy:
                return [(scx, sy + sh), (scx, ty)]
            return [(scx, sy), (scx, ty + th)]
        if t.col > s.col:
            if abs(scy - tcy) < 1:
                return [(sx + sw, scy), (tx, tcy)]
            if s.kind == 'xor':                                  # leave the diamond top/bottom, then go right
                if tcy > scy:
                    return [(scx, sy + sh), (scx, tcy), (tx, tcy)]
                return [(scx, sy), (scx, tcy), (tx, tcy)]
            xv = (sx + sw + tx) / 2 if t.col - s.col == 1 else tx - 24
            if s.kind == 'start':                                # keep the bend clear of the event's text
                xv = scx + 78
            elif t.kind == 'end':
                xv = tcx - 78
            return [(sx + sw, scy), (xv, scy), (xv, tcy), (tx, tcy)]
        # back edge: go below, return to the bottom of the target
        base = max(sy + sh, ty + th) + 22
        return [(scx, sy + sh), (scx, base), (tcx, base), (tcx, ty + th)]

    def check(self):
        """Layout problems: overlapping nodes, flows that cross other nodes. Returns a list of messages."""
        problems = []
        ids = [n.id for n in self.d.nodes]
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if any(_hit(r1, r2) for r1 in self.label_boxes(a) for r2 in self.label_boxes(b)):
                    problems.append(f'{self.d.id}: {a} overlaps {b}')
        for f in self.d.flows:
            pts = self.route(f)
            for nid in (f.src, f.dst):                           # a flow must not run through its own end's text
                for r in self.label_boxes(nid)[1:]:
                    if any(_seg_hits(p, q, r) for p, q in zip(pts, pts[1:])):
                        problems.append(f'{self.d.id}: flow {f.src}->{f.dst} crosses the text of {nid}')
            for nid in ids:
                if nid in (f.src, f.dst):
                    continue
                for p, q in zip(pts, pts[1:]):
                    if any(_seg_hits(p, q, r) for r in self.label_boxes(nid)):
                        problems.append(f'{self.d.id}: flow {f.src}->{f.dst} crosses {nid}')
                        break
        return problems


def _hit(a, b):
    return not (a[0] + a[2] <= b[0] or b[0] + b[2] <= a[0] or a[1] + a[3] <= b[1] or b[1] + b[3] <= a[1])


def _seg_hits(p, q, box):
    x, y, w, h = box
    x1, x2 = sorted((p[0], q[0]))
    y1, y2 = sorted((p[1], q[1]))
    return not (x2 <= x or x1 >= x + w or y2 <= y or y1 >= y + h)


# ------------------------------------------------------------------ SVG

def to_svg(d):
    L = Layout(d)
    accent = '#1F8A4C' if d.variant == 'to-be' else '#7a8580'
    tag = 'TO-BE' if d.variant == 'to-be' else 'AS-IS'
    W, H = L.w + 20, L.h + TITLE_H + 14
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H:.0f}" width="{W:.0f}" height="{H:.0f}" '
         f'font-family="Segoe UI, system-ui, Arial, sans-serif" font-size="{FONT}" role="img" aria-label={quoteattr(tag + ": " + d.title)}>',
         '<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
         '<path d="M0,0 L10,5 L0,10 z" fill="#33403a"/></marker></defs>',
         f'<rect width="{W:.0f}" height="{H:.0f}" fill="#ffffff"/>',
         f'<rect x="10" y="10" width="62" height="22" rx="11" fill="{accent}"/>'
         f'<text x="41" y="25.5" text-anchor="middle" fill="#fff" font-weight="700" font-size="12">{tag}</text>',
         f'<text x="82" y="26" font-weight="700" font-size="16" fill="#1c2420">{escape(d.title)}</text>']
    # pool + lanes
    px, py = L.x0, L.y0
    o.append(f'<rect x="{px}" y="{py}" width="{L.w}" height="{L.h}" fill="#fff" stroke="#33403a" stroke-width="1.5"/>')
    for lid, name, h in d.lanes:
        x, y, w, hh = L.lane_box[lid]
        o.append(f'<rect x="{x}" y="{y}" width="{LABEL_W}" height="{hh}" fill="{accent}" fill-opacity="0.14" stroke="#33403a" stroke-width="1.5"/>')
        o.append(f'<rect x="{x + LABEL_W}" y="{y}" width="{w - LABEL_W}" height="{hh}" fill="none" stroke="#33403a" stroke-width="1"/>')
        parts = _wrap(name, max(8, int((hh - 14) / 7.4)))
        assert len(parts) <= 2, f'lane name too long: {name}'
        tsp = ''.join(f'<tspan x="0" dy="{(-0.55 if len(parts) == 2 and i == 0 else 1.1 if len(parts) == 2 else 0.35)}em">{escape(t)}</tspan>' for i, t in enumerate(parts))
        o.append(f'<text transform="translate({x + LABEL_W / 2:.1f},{y + hh / 2:.1f}) rotate(-90)" text-anchor="middle" font-weight="600" fill="#1c2420">{tsp}</text>')
    # flows first (under nodes)
    for f in d.flows:
        pts = L.route(f)
        path = ' '.join(('M' if i == 0 else 'L') + f'{x:.1f},{y:.1f}' for i, (x, y) in enumerate(pts))
        o.append(f'<path d="{path}" fill="none" stroke="#33403a" stroke-width="1.6" marker-end="url(#ar)"/>')
        if f.label:
            (x1, y1), (x2, y2) = pts[0], pts[1]
            if abs(x1 - x2) < 1:                                  # vertical first segment: label beside its middle
                ly = (y1 + y2) / 2 + 4
                lx, anchor = (x1 + 7, 'start') if y2 < y1 else (x1 - 7, 'end')
            else:
                lx, ly, anchor = x1 + 8, y1 - 7, 'start'
            o.append(f'<text x="{lx:.1f}" y="{ly:.1f}" text-anchor="{anchor}" font-size="12" font-weight="600" fill="#1c2420" '
                     f'stroke="#fff" stroke-width="3" paint-order="stroke">{escape(f.label)}</text>')
    # nodes
    for n in d.nodes:
        x, y, w, h = L.box[n.id]
        cx, cy = x + w / 2, y + h / 2
        lines = L.lines[n.id]
        if n.kind == 'task':
            o.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w}" height="{h}" rx="10" fill="#fff" stroke="#1c2420" stroke-width="1.6"/>')
            top = cy - (len(lines) - 1) * LINE_H / 2 + 4.5
            for i, t in enumerate(lines):
                o.append(f'<text x="{cx:.1f}" y="{top + i * LINE_H:.1f}" text-anchor="middle" fill="#1c2420">{escape(t)}</text>')
        elif n.kind == 'xor':
            o.append(f'<path d="M{cx:.1f},{y:.1f} L{x + w:.1f},{cy:.1f} L{cx:.1f},{y + h:.1f} L{x:.1f},{cy:.1f} z" fill="#fff4d6" stroke="#1c2420" stroke-width="1.6"/>')
            o.append(f'<path d="M{cx - 8:.1f},{cy - 8:.1f} L{cx + 8:.1f},{cy + 8:.1f} M{cx + 8:.1f},{cy - 8:.1f} L{cx - 8:.1f},{cy + 8:.1f}" stroke="#1c2420" stroke-width="2.4"/>')
            for i, t in enumerate(lines):
                yy = y - 8 - (len(lines) - 1 - i) * LINE_H
                o.append(f'<text x="{cx - 6:.1f}" y="{yy:.1f}" text-anchor="end" fill="#1c2420" font-weight="600">{escape(t)}</text>')
        else:
            if n.kind == 'start':
                o.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{w / 2}" fill="#fff" stroke="#1F8A4C" stroke-width="2.4"/>')
            else:
                o.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{w / 2}" fill="#fff" stroke="#b02a1d" stroke-width="5"/>')
            for i, t in enumerate(lines):
                o.append(f'<text x="{cx:.1f}" y="{y + h + 16 + i * LINE_H:.1f}" text-anchor="middle" fill="#1c2420">{escape(t)}</text>')
    o.append('</svg>')
    return '\n'.join(o), L


# ------------------------------------------------------------------ BPMN XML

def to_bpmn(d, L):
    pid, cid, plid, did = f'Process_{d.id}', f'Collab_{d.id}', f'Pool_{d.id}', f'Diagram_{d.id}'
    out_of = {}
    in_of = {}
    for i, f in enumerate(d.flows):
        out_of.setdefault(f.src, []).append(f'Flow_{d.id}_{i}')
        in_of.setdefault(f.dst, []).append(f'Flow_{d.id}_{i}')
    x = ['<?xml version="1.0" encoding="UTF-8"?>',
         '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" '
         'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" '
         'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
         f'id="Defs_{d.id}" targetNamespace="http://example.com/lss-learning-hub/bpmn">',
         f'  <bpmn:collaboration id="{cid}">',
         f'    <bpmn:participant id="{plid}" name={quoteattr(("[" + d.variant.upper() + "] " + d.title))} processRef="{pid}"/>',
         '  </bpmn:collaboration>',
         f'  <bpmn:process id="{pid}" isExecutable="false">',
         '    <bpmn:laneSet id="LaneSet_1">']
    for lid, name, _ in d.lanes:
        x.append(f'      <bpmn:lane id="Lane_{d.id}_{lid}" name={quoteattr(name)}>')
        for n in d.nodes:
            if n.lane == lid:
                x.append(f'        <bpmn:flowNodeRef>{_nid(d, n.id)}</bpmn:flowNodeRef>')
        x.append('      </bpmn:lane>')
    x.append('    </bpmn:laneSet>')
    tag = {'start': 'startEvent', 'end': 'endEvent', 'task': 'task', 'xor': 'exclusiveGateway'}
    for n in d.nodes:
        label = n.label.replace('\n', ' ')
        x.append(f'    <bpmn:{tag[n.kind]} id="{_nid(d, n.id)}" name={quoteattr(label)}>')
        for fid in in_of.get(n.id, []):
            x.append(f'      <bpmn:incoming>{fid}</bpmn:incoming>')
        for fid in out_of.get(n.id, []):
            x.append(f'      <bpmn:outgoing>{fid}</bpmn:outgoing>')
        x.append(f'    </bpmn:{tag[n.kind]}>')
    for i, f in enumerate(d.flows):
        nm = f' name={quoteattr(f.label)}' if f.label else ''
        x.append(f'    <bpmn:sequenceFlow id="Flow_{d.id}_{i}"{nm} sourceRef="{_nid(d, f.src)}" targetRef="{_nid(d, f.dst)}"/>')
    x.append('  </bpmn:process>')
    x.append(f'  <bpmndi:BPMNDiagram id="{did}"><bpmndi:BPMNPlane id="Plane_{d.id}" bpmnElement="{cid}">')
    x.append(f'    <bpmndi:BPMNShape id="Shape_{plid}" bpmnElement="{plid}" isHorizontal="true"><dc:Bounds x="{L.x0}" y="{L.y0}" width="{L.w}" height="{L.h}"/></bpmndi:BPMNShape>')
    for lid, _, _ in d.lanes:
        bx, by, bw, bh = L.lane_box[lid]
        x.append(f'    <bpmndi:BPMNShape id="Shape_Lane_{d.id}_{lid}" bpmnElement="Lane_{d.id}_{lid}" isHorizontal="true"><dc:Bounds x="{bx + LABEL_W}" y="{by}" width="{bw - LABEL_W}" height="{bh}"/></bpmndi:BPMNShape>')
    for n in d.nodes:
        bx, by, bw, bh = L.box[n.id]
        mk = ' isMarkerVisible="true"' if n.kind == 'xor' else ''
        x.append(f'    <bpmndi:BPMNShape id="Shape_{_nid(d, n.id)}" bpmnElement="{_nid(d, n.id)}"{mk}><dc:Bounds x="{bx:.0f}" y="{by:.0f}" width="{bw:.0f}" height="{bh:.0f}"/></bpmndi:BPMNShape>')
    for i, f in enumerate(d.flows):
        pts = ''.join(f'<di:waypoint x="{px:.0f}" y="{py:.0f}"/>' for px, py in L.route(f))
        x.append(f'    <bpmndi:BPMNEdge id="Edge_Flow_{d.id}_{i}" bpmnElement="Flow_{d.id}_{i}">{pts}</bpmndi:BPMNEdge>')
    x.append('  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>')
    x.append('</bpmn:definitions>')
    return '\n'.join(x) + '\n'


def _nid(d, nid):
    return f'N_{d.id}_{nid}'


def validate(d):
    """Model-level checks: unique ids, flows reference nodes, every node connected, one start, at least one end."""
    errs = []
    ids = [n.id for n in d.nodes]
    if len(ids) != len(set(ids)):
        errs.append(f'{d.id}: duplicate node ids')
    lanes = {l[0] for l in d.lanes}
    for n in d.nodes:
        if n.lane not in lanes:
            errs.append(f'{d.id}: {n.id} unknown lane {n.lane}')
    for f in d.flows:
        if f.src not in ids or f.dst not in ids:
            errs.append(f'{d.id}: flow {f.src}->{f.dst} references an unknown node')
    out = {i: 0 for i in ids}
    inn = {i: 0 for i in ids}
    for f in d.flows:
        out[f.src] += 1
        inn[f.dst] += 1
    for n in d.nodes:
        if n.kind == 'start' and (inn[n.id] or not out[n.id]):
            errs.append(f'{d.id}: start {n.id} must have only outgoing flows')
        if n.kind == 'end' and (out[n.id] or not inn[n.id]):
            errs.append(f'{d.id}: end {n.id} must have only incoming flows')
        if n.kind in ('task', 'xor') and (not inn[n.id] or not out[n.id]):
            errs.append(f'{d.id}: {n.id} is not connected on both sides')
        if n.kind == 'xor' and out[n.id] >= 2 and any(not f.label for f in d.flows if f.src == n.id):
            errs.append(f'{d.id}: gateway {n.id} has an unlabeled outgoing flow')
    if sum(n.kind == 'start' for n in d.nodes) != 1:
        errs.append(f'{d.id}: needs exactly one start event')
    if not any(n.kind == 'end' for n in d.nodes):
        errs.append(f'{d.id}: needs an end event')
    return errs
