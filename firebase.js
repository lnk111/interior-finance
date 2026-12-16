// 머니플로우 — Firebase 실제 데이터 연동
// data.js의 MOCK 데이터를 Firebase 실제 데이터로 교체

const firebaseConfig = {
  apiKey: "AIzaSyBzFTjEJWCXsClyKLzu4sWzIsvOt2ByXNs",
  authDomain: "design-for-money-flow.firebaseapp.com",
  databaseURL: "https://design-for-money-flow-default-rtdb.firebaseio.com",
  projectId: "design-for-money-flow",
  storageBucket: "design-for-money-flow.firebasestorage.app",
  messagingSenderId: "192553832797",
  appId: "1:192553832797:web:e2609c78d9d5bd14e998b4"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// ── 전역 상태 ──
window.FB = {
  sites: {},
  entries: {},
  pending: {},
  staffData: {},
  asData: {},
  fixedCosts: {},
  knowhow: {},
  scheduleData: {},
  photoData: {},
  renderData: {},
  connected: false,
};

// ── 유틸 ──
function encKey(s) { return s.replace(/[.#$/ \[\]]/g, '_'); }
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
window.toDateStr = toDateStr;
function toToday() { return toDateStr(new Date()); }

// ── MOCK 데이터를 Firebase 실제 데이터로 동기화 ──
window.syncMockFromFirebase = function syncMockFromFirebase() {
  const M = window.MOCK;
  if (!M) return;

  // 현장별 합계 — entries가 로드됐으면 그걸로(진실 원천), 아니면 summary 캐시로.
  // summary는 recomputeSummary로 1회 시드된 것만 신뢰 (rebuiltAt 존재). 시드 전 델타만 쌓인 상태는 무시.
  const _entriesLoaded = !!FB._entriesReady;
  const _sum = (FB._summary && FB._summary.rebuiltAt) ? FB._summary : null;
  const _agg = {};
  const _A = n => (_agg[n] || (_agg[n] = { rev: 0, cost: 0, as: 0 }));
  if (_entriesLoaded || !_sum) {
    Object.values(FB.entries).forEach(e => {
      if (!e || !e.site) return;
      const a = _A(e.site);
      if (e.type === 'revenue') a.rev += e.amount || 0;
      else if (e.type === 'cost') a.cost += e.amount || 0;
      else if (e.type === 'as') a.as += e.amount || 0;
    });
  } else {
    Object.values(_sum.bySite || {}).forEach(s => {
      if (!s || !s.name) return;
      const a = _A(s.name);
      a.rev += s.revenue || 0;
      a.cost += s.cost || 0;
      a.as += s.as || 0;
    });
  }
  Object.values(FB.pending).forEach(p => {
    if (!p || p.status !== 'done') return;
    (p.allocations || []).forEach(al => {
      if (!al || !al.site) return;
      const a = _A(al.site);
      if (p.type === 'revenue') a.rev += al.amount || 0;
      else if (p.type === 'cost') a.cost += al.amount || 0;
      else if (p.type === 'as') a.as += al.amount || 0;
    });
  });

  // 현장 목록
  const siteArr = Object.entries(FB.sites).map(([key, s]) => {
    const _a = _agg[s.name] || { rev: 0, cost: 0, as: 0 };
    const rev = _a.rev, cost = _a.cost, as = _a.as;
    const profit = rev - cost - as;
    const margin = rev > 0 ? Math.round(profit / rev * 100) : 0;
    const statusMap = {
      consult: '상담중', contract: '계약완료', active: '공사중',
      settle: '정산중', balance: '잔금대기', done: '마감', as: 'AS관리'
    };
    return {
      id: key,
      _key: key,
      _createdAt: s.createdAt || 0,
      name: s.name || '',
      client: s.client || '',
      status: statusMap[s.status] || s.status || '상담중',
      start: s.year && s.month ? `${s.year}.${String(s.month).padStart(2,'0')}` : '—',
      end: '—',
      revenue: rev,
      cost: cost,
      profit: profit,
      margin: margin,
      progress: 0,
      phase: '',
    };
  });
  M.sites = siteArr;

  // 모든 공정 완료된 공사중 현장을 AS관리로 자동 전환
  const _procAll = FB._procAll || {};
  const _todayStr = toToday();
  // 공정 상태 자동 판정 — 완료일이 없으면 시작일을 종료 기준으로 삼는다
  // (시작일이 지난 공정은 완료로 처리 → 모든 공정이 그렇게 되면 현장이 공사중→AS관리로 자동 전환)
  function _phSt(s, e) {
    const end = e || s;
    if (!s && !end) return 'wait';
    if (s && _todayStr < s) return 'wait';
    if (end && _todayStr > end) return 'done';
    return 'active';
  }
  siteArr.forEach(site => {
    if (site.status !== '공사중') return;
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const phases = Object.values(_procAll[procKey] || {});
    // 날짜(시작일·완료일)가 입력된 공정만 완료 판정 대상 — '날짜 미정' 공정은 제외
    // (안 한 공정에 억지로 날짜를 안 넣어도 실제 진행한 공정이 다 끝나면 완료로 인정)
    const dated = phases.filter(ph => ph.startDate || ph.doneDate);
    if (!dated.length) return;
    const allDone = dated.every(ph => _phSt(ph.startDate, ph.doneDate) === 'done');
    if (allDone) {
      site.status = 'AS관리';
      db.ref('siteInfo/' + site._key).update({ status: 'AS관리' }).catch(() => {});
    }
  });

  // 계약완료 현장 중 첫 공정이 시작됐으면 자동으로 공사중으로 전환
  // (공사일정만 잡고 상태 변경 깜빡한 경우 자동으로 따라잡아 줌)
  siteArr.forEach(site => {
    if (site.status !== '계약완료') return;
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const phases = Object.values(_procAll[procKey] || {});
    if (!phases.length) return;
    // 시작일이 입력된 공정 중 가장 빠른 시작일
    const startDates = phases.map(p => p.startDate).filter(Boolean).sort();
    if (!startDates.length) return;
    if (startDates[0] <= _todayStr) {
      site.status = '공사중';
      db.ref('siteInfo/' + site._key).update({ status: '공사중' }).catch(() => {});
    }
  });

  // 다가오는 공사 — 첫 공정 시작일이 오늘 이후인 현장 (D-day 카운트다운용)
  // 공사중·계약완료 현장만 대상 (마감/AS관리/잔금대기 제외)
  const upcoming = [];
  siteArr.forEach(site => {
    if (site.status !== '공사중' && site.status !== '계약완료') return;
    const procKey = (site.name || '').replace(/[.#$/ \[\]]/g, '_');
    const phases = Object.values(_procAll[procKey] || {});
    if (!phases.length) return;
    // 시작일이 있는 공정 중 가장 빠른 것
    const startDates = phases.map(p => p.startDate).filter(Boolean).sort();
    if (!startDates.length) return;
    const firstStart = startDates[0];
    if (firstStart <= _todayStr) return; // 이미 시작했거나 오늘 시작
    // D-day 계산 (UTC 기준 일수 차)
    const t1 = Date.parse(firstStart);
    const t0 = Date.parse(_todayStr);
    const dDays = Math.round((t1 - t0) / 86400000);
    if (dDays > 21) return; // 3주 전부터만 표시 (그 이전엔 챙길 필요 없음)
    upcoming.push({
      name: site.name,
      client: site.client,
      firstStart,
      dDays,
      _key: site._key,
    });
  });
  upcoming.sort((a, b) => a.dDays - b.dDays);
  M.upcomingSites = upcoming;

  // 총합 계산 — 현장별과 같은 원천을 쓴다.
  let totalRev = 0, totalCost = 0, totalAs = 0;
  if (_entriesLoaded || !_sum) {
    Object.values(FB.entries).forEach(e => {
      if (e.type === 'revenue') totalRev += e.amount || 0;
      else if (e.type === 'cost') totalCost += e.amount || 0;
      else if (e.type === 'as') totalAs += e.amount || 0;
    });
  } else {
    totalRev = (_sum.total && _sum.total.revenue) || 0;
    totalCost = (_sum.total && _sum.total.cost) || 0;
    totalAs = (_sum.total && _sum.total.as) || 0;
  }
  Object.values(FB.pending).forEach(p => {
    if (p.status !== 'done') return;
    (p.allocations || []).forEach(a => {
      if (p.type === 'revenue') totalRev += a.amount || 0;
      else if (p.type === 'cost') totalCost += a.amount || 0;
      else if (p.type === 'as') totalAs += a.amount || 0;
    });
  });
  const siteProfit = totalRev - totalCost - totalAs;
  const margin = totalRev > 0 ? Math.round(siteProfit / totalRev * 100) : 0;

  // 현재 월 고정비
  const now = new Date();
  const ymKey = encKey(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`);
  const fc = FB.fixedCosts[ymKey] || {};
  const fixed = (fc.salary||0) + (fc.rent||0) + (fc.marketing||0) + (fc.mgmt||0) + (fc.card||0) + (fc.etc||0);
  const vat = Math.round(totalRev * 0.1);
  const finalProfit = siteProfit - fixed - vat;

  M.totals = {
    revenue: totalRev,
    cost: totalCost,
    siteProfit: siteProfit,
    fixed: fixed,
    finalProfit: finalProfit,
    vat: vat,
    margin: margin,
    targetMargin: 25,
  };

  // 최근 거래 — entries 로드 후 채워짐(첫 틱에 로드 시작).
  const entryArr = Object.entries(FB.entries || {})
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0))
    .slice(0, 7)
    .map(([key, e]) => ({
      id: key,
      _key: key,
      kind: e.type === 'revenue' ? '매출' : e.type === 'cost' ? '매입' : 'AS',
      site: e.site || '',
      stage: e.payStage || '',
      phase: e.process || '',
      amount: e.amount || 0,
      when: formatWhen(e.date),
      date: e.date || '',
      invoice: e.taxInvoice || false,
      pay: e.payMethod || '',
    }));
  M.recent = entryArr;

  // AS 목록
  const asArr = Object.entries(FB.asData)
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0))
    .map(([key, a]) => ({
      id: key,
      _key: key,
      site: a.site || '',
      client: a.phone || '',
      phone: a.phone || '',
      issue: a.content || '',
      staff: a.manager || '',
      date: a.date || '',
      status: a.done ? '완료' : '예정',
      cost: 0,
    }));
  M.asList = asArr;

  // 직원 목록
  const staffArr = Object.entries(FB.staffData)
    .filter(([, s]) => !s.resignDate)
    .map(([key, s]) => ({
      _key: key,
      name: s.name || '',
      role: s.role || '',
      position: s.position || '',
      joined: s.joinDate ? s.joinDate.replace(/-/g, '.') : '',
      salary: s.salary || 0,
      status: '재직중',
    }));
  M.staff = staffArr;
  // 입력자 후보 — 직원 목록 + 현재 로그인한 사용자(사장은 staffData에 없을 수 있어서 안전망)
  // 역할명을 한글 호칭으로 통일 ('staff' → '대리', 'manager' → '팀장', 'boss' → '실장')
  const ROLE_KR = { boss: '실장', manager: '팀장', staff: '대리' };
  function roleToKr(r) {
    if (!r) return '';
    return ROLE_KR[r] || r; // 이미 한글이거나 알 수 없는 값이면 그대로
  }
  // 이름 기준으로 중복 제거 — 같은 사람이 두 번 들어가지 않게
  const inputterByName = new Map();
  staffArr.forEach(s => {
    if (!s.name) return;
    const title = s.position || roleToKr(s.role);
    const label = s.name + (title ? ' ' + title : '');
    inputterByName.set(s.name, label);
  });
  // 로그인된 사용자도 포함 (사장이거나, staffData 등록 전이거나, 데모 로그인이거나)
  try {
    const cur = window.AUTH?.current?.();
    if (cur?.name && !inputterByName.has(cur.name)) {
      const roleLabel = window.AUTH?.roleLabel?.() || '';
      inputterByName.set(cur.name, cur.name + (roleLabel ? ' ' + roleLabel : ''));
    }
  } catch(e) {}
  M.inputters = Array.from(inputterByName.values());

  // 미정리 수
  M.unsorted = Object.values(FB.pending).filter(p => p.status !== 'done').length;

  // 부가세 정보
  const curQ = Math.ceil((now.getMonth()+1) / 3);
  const yr = now.getFullYear();
  const qDeadlines = [
    { q: 1, dd: `${yr}-04-25`, deadline: '4월 25일' },
    { q: 2, dd: `${yr}-07-25`, deadline: '7월 25일' },
    { q: 3, dd: `${yr}-10-25`, deadline: '10월 25일' },
    { q: 4, dd: `${yr+1}-01-25`, deadline: '내년 1/25' },
  ];
  const ci = qDeadlines[curQ - 1];
  const daysLeft = Math.ceil((new Date(ci.dd) - new Date().setHours(0,0,0,0)) / 86400000);
  let taxableRev = 0, invoiceCount = 0;
  Object.values(FB.entries).forEach(e => {
    if (e.type === 'revenue' && e.taxInvoice && e.date && e.date.startsWith(String(yr))) {
      const q = Math.ceil(parseInt(e.date.slice(5,7)) / 3);
      if (q === curQ) { taxableRev += e.amount || 0; invoiceCount++; }
    }
  });
  M.tax = {
    vatPayable: Math.round(taxableRev * 0.1),
    daysLeft: Math.max(0, daysLeft),
    nextDue: ci.dd.replace(/-/g, '.'),
    taxableRevenue: taxableRev,
    invoiceCount: invoiceCount,
    quarters: qDeadlines.map(info => {
      let qRev = 0, qVat = 0;
      Object.values(FB.entries).forEach(e => {
        if (e.type==='revenue' && e.taxInvoice && e.date?.startsWith(String(yr))) {
          if (Math.ceil(parseInt(e.date.slice(5,7))/3) === info.q) qRev += e.amount||0;
        }
      });
      qVat = Math.round(qRev * 0.1);
      const isPast = info.q < curQ;
      const isFuture = info.q > curQ;
      return {
        q: `${yr} ${info.q}기`,
        revenue: qRev,
        vat: qVat,
        status: isFuture ? 'future' : isPast ? 'paid' : 'pending',
      };
    }),
  };

  // 노하우
  const khArr = Object.entries(FB.knowhow)
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0))
    .map(([key, kh]) => {
      // 사진은 두 가지 저장 형식 모두 지원 (구버전/신버전 호환)
      const photosObj = kh.photos || {};
      const pPhotos = Array.isArray(kh.problemPhotos) ? kh.problemPhotos
                    : (Array.isArray(photosObj.problem) ? photosObj.problem : []);
      const sPhotos = Array.isArray(kh.solutionPhotos) ? kh.solutionPhotos
                    : (Array.isArray(photosObj.solution) ? photosObj.solution : []);
      return {
        _key: key,
        cat: kh.cat === 'mistake' ? '실수' : kh.cat === 'tip' ? '팁' : kh.cat === 'material' ? '자재' : '고객',
        _catRaw: kh.cat || '',
        title: kh.title || '',
        site: kh.site || '—',
        by: kh.writer || '',
        pinned: kh.pinned || false,
        problem: kh.problem || '',
        solution: kh.solution || '',
        problemPhotos: pPhotos,
        solutionPhotos: sPhotos,
        createdAt: kh.createdAt || 0,
      };
    });
  // 같은 내용이 여러 번 저장된 중복 제거 (최신 1건만 유지)
  const _tipSeen = new Set();
  M.tips = khArr.filter(t => {
    const sig = [t._catRaw, t.title, t.by, t.problem, t.solution].join('||');
    if (_tipSeen.has(sig)) return false;
    _tipSeen.add(sig);
    return true;
  });

  // 회사명 & 사용자명
  const session = AUTH.current();
  if (session) {
    M.user = session.name;
    M.role = AUTH.roleLabel();
  }

  // 브리핑 — 오늘의 주요 이슈
  const briefing = [];
  // 미정리 건수
  if (M.unsorted > 0) {
    briefing.push({ kind: 'task', icon: '📋', label: `미정리 ${M.unsorted}건 정리 필요`, meta: '지금 바로 정리하세요', color: 'warn' });
  }
  // 미처리 AS
  const pendingAs = asArr.filter(a => a.status !== '완료').length;
  if (pendingAs > 0) {
    briefing.push({ kind: 'as', icon: '🔧', label: `AS 미처리 ${pendingAs}건`, meta: 'AS 탭에서 확인', color: 'pin' });
  }
  // 다가오는 공사 — D-day 카운트다운 (3주 전부터 표시, 직원들이 미리 챙기도록)
  const upcomingArr = M.upcomingSites || [];
  upcomingArr.forEach(u => {
    const dLabel = u.dDays === 0 ? 'D-day' : `D-${u.dDays}`;
    // 시급도 색상: 2일 이내 빨강(warn), 7일 이내 강조(pin), 그 이상 일반(accent)
    const color = u.dDays <= 2 ? 'warn' : (u.dDays <= 7 ? 'pin' : 'accent');
    briefing.push({
      kind: 'task',
      icon: '🚧',
      label: `${dLabel} · ${u.name} 공사 시작`,
      meta: `${u.firstStart.slice(5).replace('-', '.')} 첫 공정 시작${u.client ? ' · ' + u.client : ''}`,
      color,
    });
  });
  // 공사중 현장
  const activeSites = siteArr.filter(s => s.status === '공사중');
  if (activeSites.length > 0) {
    briefing.push({ kind: 'task', icon: '🔨', label: `공사중 ${activeSites.length}개 현장`, meta: activeSites[0]?.name || '', color: 'warn' });
  }
  // 잔금 대기
  const balanceSites = siteArr.filter(s => s.status === '잔금대기');
  if (balanceSites.length > 0) {
    briefing.push({ kind: 'pay', icon: '₩', label: `잔금 대기 ${balanceSites.length}개 현장`, meta: balanceSites[0]?.name || '', color: 'accent' });
  }
  if (briefing.length === 0) {
    briefing.push({ kind: 'task', icon: '✅', label: '오늘은 처리할 일이 없어요', meta: '좋은 하루 되세요!', color: 'accent' });
  }
  M.briefing = briefing;
  // 즉시-페인트 캐시 저장 — 홈에 보이는 전부(합계·브리핑·최근거래·진행률용 공정)를 담아
  // 재접속 시 네트워크 없이 바로 그릴 수 있게 한다. 같은 모양의 객체를 반환해서
  // 호출부(_flushDataChange)가 "이전과 달라졌는지" 비교(조용한 갱신)에도 재사용한다.
  const snapshot = _buildDashboardSnapshot(M);
  try {
    const serialized = JSON.stringify({ ...snapshot, _cachedAt: Date.now() });
    localStorage.setItem('mf_snapshot', serialized);
    // 디버깅용 (콘솔에서 캐시 크기 확인 가능)
    if (window._cacheDebug) console.log(`[캐시 저장] ${(serialized.length / 1024).toFixed(1)}KB`);
  } catch (e) {
    // localStorage 용량 초과 등 — 다음 접속에 캐시 효과 없음
    console.warn('[캐시 저장 실패]', e.message, '— 다음 접속에 즉시 페인트가 작동 안 할 수 있어요');
    try { localStorage.removeItem('mf_snapshot'); } catch(e2) {}
  }
  return snapshot;
}

// 로컬 캐시(mf_snapshot)와 "변경 없음" 비교에 쓰는 홈 대시보드 스냅샷.
// base64 사진 등 무거운 필드는 빼고, 오늘의 브리핑 카드에 필요한 procData만 최소 필드로 추린다.
// (브리핑 카드는 _calDayEvents와 동일하게 AS관리 현장만 제외하고 전부 포함 — 그 기준에 맞춘다)
function _buildDashboardSnapshot(M) {
  // tips에서 무거운 사진 필드 제거 (메타데이터만 캐시)
  const lightTips = (M.tips || []).map(t => {
    const { problemPhotos, solutionPhotos, ...rest } = t;
    return rest;
  });
  // AS관리 현장도 포함 — 달력이 AS 전환 현장의 지난 공정을 표시하므로 첫 페인트에 바로 그려져야 한다.
  const activeKeys = new Set((M.sites || []).map(s => encKey(s.name || '')));
  const procAllTrim = {};
  Object.entries(FB._procAll || {}).forEach(([key, pd]) => {
    if (!activeKeys.has(key)) return;
    const trimmed = {};
    Object.entries(pd || {}).forEach(([id, p]) => {
      trimmed[id] = { name: p?.name || '', startDate: p?.startDate || null, doneDate: p?.doneDate || null, order: p?.order || 0 };
    });
    procAllTrim[key] = trimmed;
  });
  // 오늘의 브리핑 카드에 쓰이는 오늘자 일정만 추려서 캐시 — scheduleData는 즉시 로드되지만
  // entries가 도착할 때까지 재렌더가 보류되는 동안(_cacheBootPending) 브리핑 카드가 비어
  // 보이지 않도록, 이것도 procAllTrim처럼 첫 페인트에 바로 반영한다.
  const todayStr = toToday();
  const todaySchedules = {};
  Object.entries(FB.scheduleData || {}).forEach(([key, sc]) => {
    if (sc && sc.date === todayStr) {
      todaySchedules[key] = { title: sc.title || '', time: sc.time || '', site: sc.site || '', date: sc.date };
    }
  });
  return {
    sites: M.sites, totals: M.totals, tax: M.tax, briefing: M.briefing,
    unsorted: M.unsorted, staff: M.staff, inputters: M.inputters,
    tips: lightTips,
    upcomingSites: M.upcomingSites,
    recent: M.recent,
    _procAllTrim: procAllTrim,
    _todaySchedules: todaySchedules,
  };
}

function formatWhen(dateStr) {
  if (!dateStr) return '';
  const today = toToday();
  const yesterday = toDateStr(new Date(Date.now() - 86400000));
  if (dateStr === today) return '오늘';
  if (dateStr === yesterday) return '어제';
  return dateStr.slice(5).replace('-', '/');
}

// ── 거래 사진 로드 (entryPhotos 우선, 옛 entries 내장은 메모리 즉시 반환 + 백그라운드 이전) ──
window.loadEntryPhotos = async function(key, entry) {
  entry = entry || {};
  const embedded = [];
  if (entry.imageBase64) embedded.push(entry.imageBase64);
  if (Array.isArray(entry.extraPhotos)) entry.extraPhotos.forEach(p => { if (p) embedded.push(p); });
  if (embedded.length) {
    // entries에 내장된 사진은 이미 메모리에 있으므로 DB 왕복·재기록 없이 즉시 반환한다.
    // (예전 코드는 모달 열 때마다 수 MB base64를 RTDB에 되써서 창이 느려졌다.)
    // base64가 섞여 있으면 UI 흐름과 분리해 백그라운드에서 1회만 Cloudinary로 이전한다.
    if (embedded.some(p => typeof p === 'string' && p.startsWith('data:image'))) {
      _migrateEntryEmbeddedPhotos(key, entry, embedded);
    }
    return embedded;
  }
  try {
    const snap = await db.ref('entryPhotos/' + key).once('value');
    const v = snap.val();
    return (v && Array.isArray(v.photos)) ? v.photos : [];
  } catch (e) { return []; }
};

// 내장 base64 사진을 백그라운드에서 Cloudinary URL로 1회 이전 (중복 실행 가드)
const _migratingEntryPhotos = new Set();
async function _migrateEntryEmbeddedPhotos(key, entry, embedded) {
  if (_migratingEntryPhotos.has(key)) return;
  _migratingEntryPhotos.add(key);
  try {
    const enc = s => (s || '').replace(/[.#$/ \[\]]/g, '_');
    const folder = `designfor/${enc(entry.site || 'unknown')}/entries`;
    const tags = [enc(entry.site || ''), 'entry', 'migrated'];
    const urls = await _migrateItemPhotos(embedded, folder, tags);
    if (!urls.length) return;
    await db.ref('entryPhotos/' + key).set({ photos: urls });
    await db.ref(_entPath(key)).update({
      imageBase64: null, extraPhotos: null,
      photoCount: urls.length, hasPhoto: true,
    });
  } catch (e) {
    console.error('[entry 사진 백그라운드 이전 실패]', key, e);
  } finally {
    _migratingEntryPhotos.delete(key);
  }
}

// ── 2026.06: pending/entries의 base64 사진을 Cloudinary로 이전 (1회, 안전·재실행 가능) ──
// base64는 Firebase 데이터를 27MB까지 부풀게 만들고 첫 접속을 느리게 만듦
// 이걸 Cloudinary URL로 옮기면 Firebase가 4MB로 줄어듦
const CLOUDINARY_MIGRATE = {
  cloudName: 'dirocerek',
  uploadPreset: 'designfor_site_photos',
  uploadUrl: 'https://api.cloudinary.com/v1_1/dirocerek/image/upload',
};

// base64 → Cloudinary URL 단일 업로드
async function _uploadBase64ToCloudinary(base64, folder, tags) {
  const fd = new FormData();
  fd.append('file', base64); // Cloudinary는 data:image/... 문자열을 직접 받음
  fd.append('upload_preset', CLOUDINARY_MIGRATE.uploadPreset);
  fd.append('folder', folder);
  fd.append('quality', 'auto:good');
  if (tags && tags.length) fd.append('tags', tags.join(','));
  const res = await fetch(CLOUDINARY_MIGRATE.uploadUrl, { method: 'POST', body: fd });
  if (!res.ok) throw new Error('Cloudinary 업로드 실패: ' + res.status);
  const data = await res.json();
  return data.secure_url;
}

// 단일 항목의 사진들을 Cloudinary로 이전 (한 건의 base64 사진 → URL 배열)
async function _migrateItemPhotos(photos, folder, tags) {
  const urls = [];
  for (const ph of photos) {
    if (!ph) continue;
    // 이미 URL이면 그대로 사용 (재실행 안전성)
    if (typeof ph === 'string' && ph.startsWith('http')) {
      urls.push(ph);
      continue;
    }
    // base64만 Cloudinary 업로드
    if (typeof ph === 'string' && ph.startsWith('data:image')) {
      const url = await _uploadBase64ToCloudinary(ph, folder, tags);
      urls.push(url);
    }
  }
  return urls;
}

// pending 노드의 base64 사진을 Cloudinary URL로 이전
window.migratePendingPhotosToCloudinary = async function(onProgress) {
  const all = FB.pending || {};
  // base64를 포함한 항목만 선별 (URL만 있는 항목은 이미 처리됨)
  const isBase64 = s => typeof s === 'string' && s.startsWith('data:image');
  const targets = Object.entries(all).filter(([, p]) => {
    if (isBase64(p.imageBase64)) return true;
    if (Array.isArray(p.extraPhotos) && p.extraPhotos.some(isBase64)) return true;
    if (Array.isArray(p.photos) && p.photos.some(isBase64)) return true;
    return false;
  });
  let done = 0;
  let success = 0;
  let failed = 0;
  for (const [key, p] of targets) {
    try {
      // 모든 사진 모으기 (구버전·신버전 호환)
      const allPhotos = [];
      if (p.imageBase64) allPhotos.push(p.imageBase64);
      if (Array.isArray(p.extraPhotos)) p.extraPhotos.forEach(x => { if (x) allPhotos.push(x); });
      if (Array.isArray(p.photos)) p.photos.forEach(x => { if (x) allPhotos.push(x); });
      // 중복 제거
      const uniq = [...new Set(allPhotos)];
      const encKey = s => (s || '').replace(/[.#$/ \[\]]/g, '_');
      const folder = `designfor/${encKey(p.site || 'unknown')}/_pending`;
      const tags = [encKey(p.site || ''), '_pending', 'migrated'];
      const urls = await _migrateItemPhotos(uniq, folder, tags);
      // Firebase 업데이트: URL만 남기고 base64 제거
      await db.ref('pending/' + key).update({
        photos: urls,
        imageBase64: urls[0] || null,        // 호환성: 첫 URL
        extraPhotos: urls.slice(1),          // 호환성: 나머지 URL들
        _migratedAt: Date.now(),
      });
      success++;
    } catch (err) {
      console.error('[pending 이전 실패]', key, err);
      failed++;
    }
    done++;
    if (onProgress) onProgress(done, targets.length, 'pending');
  }
  return { migrated: success, failed, total: targets.length };
};

// entries 노드의 base64 사진을 Cloudinary URL로 이전 (4장 정도)
window.migrateEntriesPhotosToCloudinary = async function(onProgress) {
  const all = FB.entries || {};
  const isBase64 = s => typeof s === 'string' && s.startsWith('data:image');
  const targets = Object.entries(all).filter(([, e]) => {
    if (isBase64(e.imageBase64)) return true;
    if (Array.isArray(e.extraPhotos) && e.extraPhotos.some(isBase64)) return true;
    return false;
  });
  let done = 0;
  let success = 0;
  let failed = 0;
  for (const [key, e] of targets) {
    try {
      const allPhotos = [];
      if (e.imageBase64) allPhotos.push(e.imageBase64);
      if (Array.isArray(e.extraPhotos)) e.extraPhotos.forEach(x => { if (x) allPhotos.push(x); });
      const uniq = [...new Set(allPhotos)];
      const encKey = s => (s || '').replace(/[.#$/ \[\]]/g, '_');
      const folder = `designfor/${encKey(e.site || 'unknown')}/_entries`;
      const tags = [encKey(e.site || ''), '_entries', 'migrated'];
      const urls = await _migrateItemPhotos(uniq, folder, tags);
      // entryPhotos 노드에도 보존 (앱이 거기서 사진 읽음 — 기존 마이그레이션 호환)
      if (urls.length > 0) {
        await db.ref('entryPhotos/' + key).set({ photos: urls });
      }
      // entries에서 base64 제거, URL은 메타데이터로 저장
      await db.ref(_entPath(key)).update({
        imageBase64: null,
        extraPhotos: null,
        photoCount: urls.length,
        hasPhoto: urls.length > 0,
        _migratedAt: Date.now(),
      });
      success++;
    } catch (err) {
      console.error('[entries 이전 실패]', key, err);
      failed++;
    }
    done++;
    if (onProgress) onProgress(done, targets.length, 'entries');
  }
  return { migrated: success, failed, total: targets.length };
};

// 통합 실행 함수 (보스용 버튼에서 호출) — 안전·재실행·진행률 표시
window.runFullPhotoMigration = async function(btn) {
  // 권한 확인 — 보스만 실행 가능
  const role = window.AUTH?.role?.();
  if (role !== 'boss') {
    alert('이 작업은 실장만 실행할 수 있어요.');
    return;
  }
  if (window.ensureEntries) window.ensureEntries();
  if (!FB._entriesReady) {
    if (btn) { btn.disabled = true; btn.textContent = '거래 불러오는 중…'; }
    await new Promise(r => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (FB._entriesReady || Date.now() - t0 > 15000) { clearInterval(iv); r(); }
      }, 200);
    });
    if (btn) { btn.disabled = false; }
  }
  // 대상 건수 사전 점검
  const isBase64 = s => typeof s === 'string' && s.startsWith('data:image');
  const pendingTargets = Object.values(FB.pending || {}).filter(p => {
    return isBase64(p.imageBase64) ||
           (Array.isArray(p.extraPhotos) && p.extraPhotos.some(isBase64)) ||
           (Array.isArray(p.photos) && p.photos.some(isBase64));
  }).length;
  const entriesTargets = Object.values(FB.entries || {}).filter(e => {
    return isBase64(e.imageBase64) ||
           (Array.isArray(e.extraPhotos) && e.extraPhotos.some(isBase64));
  }).length;
  const totalTargets = pendingTargets + entriesTargets;

  if (totalTargets === 0) {
    alert('정리할 사진이 없어요. 이미 최적화되어 있습니다.');
    return;
  }

  const ok = await window.uiConfirm(
    `사진 ${totalTargets}건을 Cloudinary로 이전합니다.<br>` +
    `(미정리 ${pendingTargets}건, 거래 ${entriesTargets}건)<br><br>` +
    `약 1~2분 걸릴 수 있어요. 중간에 멈춰도 안전하고,<br>` +
    `버튼을 다시 눌러 이어서 진행할 수 있습니다.<br><br>` +
    `진행할까요?`,
    '진행', false
  );
  if (!ok) return;

  if (btn) { btn.disabled = true; btn.textContent = '준비 중...'; }
  let totalDone = 0;
  let totalSuccess = 0;
  let totalFailed = 0;

  try {
    // 1) pending 먼저 (가장 큰 효과)
    if (pendingTargets > 0) {
      const r1 = await window.migratePendingPhotosToCloudinary((d, t, type) => {
        totalDone = d;
        if (btn) btn.textContent = `미정리 이전 중… ${d}/${t}`;
      });
      totalSuccess += r1.migrated;
      totalFailed += r1.failed;
    }
    // 2) entries (작은 작업)
    if (entriesTargets > 0) {
      const r2 = await window.migrateEntriesPhotosToCloudinary((d, t, type) => {
        if (btn) btn.textContent = `거래 사진 이전 중… ${d}/${t}`;
      });
      totalSuccess += r2.migrated;
      totalFailed += r2.failed;
    }
    if (totalFailed === 0) {
      alert(`✅ 완료!\n\n사진 ${totalSuccess}건을 Cloudinary로 이전했어요.\n앱을 새로고침하면 첫 접속이 훨씬 빨라집니다.`);
    } else {
      alert(`일부 완료\n\n성공: ${totalSuccess}건\n실패: ${totalFailed}건\n\n실패한 항목은 버튼을 다시 눌러 재시도해주세요.`);
    }
  } catch (err) {
    console.error('[마이그레이션 오류]', err);
    alert('오류가 발생했어요. 일부만 처리됐을 수 있습니다.\n버튼을 다시 눌러 이어서 진행하세요.');
  }
  if (btn) {
    btn.disabled = false;
    btn.textContent = '📦 사진 정리 (Cloudinary 이전)';
  }
};


window.migrateEntryPhotos = async function(onProgress) {
  const all = FB.entries || {};
  const keys = Object.keys(all).filter(k => {
    const e = all[k] || {};
    return e.imageBase64 || (Array.isArray(e.extraPhotos) && e.extraPhotos.length);
  });
  let done = 0;
  for (const k of keys) {
    const e = all[k] || {};
    const photos = [];
    if (e.imageBase64) photos.push(e.imageBase64);
    if (Array.isArray(e.extraPhotos)) e.extraPhotos.forEach(p => { if (p) photos.push(p); });
    try {
      if (photos.length) await db.ref('entryPhotos/' + k).set({ photos });
      await db.ref(_entPath(k)).update({ imageBase64: null, extraPhotos: null, photoCount: photos.length, hasPhoto: photos.length > 0 });
    } catch (err) {}
    done++;
    if (onProgress) onProgress(done, keys.length);
  }
  return { migrated: done, total: keys.length };
};

window.runPhotoMigration = async function(btn) {
  if (!window.migrateEntryPhotos) return;
  if (window.ensureEntries) window.ensureEntries();
  if (!FB._entriesReady) {
    if (btn) { btn.disabled = true; btn.textContent = '거래 불러오는 중…'; }
    await new Promise(r => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (FB._entriesReady || Date.now() - t0 > 15000) { clearInterval(iv); r(); }
      }, 200);
    });
    if (btn) btn.disabled = false;
  }
  const all = FB.entries || {};
  const pending = Object.keys(all).filter(k => { const e = all[k] || {}; return e.imageBase64 || (Array.isArray(e.extraPhotos) && e.extraPhotos.length); }).length;
  if (pending === 0) { alert('이미 최적화되어 있어요. 옮길 사진이 없습니다.'); return; }
  if (!(await window.uiConfirm(pending + '건의 거래 사진을 분리합니다. 잠시 걸릴 수 있어요. 진행할까요?', '진행', false))) return;
  if (btn) btn.disabled = true;
  try {
    const r = await window.migrateEntryPhotos((d, t) => { if (btn) btn.textContent = '이전 중… ' + d + '/' + t; });
    alert('완료! ' + r.migrated + '건 정리했습니다. 화면이 한층 빨라집니다.');
  } catch (e) {
    alert('일부만 처리됐을 수 있어요. 버튼을 다시 눌러 이어서 진행하세요.');
  }
  if (btn) { btn.disabled = false; btn.textContent = '⚡ 사진 저장방식 최적화 (1회 실행)'; }
};

// ── 기본 공정 일괄 등록 (신규 현장 등록 시 / 빈 현장 채울 때) ──
window.seedDefaultPhases = async function(siteName) {
  const list = (window.MOCK && window.MOCK.defaultSitePhases) || [];
  if (!list.length) return;
  const procKey = (siteName || '').replace(/[.#$/ \[\]]/g, '_');
  let maxOrder = 0;
  try {
    const snap = await db.ref('procData/' + procKey).once('value');
    Object.values(snap.val() || {}).forEach(p => { if (p && (p.order || 0) > maxOrder) maxOrder = p.order; });
  } catch (e) {}
  const tasks = list.map((name, i) => db.ref('procData/' + procKey).push({
    name, status: 'wait', startDate: null, doneDate: null, order: maxOrder + i + 1,
  }));
  await Promise.all(tasks);
};

// ── 매출·급여 분리 이전 (대표 로그인 시 1회, 멱등) ──
// 예전에 entries 안에 섞여 있던 매출 거래 → revenueEntries, staffData 안의 salary → staffPrivate.
// 여러 경로를 한 번의 update로 보내므로 중간에 끊겨도 반만 옮겨지는 일이 없다(전부 또는 아무것도).
async function _migrateSensitive() {
  if (window.AUTH?.role?.() !== 'boss' || FB._migrating) return;
  if (!FB._costReady || !FB._revReady || !FB._staffPub || !FB._staffPrivReady) return;
  FB._migrating = true;
  try {
    const u = {};
    let nRev = 0, nSal = 0;
    Object.entries(FB._entCost || {}).forEach(([k, e]) => {
      if (e && e.type === 'revenue') { u['revenueEntries/' + k] = e; u['entries/' + k] = null; nRev++; }
    });
    Object.entries(FB._staffPub || {}).forEach(([k, st]) => {
      if (st && st.salary != null) { u['staffPrivate/' + k + '/salary'] = st.salary; u['staffData/' + k + '/salary'] = null; nSal++; }
    });
    if (!nRev && !nSal) return;
    await db.ref().update(u);
    console.info('[보안 이전 완료] 매출 ' + nRev + '건, 급여 ' + nSal + '명');
  } catch (e) {
    console.warn('[보안 이전 실패 — 다음 로그인 때 다시 시도]', e && e.message);
  } finally {
    FB._migrating = false;
  }
}

// 거래가 저장된 위치 (매출은 revenueEntries, 나머지는 entries)
function _entNode(type) { return type === 'revenue' ? 'revenueEntries' : 'entries'; }
function _entPath(key) { return (FB._entRev && FB._entRev[key] ? 'revenueEntries/' : 'entries/') + key; }

// ── Firebase 리스너 초기화 ──
function initFirebase() {
  // 연결 상태
  db.ref('.info/connected').on('value', snap => {
    FB.connected = !!snap.val();
    updateConnStatus();
  });

  // 핵심 데이터 — 실시간 리스너로 한 번만 로드 + 변경 감지
  db.ref('siteInfo').on('value', snap => { FB.sites = snap.val() || {}; FB._sitesReady = true; onDataChange(); });
  db.ref('pending').on('value', snap => { FB.pending = snap.val() || {}; onDataChange(); });

  // 손익 합계 캐시 — 시드돼 있으면 홈 숫자를 전체 entries 없이 즉시 채운다.
  // ⚠️ 자동 시드는 entries가 이미 메모리에 있을 때만(= 추가 다운로드 0). 그 외엔 설정의
  //    "손익 합계 재계산" 버튼으로 1회 시드. 시드 전엔 entries 폴백이라 예전과 동일 동작.
  function _maybeSeedSummary() {
    const seeded = FB._summary && FB._summary.rebuiltAt;
    if (seeded || FB._summarySeeding || FB._summarySeedFailed || !FB._entriesReady) return;
    if (window.AUTH?.role?.() !== 'boss') return;
    FB._summarySeeding = true;
    window.recomputeSummary()
      .then(ok => { if (!ok) FB._summarySeedFailed = true; })
      .finally(() => { FB._summarySeeding = false; });
  }
  // 🔒 매출·급여·합계는 대표(실장/팀장)만 읽을 수 있다. 직원 계정은 해당 노드를 구독하지 않는다.
  const _isBoss = window.AUTH?.role?.() === 'boss';
  if (_isBoss) {
    db.ref('summary').on('value', snap => {
      FB._summary = snap.val() || null;
      FB._summaryReady = true;
      _maybeSeedSummary();
      onDataChange();
    });
  } else {
    FB._summary = null;
    FB._summaryReady = true;
  }

  // 전체 entries — 예전과 동일하게 즉시 로드(회귀 방지). ensureEntries()는 호출부 호환용 별칭.
  // 거래는 두 곳에 나눠 저장한다: entries(매입·AS, 로그인한 모두) / revenueEntries(매출, 대표만).
  // 화면 코드는 예전처럼 FB.entries 하나만 보도록 메모리에서 합쳐 준다.
  function _entriesChanged() {
    if (!FB._costReady || !FB._revReady) return;
    FB.entries = Object.assign({}, FB._entCost || {}, FB._entRev || {});
    FB._entriesReady = true;
    _maybeSeedSummary();
    _migrateSensitive();
    onDataChange();
  }
  db.ref('entries').on('value', snap => { FB._entCost = snap.val() || {}; FB._costReady = true; _entriesChanged(); });
  if (_isBoss) {
    db.ref('revenueEntries').on('value', snap => { FB._entRev = snap.val() || {}; FB._revReady = true; _entriesChanged(); });
  } else {
    FB._entRev = {}; FB._revReady = true;
  }
  FB._entriesLoaded = true;
  window.ensureEntries = function() {};

  // 직원 정보는 staffData(이름·직책 등, 모두) + staffPrivate(급여, 대표만)로 나눠 저장 → 메모리에서 합친다.
  function _staffChanged() {
    const pub = FB._staffPub || {};
    const priv = FB._staffPriv || {};
    const out = {};
    Object.keys(pub).forEach(k => {
      const rec = Object.assign({}, pub[k]);
      if (priv[k] && priv[k].salary != null) rec.salary = priv[k].salary;
      out[k] = rec;
    });
    FB.staffData = out;
    _migrateSensitive();
    onDataChange();
  }
  db.ref('staffData').on('value', snap => { FB._staffPub = snap.val() || {}; _staffChanged(); });
  if (_isBoss) db.ref('staffPrivate').on('value', snap => { FB._staffPriv = snap.val() || {}; FB._staffPrivReady = true; _staffChanged(); });
  db.ref('asData').on('value', snap => { FB.asData = snap.val() || {}; onDataChange(); });
  if (_isBoss) db.ref('fixedCosts').on('value', snap => { FB.fixedCosts = snap.val() || {}; onDataChange(); });
  db.ref('knowhow').on('value', snap => { FB.knowhow = snap.val() || {}; onDataChange(); });
  db.ref('scheduleData').on('value', snap => {
    const next = snap.val() || {};
    const sig = JSON.stringify(next);
    const changed = sig !== FB._schedSig;
    FB.scheduleData = next;
    FB._schedSig = sig;
    if (changed) {
      // 전체 일정을 로컬에 저장 — 다음 접속 때 서버 응답 전에 달력이 바로 그려지도록(구글 캘린더 방식)
      try { localStorage.setItem(SCHEDULE_CACHE_KEY, sig); } catch (e) {}
      // 홈 스냅샷 비교(_lastRenderSig)는 오늘자 일정만 보므로, 다른 날짜 일정이 바뀐 경우를 위해 달력 캐시를 비우고 직접 갱신
      if (typeof _calCache !== 'undefined') _calCache = null;
      const page = window.currentPage;
      if (FB._bootRendered && window.navigate && (page === 'calendar' || page === 'sites' || page === 'siteDetail')) window.navigate(page);
    }
    onDataChange();
  });

  // procData 대량 캐시(_procAll) — 다른 데이터와 병렬로 즉시 로드
  // 공사진행률, 달력 등에서 사용되므로 첫 화면에 바로 필요함
  FB._procAllLoaded = false;
  window.ensureProcAll = function() {
    if (FB._procAllLoaded) return;
    FB._procAllLoaded = true;
    db.ref('procData').once('value').then(snap => {
      FB._procAll = snap.val() || {};
      FB._procAllReady = true;   // 오늘의 브리핑 데이터 로드 완료 신호
      onDataChange();
    });
  };
  // 다른 노드들과 동시에 즉시 시작 (setTimeout 제거 — 진행률/달력 즉시 표시)
  window.ensureProcAll();

  // photoData(사진 — 용량 큼) — 사진 페이지를 열 때만 로드
  FB._photoLoaded = false;
  window.ensurePhotoData = function() {
    if (FB._photoLoaded) return;
    FB._photoLoaded = true;
    db.ref('photoData').once('value').then(snap => {
      FB.photoData = snap.val() || {};
      onDataChange();
    });
  };

  // renderData(고객 렌더링 이미지/PDF) — 현장 상세 페이지를 열 때만 로드
  FB._renderLoaded = false;
  window.ensureRenderData = function() {
    if (FB._renderLoaded) return;
    FB._renderLoaded = true;
    db.ref('renderData').once('value').then(snap => {
      FB.renderData = snap.val() || {};
      onDataChange();
    });
  };
}

let _debounce = null;
function onDataChange() {
  clearTimeout(_debounce);
  _debounce = setTimeout(_flushDataChange, 100);
}
function _flushDataChange() {
  const fb = window.FB || {};
  const coreReady = fb._sitesReady && fb._procAllReady;

  if (!fb._bootRendered) {
    // 캐시도 없어 아직 아무것도 못 그린 상태 — 코어(현장 + 공정) 도착 전엔 대기.
    if (!coreReady) return;
  } else if (fb._cacheBootPending) {
    // 캐시로 먼저 그려둔 상태. entries까지 실제로 다 도착하기 전엔 재계산·재렌더를 미룬다 —
    // 안 그러면 entries가 아직 비어있는 partial 상태로 계산해 화면이 잠깐 비었다가 채워지는
    // "깜빡임"이 생긴다. 캐시 화면을 그대로 둔 채 조용히 기다렸다가 한 번에 맞춰 넣는다.
    if (!(coreReady && fb._entriesReady)) return;
    fb._cacheBootPending = false;
  }

  const snapshot = window.syncMockFromFirebase();   // 항상 실행 (가벼움) — M을 최신 데이터로 유지
  fb._bootRendered = true;
  // 조용한 갱신: 지금 화면(캐시 또는 직전 렌더)과 대시보드 내용이 같으면 다시 그리지 않는다.
  const sig = snapshot ? JSON.stringify(snapshot) : null;
  if (sig !== null && sig === fb._lastRenderSig) return;
  fb._lastRenderSig = sig;
  const page = window.currentPage || 'home';
  if (window.navigate) window.navigate(page);
}

function updateConnStatus() {
  // 연결 상태 표시 (앱에 conn 요소가 있으면 업데이트)
  const connEls = document.querySelectorAll('.conn-status');
  connEls.forEach(el => {
    el.textContent = FB.connected ? '🟢 연결됨' : '🔴 오프라인';
  });
}

// ── /summary 집계 노드 ──────────────────────────────────────────────
// 홈 화면 합계를 전체 entries 순회 없이 즉시 표시하기 위한 비정규화 캐시.
// entries가 유일한 진실 원천 — 로드되면 sync가 entries로 다시 계산해 드리프트를 self-heal 한다.
// 모양: summary/{ total:{revenue,cost,as}, bySite:{<encName>:{revenue,cost,as,name}}, count, rebuiltAt }
function _entryField(type) {
  return type === 'revenue' ? 'revenue' : type === 'as' ? 'as' : 'cost';
}
// 경로별 증감량을 acc에 누적 (수정 시 old/new가 같은 경로를 건드려도 한 번에 합산된다)
function _addSummaryDeltas(entry, sign, acc) {
  const amt = (entry && entry.amount) || 0;
  if (!entry || !entry.site || !amt) return;
  const field = _entryField(entry.type);
  const enc = encKey(entry.site);
  const tp = 'total/' + field;
  const sp = 'bySite/' + enc + '/' + field;
  acc[tp] = (acc[tp] || 0) + sign * amt;
  acc[sp] = (acc[sp] || 0) + sign * amt;
}
// oldE(제거)·newE(추가) 델타를 summary에 반영 — 왕복 1회짜리 단일 update (증분은 서버 측에서 합산)
async function _applyEntrySummary(oldE, newE) {
  if (FB._summarySeedFailed) return;   // 쓰기 권한 없는 환경 — 헛된 왕복 생략(홈은 entries로 계산)
  try {
    const deltas = {};
    _addSummaryDeltas(oldE, -1, deltas);
    _addSummaryDeltas(newE, +1, deltas);
    const cd = (newE ? 1 : 0) - (oldE ? 1 : 0);
    if (cd) deltas['count'] = cd;
    const paths = {};
    Object.keys(deltas).forEach(p => {
      if (deltas[p]) paths[p] = firebase.database.ServerValue.increment(deltas[p]);
    });
    if (newE && newE.site && newE.amount) paths['bySite/' + encKey(newE.site) + '/name'] = newE.site;
    if (Object.keys(paths).length) await db.ref('summary').update(paths);
  } catch (e) {
    console.warn('[summary 갱신 실패 — entries 로드 시 자동 보정됨]', e && e.message);
  }
}
// 전체 entries로 summary를 처음부터 다시 계산 (관리자 버튼 + 최초 자동 시드)
window.recomputeSummary = async function(btn) {
  const role = window.AUTH?.role?.();
  if (btn && role !== 'boss') { alert('이 작업은 실장만 실행할 수 있어요.'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '집계 계산 중…'; }
  try {
    // entries가 이미 메모리에 있으면 재다운로드 없이 그걸로 계산
    const all = FB._entriesReady ? (FB.entries || {}) : Object.assign({}, (await db.ref('entries').once('value')).val() || {}, (await db.ref('revenueEntries').once('value')).val() || {});
    const total = { revenue: 0, cost: 0, as: 0 };
    const bySite = {};
    let count = 0;
    Object.values(all).forEach(e => {
      if (!e) return;
      count++;
      const f = _entryField(e.type);
      const amt = e.amount || 0;
      total[f] += amt;
      if (e.site) {
        const enc = encKey(e.site);
        (bySite[enc] || (bySite[enc] = { revenue: 0, cost: 0, as: 0, name: e.site }))[f] += amt;
      }
    });
    await db.ref('summary').set({ total, bySite, count, rebuiltAt: Date.now() });
    if (btn) alert('✅ 손익 합계를 다시 계산했어요.');
    if (btn) { btn.disabled = false; btn.textContent = '손익 합계 재계산'; }
    return true;
  } catch (e) {
    // 쓰기 권한 없음 등 — 조용히 폴백(홈은 entries로 계산). 자동 재시도는 안 함.
    console.warn('[summary 재계산 실패 — entries 폴백 사용]', e && e.message);
    if (btn) { alert('재계산에 실패했어요. 잠시 후 다시 시도해주세요.'); btn.disabled = false; btn.textContent = '손익 합계 재계산'; }
    return false;
  }
};

// ── 거래 저장 (app.js에서 호출) ──
window.FB_API = {
  // 현장 등록/수정
  async saveSite(data, key = null) {
    if (key) {
      await db.ref('siteInfo/' + key).update(data);
    } else {
      await db.ref('siteInfo').push({ ...data, createdAt: Date.now() });
    }
  },

  // 거래 저장
  async saveEntry(data, key = null) {
    const hasPhotoField = ('imageBase64' in data) || ('extraPhotos' in data);
    const { imageBase64, extraPhotos, ...rest } = data;
    const photos = [];
    if (imageBase64) photos.push(imageBase64);
    if (Array.isArray(extraPhotos)) extraPhotos.forEach(p => { if (p) photos.push(p); });
    if (hasPhotoField) { rest.photoCount = photos.length; rest.hasPhoto = photos.length > 0; }
    // 집계 델타 대상 — 금액/현장/종류가 바뀔 수 있으므로 수정 시 이전 값을 조회한다.
    const newAgg = { type: rest.type, site: rest.site, amount: rest.amount };
    if (key) {
      let oldAgg = null, oldFull = null;
      try {
        const s = await db.ref(_entPath(key)).once('value');
        const o = s.val();
        if (o) { oldFull = o; oldAgg = { type: o.type, site: o.site, amount: o.amount }; }
      } catch (e) {}
      // 종류(매출↔매입)가 바뀌면 저장 위치도 옮겨야 한다 — 한 번의 update로 이동
      const oldNode = _entPath(key).split('/')[0];
      const newNode = _entNode(rest.type != null ? rest.type : (oldFull && oldFull.type));
      const writeEntry = (oldNode !== newNode && oldFull)
        ? db.ref().update({ [newNode + '/' + key]: Object.assign({}, oldFull, rest), [oldNode + '/' + key]: null })
        : db.ref(_entPath(key)).update(rest);
      // 서로 의존하지 않는 쓰기는 동시에 보낸다 — 순차 대기하면 왕복 시간이 그대로 쌓인다
      await Promise.all([
        writeEntry,
        hasPhotoField
          ? (photos.length ? db.ref('entryPhotos/' + key).set({ photos }) : db.ref('entryPhotos/' + key).remove())
          : null,
        _applyEntrySummary(oldAgg, newAgg),
      ]);
    } else {
      const ref = db.ref(_entNode(rest.type)).push();
      await Promise.all([
        ref.set({ ...rest, createdAt: Date.now() }),
        photos.length ? db.ref('entryPhotos/' + ref.key).set({ photos }) : null,
        _applyEntrySummary(null, newAgg),
      ]);
    }
  },

  // 거래 삭제
  async deleteEntry(key) {
    let oldAgg = null;
    try {
      const s = await db.ref(_entPath(key)).once('value');
      const o = s.val();
      if (o) oldAgg = { type: o.type, site: o.site, amount: o.amount };
    } catch (e) {}
    await db.ref(_entPath(key)).remove();
    db.ref('entryPhotos/' + key).remove();
    await _applyEntrySummary(oldAgg, null);
  },

  // 빠른기록 저장
  async savePending(data) {
    await db.ref('pending').push({ ...data, createdAt: Date.now(), status: 'temp' });
  },

  // 미정리 완료처리
  async completePending(key, updates, allocations) {
    const batch = [];
    batch.push(db.ref('pending/' + key).update({
      ...updates, status: 'done', completedAt: Date.now()
    }));
    const _pend = FB.pending[key] || {};
    const _pendPhotos = [];
    if (_pend.imageBase64) _pendPhotos.push(_pend.imageBase64);
    if (Array.isArray(_pend.extraPhotos)) _pend.extraPhotos.forEach(p => { if (p) _pendPhotos.push(p); });
    allocations.forEach(a => {
      const ref = db.ref(_entNode(updates.type)).push();
      batch.push(ref.set({
        type: updates.type, site: a.site, amount: a.amount,
        date: _pend.date || toToday(),
        process: updates.process || '',
        writer: _pend.writer || '',
        fromPending: key,
        photoCount: _pendPhotos.length,
        hasPhoto: _pendPhotos.length > 0,
        createdAt: Date.now(),
      }));
      if (_pendPhotos.length) batch.push(db.ref('entryPhotos/' + ref.key).set({ photos: _pendPhotos }));
    });
    await Promise.all(batch);
    for (const a of allocations) {
      await _applyEntrySummary(null, { type: updates.type, site: a.site, amount: a.amount });
    }
  },

  // AS 저장
  async saveAs(data, key = null) {
    if (key) {
      await db.ref('asData/' + key).update(data);
    } else {
      await db.ref('asData').push({ ...data, done: false, createdAt: Date.now() });
    }
  },

  // AS 완료
  async completeAs(key) {
    await db.ref('asData/' + key).update({ done: true, doneAt: Date.now() });
  },

  // AS 삭제
  async deleteAs(key) {
    await db.ref('asData/' + key).remove();
  },

  // 고정비 저장
  async saveFixedCosts(ym, data) {
    await db.ref('fixedCosts/' + encKey(ym)).set(data);
  },

  // 대표 로그인 계정 저장 (신규 생성 · 이름/PIN 변경 공용)


  // 직원 저장
  // 급여(salary)는 대표만 읽을 수 있는 staffPrivate에, 나머지는 staffData에 나눠 저장
  async saveStaff(data, key = null) {
    const { salary, ...pub } = data;
    const hasSalary = ('salary' in data);
    if (key) {
      const u = {};
      Object.keys(pub).forEach(f => { u['staffData/' + key + '/' + f] = pub[f]; });
      u['staffData/' + key + '/salary'] = null;   // 예전 위치에 남은 급여 제거
      if (hasSalary) u['staffPrivate/' + key + '/salary'] = salary == null ? null : salary;
      await db.ref().update(u);
    } else {
      const ref = db.ref('staffData').push();
      const u = {};
      u['staffData/' + ref.key] = pub;
      if (hasSalary && salary != null) u['staffPrivate/' + ref.key + '/salary'] = salary;
      await db.ref().update(u);
    }
  },

  // 노하우 저장
  async saveKnowhow(data, key = null) {
    if (key) {
      await db.ref('knowhow/' + key).update(data);
    } else {
      await db.ref('knowhow').push({ ...data, createdAt: Date.now() });
    }
  },

  // 일정 저장
  async saveSchedule(data, key = null) {
    if (key) {
      await db.ref('scheduleData/' + key).update(data);
    } else {
      await db.ref('scheduleData').push({ ...data, createdAt: Date.now() });
    }
  },

  // 일정 삭제
  async deleteSchedule(key) {
    await db.ref('scheduleData/' + key).remove();
  },

  // 현장명 일괄 변경 — 이름이 복사된 모든 노드를 한 번의 원자적 update로 교체
  async renameSite(oldName, newName, siteKey) {
    oldName = (oldName || '').trim();
    newName = (newName || '').trim();
    if (!newName || oldName === newName) return;

    // 전체 entries가 필요 — 로드 대기
    if (window.ensureEntries) window.ensureEntries();
    if (!FB._entriesReady) {
      await new Promise(r => {
        const t0 = Date.now();
        const iv = setInterval(() => {
          if (FB._entriesReady || Date.now() - t0 > 15000) { clearInterval(iv); r(); }
        }, 200);
      });
    }

    const oldKey = encKey(oldName), newKey = encKey(newName);
    const updates = {};

    // siteInfo 정본
    if (!siteKey) {
      const found = Object.entries(FB.sites || {}).find(([, s]) => s && s.name === oldName);
      siteKey = found ? found[0] : null;
    }
    if (siteKey) updates['siteInfo/' + siteKey + '/name'] = newName;

    // 필드에 site 문자열이 복사된 노드들
    Object.entries(FB.entries || {}).forEach(([k, e]) => {
      if (e && e.site === oldName) updates[_entPath(k) + '/site'] = newName;
    });
    Object.entries(FB.pending || {}).forEach(([k, p]) => {
      if (!p) return;
      if (p.site === oldName) updates['pending/' + k + '/site'] = newName;
      (p.allocations || []).forEach((a, i) => {
        if (a && a.site === oldName) updates['pending/' + k + '/allocations/' + i + '/site'] = newName;
      });
    });
    Object.entries(FB.scheduleData || {}).forEach(([k, s]) => {
      if (s && s.site === oldName) updates['scheduleData/' + k + '/site'] = newName;
    });
    Object.entries(FB.asData || {}).forEach(([k, a]) => {
      if (a && a.site === oldName) updates['asData/' + k + '/site'] = newName;
    });

    // 인코딩 키가 바뀌면 노드 자체를 이동 (procData / photoData / renderData / summary.bySite)
    if (oldKey !== newKey) {
      const moveNode = async root => {
        const snap = await db.ref(root + '/' + oldKey).once('value');
        const val = snap.val();
        if (val != null) { updates[root + '/' + newKey] = val; updates[root + '/' + oldKey] = null; }
      };
      await moveNode('procData');
      await moveNode('photoData');
      await moveNode('renderData');
      if (window.AUTH?.role?.() === 'boss') {   // 합계(summary)는 대표만 읽을 수 있다
        const sSnap = await db.ref('summary/bySite/' + oldKey).once('value');
        const sVal = sSnap.val();
        if (sVal != null) {
          updates['summary/bySite/' + newKey] = { ...sVal, name: newName };
          updates['summary/bySite/' + oldKey] = null;
        }
      }
    } else if (FB._summary && FB._summary.bySite && FB._summary.bySite[newKey]) {
      updates['summary/bySite/' + newKey + '/name'] = newName;
    }

    if (Object.keys(updates).length > 0) await db.ref('/').update(updates);
  },

  // 공정 데이터
  async getProc(siteName) {
    const snap = await db.ref('procData/' + encKey(siteName)).once('value');
    return snap.val() || {};
  },

  async saveProc(siteName, updates) {
    await db.ref('procData/' + encKey(siteName)).update(updates);
  },

  async deleteProcPhase(siteName, phaseKey) {
    await db.ref('procData/' + encKey(siteName) + '/' + phaseKey).remove();
  },
};

// 로그인 폼 처리 (Firebase Authentication)
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idInput = document.getElementById('login-name');
    const pwInput = document.getElementById('login-pw');
    const errEl = document.getElementById('login-error');
    const btn = form.querySelector('button[type=submit]');
    if (errEl) errEl.textContent = '';

    const id = idInput.value.trim();
    const pw = pwInput.value;
    if (!id || !pw) { if (errEl) errEl.textContent = '이름(또는 이메일)과 비밀번호를 입력해주세요.'; return; }

    if (btn) { btn.disabled = true; btn.textContent = '확인 중...'; }
    try {
      await AUTH.login(id, pw);
      location.reload();   // 깨끗한 상태로 앱 시작 (로그인된 세션으로 리스너가 열린다)
    } catch (err) {
      if (errEl) errEl.textContent = err.message || '로그인에 실패했어요.';
      pwInput.value = '';
      if (btn) { btn.disabled = false; btn.textContent = '로그인'; }
    }
  });
});

// 전체 일정(scheduleData) 로컬 캐시 — 달력·현장 일정이 서버 응답을 기다리지 않고 켜자마자 뜨게 한다.
// 서버 값이 도착하면 scheduleData 리스너가 덮어쓰고, 달라진 경우에만 화면을 다시 그린다.
const SCHEDULE_CACHE_KEY = 'mf_schedule_v1';
function _hydrateScheduleCache() {
  try {
    const raw = localStorage.getItem(SCHEDULE_CACHE_KEY);
    if (!raw) return;
    const cached = JSON.parse(raw);
    if (cached && typeof cached === 'object') {
      window.FB.scheduleData = cached;
      window.FB._schedSig = raw;
    }
  } catch (e) {
    try { localStorage.removeItem(SCHEDULE_CACHE_KEY); } catch (e2) {}
  }
}

// 앱 초기화 시 Firebase 시작
const _origBootAuth = window.bootAuth;
window.bootAuth = function() {
  const result = _origBootAuth ? _origBootAuth() : false;
  if (result) {
    try {
      const snap = JSON.parse(localStorage.getItem('mf_snapshot') || 'null');
      // 구글 캘린더처럼: 캐시가 있으면 며칠 지났어도 일단 그대로 보여주고 뒤에서 조용히 갱신한다.
      // 앱 버전이 바뀌어 스키마가 어긋난 옛 캐시만 걸러내는 아주 넉넉한 안전판(30일).
      const MAX_CACHE_AGE = 30 * 24 * 60 * 60 * 1000;
      const isUsable = snap && snap._cachedAt && (Date.now() - snap._cachedAt < MAX_CACHE_AGE);
      if (isUsable && window.MOCK) {
        const cachedAt = snap._cachedAt;
        delete snap._cachedAt;
        const { _procAllTrim, _todaySchedules, ...mockFields } = snap;
        Object.assign(window.MOCK, mockFields);
        if (_procAllTrim) window.FB._procAll = Object.assign({}, window.FB._procAll, _procAllTrim);
        if (_todaySchedules) window.FB.scheduleData = Object.assign({}, window.FB.scheduleData, _todaySchedules);
        _hydrateScheduleCache();
        // 이후 실제 데이터가 캐시와 똑같으면 재렌더를 건너뛰도록(조용한 갱신) 시그니처를 미리 심어둔다.
        // entries까지 실제로 다 도착하기 전엔 _flushDataChange가 재계산을 보류한다(_cacheBootPending).
        window.FB._bootRendered = true;
        window.FB._cacheBootPending = true;
        window.FB._lastRenderSig = JSON.stringify(snap);
        if (window.navigate) window.navigate(window.currentPage || 'home');
        if (window.hideLanding) window.hideLanding(true, true);   // 캐시로 이미 그렸으니 로딩 화면은 즉시(대기 없이) 종료
        if (window._cacheDebug) {
          const ageMin = Math.round((Date.now() - cachedAt) / 60000);
          console.log(`[캐시 복원] ${ageMin}분 전 데이터로 즉시 표시`);
        }
      } else if (snap && !isUsable) {
        // 너무 오래돼 스키마가 다를 수 있는 캐시만 삭제
        try { localStorage.removeItem('mf_snapshot'); } catch(e2) {}
      }
    } catch (e) {
      console.warn('[캐시 복원 실패]', e.message);
    }
    _hydrateScheduleCache();   // 홈 스냅샷 캐시가 없거나 만료돼도 전체 일정 캐시는 복원
    // 로그인이 실제로 유효할 때만 DB 연결 시작 (규칙이 로그인 필수라 미로그인 상태로는 읽을 수 없다)
    AUTH.whenReady().then(user => {
      if (user && user.uid === AUTH.uid()) { initFirebase(); }
      else { AUTH.logout().then(() => location.reload()); }
    });
  }
  return result;
};
