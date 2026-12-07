// 머니플로우 — Pages

const PMS = window.MOCK;
const fmtSlim2 = (n) => {
  if (!n) return '₩0';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 100_000_000) return sign + '₩' + (a / 100_000_000).toFixed(1).replace(/\.0$/, '') + '억';
  if (a >= 10_000) return sign + '₩' + Math.round(a / 10_000).toLocaleString('ko-KR') + '만';
  return sign + '₩' + a.toLocaleString('ko-KR');
};
const fmtFull2 = (n) => '₩' + n.toLocaleString('ko-KR');

function ymSelect(year = 2026, month = 5) {
  const years = [2024, 2025, 2026, 2027];
  const yh = years.map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('');
  const mh = [...Array(12)].map((_, i) => `<option ${i + 1 === month ? 'selected' : ''}>${i + 1}월</option>`).join('');
  return `<div class="ym-selects"><select class="ym-sel">${yh}</select><select class="ym-sel">${mh}</select></div>`;
}

// ===== Calendar =====
let _calYear = new Date().getFullYear();
let _calMonth = new Date().getMonth() + 1;
let _calSelected = null;   // 선택한 날짜 (null이면 오늘)
let _calCache = null;
let _calCacheKey = '';

// 대한민국 공휴일 (관공서의 공휴일에 관한 규정 · 네이버 달력 기준).
// 음력 기반(설날·부처님오신날·추석)과 대체공휴일은 연도별로 직접 명시. 2028년 이후는 추가 필요.
const KR_HOLIDAYS = {
  // 2025
  '2025-01-01': '신정',
  '2025-01-27': '임시공휴일', '2025-01-28': '설날 연휴', '2025-01-29': '설날', '2025-01-30': '설날 연휴',
  '2025-03-01': '삼일절', '2025-03-03': '대체공휴일(삼일절)',
  '2025-05-05': '어린이날·부처님오신날', '2025-05-06': '대체공휴일',
  '2025-06-06': '현충일',
  '2025-08-15': '광복절',
  '2025-10-03': '개천절',
  '2025-10-05': '추석 연휴', '2025-10-06': '추석', '2025-10-07': '추석 연휴', '2025-10-08': '대체공휴일(추석)',
  '2025-10-09': '한글날',
  '2025-12-25': '성탄절',
  // 2026
  '2026-01-01': '신정',
  '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '삼일절', '2026-03-02': '대체공휴일(삼일절)',
  '2026-05-05': '어린이날',
  '2026-06-03': '지방선거일',
  '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일(부처님오신날)',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절', '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴', '2026-09-28': '대체공휴일(추석)',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일(개천절)',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',
  // 2027
  '2027-01-01': '신정',
  '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '삼일절',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)',
  '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)',
  '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '성탄절', '2027-12-27': '대체공휴일(성탄절)',
};
function krHoliday(dateStr) { return KR_HOLIDAYS[dateStr] || ''; }

// 공휴일은 아니지만 달력에 메모로 남겨두는 날 (빨간색 아님)
const KR_SPECIAL_DAYS = {
  '2026-11-19': '수능날',
};
function krSpecial(dateStr) { return KR_SPECIAL_DAYS[dateStr] || ''; }

// 구글 캘린더 "디자인포 현장일정" — tools/gcal-sync.gs가 앱 일정을 이 캘린더에 반영한다.
// 공유받은 계정만 볼 수 있으며, 아래 주소는 각자의 구글 캘린더 목록에 추가하는 화면을 연다.
const GCAL_ID = '9224cd666eeacdc9b1dd5ea9d2131d88a37a72498af3f35cb4eed384ff220737@group.calendar.google.com';
const GCAL_ADD_URL = 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(GCAL_ID);

// AS관리로 넘어간 현장도 달력에는 "지난 공정"을 그대로 남긴다. 오늘 이후 날짜는 예전처럼 표시하지 않는다.
function _calIsAsSite(site) { return site.status === 'as' || site.status === 'AS관리'; }

function renderCalendar() {
  if (window.ensureProcAll) window.ensureProcAll();
  const cacheKey = `${_calYear}-${_calMonth}-${_calSelected||''}-${Object.keys(window.FB?.scheduleData||{}).length}-${Object.keys(window.FB?._procAll||{}).length}`;
  if (_calCache && _calCacheKey === cacheKey) return _calCache;
  const html = _buildCalendarHtml();
  _calCache = html;
  _calCacheKey = cacheKey;
  return html;
}

function _buildCalendarHtml() {
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const firstDay = new Date(_calYear, _calMonth - 1, 1).getDay();
  const totalDays = new Date(_calYear, _calMonth, 0).getDate();
  const todayStr = toToday();
  const weekHead = days.map((d, i) => `<div class="${i===0?'sun':i===6?'sat':''}">${d}</div>`).join('');

  const schedules = window.FB?.scheduleData || {};
  const evMap = {};

  // 색 팔레트 — 현장별 자동 배정 (쨍한 12색 순환)
  const SITE_PALETTE = [
    '#2563EB', '#DC2626', '#16A34A', '#EA580C',
    '#9333EA', '#CA8A04', '#0891B2', '#DB2777',
    '#65A30D', '#7C3AED', '#D97706', '#059669',
  ];
  // 개별 일정용 — 현장과 헷갈리지 않는 별도 톤
  const SCHEDULE_PALETTE = [
    '#F59E0B', '#84CC16', '#06B6D4', '#EC4899',
    '#A855F7', '#F97316', '#14B8A6', '#8B5CF6',
  ];
  // 문자열 → 안정적 색 인덱스 (개별 일정용)
  function _strHash(s) {
    let h = 0;
    for (let i = 0; i < (s || '').length; i++) {
      h = ((h << 5) - h) + s.charCodeAt(i);
      h |= 0;
    }
    return Math.abs(h);
  }
  function _scheduleColor(key) { return SCHEDULE_PALETTE[_strHash(key) % SCHEDULE_PALETTE.length]; }

  Object.entries(schedules).forEach(([key, sc]) => {
    if (!sc.date) return;
    const d = parseInt(sc.date.slice(8, 10));
    const ym = sc.date.slice(0, 7);
    const curYm = _calYear + '-' + String(_calMonth).padStart(2, '0');
    if (ym !== curYm) return;
    if (!evMap[d]) evMap[d] = [];
    // 개별 일정은 각자 다른 색 (제목+키 기반)
    const color = _scheduleColor(key + (sc.title || ''));
    evMap[d].push({ t: (sc.time ? sc.time + ' ' : '') + sc.title, color });
  });

  const sites = window.FB?.sites || {};
  const curYm = _calYear + '-' + String(_calMonth).padStart(2, '0');
  const legendSites = new Map(); // 이번 달에 공정이 있는 현장 → 색

  // ── 등록순(createdAt 오름차순) 전역 색 배정: 어느 달을 봐도 같은 현장은 같은 색 ──
  const siteColorMap = new Map();
  Object.values(sites)
    .slice()
    .sort((a, b) => (a.createdAt || a._createdAt || 0) - (b.createdAt || b._createdAt || 0))
    .forEach(site => {
      if (!siteColorMap.has(site.name)) {
        siteColorMap.set(site.name, SITE_PALETTE[siteColorMap.size % SITE_PALETTE.length]);
      }
    });
  Object.values(sites).forEach(site => {
    const isAs = _calIsAsSite(site);
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const procData = window.FB?._procAll?.[procKey] || {};
    // 같은 현장의 모든 공정은 같은 색
    if (!siteColorMap.has(site.name)) {
      siteColorMap.set(site.name, SITE_PALETTE[siteColorMap.size % SITE_PALETTE.length]);
    }
    const siteColor = siteColorMap.get(site.name);
    Object.values(procData).forEach(ph => {
      if (!ph.startDate && !ph.doneDate) return;
      const start = ph.startDate || ph.doneDate;
      const end = ph.doneDate || ph.startDate;
      let cur = new Date(start + 'T00:00:00');
      const endDate = new Date(end + 'T00:00:00');
      while (cur <= endDate) {
        const y = cur.getFullYear(), mo = String(cur.getMonth() + 1).padStart(2, '0'), da = String(cur.getDate()).padStart(2, '0');
        const ds = `${y}-${mo}-${da}`;
        if (ds.startsWith(curYm) && (!isAs || ds <= todayStr)) {
          const d = cur.getDate();
          if (!evMap[d]) evMap[d] = [];
          const already = evMap[d].some(e => e.t === ph.name && e.color === siteColor);
          if (!already) {
            evMap[d].push({ t: ph.name, color: siteColor });
            if (!legendSites.has(site.name)) legendSites.set(site.name, siteColor);
          }
        }
        cur.setDate(cur.getDate() + 1);
      }
    });
  });

  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push('<div class="cal-day empty"></div>');
  for (let d = 1; d <= totalDays; d++) {
    const col = (firstDay + d - 1) % 7;
    const dateStr = _calYear + '-' + String(_calMonth).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    const isToday = dateStr === todayStr;
    const ev = evMap[d] || [];
    // 이벤트는 현장색 점으로 (최대 4개) — 탭하면 아래 "선택한 날"이 갱신됨
    const dots = ev.slice(0, 4).map(e => `<span class="cal-dot" style="background:${e.color || 'var(--faint)'};"></span>`).join('');
    const isSel = dateStr === (_calSelected || todayStr);
    const hol = krHoliday(dateStr);
    cells.push(`<div class="cal-day ${isToday?'today':''} ${isSel?'cal-selected':''} ${col===0?'sun':col===6?'sat':''} ${hol?'holiday':''}" data-date="${dateStr}" onclick="calSelectDay('${dateStr}')"${hol||krSpecial(dateStr)?` title="${hol||krSpecial(dateStr)}"`:''}>
      <span class="cal-num">${d}</span>
      <span class="cal-dots">${dots}</span>
    </div>`);
  }

  return `
    <div class="page-header">
      <div><h1 class="h-title" style="font-weight:600;">달력</h1></div>
      <a href="${GCAL_ADD_URL}" target="_blank" rel="noopener" style="margin-left:auto;align-self:center;flex-shrink:0;font-size:13px;font-weight:700;color:var(--accent);background:var(--accent-soft);padding:8px 12px;border-radius:999px;text-decoration:none;">구글 캘린더 연동</a>
    </div>
    <div class="page-body" style="padding-top:0;">
      <div style="display:flex;align-items:center;justify-content:center;gap:28px;margin:4px 0 14px;">
        <button id="cal-prev" aria-label="이전 달" style="background:none;border:0;cursor:pointer;color:var(--faint);font-size:35px;line-height:1;padding:0 4px;font-family:inherit;">‹</button>
        <span class="num" style="font-size:25px;font-weight:700;color:var(--ink);min-width:140px;text-align:center;">${_calYear}년 ${_calMonth}월</span>
        <button id="cal-next" aria-label="다음 달" style="background:none;border:0;cursor:pointer;color:var(--faint);font-size:35px;line-height:1;padding:0 4px;font-family:inherit;">›</button>
      </div>
      <div class="cal-grid">
        <div class="cal-week-head">${weekHead}</div>
        <div class="cal-grid-days">${cells.join('')}</div>
      </div>
      ${legendSites.size ? `<div style="display:flex;flex-wrap:wrap;gap:8px 14px;padding:16px 2px 0;">
        ${[...legendSites.entries()].map(([name, c]) => {
          const display = name.length > 18 ? name.slice(0, 17) + '…' : name;
          return `<span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--muted);white-space:nowrap;"><span style="width:8px;height:8px;border-radius:50%;background:${c};flex-shrink:0;"></span>${display}</span>`;
        }).join('')}
      </div>` : ''}
      <div style="height:6px;background:#F1F1F5;margin:22px calc(-1 * var(--pad));"></div>
      <div id="cal-upcoming">${_calUpcomingSection()}</div>
      <div style="height:40px;"></div>
    </div>
    <button onclick="modalSchedule(null, _calSelected || toToday())" class="site-fab">일정 추가</button>`;
}

