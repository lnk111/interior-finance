/**
 * 머니플로우 → 구글 캘린더 동기화 (Google Apps Script)
 *
 * 앱의 직접 등록 일정(scheduleData)과 현장 공정(procData)을 전용 캘린더에 반영한다.
 * 방향은 앱 → 구글 한 방향이며, Firebase는 읽기만 한다.
 * 이 스크립트가 만든 일정(mfId 태그)만 수정/삭제하고, 직접 넣은 일정은 건드리지 않는다.
 *
 * 설치: script.google.com 새 프로젝트에 전체 붙여넣기 → setup 함수를 한 번 실행.
 */
var CONFIG = {
  DB_URL: 'https://design-for-money-flow-default-rtdb.firebaseio.com',
  CALENDAR_NAME: '디자인포 현장일정',
  TIME_ZONE: 'Asia/Seoul',
  PAST_DAYS: 60,      // 이 기간보다 오래된 일정은 새로 만들지 않는다
  FUTURE_DAYS: 365,
  EVERY_MINUTES: 5,
};

// 현장별 색 (구글 일정 색 번호). 앱 달력처럼 현장 등록순으로 돌려 쓴다.
// 파랑, 빨강, 초록, 주황, 보라, 노랑, 청록, 분홍, 연두, 연보라
var SITE_COLORS = ['9', '11', '10', '6', '3', '5', '7', '4', '2', '1'];
var NO_SITE_COLOR = '8';   // 현장이 없는 일정은 회색

/** 최초 1회 실행: 캘린더 생성 + 자동 실행 등록 + 첫 동기화 */
function setup() {
  if (Session.getScriptTimeZone() !== CONFIG.TIME_ZONE) {
    throw new Error('프로젝트 설정에서 시간대를 ' + CONFIG.TIME_ZONE + ' 로 바꾼 뒤 다시 실행하세요.');
  }
  var cal = getCalendar_();

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncAll') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncAll').timeBased().everyMinutes(CONFIG.EVERY_MINUTES).create();

  syncAll();
  Logger.log('캘린더 ID: ' + cal.getId());
}

function syncAll() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;   // 이전 실행이 아직 도는 중
  try {
    // 읽기에 실패하면 여기서 예외로 끝난다 — 빈 데이터로 착각해 지우는 일이 없도록
    var sites = fetchNode_('siteInfo');
    var schedules = fetchNode_('scheduleData') || {};
    var procs = fetchNode_('procData') || {};
    if (!sites) throw new Error('현장 데이터가 비어 있어 동기화를 건너뜁니다.');

    var from = addDays_(today_(), -CONFIG.PAST_DAYS);
    var to = addDays_(today_(), CONFIG.FUTURE_DAYS);
    var wanted = buildWanted_(sites, schedules, procs, from, to);
    applyToCalendar_(getCalendar_(), wanted, from, to);
  } finally {
    lock.releaseLock();
  }
}

