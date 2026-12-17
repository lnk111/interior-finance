// 머니플로우 — 일정표 사진으로 현장 등록
// 현장 등록 창 맨 위 '일정표 등록'(카메라/갤러리)으로 사진을 올리면: AI가 읽음 → 확인 화면(현장명·공정·일정 수정) → 저장 시 현장 + 공정 + 달력 일정이 한 번에 만들어진다.
// 저장 전에는 아무것도 만들지 않는다(읽기 실패·취소해도 흔적 없음).
// 공정(phase)은 procData에만 저장 — 달력·현장관리의 월별 목록이 procData 기간을 이미 보여주므로 scheduleData에 또 넣으면 중복된다.
// 미팅·실측 같은 일정(event)만 scheduleData에 저장. 현장 상태는 '계약완료', 연·월은 공사 시작일 기준으로 자동 설정(고객명·연도는 나중에 수정).

// Worker 배포 후 주소를 여기에 넣는다 (README 참고). 비어 있으면 사진 등록 카드는 숨겨진다.
const SCHEDULE_AI_URL = 'https://mf-schedule-reader.noisy-river-011e.workers.dev/';

const _sa = { site: '', items: [], comment: '' };
const _saEsc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const _saDate = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
const _saToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

window.scheduleAiEnabled = () => !!SCHEDULE_AI_URL;
window.scheduleAiOpenCamera = () => document.getElementById('sched-ai-camera')?.click();
window.scheduleAiOpenGallery = () => document.getElementById('sched-ai-gallery')?.click();

// 사진을 긴 변 1600px JPEG로 줄인다 (전송량·AI 비용 절약, 글씨는 읽히는 크기 유지)
async function _saShrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

function _saLoading() {
  openModal(`
    ${modalHeader('일정표 읽는 중', '')}
    <div class="modal-body" style="text-align:center;padding:40px 12px;">
      <div style="font-size:17px;font-weight:700;color:var(--ink);">일정표 사진을 읽고 있어요</div>
      <div style="font-size:14px;color:var(--muted);margin-top:10px;">보통 10~20초 걸려요. 창을 닫지 마세요.</div>
    </div>`);
}

// 현장 등록 창의 사진 선택(input change)에서 호출
window.scheduleAiBegin = async function (input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = '';
  if (!file) return;
  _saLoading();
  try {
    const image = await _saShrink(file);
    const token = await firebase.auth().currentUser.getIdToken();
    const res = await fetch(SCHEDULE_AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ image, mediaType: 'image/jpeg', today: _saToday(), phaseNames: (window.MOCK && window.MOCK.defaultSitePhases) || [] }),
    });
    if (!res.ok) {
      let d = '';
      try { const j = await res.json(); d = (j.detail || j.error || ''); } catch (e) {}
      throw new Error('http ' + res.status + (d ? ' ' + d : ''));
    }
    const out = await res.json();
    _sa.site = String(out.siteName || '').trim();
    _sa.items = (out.items || []).map(it => ({
      on: true,
      kind: it.kind === 'event' ? 'event' : 'phase',
      name: String(it.name || '').trim(),
      start: _saDate(it.start), end: _saDate(it.end),
      note: String(it.note || ''), uncertain: !!it.uncertain,
    })).filter(it => it.name);
    _sa.comment = String(out.comment || '');
    if (!_sa.items.length) { closeModal(); alert('사진에서 일정을 찾지 못했어요. 글씨가 잘 보이게 다시 찍어주세요. 또는 "현장 추가"의 직접 입력으로 등록할 수 있어요.'); return; }
    _saReview();
  } catch (e) {
    console.warn('[일정표 읽기 실패]', e && e.message);
    closeModal();
    alert('일정표를 읽지 못했어요. 아무것도 저장되지 않았어요. 다시 찍어서 올리거나 "현장 추가"의 직접 입력으로 등록해주세요.\n\n(오류 정보: ' + String((e && e.message) || e).slice(0, 160) + ')');
  }
};