// ── 달력: 선택한 날 + 다음날 7일 ──
const CAL_SITE_PALETTE = ['#2563EB','#DC2626','#16A34A','#EA580C','#9333EA','#CA8A04','#0891B2','#DB2777','#65A30D','#7C3AED','#D97706','#059669'];
const CAL_WD = ['일','월','화','수','목','금','토'];

function _calSiteColorMap() {
  const sites = window.FB?.sites || {};
  const map = new Map();
  Object.values(sites).slice()
    .sort((a, b) => (a.createdAt || a._createdAt || 0) - (b.createdAt || b._createdAt || 0))
    .forEach(s => { if (!map.has(s.name)) map.set(s.name, CAL_SITE_PALETTE[map.size % CAL_SITE_PALETTE.length]); });
  return map;
}

// 특정 날짜의 공정·일정
function _calDayEvents(dateStr) {
  const schedules = window.FB?.scheduleData || {};
  const colors = _calSiteColorMap();
  const scheds = Object.entries(schedules)
    .filter(([, sc]) => sc.date === dateStr)
    .sort((a, b) => (a[1].time || '').localeCompare(b[1].time || ''))
    .map(([key, sc]) => ({ key, title: sc.title || '', time: sc.time || '', site: sc.site || '', color: colors.get(sc.site) || 'var(--faint)' }));
  const sites = window.FB?.sites || {};
  const todayStr = toToday();
  const procs = [];
  Object.values(sites).forEach(site => {
    const isAs = _calIsAsSite(site);
    if (isAs && dateStr > todayStr) return;
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const pd = window.FB?._procAll?.[procKey] || {};
    Object.values(pd).forEach(ph => {
      const start = ph.startDate || ph.doneDate, end = ph.doneDate || ph.startDate;
      if (!start) return;
      if (dateStr >= start && dateStr <= end) {
        let status = 'wait';
        if (todayStr >= start && todayStr <= end) status = 'active';
        if (todayStr > end) status = 'done';
        procs.push({ siteName: site.name, phName: ph.name, status, color: colors.get(site.name) || 'var(--faint)' });
      }
    });
  });
  return { procs, scheds };
}

// 하루 일정 행들 (없으면 (일정없음))
function _calDayRows(dateStr) {
  const { procs, scheds } = _calDayEvents(dateStr);
  if (!procs.length && !scheds.length) return `<div style="font-size:15px;color:var(--faint);padding:5px 0 0;">(일정없음)</div>`;
  let html = '', i = 0;
  procs.forEach(p => {
    const top = i > 0 ? 'border-top:1px solid var(--hair-soft);' : '';
    const stColor = p.status === 'active' ? 'var(--accent)' : 'var(--faint)';
    const stLabel = p.status === 'done' ? '완료' : p.status === 'active' ? '진행중' : '예정';
    html += `<div style="display:flex;align-items:center;gap:10px;padding:11px 0;${top}">
        <span style="width:7px;height:7px;border-radius:50%;background:${p.color};flex-shrink:0;"></span>
        <div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><span style="font-size:16px;font-weight:600;color:var(--ink);">${p.phName}</span> <span style="font-size:16px;color:var(--muted);">${p.siteName}</span></div>
        <span style="flex-shrink:0;font-size:14px;font-weight:600;color:${stColor};">${stLabel}</span>
      </div>`;
    i++;
  });
  scheds.forEach(s => {
    const top = i > 0 ? 'border-top:1px solid var(--hair-soft);' : '';
    const schedSite = s.site ? ` <span style="font-size:16px;font-weight:400;color:var(--muted);">${s.site}</span>` : '';
    const timeLabel = s.time ? `<span style="flex-shrink:0;font-size:14px;font-weight:700;color:var(--accent);">${s.time}</span>` : '';
    html += `<div onclick="modalSchedule('${s.key}')" style="display:flex;align-items:center;gap:10px;padding:11px 0;cursor:pointer;${top}">
        <span style="width:7px;height:7px;border-radius:50%;background:${s.color};flex-shrink:0;"></span>
        <span style="flex:1;min-width:0;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><span style="font-weight:600;color:var(--ink);">${s.title}</span>${schedSite}</span>
        ${timeLabel}
      </div>`;
    i++;
  });
  return html;
}

// 선택한 날 + 다음날 7일 섹션
function _calUpcomingSection() {
  const todayStr = toToday();
  const sel = _calSelected || todayStr;
  const selD = new Date(sel + 'T00:00:00');
  const selLabel = `${selD.getMonth()+1}월 ${selD.getDate()}일 (${CAL_WD[selD.getDay()]})`;
  const isToday = sel === todayStr;
  const selHol = krHoliday(sel);
  const selHead = `<div style="display:flex;align-items:baseline;gap:8px;margin-bottom:2px;">
      <span style="font-size:15px;font-weight:700;color:var(--ink);">${selLabel}</span>
      ${isToday ? '<span style="font-size:13px;font-weight:700;color:var(--accent);background:var(--accent-soft);padding:2px 7px;border-radius:9px;">오늘</span>' : ''}
      ${selHol ? `<span style="font-size:13px;font-weight:700;color:#C4514B;background:rgba(196,81,75,0.12);padding:2px 7px;border-radius:9px;">${selHol}</span>` : ''}
      ${krSpecial(sel) ? `<span style="font-size:13px;font-weight:700;color:var(--ink-2);background:#F1F1F5;padding:2px 7px;border-radius:9px;">${krSpecial(sel)}</span>` : ''}
    </div>`;
  const week = [];
  for (let j = 1; j <= 7; j++) { const d = new Date(selD); d.setDate(d.getDate() + j); week.push(d); }
  const f = d => `${d.getMonth()+1}.${d.getDate()}`;
  const range = `${f(week[0])} – ${f(week[6])}`;
  const weekBody = week.map(d => {
    const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const isT = ds === todayStr;
    const hol = krHoliday(ds);
    const nameColor = hol ? '#C4514B' : (isT ? 'var(--accent)' : 'var(--ink)');
    return `<div style="margin-top:14px;"><span style="font-size:15px;font-weight:700;color:${nameColor};">${f(d)} (${CAL_WD[d.getDay()]})</span>${hol ? ` <span style="font-size:13px;font-weight:700;color:#C4514B;">· ${hol}</span>` : ''}${krSpecial(ds) ? ` <span style="font-size:13px;font-weight:700;color:var(--muted);">· ${krSpecial(ds)}</span>` : ''}</div>${_calDayRows(ds)}`;
  }).join('');
  return `
    <div style="font-size:15px;font-weight:500;color:var(--muted);margin-bottom:4px;">선택한 날</div>
    ${selHead}
    ${_calDayRows(sel)}
    <div style="height:6px;background:#F1F1F5;margin:18px calc(-1 * var(--pad));"></div>
    <div style="font-size:15px;font-weight:500;color:var(--muted);">다음날 <span style="color:var(--faint);">· ${range}</span></div>
    ${weekBody}`;
}

// 날짜 선택 — 전체 리렌더 없이 섹션·하이라이트만 갱신 (스크롤 유지)
function calSelectDay(ds) {
  _calSelected = ds;
  _calCache = null;
  const box = document.getElementById('cal-upcoming');
  if (box) box.innerHTML = _calUpcomingSection();
  document.querySelectorAll('.cal-day.cal-selected').forEach(el => el.classList.remove('cal-selected'));
  const cell = document.querySelector('.cal-day[data-date="' + ds + '"]');
  if (cell) cell.classList.add('cal-selected');
}
window.calSelectDay = calSelectDay;

document.addEventListener('click', (e) => {
  if (e.target.closest('#cal-prev')) {
    _calMonth--; if (_calMonth < 1) { _calMonth = 12; _calYear--; }
    _calCache = null;
    if (window.navigate) window.navigate('calendar');
  }
  if (e.target.closest('#cal-next')) {
    _calMonth++; if (_calMonth > 12) { _calMonth = 1; _calYear++; }
    _calCache = null;
    if (window.navigate) window.navigate('calendar');
  }
});

function openCalDayPopup(dateStr) {
  const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
  const date = new Date(dateStr + 'T00:00:00');
  const mm = parseInt(dateStr.slice(5, 7));
  const dd = parseInt(dateStr.slice(8, 10));
  const title = `${mm}월 ${dd}일 (${dayNames[date.getDay()]})`;

  const schedules = window.FB?.scheduleData || {};
  const daySchedules = Object.entries(schedules)
    .filter(([, sc]) => sc.date === dateStr)
    .sort((a, b) => (a[1].time || '').localeCompare(b[1].time || ''));

  const sites = window.FB?.sites || {};
  const dayProcs = [];
  Object.values(sites).forEach(site => {
    if (_calIsAsSite(site) && dateStr > toToday()) return;
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const procData = window.FB?._procAll?.[procKey] || {};
    Object.values(procData).forEach(ph => {
      const start = ph.startDate || ph.doneDate;
      const end = ph.doneDate || ph.startDate;
      if (!start) return;
      if (dateStr >= start && dateStr <= end) {
        const todayStr = toToday();
        let status = 'wait';
        if (todayStr >= start && todayStr <= end) status = 'active';
        if (todayStr > end) status = 'done';
        dayProcs.push({ siteName: site.name, phName: ph.name, start, end, status });
      }
    });
  });

  const procHtml = dayProcs.length > 0 ? `
    <div style="font-size:13px;font-weight:500;color:var(--muted);margin-bottom:2px;">공정</div>
    ${dayProcs.map((p, i) => {
      const active = p.status==='active';
      const stColor = active ? 'var(--accent)' : 'var(--faint)';
      const stLabel = p.status==='done' ? '완료' : active ? '진행중' : '예정';
      const dateRange = p.start===p.end ? p.start.slice(5).replace('-','.') : p.start.slice(5).replace('-','.')+' ~ '+p.end.slice(5).replace('-','.');
      return `<div style="display:flex;align-items:center;gap:12px;padding:13px 0;${i>0?'border-top:1px solid var(--hair-soft);':''}">
        <div style="flex:1;min-width:0;">
          <div style="font-size:15px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.siteName}</div>
          <div style="font-size:13px;color:var(--muted);margin-top:3px;">${p.phName} · ${dateRange}</div>
        </div>
        <span style="flex-shrink:0;font-size:13px;font-weight:600;color:${stColor};">${stLabel}</span>
      </div>`;
    }).join('')}` : '';

  const scheduleHtml = daySchedules.length > 0 ? `
    <div style="font-size:13px;font-weight:500;color:var(--muted);margin:${dayProcs.length>0?'20px':'0'} 0 2px;">추가 일정</div>
    ${daySchedules.map(([key, sc], i) => `
      <div onclick="closeCalDayPopup();modalSchedule('${key}')" style="display:flex;align-items:center;gap:12px;padding:13px 0;cursor:pointer;${i>0?'border-top:1px solid var(--hair-soft);':''}">
        <div style="flex:1;min-width:0;">
          <div style="font-size:15px;font-weight:700;color:var(--ink);">${sc.title||''}</div>
          ${sc.memo ? `<div style="font-size:13px;color:var(--muted);margin-top:3px;">${sc.memo}</div>` : ''}
          ${sc.attendees&&sc.attendees.length ? `<div style="font-size:13px;color:var(--faint);margin-top:3px;">${sc.attendees.join(', ')}</div>` : ''}
        </div>
        ${sc.time ? `<span style="flex-shrink:0;font-size:14px;font-weight:700;color:var(--accent);">${sc.time}</span>` : `<span style="flex-shrink:0;color:var(--faint);font-size:20px;">›</span>`}
      </div>`).join('')}` : '';

  const emptyHtml = (!dayProcs.length && !daySchedules.length) ?
    '<div style="text-align:center;padding:32px 0;color:var(--muted);font-size:14px;">이 날은 일정이 없어요</div>' : '';

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div style="position:fixed;inset:0;z-index:300;background:rgba(0,0,0,0.45);display:flex;align-items:flex-end;" onclick="closeCalDayPopup()">
      <div style="width:100%;max-height:85vh;background:#fff;border-radius:20px 20px 0 0;display:flex;flex-direction:column;" onclick="event.stopPropagation()">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:18px var(--pad) 12px;">
          <div style="font-size:20px;font-weight:700;color:var(--ink);">${title}</div>
          <button onclick="closeCalDayPopup()" aria-label="닫기" style="width:32px;height:32px;border-radius:50%;border:0;background:var(--surface-2);color:var(--muted);display:flex;align-items:center;justify-content:center;font-size:15px;cursor:pointer;">✕</button>
        </div>
        <div style="overflow-y:auto;flex:1;padding:6px var(--pad) 8px;">${procHtml}${scheduleHtml}${emptyHtml}</div>
        <div style="padding:10px var(--pad) calc(14px + env(safe-area-inset-bottom));">
          <button onclick="closeCalDayPopup();modalSchedule(null,'${dateStr}')"
            style="width:100%;padding:16px;background:var(--ink);color:#fff;border:0;border-radius:14px;font-size:16px;font-weight:700;cursor:pointer;font-family:inherit;">이 날 일정 추가</button>
        </div>
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
}

