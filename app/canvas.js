// 내 캔버스: 내 대분류와 포스트잇을 만들고·고치고·지운다. 서버는 내 것만 돌려준다.
import { api, h, $, param, toast, showError, dialog, confirmBox, colorClass, counter, AUDIENCES, audienceBadges } from './common.js';

const code = (param('w') || '').toUpperCase();
if (!code) location.replace('/');
const LIMIT = { category: 20, title: 30, body: 140, tagline: 60, maxCategories: 10, maxNotes: 30 };
const key = (s) => s.toLowerCase().replace(/\s+/g, '');

let state = null;

async function load() {
  try {
    state = await api(`/api/notes?code=${encodeURIComponent(code)}`);
    render();
  } catch (err) {
    if (err.status === 401 || err.status === 404) return location.replace(`/?w=${encodeURIComponent(code)}`);
    showError(err);
  }
}

// 서버 응답(새 캔버스 전체)으로 화면을 다시 그린다
async function send(method, path, body, message) {
  try {
    state = await api(path, { method, body });
    render();
    if (message) toast(message);
    return true;
  } catch (err) {
    showError(err);
    if (err.status === 403) load();
    return false;
  }
}

function render() {
  const { workshop, me, categories, notes } = state;
  const open = workshop.is_open;
  document.title = `기능 캔버스 — ${workshop.title}`;
  $('#ws-title').textContent = workshop.title;
  $('#me').textContent = `${me.nickname} · ${workshop.code}`;
  $('#closed').hidden = open;
  const rl = $('#result-link');
  rl.hidden = !workshop.is_public;
  rl.href = `/result.html?w=${encodeURIComponent(workshop.code)}`;
  $('#download').href = `/api/notes?code=${encodeURIComponent(workshop.code)}&format=md`;

  const tg = $('#tagline');
  if (document.activeElement !== tg) tg.value = me.tagline;
  tg.disabled = !open;
  $('#tagline-save').hidden = !open;
  $('#add-cat').hidden = !open;

  // 예시 칩: 아직 만들지 않은 것만
  const used = new Set(categories.map((c) => key(c.name)));
  const examples = workshop.example_categories.filter((e) => !used.has(key(e)));
  $('#examples-wrap').hidden = !open || !examples.length || categories.length >= LIMIT.maxCategories;
  $('#examples').replaceChildren(...examples.map((e) => h('button', {
    type: 'button', class: 'chip', onclick: () => addCategory(e),
  }, `＋ ${e}`)));
  $('#empty').hidden = categories.length > 0 || !open;

  $('#cats').replaceChildren(...categories.map((c, i) => renderCategory(c, i, notes.filter((n) => n.category_id === c.id), open)));
  if (!categories.length && !open) $('#cats').append(h('p', { class: 'muted' }, '작성한 내용이 없어요.'));
}

function renderCategory(cat, index, notes, open) {
  const head = h('div', { class: 'cat__head' },
    h('span', { class: 'cat__dot', 'aria-hidden': 'true' }),
    h('span', { class: 'cat__name' }, cat.name),
    h('span', { class: 'cat__count' }, `${notes.length}장`),
  );
  if (open) {
    const n = state.categories.length;
    head.append(
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${cat.name} 위로`, title: '위로', disabled: index === 0, onclick: () => send('PATCH', '/api/categories', { code, id: cat.id, move: 'up' }) }, '▲'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${cat.name} 아래로`, title: '아래로', disabled: index === n - 1, onclick: () => send('PATCH', '/api/categories', { code, id: cat.id, move: 'down' }) }, '▼'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${cat.name} 이름 바꾸기`, title: '이름 바꾸기', onclick: () => renameCategory(cat) }, '✎'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${cat.name} 지우기`, title: '지우기', onclick: () => deleteCategory(cat, notes.length) }, '🗑'),
    );
  }
  const grid = h('div', { class: 'notes' }, notes.map((n) => {
    const inner = [h('div', { class: 'note__title' }, n.title), n.body && h('div', { class: 'note__body' }, n.body),
      h('div', { class: 'note__meta' }, audienceBadges(n.audiences))];
    return open
      ? h('button', { type: 'button', class: 'note', onclick: () => editNote(n), 'aria-label': `${n.title} 고치기` }, inner)
      : h('div', { class: 'note' }, inner);
  }));
  if (open) grid.append(h('button', { type: 'button', class: 'note note--add', onclick: () => addNote(cat) }, '＋ 기능 붙이기'));
  if (!notes.length && !open) grid.append(h('p', { class: 'muted small' }, '아직 없음'));
  // 대분류의 대상 사용자는 소분류에서 고른 것을 모아 보여 준다(직접 고르지 않음)
  const aud = h('div', { class: 'cat__aud' }, cat.audiences.length
    ? audienceBadges(cat.audiences, { prefix: '대상 사용자' })
    : h('span', { class: 'muted small' }, '대상 사용자: 기능을 붙이면 여기에 모여요'));
  return h('section', { class: `cat ${colorClass(index)}`, 'aria-label': cat.name }, head, aud, grid);
}