// ── 앱 데이터 → 만들어야 할 일정 목록 ────────────────────────────
function buildWanted_(sites, schedules, procs, from, to) {
  var wanted = {};
  var todayStr = format_(today_());
  var fromStr = format_(from);
  var toStr = format_(to);
  var colors = siteColorMap_(sites);

  function add(id, ev) {
    if (ev.end < fromStr || ev.start > toStr) return;
    wanted[id] = ev;
  }

  Object.keys(schedules).forEach(function (key) {
    var sc = schedules[key];
    if (!sc || !isDate_(sc.date)) return;
    var end = isDate_(sc.endDate) && sc.endDate > sc.date ? sc.endDate : sc.date;
    var timed = !!sc.time && end === sc.date;
    var title = (sc.title || '(제목 없음)') + (sc.site ? ' · ' + sc.site : '');
    if (sc.time && !timed) title = sc.time + ' ' + title;   // 여러 날 일정의 시간은 제목에 표시

    var lines = [];
    if (sc.memo) lines.push(sc.memo);
    if (sc.attendees && sc.attendees.length) lines.push('참석자: ' + sc.attendees.join(', '));

    add('sch:' + key, {
      title: title, start: sc.date, end: end,
      time: timed ? sc.time : '', description: lines.join('\n'),
      color: colors[sc.site] || NO_SITE_COLOR,
    });
  });

  Object.keys(sites).forEach(function (siteKey) {
    var site = sites[siteKey];
    if (!site || !site.name) return;
    var isAs = site.status === 'as' || site.status === 'AS관리';
    var procKey = site.name.replace(/[.#$\/ \[\]]/g, '_');   // 앱의 encKey와 동일
    var phases = procs[procKey] || {};

    Object.keys(phases).forEach(function (phaseKey) {
      var ph = phases[phaseKey];
      if (!ph) return;
      var start = ph.startDate || ph.doneDate;
      var end = ph.doneDate || ph.startDate;
      if (!isDate_(start) || !isDate_(end)) return;
      if (isAs && end > todayStr) end = todayStr;   // 앱과 동일: AS 현장은 오늘까지만 표시
      if (end < start) return;

      add('proc:' + procKey + ':' + phaseKey, {
        title: (ph.name || '공정') + ' · ' + site.name,
        start: start, end: end, time: '', description: '',
        color: colors[site.name],
      });
    });
  });

  return wanted;
}

// 현장명 → 색. 등록순(createdAt 오름차순) 배정이라 같은 현장은 늘 같은 색이다.
function siteColorMap_(sites) {
  var map = {};
  var count = 0;
  Object.keys(sites)
    .map(function (key) { return sites[key]; })
    .filter(function (s) { return s && s.name; })
    .sort(function (a, b) {
      return (a.createdAt || a._createdAt || 0) - (b.createdAt || b._createdAt || 0);
    })
    .forEach(function (s) {
      if (!map[s.name]) map[s.name] = SITE_COLORS[count++ % SITE_COLORS.length];
    });
  return map;
}

// ── 캘린더를 목록에 맞추기 ────────────────────────────────────
function applyToCalendar_(cal, wanted, from, to) {
  var kept = {};
  cal.getEvents(from, addDays_(to, 1)).forEach(function (event) {
    var id = event.getTag('mfId');
    if (!id) return;   // 직접 만든 일정은 그대로 둔다
    var ev = wanted[id];
    if (!ev || kept[id] || event.getTag('mfHash') !== hash_(ev)) {
      event.deleteEvent();   // 앱에서 삭제/변경됨 또는 중복
      return;
    }
    kept[id] = true;
    if (event.getColor() !== ev.color) {   // 색만 다르면 다시 만들지 않고 칠한다
      event.setColor(ev.color);
      Utilities.sleep(150);
    }
  });

  Object.keys(wanted).forEach(function (id) {
    if (kept[id]) return;
    createEvent_(cal, id, wanted[id]);
    Utilities.sleep(150);   // 짧은 시간에 너무 많이 만들면 구글이 거절한다
  });
}

function createEvent_(cal, id, ev) {
  var options = { description: ev.description };
  var event;
  if (ev.time) {
    var hm = ev.time.split(':');
    var begin = parse_(ev.start);
    begin.setHours(Number(hm[0]), Number(hm[1]), 0, 0);
    var finish = new Date(begin.getTime() + 60 * 60 * 1000);
    event = cal.createEvent(ev.title, begin, finish, options);
  } else if (ev.start === ev.end) {
    event = cal.createAllDayEvent(ev.title, parse_(ev.start), options);
  } else {
    // 종일 일정의 종료일은 "다음 날"로 지정해야 마지막 날까지 표시된다
    event = cal.createAllDayEvent(ev.title, parse_(ev.start), addDays_(parse_(ev.end), 1), options);
  }
  event.setTag('mfId', id);
  event.setTag('mfHash', hash_(ev));
  event.setColor(ev.color);
}

// ── 보조 함수 ──────────────────────────────────────────────
function getCalendar_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CALENDAR_ID');
  if (id) {
    var saved = CalendarApp.getCalendarById(id);
    if (saved) return saved;
  }
  var found = CalendarApp.getOwnedCalendarsByName(CONFIG.CALENDAR_NAME);
  var cal = found.length ? found[0]
    : CalendarApp.createCalendar(CONFIG.CALENDAR_NAME, { timeZone: CONFIG.TIME_ZONE });
  props.setProperty('CALENDAR_ID', cal.getId());
  return cal;
}

function fetchNode_(node) {
  var res = UrlFetchApp.fetch(CONFIG.DB_URL + '/' + node + '.json', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error(node + ' 읽기 실패 (HTTP ' + res.getResponseCode() + ')');
  }
  return JSON.parse(res.getContentText());
}

function hash_(ev) {
  var text = [ev.title, ev.start, ev.end, ev.time, ev.description].join('|');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function isDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
function parse_(s) { var p = s.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
function format_(d) { return Utilities.formatDate(d, CONFIG.TIME_ZONE, 'yyyy-MM-dd'); }
function today_() { return parse_(format_(new Date())); }
function addDays_(d, n) { var r = new Date(d.getTime()); r.setDate(r.getDate() + n); return r; }
