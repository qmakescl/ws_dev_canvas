// 마인드맵: 가운데 워크숍 이름 → 대분류(열) → 소분류(그룹 또는 낱장 포스트잇)
// 대분류를 왼쪽·오른쪽에 높이가 비슷해지도록 나눠 놓아, 한 화면에서 전체를 볼 수 있게 한다.
// 노드는 HTML 버튼(글자 줄바꿈·접근성), 연결선은 그 아래 SVG로 그린다.
import { h, colorClass, DECISION_LABEL, AUDIENCE_LABEL } from './common.js';

export const SIZE = { pad: 32, rootW: 220, rootH: 72, colW: 200, colH: 52, leafW: 250, leafH: 38, rowGap: 8, colGap: 64, leafGap: 56, blockGap: 18 };
const DECISION_ICON = { adopt: '✓', hold: '‖', drop: '✕' };
const AUD_ICON = { admin: '⚙', staff: '✦', user: '●', visitor: '○' };

// 화면에 그릴 모델: 열마다 보이는 소분류(그룹·낱장) 목록
export function buildModel(data, { noteVisible = () => true, confirmedOnly = false, collapsed = new Set() } = {}) {
  const cols = data.columns.map((col, index) => {
    const leaves = [];
    for (const g of data.groups.filter((x) => x.column_id === col.id)) {
      const ns = g.notes.filter((n) => noteVisible(n));
      if (!ns.length) continue;
      leaves.push({ type: 'group', id: g.id, label: g.label, count: g.notes.length, decision: g.decision, audiences: g.audiences, hidden: g.notes.every((n) => n.is_hidden) });
    }
    for (const n of data.notes.filter((x) => !x.group_id && x.column_id === col.id && noteVisible(x))) {
      leaves.push({ type: 'note', id: n.id, label: n.title, count: 1, decision: n.decision, audiences: n.audiences, hidden: n.is_hidden });
    }
    const shown = leaves.filter((l) => !confirmedOnly || (l.decision === 'adopt' && !l.hidden));
    const order = { adopt: 0, hold: 2, drop: 3 };
    shown.sort((a, b) => (order[a.decision] ?? 1) - (order[b.decision] ?? 1) || b.count - a.count || a.label.localeCompare(b.label, 'ko'));
    return {
      col, index, total: leaves.length, adopted: leaves.filter((l) => l.decision === 'adopt').length,
      leaves: collapsed.has(col.id) ? [] : shown, hiddenLeaves: collapsed.has(col.id) ? shown.length : 0, collapsed: collapsed.has(col.id),
    };
  }).filter((c) => c.total && (!confirmedOnly || c.adopted));
  return { title: data.workshop.title, cols };
}

// 좌우 배치. 차례대로 더 낮은 쪽에 붙여 두 쪽 높이를 맞춘다(오른쪽 먼저).
export function layout(model, S = SIZE) {
  const blockH = (c) => Math.max(S.colH, c.leaves.length * (S.leafH + S.rowGap) - S.rowGap);
  const sides = { right: [], left: [] };
  const height = { right: 0, left: 0 };
  for (const c of model.cols) {
    const side = height.right <= height.left ? 'right' : 'left';
    sides[side].push(c);
    height[side] += blockH(c) + S.blockGap;
  }
  const H = Math.max(S.rootH, height.right - S.blockGap, height.left - S.blockGap, 0) + S.pad * 2;
  const W = 2 * (S.pad + S.leafW + S.leafGap + S.colW + S.colGap) + S.rootW;
  const root = { x: W / 2 - S.rootW / 2, y: H / 2 - S.rootH / 2, w: S.rootW, h: S.rootH };
  const placed = [];
  for (const side of ['right', 'left']) {
    const total = height[side] - S.blockGap;
    let y = H / 2 - total / 2;
    for (const c of sides[side]) {
      const bh = blockH(c);
      const colX = side === 'right' ? root.x + root.w + S.colGap : root.x - S.colGap - S.colW;
      const leafX = side === 'right' ? colX + S.colW + S.leafGap : colX - S.leafGap - S.leafW;
      const colBox = { x: colX, y: y + bh / 2 - S.colH / 2, w: S.colW, h: S.colH };
      const leaves = c.leaves.map((l, i) => ({ leaf: l, box: { x: leafX, y: y + i * (S.leafH + S.rowGap), w: S.leafW, h: S.leafH } }));
      placed.push({ c, side, box: colBox, leaves });
      y += bh + S.blockGap;
    }
  }
  return { W, H, root, cols: placed };
}

