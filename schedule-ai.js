// 머니플로우 — 일정표 사진 자동 등록
// 현장 등록 때 일정표 사진을 올리면 AI(Worker)가 읽어서 → 확인 화면 → 공정(procData) + 일정(scheduleData)에 저장.
// 공정(phase)은 procData에만 저장한다 — 달력은 procData 공정을 이미 함께 보여주므로 scheduleData에 또 넣으면 중복된다.
// 미팅·실측 같은 일정(event)만 scheduleData(달력 일정)에 저장한다.

// Worker 배포 후 주소를 여기에 넣는다 (README 참고). 비어 있으면 사진 등록 기능은 꺼진 상태로 동작한다.
const SCHEDULE_AI_URL = '';

const _sa = { site: '', items: [], comment: '' };
const _saEsc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const _saDate = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');

window.scheduleAiEnabled = () => !!SCHEDULE_AI_URL;

// 사진을 긴 변 1600px JPEG로 줄인다 (전송량·AI 비용 절약, 글씨는 읽히는 크기 유지)
async function _saShrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

function _saLoading(text) {
  openModal(`
    ${modalHeader('일정표 읽는 중', '')}
    <div class="modal-body" style="text-align:center;padding:36px 12px;">
      <div style="font-size:15px;font-weight:600;color:var(--ink);">${_saEsc(text)}</div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:8px;">보통 10~20초 걸려요. 창을 닫지 마세요.</div>
    </div>`);
}

async function _saFallback(name, msg) {
  if (msg) alert(msg);
  if (window.seedDefaultPhases) { try { await window.seedDefaultPhases(name); } catch (e) {} }
  closeModal();
  if (window.openSiteDetail) window.openSiteDetail(name);
}

// 현장 등록 직후 호출 — name: 등록된 현장명, file: 선택한 사진
window.scheduleAiStart = async function (name, file) {
  _sa.site = name;
  _saLoading('일정표 사진을 읽고 있어요');
  try {
    const image = await _saShrink(file);
    const token = await firebase.auth().currentUser.getIdToken();
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const res = await fetch(SCHEDULE_AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ image, mediaType: 'image/jpeg', siteName: name, today, phaseNames: (window.MOCK && window.MOCK.defaultSitePhases) || [] }),
    });
    if (!res.ok) throw new Error('http ' + res.status);
    const out = await res.json();
    _sa.items = (out.items || []).map(it => ({
      on: true,
      kind: it.kind === 'event' ? 'event' : 'phase',
      name: String(it.name || '').trim(),
      start: _saDate(it.start), end: _saDate(it.end),
      note: String(it.note || ''), uncertain: !!it.uncertain,
    })).filter(it => it.name);
    _sa.comment = String(out.comment || '');
    if (!_sa.items.length) return _saFallback(name, '사진에서 일정을 찾지 못했어요. 기본 공정으로 등록하고, 일정은 직접 입력해주세요.');
    _saReview();
  } catch (e) {
    console.warn('[일정표 읽기 실패]', e && e.message);
    _saFallback(name, '일정표를 읽지 못했어요. 현장은 등록됐고, 기본 공정으로 채워둘게요. 일정은 직접 입력하거나 다시 시도해주세요.');
  }
};