function closeCalDayPopup() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.style.overflow = '';
}

// ===== Settings =====
function renderSettings() {
  const fc = PMS.fixedCosts;
  const total = fc.reduce((a, b) => a + b.value, 0);
  const labels = ['직원급여', '임대료', '마케팅비', '관리비', '카드비', '기타'];
  const icons  = ['👥', '🏢', '📣', '⚙️', '💳', '📦'];
  const aligned = labels.map((l, i) => ({ label: l, icon: icons[i], value: fc[i] ? fc[i].value : 0 }));
  const canFC = AUTH.can('fixedCost');
  const canStaffMgmt = AUTH.can('staffMgmt');
  const canStaffSalary = AUTH.can('staffSalary');
  const canCsv = AUTH.can('csvExport');

  return `
    <div class="page-header">
      <div><div class="h-eyebrow">${AUTH.roleLabel()} · ${AUTH.current()?.name||''}</div><h1 class="h-title" style="font-weight:600;">설정</h1></div>
      <button class="btn-icon" id="logout-btn" title="로그아웃">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 4h4v12h-4M8 14l-4-4 4-4M4 10h10"/></svg>
      </button>
    </div>
    <div class="page-body">
      <button class="menu-card" data-goto="photos" style="width:100%;">
        <div class="mc-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></div>
        <div class="mc-body"><div class="mc-title">현장 사진 보관함</div><div class="mc-meta">현장별 시공 전·중·후 사진 모아보기</div></div>
        <span class="chev">›</span>
      </button>
      ${canFC ? `<button class="btn btn-ghost btn-block" onclick="runPhotoMigration(this)" style="margin-top:10px;">사진 저장방식 최적화 (1회 실행)</button><div style="margin:5px 2px 0;color:var(--muted);font-size:12px;line-height:1.5;">기존 거래에 들어있는 사진을 분리해 홈·목록 로딩을 빠르게 합니다. 중간에 멈춰도 안전하고, 다시 눌러 이어서 할 수 있어요.</div>` : ''}
      ${canFC ? `<button class="btn btn-ghost btn-block" onclick="runFullPhotoMigration(this)" style="margin-top:10px;">사진 정리 (Cloudinary 이전)</button><div style="margin:5px 2px 0;color:var(--muted);font-size:12px;line-height:1.5;">미정리·거래에 base64로 저장된 사진을 Cloudinary로 이전합니다. 첫 접속 속도가 크게 빨라져요. 중간에 멈춰도 안전하고, 다시 눌러 이어서 할 수 있어요.</div>` : ''}
      ${canFC ? `<button class="btn btn-ghost btn-block" onclick="recomputeSummary(this)" style="margin-top:10px;">손익 합계 재계산</button><div style="margin:5px 2px 0;color:var(--muted);font-size:12px;line-height:1.5;">홈 화면의 매출·매입·순이익 합계 캐시를 전체 거래로 다시 계산합니다. 숫자가 실제와 어긋나 보일 때 눌러주세요. 평소엔 자동으로 유지됩니다.</div>` : ''}
      ${canFC ? `
      <div class="settings-group-label">월 고정비</div>
      ${ymSelect(new Date().getFullYear(), new Date().getMonth()+1)}
      <div class="settings-group" style="margin-top:10px;">
        ${aligned.map(c => `
          <div class="settings-row">
            <span class="sr-key">${c.label}</span>
            <input class="fc-input num" value="${c.value.toLocaleString('ko-KR')}">
          </div>`).join('')}
      </div>
      <div class="total-bar"><span class="tb-k">합계</span><span class="tb-v num">${fmtFull2(total)}</span></div>
      <button class="btn btn-primary btn-block" style="margin-top:12px;">저장</button>
      ` : `<div class="locked-card"><div class="lc-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10" width="15" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div><div><div class="lc-title">월 고정비 (실장 전용)</div><div class="lc-meta">임대료·급여·마케팅 등 고정 지출은 실장 권한으로만 확인할 수 있어요.</div></div></div>`}
      ${canCsv ? `<div class="settings-group-label">데이터 내보내기</div><button class="btn btn-ghost btn-block">현장별 손익 CSV 다운로드</button>` : ''}
      <div class="settings-group-label">로그인 계정</div>
      ${canStaffMgmt ? `
      <div class="settings-group">
        <button class="settings-row" style="width:100%;text-align:left;" onclick="modalBossAccount()">
          <div style="display:flex;gap:12px;align-items:center;">
            <div class="avatar" style="width:36px;height:36px;font-size:13px;background:#E8DFCD;border-radius:50%;display:grid;place-items:center;font-weight:700;">👑</div>
            <div>
              <div class="sr-key">실장 계정${window.FB?.bossAccount?.name ? ` · ${window.FB.bossAccount.name}` : ''}</div>
              <div style="font-size:13px;color:var(--muted);margin-top:2px;">${window.FB?.bossAccount?.pin ? 'PIN 설정됨 · 눌러서 변경' : '아직 설정 안 됨 · 눌러서 만들기'}</div>
            </div>
          </div>
          <span class="chev">›</span>
        </button>
      </div>
      <div class="settings-group-label" style="margin-top:14px;">직원 관리</div>
      <div class="settings-group">
        ${PMS.staff.map(s => `
          <button class="settings-row" style="width:100%;text-align:left;" onclick="modalStaff('${s._key}')">
            <div style="display:flex;gap:12px;align-items:center;">
              <div class="avatar" style="width:36px;height:36px;font-size:13px;background:#E8DFCD;border-radius:50%;display:grid;place-items:center;font-weight:700;">${s.name[0]}</div>
              <div>
                <div class="sr-key">${s.name} <span style="color:var(--muted);font-weight:400;font-size:13px;">${s.position || ROLE_LABEL[s.role] || s.role}</span></div>
                <div style="font-size:13px;color:var(--muted);margin-top:2px;">입사 ${s.joined}${canStaffSalary ? ` · ${(s.salary||0).toLocaleString('ko-KR')}원` : ''}</div>
              </div>
            </div>
            <span class="pill pill-accent" style="font-size:12px;">${s.status}</span>
          </button>`).join('')}
      </div>
      <button class="btn btn-ghost btn-block" onclick="modalStaff()" style="margin-top:8px;">+ 직원 추가</button>
      ` : `
      <div class="settings-group">
        ${PMS.staff.map(s => `
          <div class="settings-row">
            <div style="display:flex;gap:12px;align-items:center;">
              <div class="avatar" style="width:36px;height:36px;background:#E8DFCD;border-radius:50%;display:grid;place-items:center;font-weight:700;">${s.name[0]}</div>
              <div>
                <div class="sr-key">${s.name} <span style="color:var(--muted);font-weight:400;font-size:13px;">${s.position || ROLE_LABEL[s.role] || s.role}</span></div>
                <div style="font-size:13px;color:var(--muted);margin-top:2px;">입사 ${s.joined}</div>
              </div>
            </div>
          </div>`).join('')}
      </div>
      ${!canStaffSalary ? '<div class="locked-inline">급여 정보는 실장만 볼 수 있어요</div>' : ''}`}
      <div style="text-align:center;padding:32px 0 8px;color:var(--faint);font-size:13px;">머니플로우 v1.2 · ${PMS.company} · ${AUTH.roleLabel()}</div>
    </div>`;
}

// ===== Tax =====
function renderTax() {
  const qHtml = PMS.tax.quarters.map(q => `
    <div class="list-row">
      <div></div>
      <div><div class="lr-title">${q.q}</div><div class="lr-meta">매출 ${q.revenue>0?fmtSlim2(q.revenue):'—'}</div></div>
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="num" style="font-weight:600;font-size:13px;">${q.vat>0?fmtSlim2(q.vat):'—'}</span>
        <span class="pill ${q.status==='paid'?'pill-accent':q.status==='pending'?'pill-warn':'pill-muted'}" style="font-size:11px;">
          ${q.status==='paid'?'납부':q.status==='pending'?'대기':'예정'}
        </span>
      </div>
    </div>`).join('');
  return `
    <div class="breadcrumb"><button class="back-btn" data-goto="home"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" width="14" height="14"><path d="M10 4l-4 4 4 4"/></svg> 홈</button></div>
    <div class="page-header"><div><div class="h-eyebrow">2026 1기 · D-${PMS.tax.daysLeft}</div><h1 class="h-title">세금 · 부가세</h1></div></div>
    <div class="page-body">
      <div class="tax-hero">
        <div class="th-eyebrow">다가오는 달에 내야 할 세금은</div>
        <div class="th-amount num">${fmtSlim2(PMS.tax.vatPayable)}</div>
        <div class="th-meta"><span class="pill pill-warn">D-${PMS.tax.daysLeft}</span><span>납부 마감 · ${PMS.tax.nextDue}</span></div>
      </div>
      <div class="section-label">분기별 납부 현황</div>
      <div class="list">${qHtml}</div>
    </div>`;
}

