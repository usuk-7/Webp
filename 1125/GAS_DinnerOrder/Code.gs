// 스프레드시트에 연결된(컨테이너 바인딩) 프로젝트면 비워둬도 됨.
// 독립 프로젝트면 스프레드시트 ID를 넣을 것.
const SPREADSHEET_ID = '1nPeSH_OACiM3Hs27lcJ5DshwP_59mV__-j9uASVEsuI';
const SHEET_NAME = '시트1';
const HEADERS = ['이름', '음식', '하고 싶은 말'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('11월 25일 저녁 신청 받기')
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

function submitForm(data) {
  const name = String(data.name || '').trim();
  const food = String(data.food || '').trim();
  const message = String(data.message || '').trim();

  if (!name || !food) {
    throw new Error('이름과 음식은 필수입니다.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    getSheet_().appendRow([name, food, message]);
  } finally {
    lock.releaseLock();
  }
  return true;
}