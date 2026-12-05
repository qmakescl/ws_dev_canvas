// 화면에 보낼 모양으로 자료를 묶는다. 누구에게 무엇을 보내는지는 여기서 정해진다.
//   canvasView    — 참가자 본인 것만
//   dashboardView — 관리자: 전부
//   resultView    — 공개 결과: 대표 이름·수·결론만(닉네임·원문·원래 대분류 이름 없음)
import { columnOfNote, notesOfGroup } from './arrange.js';
import { unionAudiences, AUDIENCE_LABEL } from './validate.js';

const byOrder = (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
const byTime = (a, b) => a.created_at.localeCompare(b.created_at);

export function workshopPublic(w) {
  return {
    code: w.code, title: w.title, is_open: w.is_open, is_public: w.is_public,
    example_categories: w.example_categories || [],
  };
}

export function canvasView(workshop, participant, ws) {
  const categories = ws.categories.filter((c) => c.participant_id === participant.id).sort(byOrder);
  const notes = ws.notes.filter((n) => n.participant_id === participant.id).sort(byTime);
  return {
    workshop: workshopPublic(workshop),
    me: { nickname: participant.nickname, tagline: participant.tagline || '' },
    // 대분류의 대상 사용자 = 그 안 소분류들의 대상 사용자를 합친 것(따로 입력하지 않음)
    categories: categories.map((c) => ({ id: c.id, name: c.name, audiences: unionAudiences(notes.filter((n) => n.category_id === c.id)) })),
    notes: notes.map((n) => ({ id: n.id, category_id: n.category_id, title: n.title, body: n.body || '', audiences: n.audiences || [] })),
  };
}

export function dashboardView(workshop, ws, participants, { canUndo = false, undoLabel = null } = {}) {
  const pById = new Map(participants.map((p) => [p.id, p]));
  const nick = (id) => pById.get(id)?.nickname || '(삭제됨)';
  const catById = new Map(ws.categories.map((c) => [c.id, c]));
  const note = (n) => ({
    id: n.id, title: n.title, body: n.body || '', audiences: n.audiences || [], participant_id: n.participant_id, nickname: nick(n.participant_id),
    category_id: n.category_id, category_name: catById.get(n.category_id)?.name || '', column_id: columnOfNote(ws, n),
    group_id: n.group_id, decision: n.decision, is_hidden: n.is_hidden,
    edited: Boolean(n.grouped_at && n.updated_at && n.updated_at > n.grouped_at), created_at: n.created_at,
  });
  const columns = ws.columns.sort(byOrder).map((col) => ({
    id: col.id, name: col.name,
    audiences: unionAudiences(ws.notes.filter((n) => columnOfNote(ws, n) === col.id)),
    categories: ws.categories.filter((c) => c.column_id === col.id).sort(byTime).map((c) => ({
      id: c.id, name: c.name, participant_id: c.participant_id, nickname: nick(c.participant_id), pinned: Boolean(c.pinned_at),
      audiences: unionAudiences(ws.notes.filter((n) => n.category_id === c.id)),
      edited: Boolean(c.pinned_at && c.updated_at > c.pinned_at),
    })),
  }));
  const groups = ws.groups.sort(byTime).map((g) => {
    const ns = notesOfGroup(ws, g.id).sort(byTime);
    return {
      id: g.id, label: g.label, column_id: g.column_id, decision: g.decision, audiences: unionAudiences(ns),
      column_ids: [...new Set(ns.map((n) => columnOfNote(ws, n)))], notes: ns.map(note),
    };
  });
  const notes = ws.notes.sort(byTime).map(note);
  return {
    workshop: { ...workshopPublic(workshop), id: workshop.id, conclusion_memo: workshop.conclusion_memo || '' },
    summary: {
      participants: participants.length,
      notes: notes.length,
      hidden: notes.filter((n) => n.is_hidden).length,
      columns: columns.length,
      groups: groups.length,
      loose: notes.filter((n) => !n.group_id).length,
    },
    participants: participants.sort(byTime).map((p) => ({
      id: p.id, nickname: p.nickname, tagline: p.tagline || '', last_seen_at: p.last_seen_at,
      categories: ws.categories.filter((c) => c.participant_id === p.id).sort(byOrder).map((c) => ({
        id: c.id, name: c.name, column_id: c.column_id, audiences: unionAudiences(ws.notes.filter((n) => n.category_id === c.id)),
      })),
    })),
    columns, groups, notes, can_undo: canUndo, undo_label: undoLabel,
  };
}

// 공개 결과: 숨긴 포스트잇은 빼고, 그룹은 남은 수로 센다
export function resultView(workshop, ws) {
  const visible = ws.notes.filter((n) => !n.is_hidden);
  const columns = ws.columns.sort(byOrder).map((col) => {
    const items = [];
    for (const g of ws.groups.filter((x) => x.column_id === col.id)) {
      const ns = visible.filter((x) => x.group_id === g.id);
      if (ns.length) items.push({ label: g.label, count: ns.length, decision: g.decision, grouped: true, audiences: unionAudiences(ns) });
    }
    for (const n of visible.filter((x) => !x.group_id && columnOfNote(ws, x) === col.id)) {
      items.push({ label: n.title, count: 1, decision: n.decision, grouped: false, audiences: n.audiences || [] });
    }
    items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'));
    const colNotes = visible.filter((x) => columnOfNote(ws, x) === col.id);
    return { name: col.name, total: items.reduce((s, i) => s + i.count, 0), audiences: unionAudiences(colNotes), items };
  }).filter((c) => c.items.length);
  return {
    workshop: { title: workshop.title, code: workshop.code, conclusion_memo: workshop.conclusion_memo || '' },
    columns,
  };
}

// ---------- 내려받기 ----------
const aud = (list) => (list && list.length ? list.map((a) => AUDIENCE_LABEL[a]).join(', ') : '');
const audTag = (list) => (list && list.length ? ` [${aud(list)}]` : '');
export function participantMarkdown(view) {
  const lines = [`# 기능 캔버스 — ${view.me.nickname} (${view.workshop.code})`, ''];
  if (view.me.tagline) lines.push(`내 서비스: ${view.me.tagline}`, '');
  for (const c of view.categories) {
    lines.push(`## ${c.name}`);
    if (c.audiences.length) lines.push(`대상 사용자: ${aud(c.audiences)}`, '');
    const ns = view.notes.filter((n) => n.category_id === c.id);
    if (!ns.length) lines.push('- (아직 없음)');
    for (const n of ns) lines.push(`- ${n.title}${audTag(n.audiences)}${n.body ? ` — ${n.body.replace(/\n/g, ' ')}` : ''}`);
    lines.push('');
  }
  return lines.join('\n');
}

const DECISION_KO = { adopt: '확정', hold: '보류', drop: '제외' };

// ---------- 기능 구성(확정한 노드만) — PRD 스킬(psy-service-prd)의 입력 ----------
// 소분류 단위(unit) = 그룹 하나 또는 묶지 않은 포스트잇 한 장. 숨긴 포스트잇은 뺀다.
export function featureUnits(view) {
  const cols = [];
  for (const col of view.columns) {
    const units = [];
    for (const g of view.groups.filter((x) => x.column_id === col.id)) {
      const notes = g.notes.filter((n) => !n.is_hidden);
      if (notes.length) units.push({ label: g.label, decision: g.decision, notes });
    }
    for (const n of view.notes.filter((x) => !x.group_id && x.column_id === col.id && !x.is_hidden)) {
      units.push({ label: n.title, decision: n.decision, notes: [n] });
    }
    for (const u of units) {
      u.audiences = unionAudiences(u.notes);
      u.people = new Set(u.notes.map((n) => n.participant_id)).size;
      u.bodies = [...new Set(u.notes.map((n) => (n.body || '').replace(/\s+/g, ' ').trim()).filter(Boolean))];
      u.expressions = [...new Set(u.notes.map((n) => n.title))].filter((t) => t !== u.label);
    }
    units.sort((a, b) => b.notes.length - a.notes.length || a.label.localeCompare(b.label, 'ko'));
    cols.push({ name: col.name, units });
  }
  return cols;
}

export function featureSpecMarkdown(view) {
  const w = view.workshop;
  const cols = featureUnits(view);
  const all = cols.flatMap((c) => c.units.map((u) => ({ ...u, col: c.name })));
  const count = (d) => all.filter((u) => (u.decision || null) === d).length;
  const confirmed = cols.map((c) => ({ ...c, units: c.units.filter((u) => u.decision === 'adopt') })).filter((c) => c.units.length);
  confirmed.forEach((c, i) => {
    c.no = i + 1;
    c.audiences = unionAudiences(c.units.flatMap((u) => u.notes));
    c.units.forEach((u, j) => { u.code = `F${i + 1}-${j + 1}`; });
  });
  const visible = view.notes.filter((n) => !n.is_hidden);
  const when = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });
  const featureCount = confirmed.reduce((s, c) => s + c.units.length, 0);
  const L = [
    `# 기능 구성 — ${w.title}`,
    '',
    `- 워크숍: ${w.title} (${w.code}) · 정리한 때: ${when}`,
    `- 참가자 ${new Set(visible.map((n) => n.participant_id)).size}명이 낸 포스트잇 ${visible.length}장을 모아 정리했다.`,
    `- 확정 기능 ${featureCount}개(대분류 ${confirmed.length}개) · 보류 ${count('hold')}개 · 제외 ${count('drop')}개 · 결론을 내지 않은 ${count(null)}개는 넣지 않았다.`,
    '- 쓰는 법: 이 파일을 PRD 작업 폴더에 두고 "기능구성 파일을 반영해서 PRD 만들어 줘"라고 요청한다. psy-service-prd 스킬은 **확정 기능 → 6절 기능 요구사항(첫 버전)**, **보류 → 6절 (나중)**, **제외 → 8절 하지 않을 것 후보**, **대상 사용자 → 3절 사용자**로 쓴다.',
    '',
    '> 워크숍 참가자 여러 명의 아이디어를 모은 목록이다. 내 서비스에 맞지 않는 기능은 PRD에서 빼거나 나중으로 돌려도 된다.',
    '',
  ];
  if (w.conclusion_memo) L.push('## 결론 메모', '', w.conclusion_memo, '');
  if (!confirmed.length) {
    L.push('## 확정 기능', '', '아직 확정한 기능이 없다. 대시보드에서 소분류를 「확정」으로 바꾼 뒤 다시 내려받는다.', '');
  } else {
    L.push('## 한눈에 보기', '', '| 대분류 | 대상 사용자 | 확정 기능 |', '| --- | --- | --- |');
    for (const c of confirmed) L.push(`| ${c.no}. ${c.name} | ${aud(c.audiences) || '—'} | ${c.units.map((u) => `${u.code} ${u.label}`).join(', ')} |`);
    L.push('', '## 대상 사용자별 확정 기능', '', '| 대상 사용자 | 기능 |', '| --- | --- |');
    for (const [key, label] of Object.entries(AUDIENCE_LABEL)) {
      const list = confirmed.flatMap((c) => c.units.filter((u) => u.audiences.includes(key)).map((u) => `${u.code} ${u.label}`));
      if (list.length) L.push(`| ${label} | ${list.join(', ')} |`);
    }
    L.push('', '## 확정 기능 (첫 버전 후보)', '');
    for (const c of confirmed) {
      L.push(`### ${c.no}. ${c.name}`, '', `대상 사용자: ${aud(c.audiences) || '—'}`, '');
      for (const u of c.units) {
        L.push(`#### ${u.code}. ${u.label}`, '');
        L.push(`- 대상 사용자: ${aud(u.audiences) || '—'}`);
        L.push(`- 제안: ${u.people}명 (포스트잇 ${u.notes.length}장)`);
        if (u.bodies.length) {
          L.push('- 참가자 설명:');
          for (const b of u.bodies) L.push(`  - ${b}`);
        }
        if (u.expressions.length) L.push(`- 같은 뜻의 다른 표현: ${u.expressions.join(', ')}`);
        L.push('');
      }
    }
  }
  const listOf = (d, title, note) => {
    const xs = all.filter((u) => u.decision === d);
    if (!xs.length) return;
    L.push(`## ${title}`, '', note, '');
    for (const u of xs) L.push(`- ${u.col} › ${u.label}${u.audiences.length ? ` (${aud(u.audiences)})` : ''} — ${u.people}명`);
    L.push('');
  };
  listOf('hold', '보류 (나중 버전 후보)', '첫 버전에는 넣지 않지만 다시 검토할 기능이다.');
  listOf('drop', '제외 (하지 않을 것 후보)', '워크숍에서 빼기로 한 기능이다. PRD 8절에 이유와 함께 적을 수 있다.');
  return L.join('\n');
}

