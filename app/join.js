// 입장 화면: 워크숍 코드 확인 → 닉네임으로 입장 → 내 캔버스로
import { api, $, param, showError } from './common.js';

const codeInput = $('#code');
const info = $('#ws-info');
let current = null;

async function lookup(code, { redirectIfJoined = false } = {}) {
  current = null;
  info.textContent = '';
  if (!code || code.length < 3) return;
  try {
    const r = await api(`/api/workshop?code=${encodeURIComponent(code)}`);
    current = r.workshop;
    if (r.joined && redirectIfJoined) return location.replace(`/canvas.html?w=${encodeURIComponent(current.code)}`);
    info.textContent = `「${current.title}」 · ${current.is_open ? '작성 받는 중' : '작성 마감'}${r.joined ? ` · ${r.nickname}(으)로 입장한 적이 있어요` : ''}`;
    if (r.joined) $('#nickname').value = r.nickname;
  } catch (err) {
    info.textContent = err.status === 404 ? '워크숍을 찾을 수 없어요. 코드를 확인해 주세요.' : err.message;
  }
}

let t;
codeInput.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => lookup(codeInput.value.trim()), 350); });

$('#join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = codeInput.value.trim();
  const nickname = $('#nickname').value.trim();
  if (!code) return showError(new Error('워크숍 코드를 입력해 주세요'));
  if ([...nickname].length < 2) return showError(new Error('닉네임은 2자 이상이어야 해요'));
  try {
    const r = await api('/api/join', { method: 'POST', body: { code, nickname } });
    location.href = `/canvas.html?w=${encodeURIComponent(r.code)}`;
  } catch (err) { showError(err); }
});

const fromLink = param('w');
if (fromLink) {
  codeInput.value = fromLink.toUpperCase();
  lookup(codeInput.value, { redirectIfJoined: true });
  $('#nickname').focus();
}
