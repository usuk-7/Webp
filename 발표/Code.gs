/**
 * ============================================================
 *  언제모여 — 조모임 시간 맞추기 (서버 코드)
 *
 *  - 데이터는 구글 스프레드시트 1개에 저장 (처음 실행할 때 자동 생성)
 *  - 처음 한 번은 편집기에서 setup() 을 실행해 권한을 승인해 주세요
 * ============================================================
 */

// ---- 시트 구조 --------------------------------------------------------
// 텍스트(제목·닉네임·코멘트)는 JSON 문자열로 저장한다.
// → "=" 으로 시작하는 입력이 시트에서 수식으로 바뀌는 문제를 막기 위함
const SHEET_DEFS = [
  { name: 'rooms',     header: ['id', 'title', 'dates', 'startHour', 'endHour', 'anonCount', 'createdAt', 'ownerPid'] },
  { name: 'responses', header: ['roomId', 'pid', 'name', 'slots', 'updatedAt'] },
  { name: 'comments',  header: ['roomId', 'cid', 'pid', 'name', 'text', 'createdAt'] },
];

// ---- 입력 제한 --------------------------------------------------------
const LIMIT = { TITLE: 40, NAME: 12, COMMENT: 200, MAX_DAYS: 7 };
const CACHE_SEC = 600; // 방 데이터 캐시 유지 시간(초)


/* ============================================================
 *  웹 앱 진입점
 * ============================================================ */
function doGet(e) {
  const params = (e && e.parameter) || {};

  // ?room= 값은 영문·숫자만 남긴다 (템플릿에 넣을 때 스크립트 삽입 방지)
  const roomId = String(params.room || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);

  // GAS 화면은 iframe 안에서 돌아가서 window.location 으로 URL을 읽을 수 없음
  // → 서버에서 읽은 값을 템플릿 변수로 넘겨준다
  const tpl = HtmlService.createTemplateFromFile('index');
  tpl.roomId = roomId;
  tpl.baseUrl = ScriptApp.getService().getUrl() || '';

  return tpl.evaluate()
    .setTitle('언제모여 · 조모임 시간 맞추기')
    // 이 메타 태그가 없으면 폰에서 화면이 PC 크기로 축소돼 보임
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/**
 * 시트를 손으로 고친 뒤 편집기에서 실행: 캐시를 모두 무효화해 바로 반영되게 함
 * (캐시 키에 버전 번호를 붙여 두고, 버전을 올려서 이전 캐시를 안 쓰게 하는 방식)
 */
function resetCache() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('CACHE_VER', String(Number(props.getProperty('CACHE_VER') || 0) + 1));
  Logger.log('캐시를 비웠어요. 이제 시트 내용이 바로 반영돼요.');
}

function cacheKey_(roomId) {
  return 'room:' + (PropertiesService.getScriptProperties().getProperty('CACHE_VER') || 0) + ':' + roomId;
}

/** 최초 1회 편집기에서 실행: 데이터 시트 생성 + 권한 승인 (다시 실행하면 머리글만 최신으로 맞춤) */
function setup() {
  const ss = getDb_();
  SHEET_DEFS.forEach(function (def) {
    ss.getSheetByName(def.name).getRange(1, 1, 1, def.header.length).setValues([def.header]).setFontWeight('bold');
  });
  Logger.log('데이터 시트: ' + ss.getUrl());
}


/* ============================================================
 *  클라이언트(google.script.run)에서 호출하는 함수
 * ============================================================ */

/** 방 만들기 → { roomId, url }. 만든 기기(pid)가 방장이 된다 */
function createRoom(input, pid) {
  input = input || {};
  pid = cleanPid_(pid);
  const title = cleanText_(input.title, LIMIT.TITLE) || '조모임';
  const dates = cleanDates_(input.dates);
  const startHour = Number(input.startHour);
  const endHour = Number(input.endHour);
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour) ||
      startHour < 0 || endHour > 24 || startHour >= endHour) {
    throw new Error('시간 범위를 다시 확인해 주세요.');
  }

  return withLock_(function () {
    const sh = sheet_('rooms');
    let id;
    do { id = randomId_(8); } while (findRow_(sh, id)); // 중복 ID 방지
    sh.appendRow([id, JSON.stringify(title), JSON.stringify(dates), startHour, endHour, 0, Date.now(), pid]);
    return { roomId: id, url: roomUrl_(id) };
  });
}