// 두 상자 사이 곡선(왼쪽→오른쪽 방향이면 오른쪽 끝에서 왼쪽 끝으로)
function curve(a, b, side) {
  const x1 = side === 'right' ? a.x + a.w : a.x;
  const y1 = a.y + a.h / 2;
  const x2 = side === 'right' ? b.x : b.x + b.w;
  const y2 = b.y + b.h / 2;
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// handlers: { select(node), isSelected(node), toggle(colId), leafDraggable(el, leaf), colDraggable(el, col) }
export function drawMap(model, L, handlers) {
  const canvas = h('div', { class: 'map-canvas', style: `width:${L.W}px;height:${L.H}px` });
  const svg = svgEl('svg', { class: 'map-lines', width: L.W, height: L.H, viewBox: `0 0 ${L.W} ${L.H}`, 'aria-hidden': 'true' });
  canvas.append(svg);

  const rootNode = { type: 'root' };
  canvas.append(h('button', {
    type: 'button', class: `map-node map-node--root${handlers.isSelected(rootNode) ? ' is-selected' : ''}`,
    style: box(L.root), onclick: () => handlers.select(rootNode), title: '워크숍 요약 보기',
  }, h('span', { class: 'map-node__label' }, model.title)));

  for (const p of L.cols) {
    const { c, side } = p;
    const cls = colorClass(c.index);
    const g = svgEl('g', { class: `map-branch ${cls}` });
    g.append(svgEl('path', { d: curve(L.root, p.box, side), class: 'map-line map-line--main' }));
    for (const { box: b } of p.leaves) g.append(svgEl('path', { d: curve(p.box, b, side), class: 'map-line' }));
    svg.append(g);

    const colNode = { type: 'column', id: c.col.id };
    const colEl = h('button', {
      type: 'button', class: `map-node map-node--col ${cls}${handlers.isSelected(colNode) ? ' is-selected' : ''}`,
      style: box(p.box), onclick: () => handlers.select(colNode), title: `${c.col.name} — 자세히 보기`,
    },
    h('span', { class: 'map-node__label' }, c.col.name),
    h('span', { class: 'map-node__count', title: '확정 / 소분류' }, c.adopted ? `✓${c.adopted} / ${c.total}` : `${c.total}`));
    handlers.colDraggable?.(colEl, c.col);
    canvas.append(colEl);

    // 접기·펼치기 단추: 열 노드의 바깥쪽 끝
    const tx = side === 'right' ? p.box.x + p.box.w + 4 : p.box.x - 26;
    canvas.append(h('button', {
      type: 'button', class: 'map-toggle ctl', style: `left:${tx}px;top:${p.box.y + p.box.h / 2 - 11}px`,
      'aria-label': c.collapsed ? `${c.col.name} 펼치기` : `${c.col.name} 접기`, title: c.collapsed ? `펼치기 (${c.hiddenLeaves}개)` : '접기',
      onclick: () => handlers.toggle(c.col.id),
    }, c.collapsed ? '+' : '−'));

    for (const { leaf, box: b } of p.leaves) {
      const node = { type: leaf.type, id: leaf.id };
      const aud = (leaf.audiences || []).map((a) => AUD_ICON[a]).join('');
      const el = h('button', {
        type: 'button', style: box(b), onclick: () => handlers.select(node),
        class: `map-node map-node--leaf ${cls}${leaf.decision ? ` is-${leaf.decision}` : ''}${leaf.hidden ? ' is-hidden' : ''}${handlers.isSelected(node) ? ' is-selected' : ''}`,
        title: `${leaf.label}${leaf.decision ? ` · ${DECISION_LABEL[leaf.decision]}` : ''}${leaf.audiences?.length ? ` · ${leaf.audiences.map((a) => AUDIENCE_LABEL[a]).join(', ')}` : ''}`,
      },
      leaf.decision ? h('span', { class: 'map-node__decision', 'aria-label': DECISION_LABEL[leaf.decision] }, DECISION_ICON[leaf.decision]) : null,
      h('span', { class: 'map-node__label' }, leaf.label),
      aud ? h('span', { class: 'map-node__aud', 'aria-hidden': 'true' }, aud) : null,
      leaf.count > 1 ? h('span', { class: 'map-node__count' }, `×${leaf.count}`) : null);
      handlers.leafDraggable?.(el, leaf);
      canvas.append(el);
    }
  }
  return canvas;
}

const box = (b) => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