function _saReview() {
  const rows = _sa.items.map((it, i) => `
    <div style="border:1px solid ${it.uncertain ? '#C9A24A' : 'var(--hair)'};background:${it.uncertain ? '#FFF9EA' : '#fff'};border-radius:12px;padding:10px;margin-bottom:8px;">
      <div style="display:flex;gap:8px;align-items:center;">
        <input type="checkbox" id="sai-on-${i}" ${it.on ? 'checked' : ''} style="width:18px;height:18px;flex-shrink:0;">
        <input class="input" id="sai-name-${i}" value="${_saEsc(it.name)}" style="flex:1;min-width:0;">
        <select class="input" id="sai-kind-${i}" style="width:84px;flex-shrink:0;">
          <option value="phase" ${it.kind === 'phase' ? 'selected' : ''}>공정</option>
          <option value="event" ${it.kind === 'event' ? 'selected' : ''}>일정</option>
        </select>
      </div>
      <div class="grid-2" style="margin-top:8px;">
        <input class="input" type="date" id="sai-start-${i}" value="${it.start}">
        <input class="input" type="date" id="sai-end-${i}" value="${it.end}">
      </div>
      ${it.uncertain ? '<div style="font-size:12px;color:#8A6A1E;margin-top:6px;">글씨가 흐려서 확실하지 않아요. 날짜를 꼭 확인해주세요.</div>' : ''}
    </div>`).join('');
  openModal(`
    ${modalHeader('읽은 일정 확인', _saEsc(_sa.site))}
    <div class="modal-body">
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;line-height:1.5;">AI가 읽은 결과예요. 날짜와 이름을 고치고, 필요 없는 줄은 체크를 풀어주세요. 시작일(왼쪽) · 종료일(오른쪽)</div>
      ${_sa.comment ? `<div style="font-size:12.5px;color:#8A6A1E;background:#FFF9EA;border-radius:10px;padding:8px 10px;margin-bottom:10px;">AI 메모: ${_saEsc(_sa.comment)}</div>` : ''}
      ${rows}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="scheduleAiSkip()">건너뛰기</button>
      <button class="btn btn-primary" id="sai-save" onclick="scheduleAiSave()">저장</button>
    </div>`);
}

window.scheduleAiSkip = function () {
  if (!confirm('읽은 일정을 저장하지 않고 기본 공정으로 등록할까요?')) return;
  _saFallback(_sa.site, '');
};

window.scheduleAiSave = async function () {
  const name = _sa.site;
  const chosen = [];
  for (let i = 0; i < _sa.items.length; i++) {
    if (!document.getElementById('sai-on-' + i)?.checked) continue;
    const nm = (document.getElementById('sai-name-' + i)?.value || '').trim();
    if (!nm) continue;
    let start = _saDate(document.getElementById('sai-start-' + i)?.value);
    let end = _saDate(document.getElementById('sai-end-' + i)?.value);
    if (start && end && end < start) { alert(`'${nm}'의 종료일이 시작일보다 빨라요. 확인해주세요.`); return; }
    if (end === start) end = '';
    chosen.push({ kind: document.getElementById('sai-kind-' + i)?.value === 'event' ? 'event' : 'phase', name: nm, start, end, note: _sa.items[i].note });
  }
  if (!chosen.length) { alert('저장할 항목이 없어요. 건너뛰기를 눌러주세요.'); return; }
  const btn = document.getElementById('sai-save');
  if (btn) { btn.disabled = true; btn.textContent = '저장 중...'; }
  try {
    const procKey = encKey(name);
    const phases = chosen.filter(c => c.kind === 'phase')
      .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
    const events = chosen.filter(c => c.kind === 'event');
    const writes = [];
    phases.forEach((p, i) => writes.push(db.ref('procData/' + procKey).push({
      name: p.name, status: 'wait', startDate: p.start || null, doneDate: p.end || null, order: i + 1,
    })));
    events.forEach(ev => writes.push(db.ref('scheduleData').push({
      title: ev.name, site: name, date: ev.start || _saToday(), endDate: ev.end || '', time: '', memo: ev.note || '', attendees: [], createdAt: Date.now(),
    })));
    await Promise.all(writes);
    closeModal();
    if (window.openSiteDetail) window.openSiteDetail(name);
    else if (window.navigate) window.navigate('calendar');
  } catch (e) {
    alert('저장에 실패했어요. 다시 시도해주세요. (현장은 이미 등록돼 있어요)');
    if (btn) { btn.disabled = false; btn.textContent = '저장'; }
  }
};
function _saToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