// ===== Site Detail =====
function renderEntryList(siteName, grouped) {
  const entries = Object.entries(window.FB?.entries || {})
    .filter(([, e]) => e.site === siteName)
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

  if (!entries.length) return '<div class="empty" style="padding:16px;">거래 내역이 없어요</div>';

  function entryRow([key, e]) {
    const cls = e.type==='revenue'?'pill-accent':e.type==='as'?'pill-pin':'pill-warn';
    const label = e.type==='revenue'?'매출':e.type==='as'?'AS':'매입';
    const isRev = e.type==='revenue';                                  // 매출=입금(양수), AS=지출(음수), 매입=부호 없음
    const amtColor = isRev ? '#2563EB' : 'var(--ink)';                 // 양수=파랑, 음수=흑백
    const sign = isRev ? '' : e.type==='as' ? '-' : '';
    const amtText = sign + (e.amount||0).toLocaleString('ko-KR') + '원';
    const proc = e.process || e.payStage || '기타';
    const ava = proc.replace(/\s/g,'').slice(0,2) || '—';             // 공정 앞 2글자 아바타 (현장 상세라 현장명은 공통)
    const date = e.date ? e.date.slice(5).replace('-', '/') : '';
    const meta = date;   // 작성자 숨김
    return `
      <button class="list-row list-row--tx" onclick="modalTxEdit('${key}')" style="width:100%;text-align:left;">
        <div class="tx-ava">${ava}</div>
        <div class="tx-main">
          <div class="tx-amt num" style="color:${amtColor};">${amtText}</div>
          <div class="tx-sub">${proc}${meta ? ' · ' + meta : ''}</div>
          ${e.memo ? `<div class="tx-memo">💬 ${e.memo}</div>` : ''}
        </div>
        <span class="pill ${cls}">${label}</span>
      </button>`;
  }

  function logRow([key, e]) {
    const isRev = e.type==='revenue';
    const isAS = e.type==='as';
    const sign = isRev ? '' : isAS ? '−' : '';                         // 매입=부호 없음
    const amtStyle = isRev ? 'color:#2563EB;' : 'color:var(--ink);';
    const date = e.date ? e.date.slice(5).replace('-', '.') : '';
    const tag = isRev
      ? '<span style="font-size:10.5px;font-weight:700;color:#2563EB;background:rgba(37,99,235,0.1);padding:1px 5px;border-radius:5px;margin-right:5px;">매출</span>'
      : isAS
      ? '<span style="font-size:10.5px;font-weight:700;color:var(--pin);background:var(--pin-soft);padding:1px 5px;border-radius:5px;margin-right:5px;">AS</span>'
      : '';
    const work = e.memo || e.process || e.payStage || '내용 없음';
    return `
      <button onclick="modalTxEdit('${key}')" style="width:100%;display:flex;gap:9px;align-items:flex-start;padding:9px 2px;background:none;border:none;text-align:left;font-family:inherit;cursor:pointer;">
        <span style="font-size:12px;color:var(--faint);flex-shrink:0;width:36px;padding-top:1px;">${date}</span>
        <span style="flex:1;min-width:0;">
          <span style="font-size:13px;color:var(--ink);line-height:1.45;">${tag}${work}</span>
        </span>
        <span class="num" style="font-size:13.5px;font-weight:700;flex-shrink:0;padding-top:1px;${amtStyle}">${sign}${(e.amount||0).toLocaleString('ko-KR')}</span>
      </button>`;
  }

  if (!grouped) return `<div class="list">${entries.map(entryRow).join('')}</div>`;

  const groups = {};
  entries.forEach(([key, e]) => {
    const g = e.process || e.payStage || '기타';
    if (!groups[g]) groups[g] = { entries: [], total: 0 };
    groups[g].entries.push([key, e]);
    groups[g].total += (e.amount||0) * (e.type==='revenue' ? 1 : -1);
  });

  return Object.entries(groups).map(([groupName, g]) => {
    const totalColor = g.total >= 0 ? 'var(--accent)' : 'var(--warn)';
    const allCost = g.entries.every(([, e]) => e.type === 'cost');     // 매입만 있는 공정은 부호 없이 표시
    const totalSign = allCost ? '' : (g.total >= 0 ? '' : '−');
    // 작업 기간
    const dates = g.entries.map(([, e]) => e.date).filter(Boolean).sort();
    let periodStr = '—', daysStr = '';
    if (dates.length) {
      const first = dates[0], last = dates[dates.length - 1];
      const fShort = first.slice(5).replace('-', '.');
      if (last !== first) {
        periodStr = `${fShort} ~ ${last.slice(5).replace('-', '.')}`;
        const days = Math.round((new Date(last) - new Date(first)) / 86400000) + 1;
        daysStr = `${days}일간`;
      } else {
        periodStr = fShort;
        daysStr = '하루';
      }
    }
    // 담당자
    const writers = [...new Set(g.entries.map(([, e]) => e.writer).filter(Boolean))];
    const writerStr = writers.length === 0 ? '—'
      : writers.length === 1 ? writers[0]
      : `${writers[0]} 외 ${writers.length - 1}`;
    const fact = (k, v, sub) => `
      <div style="flex:1;min-width:0;">
        <div style="font-size:11px;color:var(--muted);margin-bottom:3px;">${k}</div>
        <div style="font-size:12.5px;font-weight:700;color:var(--ink);">${v}</div>
        ${sub ? `<div style="font-size:11px;color:var(--faint);margin-top:1px;">${sub}</div>` : ''}
      </div>`;
    return `
      <div style="padding:16px 2px 2px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="display:flex;align-items:center;gap:7px;font-size:15px;font-weight:800;color:var(--ink);">
            <span style="width:9px;height:9px;border-radius:3px;background:var(--accent);flex-shrink:0;"></span>${groupName}
          </span>
          <span style="font-size:15px;font-weight:800;color:${totalColor};">${totalSign}${Math.abs(g.total).toLocaleString('ko-KR')}</span>
        </div>
        <div style="margin-top:6px;">${g.entries.map(logRow).join('')}</div>
      </div>`;
  }).map((html, i) => i === 0 ? html.replace('padding:16px 2px 2px;', 'padding:2px 2px 8px;')
      : `<div style="height:1px;background:var(--hair);margin:8px 0 0;"></div>${html}`
  ).join('');
}

async function onRenderPick(input) {
  const files = input && input.files ? Array.from(input.files) : [];
  if (input) input.value = '';
  if (!files.length) return;

  const s = _sdSiteObj();
  if (!s || !s.name) return;
  const siteKey = encKey(s.name);
  const folder = `designfor/${siteKey}/render`;

  const hint = document.getElementById('render-hint');
  const total = files.length;
  let done = 0, failed = 0;
  if (hint) { hint.style.display = ''; hint.innerHTML = `⏫ 0/${total} 업로드 중...`; }

  const writer = window.AUTH?.inputterLabel?.() || '';
  if (!window.FB.renderData) window.FB.renderData = {};
  if (!window.FB.renderData[siteKey]) window.FB.renderData[siteKey] = {};

  // 동시 업로드 개수 제한 (모바일 안정성) — 6개씩 슬롯 굴림, 실패한 파일은 건너뛰고 계속 진행
  const CONCURRENCY = 6;
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const i = nextIdx++;
      if (i >= total) return;
      try {
        const { url, type, name } = await uploadRenderFile(files[i], folder);
        const key = siteKey + '_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 7);
        const record = { url, type, name, createdAt: Date.now(), writer };
        await db.ref('renderData/' + siteKey + '/' + key).set(record);
        window.FB.renderData[siteKey][key] = record;
      } catch (e) {
        console.error(e);
        failed++;
      }
      done++;
      if (hint) hint.innerHTML = `⏫ ${done}/${total} 업로드 중...`;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));

  if (failed) alert(`${failed}개 업로드 실패`);
  const wrap = document.getElementById('sd-render-wrap');
  if (wrap) wrap.outerHTML = _sdRenderSection();
}

async function sdRenderRemove(siteKey, key) {
  if (!confirm('삭제할까요?')) return;
  try {
    await db.ref('renderData/' + siteKey + '/' + key).remove();
    if (window.FB?.renderData?.[siteKey]) delete window.FB.renderData[siteKey][key];
  } catch (e) {
    console.error(e);
    alert('삭제 실패: ' + e.message);
    return;
  }
  const wrap = document.getElementById('sd-render-wrap');
  if (wrap) wrap.outerHTML = _sdRenderSection();
}

