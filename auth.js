// 머니플로우 — Firebase Authentication 로그인
// 흐름: 이메일/비밀번호 로그인 → roles/{uid} 에서 역할(boss|staff) 확인 → 앱 시작
// 보안은 DB 규칙(database.rules.json)이 책임진다. 여기 저장한 세션(localStorage)은 화면 표시용 캐시일 뿐이다.

const AUTH_KEY = 'mf_auth_v2';
const LEGACY_KEYS = ['mf_auth_v1'];          // 예전 PIN 로그인 세션 — 발견하면 지운다
const CACHE_KEYS = ['mf_snapshot', 'mf_schedule_v1'];   // 로그아웃 때 함께 비울 개인 데이터 캐시

// 직원은 이름만 입력해도 로그인되도록 이름 → 로그인 ID 매핑 (가짜 도메인, 실제 메일 아님)
// 새 직원을 추가하면 Firebase 콘솔에서 계정을 만들고 여기에도 한 줄 추가한다.
const STAFF_LOGIN_ID = {
  '김덕수': 'kimdeoksu@staff.designfor.local',
  '조덕래': 'jodeoraeh@staff.designfor.local',
};

// 권한 매트릭스 — true = 볼 수 있음
const ROLE_PERMS = {
  boss:  { fixedCost: true,  staffSalary: true,  tax: true,  top3: true,  finalProfit: true,  allSites: true, staffMgmt: true,  csvExport: true,  revenue: true  },
  staff: { fixedCost: false, staffSalary: false, tax: false, top3: false, finalProfit: false, allSites: true, staffMgmt: false, csvExport: false, revenue: false },
};

// 표시용 호칭 (대표 권한 = 실장·팀장)
const ROLE_LABEL = { boss: '실장', staff: '대리' };

// auth.js 는 firebase.js(initializeApp)보다 먼저 로드되므로, 실제로 쓸 때 꺼낸다.
const _authSvc = () => firebase.auth();

function _readSession() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { return null; }
}

window.AUTH = {
  current() { return _readSession(); },
  can(perm) {
    const s = this.current();
    if (!s) return false;
    return ROLE_PERMS[s.role || 'staff']?.[perm] ?? false;
  },
  role() { return this.current()?.role || 'staff'; },
  uid() { return this.current()?.uid || null; },

  // 화면에 보이는 직함 — 대표 권한은 roles 노드의 title(예: 실장/팀장), 직원은 staffData의 직책
  roleLabel() {
    const s = this.current();
    if (!s) return '';
    if (s.title) return s.title;
    if (s.role !== 'boss') {
      const pos = this._staffPosition(s.name);
      if (pos) return pos;
    }
    return ROLE_LABEL[s.role] || '대리';
  },
  _staffPosition(name) {
    if (!name) return '';
    const rec = Object.values(window.FB?.staffData || {}).find(r => r && r.name === name && !r.resignDate);
    return (rec && rec.position) || '';
  },
  // 작성자 표기 — '김영애 실장' 형태. 저장할 때 writer 로 기록된다.
  inputterLabel() {
    const s = this.current();
    if (!s || !s.name) return '';
    const rl = this.roleLabel();
    return rl ? `${s.name} ${rl}` : s.name;
  },

  // 입력값(이름 또는 이메일) → 로그인 이메일
  resolveLoginId(input) {
    const v = (input || '').trim();
    if (!v) return '';
    if (v.includes('@')) return v;
    return STAFF_LOGIN_ID[v] || '';
  },

  // 로그인: 성공하면 세션 객체, 실패하면 Error(message는 사용자에게 그대로 보여줄 한국어)
  async login(input, password) {
    const email = this.resolveLoginId(input);
    if (!email) throw new Error('이름 또는 이메일을 확인해주세요.');
    let cred;
    try {
      cred = await _authSvc().signInWithEmailAndPassword(email, password);
    } catch (e) {
      const code = (e && e.code) || '';
      if (code === 'auth/too-many-requests') throw new Error('시도가 너무 많아요. 잠시 후 다시 해주세요.');
      if (code === 'auth/network-request-failed') throw new Error('인터넷 연결을 확인해주세요.');
      const WRONG = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/invalid-login-credentials'];
      if (WRONG.includes(code)) throw new Error('이름(이메일) 또는 비밀번호가 올바르지 않아요.');
      // 그 외는 비밀번호 문제가 아니라 설정 문제 — 원인을 알 수 있게 코드를 보여준다
      throw new Error('로그인 설정 오류예요. 담당자에게 알려주세요. (' + code + ')');
    }
    const session = await this._loadSession(cred.user);
    if (!session) {
      await _authSvc().signOut();
      throw new Error('이 계정은 앱 사용 권한이 등록되지 않았어요. 실장님께 문의해주세요.');
    }
    return session;
  },

  // roles/{uid} 를 읽어 세션 생성·저장 (없으면 null)
  async _loadSession(user) {
    let role;
    try {
      role = (await firebase.database().ref('roles/' + user.uid).once('value')).val();
    } catch (e) {
      return null;
    }
    if (!role || (role.role !== 'boss' && role.role !== 'staff')) return null;
    const session = {
      uid: user.uid,
      email: user.email || '',
      name: role.name || (user.email || '').split('@')[0],
      role: role.role,
      title: role.title || '',
      loggedAt: Date.now(),
    };
    localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    return session;
  },

  async logout() {
    try { await _authSvc().signOut(); } catch (e) {}
    try {
      localStorage.removeItem(AUTH_KEY);
      LEGACY_KEYS.concat(CACHE_KEYS).forEach(k => localStorage.removeItem(k));
    } catch (e) {}
  },

  // Firebase 가 저장된 로그인을 복원할 때까지 기다린다 → user 또는 null
  whenReady() {
    return new Promise(resolve => {
      const off = _authSvc().onAuthStateChanged(user => { off(); resolve(user); });
    });
  },
};

// 예전 PIN 세션·캐시가 남아 있으면 제거 (옛 방식으로는 더 이상 들어올 수 없음)
try { LEGACY_KEYS.forEach(k => localStorage.removeItem(k)); } catch (e) {}

function bootAuth() {
  const session = AUTH.current();
  const loginEl = document.getElementById('login-screen');
  const appEl = document.getElementById('app');
  const tabbar = document.getElementById('tabbar');

  if (session) {
    loginEl.style.display = 'none';
    appEl.style.display = 'block';
    tabbar.style.display = 'flex';
    if (window.MOCK) {
      window.MOCK.user = session.name;
      window.MOCK.role = AUTH.roleLabel();
    }
    return true;
  }

  loginEl.style.display = 'flex';
  appEl.style.display = 'none';
  tabbar.style.display = 'none';
  return false;
}