async function addCategory(name) {
  if (state.categories.length >= LIMIT.maxCategories) return showError(new Error(`대분류는 ${LIMIT.maxCategories}개까지 만들 수 있어요`));
  if (name === undefined) {
    const r = await dialog({
      title: '대분류 만들기', ok: '만들기',
      fields: [{ name: 'name', label: '대분류 이름', max: LIMIT.category, placeholder: '예: 로그인, 결과 화면, 상담 연결', hint: '기능을 묶는 큰 덩어리예요. 내 말로 지으면 됩니다.' }],
    });
    if (!r) return;
    name = r.name;
  }
  await send('POST', '/api/categories', { code, name }, `「${name.trim()}」 대분류를 만들었어요`);
}

async function renameCategory(cat) {
  const r = await dialog({ title: '대분류 이름 바꾸기', ok: '바꾸기', fields: [{ name: 'name', label: '대분류 이름', value: cat.name, max: LIMIT.category }] });
  if (r && r.name.trim() !== cat.name) await send('PATCH', '/api/categories', { code, id: cat.id, name: r.name });
}

async function deleteCategory(cat, count) {
  const msg = count ? [`「${cat.name}」 안의 포스트잇 ${count}장도 함께 지워집니다.`, '다른 대분류로 옮길 포스트잇이 있다면 먼저 옮겨 주세요.'] : `「${cat.name}」을(를) 지울까요?`;
  if (await confirmBox('대분류 지우기', msg, count ? `${count}장과 함께 지우기` : '지우기')) {
    await send('DELETE', `/api/categories?code=${encodeURIComponent(code)}&id=${cat.id}`, undefined, '지웠어요');
  }
}

function noteFields(n = {}, withCategory = false) {
  const fields = [
    { name: 'title', label: '기능 이름 (소분류)', value: n.title, max: LIMIT.title, placeholder: '예: 한 화면에 한 문항' },
    { name: 'body', label: '설명 (선택)', value: n.body, max: LIMIT.body, multiline: true, placeholder: '왜 필요한지, 어떻게 보였으면 하는지' },
    { name: 'audiences', label: '대상 사용자 (여러 개 고를 수 있어요)', type: 'checks', value: n.audiences || [], options: AUDIENCES, required: true,
      hint: '이 기능을 누가 쓰나요? 고른 사용자는 대분류에도 모여 보여요.' },
  ];
  if (withCategory) fields.push({ name: 'category_id', label: '대분류', type: 'select', value: n.category_id, options: state.categories.map((c) => [c.id, c.name]) });
  return fields;
}

async function addNote(cat) {
  if (state.notes.length >= LIMIT.maxNotes) return showError(new Error(`포스트잇은 ${LIMIT.maxNotes}장까지 붙일 수 있어요`));
  const r = await dialog({ title: `「${cat.name}」에 기능 붙이기`, ok: '붙이기', fields: noteFields() });
  if (r) await send('POST', '/api/notes', { code, category_id: cat.id, title: r.title, body: r.body, audiences: r.audiences }, '붙였어요');
}

async function editNote(n) {
  const r = await dialog({
    title: '포스트잇 고치기', ok: '저장', fields: noteFields(n, true),
    extra: { label: '지우기', action: 'delete', danger: true },
  });
  if (!r) return;
  if (r._action === 'delete') {
    if (await confirmBox('포스트잇 지우기', `「${n.title}」을(를) 지울까요?`, '지우기')) {
      await send('DELETE', `/api/notes?code=${encodeURIComponent(code)}&id=${n.id}`, undefined, '지웠어요');
    }
    return;
  }
  await send('PATCH', '/api/notes', { code, id: n.id, title: r.title, body: r.body, audiences: r.audiences, category_id: r.category_id }, '저장했어요');
}

$('#add-cat').addEventListener('click', () => addCategory());
$('#tagline-save').addEventListener('click', () => send('PATCH', '/api/notes', { code, tagline: $('#tagline').value }, '저장했어요'));
$('#tagline').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#tagline-save').click(); });
$('#tagline').parentElement.after(counter($('#tagline'), LIMIT.tagline));

load();
