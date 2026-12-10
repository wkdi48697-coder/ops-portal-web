/* 사용 설명서 — 포털 안 메뉴. 로그인한 사람의 직급에 맞는 부분을 먼저 보여 줌.
   묶음: all(공통) · team(팀원·팀장) · boss(관리자·본부장·대표). 메뉴 보기 권한으로 숨기지 않음(app.js menuTabs 에서 제외). */
with (APP) {
(() => {
  const H = DR.esc;
  const GROUP = {all: '공통', team: '팀원·팀장', boss: '관리자·본부장·대표'};
  const mine = () => ME && ['admin', 'head', 'ceo'].includes(ME.role) ? 'boss' : 'team';
  const URL0 = location.href.split('#')[0];
  // [id, 묶음, 제목, 언제 쓰나, 열 화면(tab id, 없으면 ''), 순서[], 도움말[]]
  const S = [
    ['start', 'all', '처음 시작하기', '아이디를 받은 날 한 번', '', [
      '본부장·관리자에게 받은 <b>아이디와 비밀번호</b>로 로그인합니다.',
      '오른쪽 위 <b>내 이름</b>을 누르면 비밀번호를 바꿀 수 있습니다. 처음 받은 비밀번호는 꼭 바꾸세요.',
      '왼쪽 메뉴(휴대폰은 화면 아래 메뉴)에서 화면을 고릅니다. 직급과 맡은 일에 따라 보이는 메뉴가 다릅니다.'],
      ['비밀번호를 잊었으면 본부장·관리자에게 <b>초기화</b>를 요청하세요.', '보이지 않는 메뉴가 필요하면 본부장·관리자에게 요청하세요.']],
    ['app', 'all', '휴대폰에 앱으로 설치하기', '휴대폰 홈 화면에서 바로 열고, 알림을 받으려면', '', [
      `휴대폰에서 포털 주소를 엽니다: <code>${H(URL0)}</code> <button type="button" class="ghost hp-copy" data-copy="${H(URL0)}">주소 복사</button>`,
      '<b>아이폰</b>: 꼭 <b>사파리</b>로 열고 → 아래 가운데 <b>공유(□↑)</b> → <b>홈 화면에 추가</b>.',
      '<b>안드로이드</b>: <b>크롬</b>으로 열고 → 오른쪽 위 <b>⋮</b> → <b>앱 설치</b>(또는 홈 화면에 추가).',
      'PC: 크롬·엣지 주소창 오른쪽의 <b>설치</b> 아이콘을 누르면 프로그램처럼 따로 열립니다.'],
      ['아이폰은 홈 화면에 추가한 앱에서만 휴대폰 알림이 옵니다(iOS 16.4 이상).', '설치 후 화면이 예전 그대로면 앱을 완전히 껐다 다시 켜세요.']],
    ['alert', 'all', '알림 받기', '업무 지시가 왔을 때 바로 알도록', '', [
      '오른쪽 위 <b>종 🔔</b>을 누르면 알림이 모여 있습니다: <b>새 업무 지시</b>, <b>기한 지남</b>, <b>마감 임박(2일 이내)</b>.',
      '처음 한 번 종 안의 <b>🔔 이 기기에서도 알림 받기</b>를 누르고, 휴대폰이 묻는 창에서 <b>허용</b>을 누릅니다.',
      '<b>이 기기 알림 켜짐 · 앱을 닫아도 옵니다</b>가 보이면 끝입니다. 옆의 <b>시험</b>을 눌러 알림이 오는지 확인하세요.'],
      ['휴대폰·PC마다 한 번씩 켜야 합니다.', '"알림이 꺼져 있습니다"가 보이면: 주소창 왼쪽 자물쇠 → 알림 → 허용. 휴대폰은 설정 → 알림 → 운영포털 → 허용.']],
    ['move', 'all', '화면 이동 · 뒤로가기 · 되돌리기', '언제나', '', [
      '제목 옆 <b>‹ 뒤로</b>를 누르면 바로 앞에 보던 화면으로 돌아갑니다. 휴대폰의 뒤로가기도 똑같이 됩니다.',
      '창(업무·일정 등)이 열려 있을 때 휴대폰 뒤로가기를 누르면 <b>창만 닫힙니다</b>.',
      '잘못 고쳤으면 오른쪽 위 <b>↶ 되돌리기</b>(PC는 Ctrl+Z). 고친 내용은 자동으로 저장됩니다(오른쪽 위 "저장됨").',
      '왼쪽 아래 <b>밝게/어둡게</b>로 화면 색을 바꿉니다.'],
      []],
    ['ai', 'all', 'AI 비서', '매장 상태를 한 번에 정리하고 싶을 때', '', [
      '오른쪽 아래 <b>AI 비서</b>를 누르거나, 대시보드의 주의 매장·매장별 상세에서 매장 이름을 누릅니다.',
      '포털이 그 매장의 숫자를 정리해 보여 줍니다.',
      '더 깊게 묻고 싶으면 <b>클로드에게 맡기기 (무료)</b>에서 자료를 복사해 claude.ai 에 붙여 넣습니다.'],
      ['비용이 들지 않는 방식입니다.']],

    ['taskget', 'team', '업무 지시 받고 처리하기', '업무 지시 알림이 왔을 때', 'org/tasks', [
      '알림이 오거나 로그인하면 새 지시가 창으로 뜹니다. <b>확인했어요</b> 또는 <b>확인하고 시작</b>(진행 중으로 바로 옮김)을 누릅니다. → 지시한 분 화면에 <b>수신 확인</b>이 표시됩니다.',
      '업무를 누르면 내용·기한·대상 매장이 보입니다. <b>지시 내용·보고 메모</b>에 진행 상황을 적고 저장합니다.',
      '끝나면 <b>완료 보고</b>로 옮깁니다. PC: <b>조직·R&R·KPI → 업무 지시</b>의 업무 보드에서 카드를 <b>완료 보고</b> 칸으로 끌어 놓기. 휴대폰: <b>현장 모드</b>의 내 업무에서 <b>완료 보고</b> 버튼.',
      '완료 보고를 하면 지시한 분에게 알림이 가고, 총괄이 확인하면 <b>총괄 확인</b> 칸으로 옮겨져 끝납니다.'],
      ['기한이 지나면 빨간색으로 표시되고 팀 평가에서 감점될 수 있습니다. 어려우면 미리 메모로 알려 주세요.']],
    ['cal', 'team', '업무 캘린더 보기', '이번 주·이번 달 일정을 볼 때', 'dash', [
      '<b>대시보드</b> 아래쪽에 업무 캘린더가 있습니다. 칸마다 그날 마감인 업무와 SV 방문이 보입니다.',
      '<b>날짜를 누르면</b> 그날 마감 업무·방문·지시된 업무·진행 중인 업무가 한 번에 뜹니다.',
      '위의 팀·사람 버튼으로 원하는 사람 일정만 볼 수 있습니다. 빨간 점이 깜빡이는 업무는 담당자가 아직 수신 확인을 안 한 업무입니다.'],
      []],
    ['field', 'team', '현장 모드 (매장 방문)', '휴대폰으로 매장에 갈 때', 'field', [
      '<b>현장 모드</b>를 열면 오늘 가면 좋은 매장이 추천됩니다(주의·연속 하락·오래 못 간 매장).',
      '매장에서 <b>방문 시작</b> → 6가지(청결·서비스·재고·시설·인력·매출)를 <b>양호/주의/문제</b>로 누르기 → 메모 → <b>방문 저장</b>.',
      '<b>+ 일정 잡기</b>로 앞으로 갈 날을 잡으면 업무 캘린더에 표시됩니다.',
      '<b>내 업무</b>에서 <b>진행 중</b>·<b>완료 보고</b>를 버튼 하나로 바꿉니다.'],
      ['방문 기록은 점주 소통 기록에 자동으로 쌓이고, 일일 보고서와 주의 매장 보고서에 쓰입니다.']],
    ['qsc', 'team', 'QSC 점검', '매장 QSC 점검을 할 때', 'qsc', [
      '<b>QSC 점검 → + 점검 시작</b> → 매장을 고릅니다.',
      '점검표 항목을 하나씩 체크하고, 필요하면 <b>사진 추가</b>와 메모를 남깁니다.',
      '끝나면 제출합니다. 점수와 등급은 자동으로 계산됩니다.'],
      ['제출한 뒤 고치거나 취소하려면 본부장·관리자에게 요청하세요.', '<b>이달 미점검 매장</b>에서 아직 안 한 매장을 볼 수 있습니다.']],
    ['comms', 'team', '점주 소통 기록', '점주와 통화·면담·방문한 뒤', 'comms', [
      '<b>점주 소통 → + 소통 기록</b>에서 날짜·매장·유형·내용·요청사항·후속 조치를 적습니다.',
      '노션에 적어 둔 기록은 <b>노션에서 가져오기</b>로 한 번에 불러옵니다.',
      '목록의 줄을 누르면 본문이 열립니다.'],
      []],
    ['input', 'team', '입력·업로드', '포털이 자동으로 못 받는 숫자를 넣을 때', 'input', [
      '<b>입력·업로드</b>에서 항목을 고르고 매장별 칸에 직접 입력합니다.',
      '여러 매장을 한 번에 넣으려면 <b>엑셀 양식 내려받기</b> → 채우기 → 업로드.'],
      ['내 담당 매장(팀장은 우리 조직 매장)만 입력할 수 있습니다.']],
    ['lead', 'team', '팀장만: 업무 지시 · 매장 배정', '우리 팀 안에서 일을 나눌 때', 'org/tasks', [
      '팀장은 <b>우리 조직 안에서</b> 업무를 지시할 수 있습니다. 방법은 아래 "업무 지시하기"와 같습니다.',
      '<b>매장 배정</b>에서 우리 조직 매장의 담당자를 바꿀 수 있습니다(매장을 사람에게 끌어 놓기).'],
      []],

    ['taskgive', 'boss', '업무 지시하기', '일을 맡길 때', 'dash', [
      '가장 쉬운 방법: <b>대시보드 업무 캘린더</b>에서 마감일을 누르고 → <b>+ 이날 마감으로 업무 지시</b>.',
      '또는 <b>조직·R&R·KPI → 업무 지시 → + 업무 지시</b>.',
      '<b>업무 제목 · 담당 조직 · 담당자 · 기한</b>(꼭 필요)을 넣고, 필요하면 대상 매장·중요도·지시 내용을 적고 <b>지시하기</b>.',
      '저장하는 순간 담당자에게 알림이 가고, 캘린더 마감일 칸에 자동으로 들어갑니다.'],
      ['캘린더 오른쪽 <b>수신 확인 대기</b>에서 아직 확인 안 한 사람을 볼 수 있습니다.', '담당자가 <b>완료 보고</b>를 하면 알림이 옵니다. 업무 보드에서 <b>총괄 확인</b> 칸으로 옮기면 끝납니다.', '대표는 본인이 지시한 업무만 지울 수 있습니다.']],
    ['brief', 'boss', '아침 브리핑', '아침 10분 안에 오늘 결정할 일을 볼 때', 'brief', [
      '주의 매장·연속 하락·기한 지난 업무·면담 긴급·시설 고장·임대 만료가 <b>결정 대기열</b> 하나로 모입니다.',
      '확인한 항목은 <b>오늘 확인함</b>으로 지웁니다(이 기기에만).',
      '월말 예상·팀 현황을 보고, <b>대표 보고 복사</b>로 보고 초안을 붙여 넣을 수 있습니다.'],
      []],
    ['dash', 'boss', '대시보드 · 수치 근거 · 주의 매장', '전체 흐름을 볼 때', 'dash', [
      '위쪽에서 <b>월·구분(직영/가맹)·조직·담당자</b>를 고르면 모든 숫자가 바뀝니다.',
      '맨 위 <b>숫자판</b>을 누르면 그 숫자가 어떻게 나왔는지 <b>수치 근거</b> 화면이 열립니다.',
      '<b>주의 매장</b>을 누르면 왜 주의인지, 무엇을 확인할지 정리한 보고서가 열립니다.',
      '<b>매장별 상세</b> 표는 제목의 정렬 버튼으로 순서를 바꿉니다.'],
      []],
    ['health', 'boss', '매장 건강 점수 · 목표·예측', '모든 매장을 같은 잣대로 볼 때 / 월초 목표를 잡을 때', 'health', [
      '<b>매장 건강 점수</b>: 매출 흐름·규모·원가·운영·관리로 0~100점. <b>네 칸 판</b>(규모 × 성장)에서 어느 무리에 있는지 보고, 매장을 누르면 그 매장의 모든 자료가 한 장에 나옵니다.',
      '<b>목표·예측</b>: 매장 월 목표를 전월·3개월 평균으로 한 번에 채우고, 오늘까지 매출로 월말을 내다봅니다. 목표까지 하루에 얼마가 더 필요한지도 나옵니다.'],
      []],
    ['score', 'boss', '팀 평가 (조직·R&R·KPI)', '매달 팀 성과를 매길 때', 'org/home', [
      '<b>평가 한눈판</b>에서 팀별 점수를 한눈에 봅니다. 도넛을 누르면 그 팀 <b>성적표</b>로 갑니다.',
      '<b>팀 성적표</b>에서 <b>자동 제안 점수로 채우기</b> → 필요한 칸만 고치기 → <b>이 달 평가 확정</b>.',
      '<b>조직·R&R 편집</b>에서 조직·담당자·R&R·KPI 항목을 고칩니다(관리자·본부장).'],
      []],
    ['report', 'boss', '일일 보고서', '하루 상황을 보고할 때', 'report', [
      '<b>보고서 → 보고서 만들기</b>(관리자·본부장). 그날 매출·방문·업무가 정리됩니다.',
      '왼쪽에서 날짜를 고르고 <b>보고서 복사</b> 또는 <b>인쇄</b>.'],
      []],
    ['users', 'boss', '계정 · 메뉴 권한 (관리자·본부장)', '사람이 새로 오거나 맡은 일이 바뀔 때', 'settings', [
      '<b>설정 → + 계정 만들기</b>: 이름·아이디·직급·처음 비밀번호를 넣습니다. 팀장·팀원은 <b>연결 담당자</b>를 꼭 골라야 소속과 담당 매장이 정해집니다. 아이디·비밀번호는 본인에게 직접 전달하세요.',
      '비밀번호를 잊은 사람은 계정 목록의 <b>비밀번호 초기화</b>로 새 비밀번호를 정해 알려 줍니다.',
      '<b>메뉴 보기 권한</b>: 직급별로 기본으로 보일 메뉴를 정하고, 사람마다 따로 바꿀 수도 있습니다. 언제든 다시 바꿀 수 있습니다.'],
      ['본부장은 관리자 계정은 바꿀 수 없습니다.', '아래 <b>직급별로 할 수 있는 일</b> 표를 참고하세요.']],
    ['data', 'boss', '데이터 연결 (관리자·본부장)', '숫자가 오래됐거나 이상할 때', 'data', [
      '<b>데이터 연결 → 지금 갱신</b>을 누르면 매출 자료를 새로 받습니다(수집 PC가 켜져 있어야 합니다).',
      '<b>연결 확인이 필요한 매장</b>에 있는 매장은 코드 연결을 확인합니다.'],
      []],
  ];
  const FAQ = [
    ['화면이 예전 그대로예요', '새로고침하세요. 앱은 완전히 껐다 다시 켜면 새 화면이 나옵니다.'],
    ['알림이 안 와요', '종 🔔 → "이 기기에서도 알림 받기"를 켰는지, "시험"으로 오는지 확인하세요. 아이폰은 홈 화면에 추가한 앱에서만 옵니다.'],
    ['메뉴가 안 보여요', '직급·맡은 일에 따라 메뉴가 다르게 보입니다. 필요하면 본부장·관리자에게 요청하세요.'],
    ['잘못 고쳤어요', '오른쪽 위 ↶ 되돌리기 (PC는 Ctrl+Z).'],
    ['업무 기한을 못 맞출 것 같아요', '업무를 열어 "지시 내용·보고 메모"에 사정을 적어 두세요. 지시한 분이 기한을 바꿀 수 있습니다.'],
  ];
  const ST = {g: null, q: ''};
  const tabOk = id => { const b = document.querySelector(`#tabs [data-tab="${id.split('/')[0]}"]`); return b && !b.classList.contains('hidden'); };
  const plain = s => s.replace(/<[^>]+>/g, '');

  function card(s, i){
    const [id, g, title, when, tab, steps, tips] = s;
    const go = tab && tabOk(tab) ? `<button type="button" class="ghost hp-go" data-go="${tab}">이 화면 열기 →</button>` : '';
    return `<article class="hp-card" id="hp-${id}" style="--i:${i}">
      <header><span class="hp-g g-${g}">${GROUP[g]}</span><h3>${title}</h3><p class="hint">${when}</p></header>
      <ol class="hp-steps">${steps.map(x => `<li>${x}</li>`).join('')}</ol>
      ${tips.length ? `<ul class="hp-tips">${tips.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
      ${id === 'taskget' || id === 'taskgive' ? flow() : ''}
      ${go ? `<div class="hp-foot">${go}</div>` : ''}</article>`;
  }
  function flow(){
    return `<div class="hp-flow" aria-label="업무 흐름">${LANES.map(([, n], i) => `<span class="hp-fl" style="--i:${i}"><b>${H(n)}</b><small>${['지시한 사람', '담당자', '담당자', '관리자·본부장·대표'][i]}</small></span>`).join('<span class="hp-arr" aria-hidden="true">→</span>')}</div>`;
  }
  function permTable(){
    const G = APP.PERM_GUIDE || [], col = {admin: 1, head: 2, ceo: 3, lead: 4, staff: 5}[ME && ME.role] || 0;
    return `<article class="hp-card" id="hp-perm" style="--i:0"><header><span class="hp-g g-all">공통</span><h3>직급별로 할 수 있는 일</h3><p class="hint">내 직급 칸이 진하게 보입니다</p></header>
      <div class="hp-tw"><table class="hp-perm"><thead><tr><th class="l">기능</th>${['관리자', '본부장', '대표', '팀장', '팀원'].map((n, i) => `<th class="${col === i + 1 ? 'me' : ''}">${n}</th>`).join('')}</tr></thead>
      <tbody>${G.map(r => `<tr><td class="l">${H(r[0])}</td>${r.slice(1).map((c, i) => `<td class="${col === i + 1 ? 'me' : ''}">${c === '○' ? '<b class="up">○</b>' : c === '–' ? '<span class="hint">–</span>' : H(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></article>`;
  }

  function render(){
    const el = $('#tab-help'); if (!el) return;
    if (!ST.g) ST.g = 'mine';
    const my = mine(), q = ST.q.trim();
    const pick = s => (ST.g === 'every' || (ST.g === 'mine' ? (s[1] === 'all' || s[1] === my) : s[1] === ST.g))
      && (!q || plain([s[2], s[3], ...s[5], ...s[6]].join(' ')).includes(q));
    const list = S.filter(pick);
    const chips = [['mine', `나에게 맞게 (${ME ? H(ROLE_NAME[ME.role] || '') : ''})`], ['all', '공통'], ['team', '팀원·팀장'], ['boss', '관리자·본부장·대표'], ['every', '모두']];
    const faqOk = !q || FAQ.some(f => (f[0] + f[1]).includes(q));
    el.innerHTML = `<div class="hp">
      <div class="hp-top">
        <div><h2>사용 설명서</h2><p class="hint">처음이라면 <b>처음 시작하기 → 앱으로 설치하기 → 알림 받기</b> 순서로 보세요. 막히면 본부장·관리자에게 물어보세요.</p></div>
        <label class="hp-search"><span class="sr">설명서 찾기</span><input type="search" id="hpQ" placeholder="찾기: 알림, 비밀번호, 방문…" value="${H(ST.q)}"></label>
      </div>
      <div class="seg hp-seg" role="tablist">${chips.map(([k, n]) => `<button type="button" data-g="${k}" class="${ST.g === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="hp-body">
        <nav class="hp-toc" aria-label="목차">${list.map(s => `<a href="#" data-to="${s[0]}"><span class="hp-dot g-${s[1]}"></span>${s[2]}</a>`).join('')}${faqOk ? '<a href="#" data-to="faq"><span class="hp-dot g-all"></span>자주 묻는 것</a>' : ''}<a href="#" data-to="perm"><span class="hp-dot g-all"></span>직급별로 할 수 있는 일</a></nav>
        <div class="hp-list">
          ${list.map(card).join('') || `<div class="empty">"${H(q)}"에 맞는 설명이 없습니다. 다른 말로 찾아보세요.</div>`}
          ${faqOk ? `<article class="hp-card" id="hp-faq" style="--i:0"><header><span class="hp-g g-all">공통</span><h3>자주 묻는 것</h3></header>
            ${FAQ.filter(f => !q || (f[0] + f[1]).includes(q)).map(([a, b]) => `<details class="hp-faq"><summary>${H(a)}</summary><p>${H(b)}</p></details>`).join('')}</article>` : ''}
          ${permTable()}
        </div>
      </div></div>`;
    el.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { ST.g = b.dataset.g; render(); });
    const qi = $('#hpQ'); let tm;
    qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { ST.q = qi.value; render(); const n = $('#hpQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    el.querySelectorAll('[data-to]').forEach(a => a.onclick = e => { e.preventDefault(); const c = $('#hp-' + a.dataset.to); if (c) { c.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'}); c.classList.remove('hp-flash'); void c.offsetWidth; c.classList.add('hp-flash'); } });
    el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const g = b.dataset.go; if (g.includes('/')) location.hash = g; else DR.go(g); });
    el.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy).then(() => toast('주소를 복사했습니다'), () => toast('복사하지 못했습니다')); });
    // 화면에 들어올 때 카드가 차례로 떠오름
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), {rootMargin: '0px 0px -8% 0px'});
      el.querySelectorAll('.hp-card').forEach(c => io.observe(c));
    } else el.querySelectorAll('.hp-card').forEach(c => c.classList.add('in'));
  }

  DR.tab({id: 'help', label: '사용 설명서', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v14H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 19.5a2 2 0 0 0 2 2H19v-4"/><path d="M9 8h6M9 11.5h4"/></svg>'});
  // 메뉴 맨 끝(설정 다음)으로
  const nav = $('#tabs'), hb = nav.querySelector('[data-tab="help"]'); if (hb) { hb.querySelector('.dr-new') && hb.querySelector('.dr-new').remove(); nav.appendChild(hb); }
})();
}
