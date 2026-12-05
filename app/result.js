// 공개 결과(읽기 전용): 대표 이름과 포스트잇 수, 결론만 있다. 닉네임·원문은 서버가 보내지 않는다.
import { api, h, $, param, colorClass, DECISION_LABEL, audienceBadges } from './common.js';

const code = (param('w') || '').toUpperCase();
$('#back').href = `/canvas.html?w=${encodeURIComponent(code)}`;

function message(text) {
  const m = $('#msg');
  m.hidden = false;
  m.textContent = text;
}

try {
  const r = await api(`/api/result?code=${encodeURIComponent(code)}`);
  document.title = `기능 캔버스 — ${r.workshop.title} 결과`;
  $('#ws-title').textContent = `${r.workshop.title} — 정리 결과`;
  if (r.workshop.conclusion_memo) {
    $('#memo-wrap').hidden = false;
    $('#memo').textContent = r.workshop.conclusion_memo;
  }
  const total = r.columns.reduce((s, c) => s + c.total, 0);
  $('#summary').textContent = `대분류 ${r.columns.length}개 · 포스트잇 ${total}장. 숫자는 같은 기능을 적은 포스트잇 수예요.`;
  const max = Math.max(1, ...r.columns.flatMap((c) => c.items.map((i) => i.count)));
  $('#cols').replaceChildren(...r.columns.map((col, i) => h('section', { class: `result-col ${colorClass(i)}` },
    h('div', { class: 'result-col__head' }, h('h2', { style: 'margin:0' }, col.name), h('span', { class: 'muted small' }, `${col.total}장`)),
    col.audiences.length ? h('div', { style: 'margin:-4px 0 8px' }, audienceBadges(col.audiences, { prefix: '대상 사용자' })) : null,
    col.items.map((it) => h('div', { class: 'result-item' },
      h('div', { style: 'flex:1; min-width:0' },
        h('div', { class: 'result-item__label' }, it.label),
        it.audiences.length ? h('div', { style: 'margin:2px 0 4px' }, audienceBadges(it.audiences)) : null,
        h('div', { class: 'result-bar', style: `width:${Math.round((it.count / max) * 100)}%`, 'aria-hidden': 'true' })),
      it.decision && h('span', { class: `badge badge--${it.decision}` }, DECISION_LABEL[it.decision]),
      h('span', { class: 'badge badge--count', 'aria-label': `${it.count}장` }, it.count),
    )),
  )));
  if (!r.columns.length) message('아직 정리된 내용이 없어요.');
} catch (err) {
  if (err.status === 401) location.replace(`/?w=${encodeURIComponent(code)}`);
  else message(err.status === 403 ? '아직 결과가 공개되지 않았어요. 진행자가 공개하면 여기에서 볼 수 있어요.' : err.message);
}
