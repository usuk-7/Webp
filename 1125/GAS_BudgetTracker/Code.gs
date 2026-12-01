// 스프레드시트에 연결된(컨테이너 바인딩) 프로젝트면 비워둬도 됨.
// 독립 프로젝트면 스프레드시트 ID를 넣을 것.
const SPREADSHEET_ID = '';
const SHEET_NAME = '가계부';
const HEADERS = ['날짜', '구분', '항목', '금액', '메모'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('가계부')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getSheet_() {
  const ss = SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
  return sheet;
}

// 시트 값이 Date로 바뀌어 있어도 'yyyy-MM-dd' 문자열로 통일
function toDateStr_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v);
}

// 내역 추가
function addEntry(data) {
  const date = String(data.date || '').trim();
  const type = String(data.type || '').trim();
  const item = String(data.item || '').trim();
  const amount = Number(data.amount);
  const memo = String(data.memo || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜가 올바르지 않습니다.');
  if (type !== '수입' && type !== '지출') throw new Error('구분은 수입 또는 지출이어야 합니다.');
  if (!item) throw new Error('항목을 입력해 주세요.');
  if (!(amount > 0)) throw new Error('금액은 0보다 커야 합니다.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_();
    // '@' 형식으로 저장해 날짜가 자동 변환되지 않게 함
    const row = sheet.getLastRow() + 1;
    sheet.getRange(row, 1).setNumberFormat('@');
    sheet.getRange(row, 1, 1, 5).setValues([[date, type, item, amount, memo]]);
  } finally {
    lock.releaseLock();
  }
  return true;
}

// 해당 월(yyyy-MM) 내역과 합계
function getMonthData(month) {
  const sheet = getSheet_();
  const lastRow = sheet.getLastRow();
  const result = { entries: [], income: 0, expense: 0, balance: 0 };
  if (lastRow < 2) return result;

  const values = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  values.forEach(function (r, i) {
    const date = toDateStr_(r[0]);
    if (date.slice(0, 7) !== month) return;
    const amount = Number(r[3]) || 0;
    result.entries.push({
      row: i + 2,
      date: date,
      type: r[1],
      item: r[2],
      amount: amount,
      memo: r[4]
    });
    if (r[1] === '수입') result.income += amount;
    else if (r[1] === '지출') result.expense += amount;
  });

  result.entries.sort(function (a, b) { return b.date.localeCompare(a.date); });
  result.balance = result.income - result.expense;
  return result;
}

// 내역 삭제 (행 번호 + 내용 확인 후 삭제)
function deleteEntry(row, check) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_();
    if (row < 2 || row > sheet.getLastRow()) throw new Error('이미 삭제된 내역입니다.');
    const r = sheet.getRange(row, 1, 1, 5).getValues()[0];
    if (toDateStr_(r[0]) !== check.date || r[2] !== check.item || Number(r[3]) !== check.amount) {
      throw new Error('내역이 바뀌었습니다. 새로고침 후 다시 시도해 주세요.');
    }
    sheet.deleteRow(row);
  } finally {
    lock.releaseLock();
  }
  return true;
}