function _saReview() {
  const rows = _sa.items.map((it, i) => `
    <div style="border:1px solid ${it.uncertain ? '#C9A24A' : 'var(--hair)'};background:${it.uncertain ? '#FFF9EA' : '#fff'};border-radius:12px;padding:10px;margin-bottom:8px;">
      <div style="display:flex;gap:8px;align-items:center;">
        <input type="checkbox" id="sai-on-${i}" ${it.on ? 'checked' : ''} style="width:22px;height:22px;flex-shrink:0;">
        <input class="input" id="sai-name-${i}" value="${_saEsc(it.name)}" style="flex:1;min-width:0;font-size:16px;font-weight:600;">
        <select class="input" id="sai-kind-${i}" style="width:84px;flex-shrink:0;">
          <option value="phase" ${it.kind === 'phase' ? 'selected' : ''}>공정</option>
          <option value="event" ${it.kind === 'event' ? 'selected' : ''}>일정</option>
        </select>
      </div>
      <div class="grid-2" style="margin-top:8px;">
        <div><div style="font-size:12px;color:var(--muted);margin-bottom:3px;">시작일</div><input class="input" type="date" id="sai-start-${i}" value="${it.start}"></div>
        <div><div style="font-size:12px;color:var(--muted);margin-bottom:3px;">종료일</div><input class="input" type="date" id="sai-end-${i}" value="${it.end}"></div>
      </div>
      ${it.uncertain ? '<div style="font-size:13px;color:#8A6A1E;margin-top:6px;">글씨가 흐려서 확실하지 않아요. 날짜를 꼭 확인해주세요.</div>' : ''}
    </div>`).join('');
  openModal(`
    ${modalHeader('읽은 일정 확인', '틀린 곳을 고친 뒤 저장하세요')}
    <div class="modal-body">
      <div class="field">
        <label class="field-label">현장명 <span class="req">*</span></label>
        <input class="input" id="sai-site" value="${_saEsc(_sa.site)}" placeholder="${_sa.site ? '' : '사진에서 현장명을 못 찾았어요. 직접 입력해주세요'}" style="font-size:16px;font-weight:700;${_sa.site ? '' : 'border-color:#C9A24A;'}">
        <div style="font-size:12.5px;color:var(--muted);margin-top:5px;">'계약완료' 상태로 등록돼요. 고객명·연도는 나중에 입력하면 됩니다.</div>
      </div>
      ${_sa.comment ? `<div style="font-size:13px;color:#8A6A1E;background:#FFF9EA;border-radius:10px;padding:8px 10px;margin-bottom:10px;">AI 메모: ${_saEsc(_sa.comment)}</div>` : ''}
      <div style="font-size:13px;color:var(--muted);margin:4px 0 8px;">필요 없는 줄은 왼쪽 체크를 풀어주세요.</div>
      ${rows}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="scheduleAiCancel()">취소</button>
      <button class="btn btn-primary" id="sai-save" onclick="scheduleAiSave()">현장 등록</button>
    </div>`);
}

window.scheduleAiCancel = function () {
  if (confirm('읽은 내용을 저장하지 않고 닫을까요?')) closeModal();
};

window.scheduleAiSave = async function () {
  const name = (document.getElementById('sai-site')?.value || '').trim();
  if (!name) { alert('현장명을 입력해주세요'); return; }
  const chosen = [];
  for (let i = 0; i < _sa.items.length; i++) {
    if (!document.getElementById('sai-on-' + i)?.checked) continue;
    const nm = (document.getElementById('sai-name-' + i)?.value || '').trim();
    if (!nm) continue;
    const start = _saDate(document.getElementById('sai-start-' + i)?.value);
    let end = _saDate(document.getElementById('sai-end-' + i)?.value);
    if (start && end && end < start) { alert(`'${nm}'의 종료일이 시작일보다 빨라요. 확인해주세요.`); return; }
    if (end === start) end = '';
    chosen.push({ kind: document.getElementById('sai-kind-' + i)?.value === 'event' ? 'event' : 'phase', name: nm, start, end, note: _sa.items[i].note });
  }
  if (!chosen.length) { alert('저장할 항목이 없어요. 취소를 눌러주세요.'); return; }
  const exists = (window.MOCK?.sites || []).some(s => s && s.name === name);
  if (exists && !confirm(`'${name}' 현장이 이미 있어요. 이 현장에 일정을 추가할까요?`)) return;
  const btn = document.getElementById('sai-save');
  if (btn) { btn.disabled = true; btn.textContent = '저장 중...'; }
  try {
    const procKey = encKey(name);
    const phases = chosen.filter(c => c.kind === 'phase').sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
    const events = chosen.filter(c => c.kind === 'event');
    // 연·월 = 가장 이른 시작일(공사 일정 기준). 날짜가 하나도 없으면 이번 달.
    const firstDate = chosen.map(c => c.start).filter(Boolean).sort()[0] || _saToday();
    const year = parseInt(firstDate.slice(0, 4), 10), month = parseInt(firstDate.slice(5, 7), 10);
    if (!exists) await window.FB_API.saveSite({ name, client: '', status: '계약완료', year, month, memo: '' });
    // 기존 공정 뒤에 이어 붙이도록 order 시작값 계산
    let maxOrder = 0;
    try { const snap = await db.ref('procData/' + procKey).once('value'); Object.values(snap.val() || {}).forEach(p => { if (p && (p.order || 0) > maxOrder) maxOrder = p.order; }); } catch (e) {}
    const writes = [];
    phases.forEach((p, i) => writes.push(db.ref('procData/' + procKey).push({
      name: p.name, status: 'wait', startDate: p.start || null, doneDate: p.end || null, order: maxOrder + i + 1,
    })));
    events.forEach(ev => writes.push(db.ref('scheduleData').push({
      title: ev.name, site: name, date: ev.start || _saToday(), endDate: ev.end || '', time: '', memo: ev.note || '', attendees: [], createdAt: Date.now(),
    })));
    await Promise.all(writes);
    if (window.MOCK && Array.isArray(window.MOCK.sites) && !exists) {
      window.MOCK.sites = [{ name, client: '', status: '계약완료', year, month, memo: '' }, ...window.MOCK.sites];
    }
    closeModal();
    if (window.openSiteDetail) window.openSiteDetail(name);
    else if (window.navigate) window.navigate('sites');
  } catch (e) {
    alert('저장에 실패했어요. 다시 시도해주세요.');
    if (btn) { btn.disabled = false; btn.textContent = '현장 등록'; }
  }
};