/** 방 정보 + 응답 + 코멘트 조회 (5초마다 호출됨 → 캐시 사용) */
function getRoom(roomId, pid) {
  const raw = loadRoom_(cleanId_(roomId), false);
  if (!raw) return { notFound: true };
  return toView_(raw, cleanPid_(pid, true));
}

/** 입장: 닉네임이 비어 있으면 '익명 N' 자동 부여 */
function joinRoom(roomId, pid, name) {
  roomId = cleanId_(roomId);
  pid = cleanPid_(pid);
  name = cleanText_(name, LIMIT.NAME);

  return withLock_(function () {
    const roomsSh = sheet_('rooms');
    const roomRow = findRow_(roomsSh, roomId);
    if (!roomRow) throw new Error('방을 찾을 수 없어요.');

    const resSh = sheet_('responses');
    if (!findResponse_(resSh, roomId, pid)) {   // 이미 입장한 기기면 그대로 둠
      if (!name) {
        // 방마다 익명 번호를 1, 2, 3… 순서로 증가
        const cell = roomsSh.getRange(roomRow, 6);
        const n = Number(cell.getValue() || 0) + 1;
        cell.setValue(n);
        name = '익명 ' + n;
      }
      resSh.appendRow([roomId, pid, JSON.stringify(name), '[]', Date.now()]);
    }
    return toView_(loadRoom_(roomId, true), pid);
  });
}

/** 내 가능 시간 저장. slots = 칸 번호 배열 (날짜순 × 30분 칸) */
function saveSlots(roomId, pid, slots) {
  roomId = cleanId_(roomId);
  pid = cleanPid_(pid);

  return withLock_(function () {
    const raw = loadRoom_(roomId, true);
    if (!raw) throw new Error('방을 찾을 수 없어요.');

    // 범위를 벗어난 칸 번호·중복 제거
    const max = raw.room.dates.length * (raw.room.endHour - raw.room.startHour) * 2;
    const list = Array.isArray(slots) ? slots : [];
    const clean = Array.from(new Set(list.map(Number)))
      .filter(function (n) { return Number.isInteger(n) && n >= 0 && n < max; })
      .sort(function (a, b) { return a - b; });

    const sh = sheet_('responses');
    const found = findResponse_(sh, roomId, pid);
    if (!found) throw new Error('먼저 입장해 주세요.');
    sh.getRange(found.row, 4, 1, 2).setValues([[JSON.stringify(clean), Date.now()]]);

    return toView_(loadRoom_(roomId, true), pid);
  });
}

/** 코멘트 남기기 */
function addComment(roomId, pid, text) {
  roomId = cleanId_(roomId);
  pid = cleanPid_(pid);
  text = cleanMultiline_(text, LIMIT.COMMENT);
  if (!text) throw new Error('내용을 입력해 주세요.');

  return withLock_(function () {
    const found = findResponse_(sheet_('responses'), roomId, pid);
    if (!found) throw new Error('먼저 입장해 주세요.');
    const name = parseJson_(found.values[2], '익명');
    sheet_('comments').appendRow([roomId, 'c' + randomId_(10), pid, JSON.stringify(name), JSON.stringify(text), Date.now()]);
    return toView_(loadRoom_(roomId, true), pid);
  });
}

/** 내 코멘트 삭제 (작성한 기기에서만 가능) */
function deleteComment(roomId, pid, cid) {
  roomId = cleanId_(roomId);
  pid = cleanPid_(pid);
  cid = String(cid || '');

  return withLock_(function () {
    const sh = sheet_('comments');
    const values = sh.getDataRange().getValues();
    for (let i = values.length - 1; i >= 1; i--) {
      const v = values[i];
      if (String(v[0]) === roomId && String(v[1]) === cid) {
        if (String(v[2]) !== pid) throw new Error('내가 쓴 코멘트만 지울 수 있어요.');
        sh.deleteRow(i + 1);
        break;
      }
    }
    return toView_(loadRoom_(roomId, true), pid);
  });
}


/** 홈의 '최근 만든 방' 정리용: 받은 ID 중 실제로 남아 있는 방 ID만 돌려준다 */
function existingRooms(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(function (v) { return String(v || '').replace(/[^a-z0-9]/gi, ''); }).slice(0, 20);
  const sh = sheet_('rooms');
  const last = sh.getLastRow();
  if (last < 2 || !list.length) return [];
  const all = {};
  sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (v) { all[String(v[0])] = true; });
  return list.filter(function (id) { return all[id]; });
}

