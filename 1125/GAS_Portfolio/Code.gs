/**
 * 포트폴리오 웹앱 - Google Apps Script
 * 배포: 배포 > 새 배포 > 유형 "웹 앱" > 액세스 "모든 사용자"
 */

const OWNER_EMAIL = Session.getEffectiveUser().getEmail(); // 문의 알림 받을 메일 (배포한 계정)
const SHEET_NAME = 'Contacts';

/** 웹앱 진입점 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('최우석 | 학생 개발자')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** 포트폴리오 데이터 (여기만 고치면 화면 내용 바뀜) */
function getPortfolioData() {
  const data = {
    profile: {
      name: '최우석',
      nameEn: 'Choi Woo Seok',
      title: '학생 개발자',
      tagline: '배운 것을 직접 만들어 보고, 만든 것을 다시 가르치는 개발자.\n필요한 도구는 직접 만들어 씁니다.',
      about: [
        '대학에서 컴퓨터를 공부하며 웹, Java, 어셈블리, 운영체제까지 밑바닥부터 차근차근 쌓고 있습니다.',
        '학원에서 화학·수학·물리를 가르치며, 어려운 개념을 쉽게 풀어 설명하는 법을 매일 연습합니다.',
        '수업하면서 불편했던 점을 코드로 해결하는 것이 개발을 계속하는 가장 큰 이유입니다.'
      ],
      location: 'Busan, Korea',

      // ▼ 직접 입력 (비우면 화면에서 자동으로 숨김)
      email: 'itmath4112@gmail.com',
      github: 'https://github.com/usuk-7',   // 예: https://github.com/아이디
      blog: ''                              // 예: https://블로그주소 (없으면 비워두기)
    },

    timeline: [
      { year: 'STUDY', title: '대학교 재학', desc: '웹 프로그래밍, Java 프로그래밍, 어셈블리, 운영체제 등 전공 과목 학습.' },
      { year: 'TEACH', title: '학원 강사', desc: '화학·수학·물리 강의. 학생 수준별 수업과 학부모 진도 리포트 작성.' },
      { year: 'BUILD', title: '실사용 도구 개발 시작', desc: '수업 자료 정리, 일정 관리 등 직접 쓰는 도구를 코드로 만들기 시작.' },
      { year: 'NOW', title: '학원생 관리 사이트 개발 중', desc: '강사·학생·원장 역할별 화면을 가진 학원 관리 웹 서비스 설계 및 개발.' }
    ],

    skills: [
      { group: 'Web', items: [['HTML / CSS', 75], ['JavaScript', 70], ['Google Apps Script', 70]] },
      { group: 'Language', items: [['Java', 80], ['Python', 60], ['C', 55]] },
      { group: 'Computer Science', items: [['x86 Assembly', 55], ['운영체제', 65], ['자료구조', 65]] },
      { group: 'Tools', items: [['Git / GitHub', 60], ['Google Sheets 자동화', 75], ['VS Code', 80]] }
    ],

    // category: web / app / study
    // link: GitHub·데모 주소 (없으면 비워두기)
    projects: [
      { title: '학원생 관리 사이트', category: 'web', status: '개발 중', color: '#6C8CFF',
        desc: '강사·학생·원장 역할별 페이지로 출결, 진도, 성적을 한곳에서 관리하는 웹 서비스.',
        tags: ['HTML', 'JavaScript', 'Apps Script', 'Sheets'], link: '' },
      { title: '개인 포트폴리오', category: 'web', status: '완료', color: '#3DD6B5',
        desc: '지금 보고 있는 사이트. 문의 내용이 구글 시트에 저장되고 메일로 알림이 옴.',
        tags: ['Apps Script', 'HTML', 'CSS'], link: '' },
      { title: '개인 관리 프로그램', category: 'app', status: '설계 중', color: '#A98BFF',
        desc: '일정, 할 일, 수업 준비를 한 화면에서 관리하는 개인용 프로그램.',
        tags: ['Java', 'GUI'], link: '' },
      { title: 'CPU 스케줄링 시뮬레이터', category: 'study', status: '완료', color: '#FFB547',
        desc: 'FCFS, SJF, Round Robin 결과를 간트 차트로 비교하는 운영체제 학습용 프로그램.',
        tags: ['Java', '운영체제'], link: '' },
      { title: '어셈블리 실습 모음', category: 'study', status: '진행 중', color: '#FF6B8B',
        desc: '수업 과제와 연습 문제를 주석과 함께 정리한 x86 어셈블리 코드 모음.',
        tags: ['MASM', 'x86'], link: '' },
      { title: '주식 데이터 분석 노트', category: 'study', status: '진행 중', color: '#4FC3F7',
        desc: '관심 종목 데이터를 모아 지표를 계산하고 차트로 보는 개인 분석 프로젝트.',
        tags: ['Python', 'Sheets'], link: '' }
    ]
  };

  // 숫자 요약은 데이터에서 자동 계산
  const skillCount = data.skills.reduce((n, g) => n + g.items.length, 0);
  data.stats = [
    { value: String(data.projects.length), label: '프로젝트' },
    { value: String(skillCount), label: '기술 스택' },
    { value: '3', label: '가르치는 과목' },
    { value: 'Busan', label: '활동 지역' }
  ];
  return data;
}

/** 문의 폼 저장 + 메일 알림 */
function submitContact(form) {
  const name = String(form.name || '').trim().slice(0, 100);
  const email = String(form.email || '').trim().slice(0, 200);
  const message = String(form.message || '').trim().slice(0, 3000);

  if (!name || !email || !message) throw new Error('모든 항목을 입력해 주세요.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('이메일 형식이 올바르지 않습니다.');

  const sheet = getContactSheet_();
  sheet.appendRow([new Date(), name, email, message]);

  try {
    MailApp.sendEmail({
      to: OWNER_EMAIL,
      subject: `[포트폴리오 문의] ${name}`,
      replyTo: email,
      body: `이름: ${name}\n이메일: ${email}\n\n${message}`
    });
  } catch (e) {
    console.warn('메일 발송 실패: ' + e);
  }
  return { ok: true };
}

/** 문의 저장용 시트 (없으면 자동 생성) */
function getContactSheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('CONTACT_SHEET_ID');
  let ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('Portfolio Contacts');
    props.setProperty('CONTACT_SHEET_ID', ss.getId());
  }
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(['일시', '이름', '이메일', '내용']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}