export function dashboardMarkdown(view) {
  const L = [`# 기능 캔버스 정리 — ${view.workshop.title} (${view.workshop.code})`, ''];
  L.push(`참가자 ${view.summary.participants}명 · 포스트잇 ${view.summary.notes}장 · 내보낸 때 ${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`, '');
  if (view.workshop.conclusion_memo) L.push('## 결론 메모', '', view.workshop.conclusion_memo, '');
  for (const col of view.columns) {
    const names = [...new Set(col.categories.map((c) => c.name))];
    L.push(`## ${col.name}`, '', `참가자 대분류: ${names.join(', ')}`);
    if (col.audiences.length) L.push(`대상 사용자: ${aud(col.audiences)}`);
    L.push('');
    for (const g of view.groups.filter((x) => x.column_id === col.id)) {
      L.push(`- **${g.label}** (${g.notes.length}장)${audTag(g.audiences)}${g.decision ? ` — ${DECISION_KO[g.decision]}` : ''}`);
      for (const n of g.notes) L.push(`  - ${n.title}${audTag(n.audiences)}${n.body ? ` — ${n.body.replace(/\n/g, ' ')}` : ''} · ${n.nickname}${n.is_hidden ? ' · (숨김)' : ''}`);
    }
    for (const n of view.notes.filter((x) => !x.group_id && x.column_id === col.id)) {
      L.push(`- ${n.title}${audTag(n.audiences)}${n.body ? ` — ${n.body.replace(/\n/g, ' ')}` : ''} · ${n.nickname}${n.decision ? ` — ${DECISION_KO[n.decision]}` : ''}${n.is_hidden ? ' · (숨김)' : ''}`);
    }
    L.push('');
  }
  return L.join('\n');
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  // 엑셀에서 수식으로 실행되지 않도록 =,+,-,@로 시작하면 앞에 '를 붙인다
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function dashboardCsv(view) {
  const gById = new Map(view.groups.map((g) => [g.id, g]));
  const colById = new Map(view.columns.map((c) => [c.id, c]));
  const head = ['대시보드_대분류', '그룹', '그룹_결론', '소분류', '설명', '대상_사용자', '참가자_대분류', '닉네임', '낱장_결론', '숨김', '작성시각'];
  const rows = view.notes.map((n) => {
    const g = n.group_id ? gById.get(n.group_id) : null;
    const col = colById.get(g ? g.column_id : n.column_id);
    return [col?.name, g?.label, g ? DECISION_KO[g.decision] : '', n.title, n.body, aud(n.audiences), n.category_name, n.nickname,
      DECISION_KO[n.decision] || '', n.is_hidden ? 'Y' : '', n.created_at];
  });
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