/** 방 삭제 (방장만 가능): 방 정보·응답·코멘트를 모두 지운다 */
function deleteRoom(roomId, pid) {
  roomId = cleanId_(roomId);
  pid = cleanPid_(pid);

  return withLock_(function () {
    const roomsSh = sheet_('rooms');
    const row = findRow_(roomsSh, roomId);
    if (!row) throw new Error('이미 삭제된 방이에요.');
    if (String(roomsSh.getRange(row, 8).getValue()) !== pid) {
      throw new Error('방장만 방을 삭제할 수 있어요.');
    }
    roomsSh.deleteRow(row);
    removeRowsOf_(sheet_('responses'), roomId);
    removeRowsOf_(sheet_('comments'), roomId);
    CacheService.getScriptCache().remove(cacheKey_(roomId));
    return { deleted: true };
  });
}


/* ============================================================
 *  데이터 읽기 / 화면용 변환
 * ============================================================ */

/** 시트에서 방 데이터 전체를 읽어 캐시에 저장. fresh=true 면 캐시 무시 */
function loadRoom_(roomId, fresh) {
  if (!roomId) return null;
  const cache = CacheService.getScriptCache();
  const key = cacheKey_(roomId);

  if (!fresh) {
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  }

  const ss = getDb_();
  const roomsSh = ss.getSheetByName('rooms');
  const row = findRow_(roomsSh, roomId);
  if (!row) return null;
  const r = roomsSh.getRange(row, 1, 1, 8).getValues()[0];

  const raw = {
    ownerPid: String(r[7] || ''),
    room: {
      id: roomId,
      title: parseJson_(r[1], '조모임'),
      dates: parseJson_(r[2], []),
      startHour: Number(r[3]),
      endHour: Number(r[4]),
    },
    responses: rowsOf_(ss.getSheetByName('responses'), roomId).map(function (v) {
      return { pid: String(v[1]), name: parseJson_(v[2], '익명'), slots: parseJson_(v[3], []), updatedAt: Number(v[4]) };
    }),
    comments: rowsOf_(ss.getSheetByName('comments'), roomId).map(function (v) {
      return { cid: String(v[1]), pid: String(v[2]), name: parseJson_(v[3], '익명'), text: parseJson_(v[4], ''), createdAt: Number(v[5]) };
    }),
  };

  // 캐시 1개 값은 100KB 제한 → 넘으면 캐시 없이 동작
  const json = JSON.stringify(raw);
  if (json.length < 90000) {
    try { cache.put(key, json, CACHE_SEC); } catch (err) { /* 캐시 실패는 무시 */ }
  }
  return raw;
}

/** 클라이언트에 보낼 형태로 변환. 다른 사람의 pid(기기 ID)는 보내지 않는다 */
function toView_(raw, pid) {
  const me = raw.responses.filter(function (r) { return r.pid === pid; })[0] || null;
  const owner = raw.ownerPid;
  return {
    room: raw.room,
    shareUrl: roomUrl_(raw.room.id),
    isOwner: !!pid && pid === owner,   // 이 기기가 방장인지
    // 한 칸이라도 저장한 사람만 '응답 인원'으로 셈
    participants: raw.responses
      .filter(function (r) { return r.slots.length > 0; })
      .map(function (r) { return { name: r.name, slots: r.slots, me: r.pid === pid, owner: r.pid === owner }; }),
    me: me ? { name: me.name, slots: me.slots } : null,
    comments: raw.comments
      .slice()
      .sort(function (a, b) { return b.createdAt - a.createdAt; }) // 최신순
      .map(function (c) {
        return { id: c.cid, name: c.name, text: c.text, ts: c.createdAt, mine: !!pid && c.pid === pid, owner: c.pid === owner };
      }),
    serverTime: Date.now(),
  };
}


/* ============================================================
 *  시트 / 잠금 도우미
 * ============================================================ */

/**
 * 데이터 스프레드시트 열기
 * 1순위: 이 스크립트가 붙어 있는 시트 (시트 → 확장 프로그램 → Apps Script 로 만든 경우)
 * 2순위: 스크립트 속성에 저장된 시트 / 없으면 새로 생성
 */