function _sdRenderSection() {
  const s = _sdSiteObj();
  const siteKey = encKey(s.name || '');
  const records = Object.entries(window.FB?.renderData?.[siteKey] || {})
    .map(([key, r]) => ({ ...r, key }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const thumbUrl = url => (url && url.includes('cloudinary.com'))
    ? url.replace('/upload/', '/upload/w_200,h_200,c_fill,q_auto,f_auto/')
    : url;

  const itemsHtml = records.map(r => {
    const isImage = r.type === 'image';
    const face = isImage
      ? `background-image:url('${thumbUrl(r.url)}');background-size:cover;background-position:center;`
      : `background:var(--surface-2);display:flex;align-items:center;justify-content:center;font-size:22px;`;
    return `<div style="position:relative;width:66px;height:66px;flex-shrink:0;">
      <a href="${r.url}" target="_blank" rel="noopener" style="display:block;width:66px;height:66px;border-radius:10px;overflow:hidden;border:1.5px solid var(--hair);${face}">${isImage ? '' : '📄'}</a>
      <button onclick="sdRenderRemove('${siteKey}','${r.key}')" style="position:absolute;top:-6px;right:-6px;background:#191F28;color:#fff;border:none;border-radius:50%;width:20px;height:20px;font-size:11px;cursor:pointer;display:flex;align-items:center;justify-content:center;font-weight:700;line-height:1;">✕</button>
    </div>`;
  }).join('');

  return `<div id="sd-render-wrap">
      <div class="section-label" style="margin:18px 0 10px;">렌더링</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <label style="width:66px;height:66px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;color:var(--faint);font-size:22px;cursor:pointer;flex-shrink:0;">＋<input id="render-file" type="file" accept="image/*,application/pdf" multiple style="display:none;" onchange="onRenderPick(this)"></label>
        ${itemsHtml}
        <div id="render-hint" style="font-size:13px;color:var(--faint);line-height:1.5;${records.length ? 'display:none;' : ''}">고객이 고른 항목·이미지·PDF 업로드</div>
      </div>
    </div>`;
}
function toggleProcList() {
  const list = document.getElementById('proc-full-list');
  if (!list) return;
  const open = list.style.display === 'none';
  list.style.display = open ? 'block' : 'none';
  const arrow = document.getElementById('proc-toggle-arrow');
  const label = document.getElementById('proc-toggle-label');
  const btn = document.getElementById('proc-toggle-btn');
  const cnt = btn ? (btn.dataset.count || '') : '';
  if (arrow) arrow.textContent = open ? '▴' : '▾';
  if (label) label.textContent = open ? '전체 공정 접기' : `전체 공정 ${cnt}개 펼치기`;
  // 공정 편집 후에도 펼침 상태 유지되도록 기억 (현장명 기준)
  window._procListOpen = open;
  window._procListOpenSite = window._siteDetailName || '';
}

// 공정 상태(대기/진행중/완료)는 저장값이 아니라 오늘 날짜 vs 공정 날짜로 자동 판정한다.
// - 오늘 < 시작일           → wait  (대기)
// - 시작일 ≤ 오늘 ≤ 종료일   → active(진행중)  · 시작일 당일 포함
// - 오늘 > 종료일           → done  (완료)
// 완료일이 비어 있으면 시작일을 종료 기준으로 삼는다 (시작일 지나면 자동 완료).
function procStatusByDate(startDate, doneDate, todayStr) {
  const today = todayStr || toToday();
  const end = doneDate || startDate;
  if (!startDate && !end) return 'wait';
  if (startDate && today < startDate) return 'wait';
  if (end && today > end) return 'done';
  return 'active';
}
const PROC_ST_LABEL = { done: '완료', active: '진행중', wait: '대기' };
window.procStatusByDate = procStatusByDate;

function renderSiteDetail() {
  if (window.ensureRenderData) window.ensureRenderData();
  if (window.ensureEntries) window.ensureEntries();   // 현장 거래내역 — 전체 entries 필요
  const s = PMS.sites.find(x => x && x.name === window._siteDetailName) || PMS.sites[0];
  const procRaw = window._procCache || {};
  // 시작일 시간순 정렬 — 시작일 없는 공정은 기존 order 순으로 뒤에 배치, 같은 날짜는 order로 2차 정렬
  const phases = Object.entries(procRaw).map(([id, p]) => ({ ...p, id })).sort((a, b) => {
    const aHas = !!a.startDate, bHas = !!b.startDate;
    if (aHas && bHas) {
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
      return (a.order||0) - (b.order||0);
    }
    if (aHas) return -1;
    if (bHas) return 1;
    return (a.order||0) - (b.order||0);
  });
  const todayStr = toToday();

  function calcStatus(startDate, endDate) {
    return procStatusByDate(startDate, endDate, todayStr);
  }

  const stLabel = { done:'완료', active:'진행중', wait:'대기' };
  const stClass = { done:'pill-accent', active:'pill-warn', wait:'pill-muted' };
  const dotClass = { done:'done', active:'now', wait:'todo' };

  // 같은 현장에서 공정 편집 직후 돌아왔을 때만 펼침 상태 복원
  const keepOpen = !!(window._procListOpen && window._procListOpenSite === (s && s.name));

  const tlHtml = phases.length > 0 ? phases.map(p => {
    const st = calcStatus(p.startDate, p.doneDate);
    const startStr = p.startDate ? p.startDate.slice(5).replace('-', '.') : '';
    const endStr   = p.doneDate  ? p.doneDate.slice(5).replace('-', '.')  : '';
    const dateStr  = startStr && endStr ? startStr + ' – ' + endStr : startStr || endStr || '';
    return `
    <button class="tl-row" onclick="openProcEditModal('${p.id}','${(s.name||'').replace(/'/g,"\\'")}')  " style="width:100%;text-align:left;">
      <span class="tl-dot ${dotClass[st]||'todo'}"></span>
      <div>
        <div class="tl-name">${p.name} <span class="pill ${stClass[st]||'pill-muted'}" style="margin-left:6px;font-size:11px;padding:1px 6px;">${stLabel[st]||'대기'}</span></div>
        ${dateStr ? `<div class="tl-meta">${dateStr}</div>` : ''}
      </div>
      <span style="color:var(--muted);font-size:14px;">›</span>
    </button>`;
  }).join('') : '<div style="padding:16px;text-align:center;color:var(--muted);font-size:13px;">등록된 공정이 없어요</div>';

  const done = phases.filter(p => calcStatus(p.startDate, p.doneDate) === 'done').length;
  const pct  = phases.length > 0 ? Math.round(done / phases.length * 100) : 0;

  // 지하철 노선도식 — 이전 / 진행 중 / 다음 공정 3개만 상단 노출
  let curIdx = phases.findIndex(ph => calcStatus(ph.startDate, ph.doneDate) === 'active');
  if (curIdx === -1) curIdx = phases.findIndex(ph => calcStatus(ph.startDate, ph.doneDate) === 'wait');
  if (curIdx === -1) curIdx = phases.length - 1;
  const prevP = curIdx > 0 ? phases[curIdx - 1] : null;
  const curP  = phases[curIdx] || null;
  const nextP = curIdx < phases.length - 1 ? phases[curIdx + 1] : null;
  const curIsActive = curP && calcStatus(curP.startDate, curP.doneDate) === 'active';

  function mmdd(d) { return d ? d.slice(5).replace('-', '.') : ''; }
  function procMeta(ph) {
    const st = calcStatus(ph.startDate, ph.doneDate);
    const a = mmdd(ph.startDate), b = mmdd(ph.doneDate);
    if (st === 'done')   return b || a || '완료';
    if (st === 'active') return a ? a + ' ~' : '진행 중';
    return a ? a + ' 예정' : '예정';
  }
  function subwayStation(ph, role, lineL, lineR) {
    const labelMap = { prev: '이전', cur: curIsActive ? '진행 중' : '다음 차례', next: '다음' };
    const labelColor = role === 'cur' ? 'var(--accent)' : 'var(--muted)';
    if (!ph) {
      const txt = role === 'prev' ? '시작 전' : role === 'next' ? '마지막 공정' : '-';
      return `<div style="flex:1;text-align:center;opacity:.45;">
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">${labelMap[role]}</div>
        <div style="display:flex;align-items:center;height:20px;">
          <div style="flex:1;height:2px;background:${lineL};"></div>
          <span style="width:11px;height:11px;border-radius:50%;background:var(--faint);flex-shrink:0;"></span>
          <div style="flex:1;height:2px;background:${lineR};"></div>
        </div>
        <div style="font-size:13px;font-weight:700;color:var(--muted);margin-top:5px;">${txt}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:1px;">&nbsp;</div>
      </div>`;
    }
    const st = calcStatus(ph.startDate, ph.doneDate);
    const isCur = role === 'cur';
    let dot;
    if (st === 'active') dot = 'width:15px;height:15px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 3px rgba(47,107,71,.18);flex-shrink:0;';
    else if (st === 'done') dot = `width:${isCur ? 14 : 11}px;height:${isCur ? 14 : 11}px;border-radius:50%;background:var(--accent);flex-shrink:0;`;
    else dot = `width:${isCur ? 14 : 11}px;height:${isCur ? 14 : 11}px;border-radius:50%;background:var(--faint);flex-shrink:0;`;
    const nameColor = isCur ? 'var(--ink)' : 'var(--muted)';
    const nameWeight = isCur ? '800' : '700';
    return `<button onclick="openProcEditModal('${ph.id}','${(s.name || '').replace(/'/g, "\\'")}')" style="flex:1;background:none;border:0;padding:0;cursor:pointer;font-family:inherit;text-align:center;">
      <div style="font-size:12px;font-weight:700;color:${labelColor};margin-bottom:4px;">${labelMap[role]}</div>
      <div style="display:flex;align-items:center;height:20px;">
        <div style="flex:1;height:2px;background:${lineL};"></div>
        <span style="${dot}"></span>
        <div style="flex:1;height:2px;background:${lineR};"></div>
      </div>
      <div style="font-size:13.5px;font-weight:${nameWeight};color:${nameColor};margin-top:5px;line-height:1.3;">${ph.name}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:1px;">${procMeta(ph)}</div>
    </button>`;
  }
  const _segL = prevP ? 'var(--accent)' : 'var(--hair)';
  const _segR = 'var(--hair)';
  const subwayBar = `
    <div style="background:#fff;border:1.5px solid var(--hair);border-radius:14px;padding:14px 8px 12px;margin-bottom:8px;display:flex;align-items:flex-start;">
      ${subwayStation(prevP, 'prev', 'transparent', _segL)}
      ${subwayStation(curP, 'cur', _segL, _segR)}
      ${subwayStation(nextP, 'next', _segR, 'transparent')}
    </div>`;

  if (!window._sdTab) window._sdTab = 'sch';
  if (!window._sdCalY) { window._sdCalY = new Date().getFullYear(); window._sdCalM = new Date().getMonth() + 1; }
  const tab = window._sdTab;
  return `
    <div class="breadcrumb">
      <button class="back-btn" data-goto="sites">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" width="14" height="14"><path d="M10 4l-4 4 4 4"/></svg> 현장 상세내용
      </button>
    </div>
    <div class="page-header">
      <div>
        <div style="display:flex;align-items:center;gap:8px;">
          <h1 class="h-title" style="font-weight:600;">${s.name}</h1>
          <span class="pill status-${s.status}">${s.status}</span>
          ${AUTH.role() === 'boss' ? `<button onclick="modalSiteRename('${(s.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')" aria-label="현장 이름 수정" style="width:26px;height:26px;border-radius:7px;border:1px solid var(--hair);background:none;color:var(--muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg></button>` : ''}
        </div>
        <div class="h-sub">${s.start}</div>
      </div>
    </div>
    <div style="display:flex;margin-top:8px;">${_sdTabBtn('sch','일정관리')}${_sdTabBtn('exe','실행가')}</div>
    <div class="page-body" style="padding-top:0;">
      ${tab === 'sch' ? _sdScheduleTab() : _sdExecTab()}
    </div>`;
}

// ── 현장 상세 탭 (일정관리 / 실행가) ──
function _sdSiteObj() { return (PMS.sites.find(x => x && x.name === window._siteDetailName)) || PMS.sites[0]; }
function _sdPhasesList() {
  const raw = window._procCache || {};
  return Object.entries(raw).map(([id, p]) => ({ ...p, id })).sort((a, b) => {
    const aHas = !!a.startDate, bHas = !!b.startDate;
    if (aHas && bHas) { if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1; return (a.order||0)-(b.order||0); }
    if (aHas) return -1; if (bHas) return 1; return (a.order||0)-(b.order||0);
  });
}
function _sdTabBtn(k, t) {
  const on = window._sdTab === k;
  return `<button onclick="sdSetTab('${k}')" style="flex:1;padding:14px 0;font-size:15px;font-weight:${on?700:500};background:${on?'var(--ink)':'#fff'};color:${on?'#fff':'var(--ink)'};border:0;border-top:1px solid var(--hair);border-bottom:1px solid var(--hair);cursor:pointer;font-family:inherit;">${t}</button>`;
}
function sdSetTab(t) { window._sdTab = t; if (window.navigate) navigate('siteDetail'); }
window.sdSetTab = sdSetTab;

// 공사일정관리 달력 (형광펜 공사기간)
function _sdCalGrid() {
  const y = window._sdCalY, m = window._sdCalM;
  const phases = _sdPhasesList();
  const first = new Date(y, m-1, 1).getDay();
  const total = new Date(y, m, 0).getDate();
  const pad = n => String(n).padStart(2,'0');
  const monthStart = `${y}-${pad(m)}-01`, monthEnd = `${y}-${pad(m)}-${pad(total)}`;
  // 공정별 이번 달 표시 구간 계산 (달 경계 넘어가면 화살표 없이 이어짐)
  const dayInfo = {};    // 형광펜(막대)용 — 그 날을 덮는 첫 공정
  const dayNames = {};   // 그 날에 표시할 공정명들 (같은 날 여러 공정이면 모두)
  phases.forEach(p => {
    const start = p.startDate || p.doneDate, end = p.doneDate || p.startDate;
    if (!start) return;
    if (end < monthStart || start > monthEnd) return;
    const startIn = start >= monthStart && start <= monthEnd;
    const endIn = end >= monthStart && end <= monthEnd;
    const vs = startIn ? parseInt(start.slice(8,10)) : 1;
    const ve = endIn ? parseInt(end.slice(8,10)) : total;
    const info = { vs, ve, startIn, endIn };
    for (let d=vs; d<=ve; d++) { if (!dayInfo[d]) dayInfo[d]=info; }
    const nameDay = Math.round((vs+ve)/2);
    (dayNames[nameDay] = dayNames[nameDay] || []).push(p.name);
  });
  // 공정명은 기간 가운데 표시 — 같은 날 여러 공정이면 세로로 모두 표기
  const labelRow = (d) => {
    const names = dayNames[d] || [];
    if (!names.length) return '';
    return `<div style="position:relative;width:100%;display:flex;flex-direction:column;align-items:center;gap:1px;padding:0 2px;box-sizing:border-box;">${names.map(n=>`<span style="font-size:10px;font-weight:700;color:var(--accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;line-height:1.15;">${n}</span>`).join('')}</div>`;
  };
  const dn = ['일','월','화','수','목','금','토'];
  const wh = dn.map((x,i)=>`<div style="text-align:center;font-size:11px;color:${i===0?'#C4514B':'var(--muted)'};padding:3px 0;">${x}</div>`).join('');
  let cells = '';
  for (let i=0;i<first;i++) cells += '<div></div>';
  for (let d=1;d<=total;d++) {
    const ds = `${y}-${pad(m)}-${pad(d)}`;
    const info = dayInfo[d], sel = window._sdSelDay===ds;
    let bar = '';
    if (info) {
      const rl = (d===info.vs && info.startIn) ? 'border-top-left-radius:13px;border-bottom-left-radius:13px;' : '';
      const rr = (d===info.ve && info.endIn) ? 'border-top-right-radius:13px;border-bottom-right-radius:13px;' : '';
      bar = `<div style="position:absolute;left:0;right:0;top:4px;bottom:4px;background:rgba(47,107,71,0.16);${rl}${rr}"></div>`;
    }
    const ring = sel ? 'box-shadow:0 0 0 1.5px var(--ink) inset;border-radius:50%;' : '';
    cells += `<div onclick="sdCalSelect('${ds}')" style="position:relative;min-height:54px;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:7px;gap:2px;cursor:pointer;">${bar}<span style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-size:13.5px;font-weight:${info?600:500};color:var(--ink);${ring}">${d}</span>${labelRow(d)}</div>`;
  }
  return `<div style="display:grid;grid-template-columns:repeat(7,1fr);">${wh}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);">${cells}</div>`;
}
function _sdCalPanel() {
  const ds = window._sdSelDay;
  if (!ds) return '';   // 선택 없을 땐 패널 없음 (같은 날 재클릭 시 닫힘)
  const phases = _sdPhasesList(), s = _sdSiteObj();
  const wd = ['일','월','화','수','목','금','토'][new Date(ds+'T00:00:00').getDay()];
  const md = `${parseInt(ds.slice(5,7))}월 ${parseInt(ds.slice(8,10))}일 (${wd})`;
  let hit = null;
  phases.forEach(p => { const st=p.startDate||p.doneDate, en=p.doneDate||p.startDate; if (st && ds>=st && ds<=en && !hit) hit=p; });
  if (hit) {
    const f = x => x ? `${parseInt(x.slice(5,7))}.${parseInt(x.slice(8,10))}` : '';
    const range = hit.startDate&&hit.doneDate ? `${f(hit.startDate)} – ${f(hit.doneDate)}` : f(hit.startDate||hit.doneDate);
    return `<div style="margin-top:12px;background:none;border:1px solid var(--hair);border-radius:12px;padding:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <div style="min-width:0;"><div style="font-size:15px;font-weight:700;">${hit.name}</div><div style="font-size:13px;color:var(--muted);margin-top:2px;">${range}</div></div>
        <button onclick="openProcEditModal('${hit.id}','${(s.name||'').replace(/'/g,"\\'")}')" aria-label="수정" style="background:#fff;border:0;border-radius:9px;padding:8px 12px;cursor:pointer;font-family:inherit;flex-shrink:0;display:flex;align-items:center;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg></button>
      </div>`;
  }
  return `<div style="margin-top:12px;background:none;border:1px solid var(--hair);border-radius:12px;padding:14px;text-align:center;">
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">이 날은 공사 일정이 없어요</div>
      <button onclick="openProcAddModal()" style="background:var(--ink);color:#fff;border:0;border-radius:10px;padding:10px 16px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">+ 이 날 공사 추가</button>
    </div>`;
}
function _sdCalSection() {
  return `<div style="display:flex;align-items:center;justify-content:center;gap:18px;padding:2px 0 8px;">
      <button onclick="sdCalShift(-1)" style="background:none;border:0;color:var(--faint);font-size:24px;cursor:pointer;line-height:1;font-family:inherit;">‹</button>
      <span style="font-size:16px;font-weight:700;">${window._sdCalY}년 ${window._sdCalM}월</span>
      <button onclick="sdCalShift(1)" style="background:none;border:0;color:var(--faint);font-size:24px;cursor:pointer;line-height:1;font-family:inherit;">›</button>
    </div>${_sdCalGrid()}<div id="sd-cal-panel">${_sdCalPanel()}</div>`;
}
function sdCalSelect(ds) {
  window._sdSelDay = (window._sdSelDay === ds ? null : ds);
  const w = document.getElementById('sd-cal-wrap');
  if (w) w.innerHTML = _sdCalSection();
  // 날짜 선택 시 하단 패널([이 날 공사 추가]/[해당 공정])이 보이도록 자동 스크롤
  if (window._sdSelDay) {
    setTimeout(() => { const p = document.getElementById('sd-cal-panel'); if (p && p.scrollIntoView) p.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
  }
}
function sdCalShift(delta) { let m = window._sdCalM + delta, y = window._sdCalY; if (m<1){m=12;y--;} else if (m>12){m=1;y++;} window._sdCalM=m; window._sdCalY=y; window._sdSelDay=null; const w = document.getElementById('sd-cal-wrap'); if (w) w.innerHTML = _sdCalSection(); }
window.sdCalSelect = sdCalSelect; window.sdCalShift = sdCalShift;

function _sdProcListHtml() {
  const phases = _sdPhasesList(), s = _sdSiteObj(), today = toToday();
  const cs = (st,en) => procStatusByDate(st, en, today);
  const lbl = PROC_ST_LABEL, col = {done:'var(--accent)',active:'var(--accent)',wait:'var(--faint)'};
  if (!phases.length) return '<div style="padding:14px;text-align:center;color:var(--muted);font-size:13px;">등록된 공정이 없어요</div>';
  const nameEsc = (s.name || '').replace(/'/g, "\\'");
  const row = (p, withBorder) => {
    const st = cs(p.startDate, p.doneDate), f = x => x ? x.slice(5).replace('-', '.') : '';
    const range = p.startDate && p.doneDate ? `${f(p.startDate)} – ${f(p.doneDate)}` : (f(p.startDate || p.doneDate) || '날짜 미정');
    return `<div onclick="openProcEditModal('${p.id}','${nameEsc}')" style="display:flex;align-items:center;gap:10px;padding:12px 0;cursor:pointer;${withBorder ? 'border-top:1px solid var(--hair-soft);' : ''}"><span style="width:7px;height:7px;border-radius:50%;background:${col[st]};flex-shrink:0;"></span><div style="flex:1;min-width:0;"><div style="font-size:14px;font-weight:600;">${p.name}</div><div style="font-size:12px;color:var(--muted);margin-top:2px;">${range} · ${lbl[st]}</div></div><span style="color:var(--faint);font-size:18px;">›</span></div>`;
  };
  // 날짜(시작일·완료일)가 있는 공정만 목록에 노출, '날짜 미정' 공정은 접어둔다 (완료율 계산에서도 제외)
  const dated = phases.filter(p => p.startDate || p.doneDate);
  const undated = phases.filter(p => !p.startDate && !p.doneDate);
  let html = dated.length
    ? dated.map((p, i) => row(p, i > 0)).join('')
    : '<div style="padding:12px 0;color:var(--muted);font-size:13px;">날짜가 입력된 공정이 없어요</div>';
  if (undated.length) {
    const open = !!window._sdUndatedOpen;
    html += `<button onclick="toggleSdUndated()" style="width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--hair-soft);padding:12px 0;cursor:pointer;font-family:inherit;font-size:13px;color:var(--muted);display:flex;align-items:center;gap:6px;">
        <span id="sd-undated-arrow">${open ? '▾' : '▸'}</span>
        <span id="sd-undated-label" data-count="${undated.length}">날짜 미정 ${undated.length}개 ${open ? '접기' : '펼치기'}</span>
      </button>
      <div id="sd-undated-list" style="display:${open ? 'block' : 'none'};">${undated.map((p, i) => row(p, i > 0)).join('')}</div>`;
  }
  return html;
}
function toggleSdUndated() {
  const list = document.getElementById('sd-undated-list');
  if (!list) return;
  const open = list.style.display === 'none';
  list.style.display = open ? 'block' : 'none';
  window._sdUndatedOpen = open;
  const arrow = document.getElementById('sd-undated-arrow');
  const label = document.getElementById('sd-undated-label');
  if (arrow) arrow.textContent = open ? '▾' : '▸';
  if (label) label.textContent = `날짜 미정 ${label.dataset.count || ''}개 ${open ? '접기' : '펼치기'}`;
}
window.toggleSdUndated = toggleSdUndated;
function _sdUpcoming() {
  const s = _sdSiteObj(), schedules = window.FB?.scheduleData || {}, today = toToday();
  const rows = Object.entries(schedules).filter(([,sc]) => sc.site===s.name && sc.date && sc.date>=today).sort((a,b)=>a[1].date.localeCompare(b[1].date)).slice(0,6);
  const list = rows.length ? rows.map(([key,sc],i) => `<div onclick="modalSchedule('${key}')" style="display:flex;align-items:center;gap:12px;padding:12px 0;cursor:pointer;${i>0?'border-top:1px solid var(--hair-soft);':''}"><span style="font-size:13px;color:var(--muted);font-weight:500;min-width:44px;">${sc.date.slice(5).replace('-','.')}</span><span style="flex:1;min-width:0;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${(sc.time?sc.time+' ':'')+(sc.title||'')}</span><span style="color:var(--faint);font-size:20px;">›</span></div>`).join('') : `<div style="font-size:13px;color:var(--faint);padding:6px 0;">예정된 일정이 없어요</div>`;
  return `${list}
    <button onclick="sdAddSchedule('${(s.name||'').replace(/'/g,"\\'")}')" style="width:100%;margin-top:10px;background:var(--ink);color:#fff;border:0;border-radius:12px;padding:14px;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit;">+ 일정 추가</button>
    <div style="font-size:12px;color:var(--faint);margin-top:8px;text-align:center;">여기 추가하면 [달력] 탭에도 자동 저장돼요</div>`;
}
function sdAddSchedule(siteName) { modalSchedule(null, toToday()); const inp = document.getElementById('sched-site'); if (inp) inp.value = siteName; }
window.sdAddSchedule = sdAddSchedule;

function _sdScheduleTab() {
  const phases = _sdPhasesList(), today = toToday();
  // 완료율 분모 = 날짜(시작일·완료일)가 입력된 공정 수 ('날짜 미정' 공정은 제외)
  const dated = phases.filter(p => p.startDate || p.doneDate);
  const done = dated.filter(p => procStatusByDate(p.startDate, p.doneDate, today) === 'done').length;
  const pct = dated.length ? Math.round(done / dated.length * 100) : 0;
  return `
      ${_sdRenderSection()}
      <div style="height:6px;background:#F1F1F5;margin:24px calc(-1 * var(--pad)) 18px;"></div>
      <div class="section-label" style="margin-bottom:8px;">공사일정관리 <span class="more">${pct}% 완료</span></div>
      <div id="sd-cal-wrap">${_sdCalSection()}</div>
      <button onclick="openProcAddModal()" style="width:100%;margin-top:14px;background:none;border:1px solid var(--hair);border-radius:12px;padding:13px;font-size:14px;font-weight:600;color:var(--muted);cursor:pointer;font-family:inherit;">+ 공정 추가</button>
      <div class="section-label" style="margin:22px 0 4px;">공정 목록 <span class="more">탭하면 수정</span></div>
      <div id="sd-proc-list">${_sdProcListHtml()}</div>
      <div style="height:6px;background:#F1F1F5;margin:24px calc(-1 * var(--pad)) 18px;"></div>
      <div class="section-label" style="margin-bottom:8px;">다가오는 일정</div>
      ${_sdUpcoming()}`;
}
function _sdExecTab() {
  const s = _sdSiteObj();
  const unit = t => `<span style="font-weight:400;font-size:15px;color:var(--muted);">${t}</span>`;
  const won = (v, c) => `<span${c?` style="color:${c};"`:''}>${(v||0).toLocaleString('ko-KR')}</span>${unit('원')}`;
  const card = (label, valHtml) => `<div style="background:var(--surface-2);border-radius:14px;padding:16px;"><div style="font-size:13px;color:var(--muted);font-weight:500;">${label}</div><div class="num" style="font-size:22px;font-weight:800;letter-spacing:-0.03em;margin-top:6px;">${valHtml}</div></div>`;
  return `
      <div class="section-label" style="margin:18px 0 10px;">실행가</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        ${card('매출', won(s.revenue))}
        ${card('매입', won(s.cost))}
        ${card('순이익', won(s.profit, s.profit>0?'#DC2626':s.profit<0?'#2563EB':'var(--ink)'))}
        ${card('이익률', `${s.margin}${unit('%')}`)}
      </div>
      <div style="height:6px;background:#F1F1F5;margin:24px calc(-1 * var(--pad)) 18px;"></div>
      <div class="section-label">거래내역
        <span class="more" onclick="navigate('input')" style="cursor:pointer;">+ 입력</span>
      </div>
      <div id="entry-list-wrap">${renderEntryList(s.name, true)}</div>
      <button class="btn btn-ghost btn-block" onclick="modalAS(null)" style="margin-top:14px;">AS 등록</button>`;
}

// ===== Photos =====
function renderPhotos() {
  if (window.ensurePhotoData) window.ensurePhotoData();
  const sites = Object.values(window.FB?.sites||{}).map(s=>s.name).filter(Boolean);
  const photoData = window.FB?.photoData || {};
  const albums = [];
  Object.entries(photoData).forEach(([, phaseMap]) => {
    if (typeof phaseMap !== 'object') return;
    Object.entries(phaseMap).forEach(([, record]) => {
      if (record && record.photos && record.photos.length) albums.push(record);
    });
  });
  albums.sort((a, b) => (b.createdAt||0) - (a.createdAt||0));

  const searchQ = window._photoSearch || '';
  const siteF   = window._photoSiteFilter  || '전체';
  const phaseF  = window._photoPhaseFilter || '전체';

  const display = albums
    .filter(a => !searchQ || (a.site||'').includes(searchQ) || (a.phase||'').includes(searchQ))
    .filter(a => siteF==='전체' || a.site===siteF)
    .filter(a => phaseF==='전체' || a.phase===phaseF);

  function thumbUrl(url) {
    if (!url || !url.includes('cloudinary.com')) return url;
    return url.replace('/upload/', '/upload/w_400,h_400,c_fill,q_auto,f_auto/');
  }

  const filterHtml = ['전체', ...sites].map(s =>
    `<button class="filter-chip ${siteF===s?'is-active':''}" onclick="setPhotoFilter('${s}')">${s}</button>`
  ).join('');
  const phaseHtml = ['전체','시공 전','철거','목공','타일','도배','시공 후','AS'].map(p =>
    `<button class="filter-chip ${phaseF===p?'is-active':''}" onclick="setPhotoPhaseFilter('${p}')">${p}</button>`
  ).join('');

  const albumHtml = display.length > 0 ? display.map(a => {
    const thumb = thumbUrl(a.photos[0]);
    const date  = a.createdAt ? new Date(a.createdAt).toLocaleDateString('ko-KR',{month:'numeric',day:'numeric'}) : '';
    const enc   = encodeURIComponent(JSON.stringify(a.photos));
    return `
      <div style="cursor:pointer;" onclick="openPhotoAlbum('${enc}')">
        <div style="width:100%;aspect-ratio:1;border-radius:12px;overflow:hidden;position:relative;background:var(--surface-2);">
          <img src="${thumb}" style="width:100%;height:100%;object-fit:cover;" loading="lazy" decoding="async">
          <div style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,0.55);color:#fff;font-size:12px;font-weight:700;padding:2px 7px;border-radius:10px;">📷 ${a.photos.length}</div>
        </div>
        <div style="font-size:13px;font-weight:700;margin-top:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${a.site||''}</div>
        <div style="font-size:13px;color:var(--muted);">${a.phase||''} · ${date}</div>
      </div>`;
  }).join('') : `<div class="empty" style="grid-column:span 2;padding:40px 0;text-align:center;">📷 ${searchQ?'"'+searchQ+'" 검색 결과 없음':'등록된 사진이 없어요'}</div>`;

  return `
    <div class="breadcrumb"><button class="back-btn" data-goto="settings"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" width="14" height="14"><path d="M10 4l-4 4 4 4"/></svg> 설정</button></div>
    <div class="page-header">
      <div><div class="h-eyebrow">📸 시공 전·중·후 기록</div><h1 class="h-title">현장 사진 보관함</h1></div>
      <button class="btn btn-primary btn-sm" onclick="openPhotoUploadModal()">+ 업로드</button>
    </div>
    <div style="padding:0 var(--pad) 12px;">
      <div class="search-box">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="16" height="16"><circle cx="9" cy="9" r="6"/><path d="M14 14l4 4"/></svg>
        <input class="search-input" placeholder="현장명·공정 검색" value="${searchQ}" oninput="window._photoSearch=this.value;navigate('photos')">
      </div>
    </div>
    <div class="filter-row" style="padding-bottom:4px;overflow-x:auto;">${filterHtml}</div>
    <div class="filter-row" style="overflow-x:auto;">${phaseHtml}</div>
    <div class="page-body">
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">총 ${display.length}개 앨범</div>
      <div class="photo-gallery">${albumHtml}</div>
    </div>`;
}

function setPhotoFilter(site)  { window._photoSiteFilter=site;  window.navigate('photos'); }
function setPhotoPhaseFilter(p){ window._photoPhaseFilter=p;    window.navigate('photos'); }

function openPhotoAlbum(photosEncoded) {
  const photos = JSON.parse(decodeURIComponent(photosEncoded));
  if (!photos.length) return;
  let currentIdx = 0;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div id="photo-viewer" style="position:fixed;inset:0;z-index:999;background:#000;display:flex;flex-direction:column;touch-action:none;overflow:hidden;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;padding-top:calc(44px + env(safe-area-inset-top));flex-shrink:0;">
        <span id="photo-counter" style="color:rgba(255,255,255,0.7);font-size:14px;font-weight:600;">1 / ${photos.length}</span>
        <button onclick="closeModal()" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:50%;width:44px;height:44px;font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;">✕</button>
      </div>
      <div style="flex:1;overflow:hidden;position:relative;min-height:0;" id="slide-container">
        <div id="slide-track" style="display:flex;transition:transform .25s ease;height:100%;will-change:transform;cursor:grab;user-select:none;">
          ${photos.map(p => `
            <div style="min-width:100vw;width:100vw;height:100%;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:#000;">
              <img src="${p}" style="max-width:100vw;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;user-select:none;-webkit-user-drag:none;-webkit-touch-callout:none;pointer-events:none;">
            </div>`).join('')}
        </div>
        <button id="photo-prev-btn" aria-label="이전 사진" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.55);border:1px solid rgba(255,255,255,0.25);color:#fff;border-radius:50%;width:48px;height:48px;font-size:22px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">‹</button>
        <button id="photo-next-btn" aria-label="다음 사진" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.55);border:1px solid rgba(255,255,255,0.25);color:#fff;border-radius:50%;width:48px;height:48px;font-size:22px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">›</button>
      </div>
      <div style="display:flex;justify-content:center;gap:6px;padding:14px 0;padding-bottom:calc(14px + env(safe-area-inset-bottom));flex-shrink:0;flex-wrap:wrap;max-width:100vw;">
        ${photos.map((_, i) => `<button data-photo-dot="${i}" aria-label="${i+1}번 사진" style="width:${i===0?'20px':'6px'};height:6px;border-radius:3px;background:${i===0?'#fff':'rgba(255,255,255,0.4)'};transition:all .2s;border:none;padding:0;cursor:pointer;" id="dot-${i}"></button>`).join('')}
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';

  function goTo(idx) {
    if (idx < 0 || idx >= photos.length) return;
    currentIdx = idx;
    const track = document.getElementById('slide-track');
    if (track) { track.style.transition='transform .25s ease'; track.style.transform=`translateX(-${idx*100}vw)`; }
    photos.forEach((_, i) => {
      const dot = document.getElementById('dot-'+i);
      if (!dot) return;
      dot.style.width = i===idx ? '20px' : '6px';
      dot.style.background = i===idx ? '#fff' : 'rgba(255,255,255,0.4)';
    });
    const counter = document.getElementById('photo-counter');
    if (counter) counter.textContent = `${idx+1} / ${photos.length}`;
    // 화살표 버튼 활성/비활성 표시
    const prevBtn = document.getElementById('photo-prev-btn');
    const nextBtn = document.getElementById('photo-next-btn');
    if (prevBtn) prevBtn.style.opacity = idx === 0 ? '0.3' : '1';
    if (nextBtn) nextBtn.style.opacity = idx === photos.length-1 ? '0.3' : '1';
  }
  goTo(0); // 초기 화살표 상태 반영

  // 좌우 화살표 버튼 — PC/태블릿 표준 UI
  document.getElementById('photo-prev-btn')?.addEventListener('click', e => { e.stopPropagation(); goTo(currentIdx-1); });
  document.getElementById('photo-next-btn')?.addEventListener('click', e => { e.stopPropagation(); goTo(currentIdx+1); });

  // 점 클릭 → 해당 사진으로 이동
  document.querySelectorAll('[data-photo-dot]').forEach(dot => {
    dot.addEventListener('click', e => {
      e.stopPropagation();
      goTo(parseInt(dot.getAttribute('data-photo-dot'), 10));
    });
  });

  // 키보드 화살표 — PC에서 가장 자연스러운 방식
  function keyHandler(e) {
    if (!document.getElementById('photo-viewer')) {
      document.removeEventListener('keydown', keyHandler);
      return;
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(currentIdx+1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(currentIdx-1); }
    else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
  }
  document.addEventListener('keydown', keyHandler);

  // 통합 포인터 드래그 — 터치 + 마우스 모두 지원 (PointerEvents)
  let dragStartX = 0, dragStartY = 0, isDragging = false, pointerId = null;
  const container = document.getElementById('slide-container');
  const track = document.getElementById('slide-track');

  function onPointerDown(e) {
    // 화살표 버튼이나 점 클릭은 드래그로 처리하지 않음
    if (e.target.closest('#photo-prev-btn,#photo-next-btn,[data-photo-dot]')) return;
    isDragging = true;
    pointerId = e.pointerId;
    dragStartX = e.clientX; dragStartY = e.clientY;
    if (track) { track.style.transition = 'none'; track.style.cursor = 'grabbing'; }
    try { container.setPointerCapture(e.pointerId); } catch(err) {}
  }
  function onPointerMove(e) {
    if (!isDragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > Math.abs(dy)) {
      e.preventDefault();
      if (track) track.style.transform = `translateX(calc(-${currentIdx*100}vw + ${dx}px))`;
    }
  }
  function onPointerUp(e) {
    if (!isDragging || (pointerId !== null && e.pointerId !== pointerId)) return;
    isDragging = false; pointerId = null;
    const dx = e.clientX - dragStartX;
    if (track) { track.style.transition = 'transform .25s ease'; track.style.cursor = 'grab'; }
    try { container.releasePointerCapture(e.pointerId); } catch(err) {}
    if (dx < -50 && currentIdx < photos.length-1) goTo(currentIdx+1);
    else if (dx > 50 && currentIdx > 0) goTo(currentIdx-1);
    else goTo(currentIdx);
  }
  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerUp);
}

// 공정 수정 모달
function openProcEditModal(phaseId, siteName) {
  const procKey = siteName.replace(/[.#$/ \[\]]/g, '_');
  db.ref('procData/' + procKey + '/' + phaseId).once('value').then(snap => {
    const ph = snap.val() || {};
    const _procAutoStatus = procStatusByDate(ph.startDate, ph.doneDate);
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" onclick="closeModal()">
        <div class="modal-sheet" onclick="event.stopPropagation()">
          <div class="modal-head">
            <div><div class="modal-title">⚙️ 공정 수정</div><div class="modal-sub">${ph.name||''}</div></div>
            <button class="btn-icon" onclick="closeModal()"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" width="14" height="14"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>
          </div>
          <div class="modal-body">
            <div class="field"><label class="field-label">공정명</label><input class="input" id="proc-name" value="${ph.name||''}"></div>
            <div class="field"><label class="field-label">상태 <span style="font-weight:400;color:var(--faint);">(날짜 기준 자동)</span></label>
              <div style="display:flex;align-items:center;gap:8px;padding:11px 14px;background:var(--surface-2);border:1px solid var(--hair);border-radius:9px;font-size:14px;">
                <span style="width:7px;height:7px;border-radius:50%;background:${_procAutoStatus === 'wait' ? 'var(--faint)' : 'var(--accent)'};flex-shrink:0;"></span>
                <span style="font-weight:600;">현재 자동 판정: ${PROC_ST_LABEL[_procAutoStatus]}</span>
                <span style="color:var(--faint);font-size:12px;">저장하면 갱신</span>
              </div>
            </div>
            <div class="grid-2">
              <div class="field"><label class="field-label">🟢 시작일</label><input class="input" type="date" id="proc-start" value="${ph.startDate||''}" onchange="autofillProcEndDate()"></div>
              <div class="field"><label class="field-label">🔴 완료일</label><input class="input" type="date" id="proc-end" value="${ph.doneDate||''}"></div>
            </div>
            <div style="font-size:12px;color:var(--faint);line-height:1.6;">완료일을 비워두면 시작일이 지난 날부터 자동 완료됩니다.</div>
          </div>
          <div class="modal-foot">
            <button class="btn btn-ghost danger" onclick="deleteProcEdit('${procKey}','${phaseId}')">🗑️ 삭제</button>
            <button class="btn btn-primary" onclick="saveProcEdit('${procKey}','${phaseId}')">저장</button>
          </div>
        </div>
      </div>`;
    document.body.style.overflow = 'hidden';
  });
}

// 시작일 입력 시 종료일이 비어있으면 같은 날짜로 자동 채움 (대부분 당일시공)
// 종료일에 이미 값이 있으면 덮어쓰지 않음 — 사용자가 직접 수정 가능
function autofillProcEndDate() {
  const startEl = document.getElementById('proc-start');
  const endEl   = document.getElementById('proc-end');
  if (!startEl || !endEl) return;
  if (startEl.value && !endEl.value) {
    endEl.value = startEl.value;
  }
}

async function saveProcEdit(procKey, phaseId) {
  const name      = document.getElementById('proc-name')?.value?.trim();
  const startDate = document.getElementById('proc-start')?.value || null;
  const doneDate  = document.getElementById('proc-end')?.value   || null;
  const status    = procStatusByDate(startDate, doneDate);   // 날짜 기준 자동 판정
  const btn = document.querySelector('.modal-foot .btn-primary');
  if (btn) { btn.disabled=true; btn.textContent='저장 중...'; }
  try {
    await db.ref('procData/'+procKey+'/'+phaseId).update({ name, status, startDate:startDate||null, doneDate:doneDate||null });
    await _refreshProcCache(procKey);
    closeModal();
    if (window.navigate) window.navigate('siteDetail');
  } catch(e) {
    alert('저장 실패');
    if (btn) { btn.disabled=false; btn.textContent='저장'; }
  }
}

async function deleteProcEdit(procKey, phaseId) {
  if (!(await uiConfirm('이 공정을 삭제할까요?'))) return;
  const btn = document.querySelector('.modal-foot .btn-ghost.danger');
  if (btn) { btn.disabled=true; btn.textContent='삭제 중...'; }
  try {
    await db.ref('procData/'+procKey+'/'+phaseId).remove();
    await _refreshProcCache(procKey);
    closeModal();
    if (window.navigate) window.navigate('siteDetail');
  } catch(e) {
    alert('삭제 실패');
    if (btn) { btn.disabled=false; btn.textContent='🗑️ 삭제'; }
  }
}

function openProcAddModal() {
  const siteName = window._siteDetailName || '';
  const procKey = siteName.replace(/[.#$/ \[\]]/g, '_');
  const PROC_PHASES = (window.MOCK && Array.isArray(window.MOCK.phases) && window.MOCK.phases.length)
    ? window.MOCK.phases
    : ['철거','창호','전기','욕실방수','목공','타일','필름','욕실설비','바닥','도배','가구','조명마감','중문','실리콘','잔마감'];
  const PENCIL_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--faint)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
  const procGrid = PROC_PHASES.map(p=>`<button type="button" data-v="${p}" onclick="procAddPick(this)" style="display:flex;align-items:center;justify-content:center;padding:14px 0;background:none;border:0;font-size:15px;font-weight:500;font-family:inherit;cursor:pointer;color:var(--ink);">${p}</button>`).join('');
  const selDate = window._sdSelDay || '';   // 달력에서 누른 날짜 → 시작·완료일 기본값 (다시 누르면 변경 가능)
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" onclick="closeModal()">
      <div class="modal-sheet" onclick="event.stopPropagation()">
        <div class="modal-head">
          <div><div class="modal-title">➕ 공정 추가</div><div class="modal-sub">${siteName}</div></div>
          <button class="btn-icon" onclick="closeModal()"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" width="14" height="14"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label class="field-label">공정 선택 <span id="proc-add-selected" style="color:var(--accent);font-weight:700;"></span></label>
            <div style="border:1px solid var(--hair);border-radius:10px;overflow:hidden;">
              <div style="display:grid;grid-template-columns:repeat(3,1fr);">${procGrid}</div>
              <div style="width:300px;max-width:calc(100% - 24px);height:1px;background:var(--hair);margin:4px auto;"></div>
              <button type="button" id="proc-add-direct" onclick="procAddPickDirect()" style="display:flex;align-items:center;justify-content:center;gap:5px;width:100%;padding:14px 0;background:none;border:0;font-size:15px;font-weight:600;font-family:inherit;cursor:pointer;color:var(--ink);">직접입력 ${PENCIL_SVG}</button>
            </div>
          </div>
          <div class="grid-2">
            <div class="field"><label class="field-label">🟢 시작일</label><input class="input" type="date" id="proc-add-start" value="${selDate}"></div>
            <div class="field"><label class="field-label">🔴 완료일</label><input class="input" type="date" id="proc-add-end" value="${selDate}"></div>
          </div>
          <div style="font-size:12px;color:var(--faint);line-height:1.6;">상태(대기·진행중·완료)는 날짜에 따라 자동으로 정해집니다. 완료일을 비워두면 시작일이 지난 날부터 자동 완료됩니다.</div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" onclick="closeModal()">취소</button>
          <button class="btn btn-primary" onclick="saveProcAdd('${procKey}')">추가</button>
        </div>
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
  window._procAddName = '';
}

function procAddPick(el) {
  const field = el.closest('.field');
  if (field) field.querySelectorAll('button').forEach(b=>{ b.style.background='none'; b.style.color='var(--ink)'; });
  el.style.background = 'var(--accent-soft)'; el.style.color = 'var(--accent)';
  window._procAddName = el.dataset.v || el.textContent.trim();
  const s = document.getElementById('proc-add-selected'); if (s) s.textContent = '· ' + window._procAddName;
}

function procAddPickDirect() {
  const v = (prompt('공정명을 직접 입력하세요') || '').trim();
  if (!v) return;
  const btn = document.getElementById('proc-add-direct');
  const field = btn ? btn.closest('.field') : null;
  if (field) field.querySelectorAll('button').forEach(b=>{ b.style.background='none'; b.style.color='var(--ink)'; });
  if (btn) { btn.style.background = 'var(--accent-soft)'; btn.style.color = 'var(--accent)'; }
  window._procAddName = v;
  const s = document.getElementById('proc-add-selected'); if (s) s.textContent = '· ' + v;
}

async function saveProcAdd(procKey) {
  const name = (window._procAddName || '').trim();
  if (!name) { alert('공정을 선택하세요'); return; }
  const startDate = document.getElementById('proc-add-start')?.value || null;
  const doneDate  = document.getElementById('proc-add-end')?.value   || null;
  const status    = procStatusByDate(startDate, doneDate);   // 날짜 기준 자동 판정
  const procRaw = window._procCache || {};
  const maxOrder = Object.values(procRaw).reduce((m, p) => Math.max(m, p.order || 0), 0);
  const btn = document.querySelector('.modal-foot .btn-primary');
  if (btn) { btn.disabled=true; btn.textContent='추가 중...'; }
  try {
    await db.ref('procData/'+procKey).push({ name, status, startDate, doneDate, order: maxOrder + 1 });
    await _refreshProcCache(procKey);
    closeModal();
    if (window.navigate) window.navigate('siteDetail');
  } catch(e) {
    alert('추가 실패');
    if (btn) { btn.disabled=false; btn.textContent='추가'; }
  }
}

async function _refreshProcCache(procKey) {
  try {
    const snap = await db.ref('procData/'+procKey).once('value');
    const fresh = snap.val();
    window._procCache = fresh || {};
    // _procAll 동기화 — 달력·진행률 등이 최신 데이터를 보도록
    if (window.FB) {
      if (!window.FB._procAll) window.FB._procAll = {};
      if (fresh && Object.keys(fresh).length) {
        window.FB._procAll[procKey] = fresh;
      } else {
        delete window.FB._procAll[procKey];
      }
    }
    // 달력 HTML 캐시 무효화 — 다음 렌더 시 새로 그려짐
    _calCache = null;
  } catch(e) {}
}

async function seedDefaultPhasesUI(btn) {
  if (!window.seedDefaultPhases) { alert('초기화 중입니다. 잠시 후 다시 시도해주세요.'); return; }
  const siteName = window._siteDetailName || '';
  if (!siteName) return;
  const procKey = siteName.replace(/[.#$/ \[\]]/g, '_');
  try {
    const snap = await db.ref('procData/' + procKey).once('value');
    if (snap.val() && Object.keys(snap.val()).length > 0) {
      alert('이미 공정이 등록되어 있어요. 개별 추가만 가능합니다.');
      return;
    }
  } catch (e) {}
  if (btn) { btn.disabled = true; btn.textContent = '추가 중...'; }
  try {
    await window.seedDefaultPhases(siteName);
    await _refreshProcCache(procKey);
    if (window.navigate) window.navigate('siteDetail');
  } catch (e) {
    alert('추가 실패. 다시 시도해주세요.');
    if (btn) { btn.disabled = false; btn.textContent = '기본 공정 23개 일괄 추가'; }
  }
}

window.PAGES_EXTRA = { renderCalendar, renderSettings, renderTax, renderSiteDetail, renderPhotos };