let DB_ = null; // 한 번 실행하는 동안 재사용
function getDb_() {
  if (DB_) return DB_;
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    // 필요한 탭(rooms, responses, comments)이 없으면 만들어 둠
    SHEET_DEFS.forEach(function (def) {
      if (!active.getSheetByName(def.name)) {
        const sh = active.insertSheet(def.name);
        sh.getRange(1, 1, 1, def.header.length).setValues([def.header]).setFontWeight('bold');
        sh.setFrozenRows(1);
      }
    });
    DB_ = active;
    return DB_;
  }
  DB_ = getOrCreateDb_();
  return DB_;
}

function getOrCreateDb_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (err) { /* 지워졌으면 새로 생성 */ }
  }
  const ss = SpreadsheetApp.create('언제모여 데이터');
  SHEET_DEFS.forEach(function (def, i) {
    const sh = i === 0 ? ss.getSheets()[0].setName(def.name) : ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.header.length).setValues([def.header]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function sheet_(name) {
  return getDb_().getSheetByName(name);
}

/** 여러 명이 동시에 저장해도 데이터가 꼬이지 않도록 스크립트 잠금 */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('지금 사용하는 사람이 많아요. 잠시 후 다시 시도해 주세요.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** A열에서 id가 있는 행 번호 찾기 (TextFinder 사용: 전체를 읽는 것보다 빠름) */
function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return null;
  const hit = sh.getRange(2, 1, last - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : null;
}

/** 특정 방의 행들만 골라오기 */
function rowsOf_(sh, roomId) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues()
    .filter(function (v) { return String(v[0]) === roomId; });
}

/** 특정 방의 행들을 한 번에 지우기 (나머지 행만 다시 써서 행 삭제를 여러 번 하지 않음) */
function removeRowsOf_(sh, roomId) {
  const last = sh.getLastRow();
  if (last < 2) return;
  const cols = sh.getLastColumn();
  const range = sh.getRange(2, 1, last - 1, cols);
  const keep = range.getValues().filter(function (v) { return String(v[0]) !== roomId; });
  if (keep.length === last - 1) return;   // 지울 게 없음
  range.clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, cols).setValues(keep);
}

/** responses 시트에서 (방, 기기) 행 찾기 */
function findResponse_(sh, roomId, pid) {
  const values = sh.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === roomId && String(values[i][1]) === pid) {
      return { row: i + 1, values: values[i] };
    }
  }
  return null;
}


/* ============================================================
 *  입력 정리 도우미
 * ============================================================ */

function roomUrl_(id) {
  return (ScriptApp.getService().getUrl() || '') + '?room=' + id;
}

/** 첫 글자는 영문 (시트가 숫자로 바꾸는 것 방지) */
function randomId_(len) {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const chars = letters + '23456789';
  let s = letters.charAt(Math.floor(Math.random() * letters.length));
  for (let i = 1; i < len; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function cleanId_(v) {
  const id = String(v || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
  if (!id) throw new Error('방 주소가 올바르지 않아요.');
  return id;
}

/** 기기 ID: 'p' + 영문/숫자. optional=true 면 없어도 됨(조회용) */
function cleanPid_(v, optional) {
  const pid = String(v || '');
  if (/^p[a-z0-9]{10,30}$/.test(pid)) return pid;
  if (optional) return '';
  throw new Error('기기 정보를 확인할 수 없어요. 새로고침해 주세요.');
}

/** 한 줄 텍스트: 제어문자 제거 + 길이 제한 */
function cleanText_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 여러 줄 텍스트(코멘트): 줄바꿈은 최대 2줄까지만 허용 */
function cleanMultiline_(v, max) {
  return String(v == null ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/** 날짜 목록: YYYY-MM-DD, 중복 제거, 정렬, 1~7개 */
function cleanDates_(list) {
  const ok = (Array.isArray(list) ? list : [])
    .map(String)
    .filter(function (s) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
      const p = s.split('-').map(Number);
      const d = new Date(p[0], p[1] - 1, p[2]);
      return d.getMonth() === p[1] - 1 && d.getDate() === p[2];
    });
  const dates = Array.from(new Set(ok)).sort();
  if (dates.length < 1 || dates.length > LIMIT.MAX_DAYS) {
    throw new Error('날짜는 1~' + LIMIT.MAX_DAYS + '일 사이로 골라 주세요.');
  }
  return dates;
}

function parseJson_(v, fallback) {
  try {
    const out = JSON.parse(v);
    return out == null ? fallback : out;
  } catch (err) {
    return v === '' || v == null ? fallback : v;
  }
}
