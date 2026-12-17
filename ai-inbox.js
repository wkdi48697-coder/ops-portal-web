/* 내 ERP — 대표이사 전용 화면. AI 직원 현황(상세·업무 맡기기), 내 일정, 승인 대기, 아침 브리핑을 한곳에 모은다.
   대표이사 계정에만 보임: 슈퍼베이스 함수 ai_is_ceo() 가 참일 때만 메뉴를 켠다.
   실제로 막는 것은 슈퍼베이스(RLS·portal_ai_decide 함수)이고, 화면은 같은 규칙으로 메뉴를 숨길 뿐이다. */
with (APP) {
(() => {
  const H = DR.esc;
  const KIND = {
    task: ['업무 지시', '승인하면 포털 업무 지시로 바로 등록됩니다.'],
    mapping: ['데이터 연결', '승인하면 매장 데이터 연결이 바로 바뀝니다.'],
    order: ['발주', '승인으로 기록됩니다. 실제 발주는 발주 직원 채움이 다음 실행 때 진행합니다.'],
    report: ['보고·상신', '승인으로 기록됩니다. 실제 반영·상신은 담당 직원이 다음 실행 때 진행합니다.'],
  };
  const kindName = k => (KIND[k] || [k])[0];
  const ST = {brief: null, briefs: [], open: [], done: [], err: ''};
  const when = s => s ? new Date(s).toLocaleString('sv').slice(5, 16).replace('-', '.') : '';

  async function load(){
    ST.err = '';
    const [b, o, d] = await Promise.all([
      SBC.from('ai_briefs').select('date, created_at').order('date', {ascending: false}).limit(30),
      SBC.from('ai_approvals').select('*').eq('status', '대기').order('created_at', {ascending: true}),
      SBC.from('ai_approvals').select('id, staff, kind, title, status, memo, decided_at').neq('status', '대기').order('decided_at', {ascending: false}).limit(15)]);
    const e = b.error || o.error || d.error; if (e) { ST.err = e.message; return; }
    ST.briefs = b.data || []; ST.open = o.data || []; ST.done = d.data || [];
    if (!ST.brief && ST.briefs[0]) ST.brief = ST.briefs[0].date;
    const lab = document.querySelector('#tabs [data-tab="ai"] span');
    if (lab) lab.textContent = ST.open.length ? `내 ERP (승인 ${ST.open.length})` : '내 ERP';
    const ln = document.querySelector('#erpLink span');
    if (ln) ln.textContent = ST.open.length ? `내 ERP 열기 (승인 ${ST.open.length})` : '내 ERP 열기';
  }

  /* 아침 브리핑: 신문 1면처럼. 본문은 울트론이 쓴 글([결론]·[승인 대기]·[제안]·출처)을 나눠 칸에 앉힌다. */
  const parseBrief = body => {
    const P = {intro: [], sec: {}, src: ''};
    let cur = null;
    String(body || '').replace(/\\n/g, '\n').split(/\r?\n/).forEach(l => {
      l = l.trim(); if (!l) return;
      if (/^출처\s*[:：]/.test(l)) { P.src = l.replace(/^출처\s*[:：]\s*/, ''); return; }
      const m = /^\[([^\]]+)\]\s*(.*)$/.exec(l);
      if (m) { cur = m[1].trim(); P.sec[cur] = P.sec[cur] || []; if (m[2]) P.sec[cur].push(m[2]); return; }
      (cur ? P.sec[cur] : P.intro).push(l);
    });
    return P;
  };
  const noSrc = x => x.replace(/\s*\([^)]*\b(?:portal|ai|store|jarvis)_[a-z_]+[^)]*\)/g, '').replace(/\s*(?:출처|기준 ?표)\s*[:：]?\s*\b(?:portal|ai)_[a-z_]+[^,.]*/g, '');
  const items = a => (a || []).map(x => noSrc(x.replace(/^(\d+[.)]|[-·•])\s*/, '')));
  // 결론만 보이고, 누르면 그 아래를 글 대신 숫자·막대·표로 펼친다
  let CUR_R = null;
  const bars = (rows, fmt) => { const mx = Math.max(...rows.map(r => Math.abs(r[1]) || 0), 1);
    return `<div class="np-bars">${rows.map(([k, v, sub]) => `<div class="np-bar"><span class="bk">${H(k)}</span><span class="bt"><i style="width:${Math.max(2, Math.abs(v) / mx * 100)}%"></i></span><span class="bv">${H(fmt(v))}${sub ? `<small>${H(sub)}</small>` : ''}</span></div>`).join('')}</div>`; };
  const stats = cells => `<div class="np-stats">${cells.map(([k, v, sub, neg]) => `<div><b>${H(k)}</b><strong class="${neg ? 'neg' : ''}">${H(v)}</strong>${sub ? `<small>${H(sub)}</small>` : ''}</div>`).join('')}</div>`;
  const NUMRX = /^(.*?[^\d\s])\s*((?:[+\-–]?\d[\d,.]*\s*(?:억|만원|원|%|곳|건|개|명|일)?\s*)+)(?:\((.+)\))?$/;
  function genericDetail(p){   // 콜론 뒤 글을 숫자 칸·목록 표로
    const parts = p.replace(/[.。]\s*$/, '').split(/[.。]\s+|,\s+|;\s*/).map(x => x.trim()).filter(Boolean);
    const num = [], names = [];
    parts.forEach(x => { const m = NUMRX.exec(x); if (m && m[1].length <= 24) num.push([m[1].replace(/[(:：]\s*$/, '').trim(), m[2].trim(), m[3] || '']); else names.push(x); });
    const list = names.flatMap(x => { const c = x.indexOf(': '); return c > 0 ? [[x.slice(0, c), x.slice(c + 2)]] : [[x, '']]; });
    return (num.length ? stats(num.slice(0, 6).map(([k, v, sub]) => [k, v, sub, /^[-–]/.test(v)])) : '') +
      (list.length ? `<table class="np-kpi np-mini"><tbody>${list.map(([a, b]) => `<tr><th>${H(a)}</th>${b ? `<td>${H(b)}</td>` : ''}</tr>`).join('')}</tbody></table>` : '');
  }
  function detailHtml(t, p){
    const R = CUR_R, d = R && R.direct, f = R && R.franchise, x = t + ' ' + p;
    if (R && d && f && /매출/.test(t) && !/없는|급감/.test(t))
      return stats([['직영', won(d.mtdSales), '전월 대비 ' + pc(d.growthVsPrevMonth, true), d.growthVsPrevMonth < 0], ['가맹', won(f.mtdSales), '전월 대비 ' + pc(f.growthVsPrevMonth, true), f.growthVsPrevMonth < 0]])
        + (R.teams && R.teams.length ? `<p class="np-cap">담당 팀별 누적 매출</p>` + bars(R.teams.map(m => [m.team, m.mtdSales, m.stores + '곳']), won) : '')
        + (R.topStoresLastDay && R.topStoresLastDay.length ? `<p class="np-cap">최근 매출 상위 매장</p>` + bars(R.topStoresLastDay.slice(0, 5).map(m => [m.name, m.sales, m.type]), won) : '');
    if (R && d && f && /배송/.test(x)) {
      const names = (/[:：]/.test(p) ? p.split(/[:：]/)[1] : p).split(/[.。]/)[0].split(/,\s*/).map(y => y.trim()).filter(y => y && !/\d/.test(y));
      return `<p class="np-cap">배송 비율</p>` + bars([['직영', d.deliveryRatio], ['가맹', f.deliveryRatio], ...(R.teams || []).map(m => [m.team, m.deliveryRatio])], v => pc(v))
        + (names.length ? `<p class="np-cap">배송 기록 없는 매장 ${names.length}곳</p><table class="np-kpi np-mini"><tbody>${names.map(n => `<tr><th>${H(n)}</th><td>12월 배송 0원</td></tr>`).join('')}</tbody></table>` : '');
    }
    if (/추이/.test(t) && typeof DATA !== 'undefined' && DATA && DATA.stores) {   // 최근 6개월 직영·가맹 매출
      const ms = DATA.months || [], tot = (ty, m) => DATA.stores.filter(r => r.type === ty && r.status !== '폐점').reduce((a, r) => a + (((r.sales || {})[m] || [])[0] || 0), 0);
      const lab = m => +m.slice(5) + '월' + (m === DATA.cur ? ` (1–${DATA.curDay}일)` : '');
      return ['직영', '가맹'].map(ty => `<p class="np-cap">${ty} 월별 매출</p>` + bars(ms.map(m => [lab(m), tot(ty, m)]), won)).join('');
    }
    if (R && R.teams && R.teams.length && /팀/.test(t) && !/배송/.test(t))
      return stats(R.teams.map(m => [m.team, won(m.mtdSales), m.stores + '곳' + (m.growthVsPrevMonth != null ? ' · 전월 대비 ' + pc(m.growthVsPrevMonth, true) : ''), m.growthVsPrevMonth < 0]))
        + `<p class="np-cap">팀별 누적 매출</p>` + bars(R.teams.map(m => [m.team, m.mtdSales, m.stores + '곳']), won);
    if (R && R.tasks && /지시|기한/.test(t)) {
      const b = R.tasks.byStage || {};
      return stats([...['지시', '진행', '보고', '확인'].map(k => [k, (b[k] || 0) + '건']), ['기한 지남', (R.tasks.overdue || []).length + '건', '', (R.tasks.overdue || []).length > 0]]);
    }
    return genericDetail(p);
  }
  const npRow = (k, text, off) => { const i = text.indexOf(': '), t = i > 0 && i < 60 ? text.slice(0, i) : text, p = i > 0 && i < 60 ? text.slice(i + 2) : '';
    return `<li class="${off ? 'off' : ''}"><span class="k">${H(k)}</span>${p ? `<details><summary><h3>${H(t)}</h3></summary><div class="np-detail">${detailHtml(t, p)}</div></details>` : `<div><h3>${H(t)}</h3></div>`}</li>`; };
  const headline = t => { const i = t.search(/[.。]\s/); return i > 20 ? t.slice(0, i + 1) : t; };   // 첫 문장만 큰 제목으로
  // 보고서 숫자 표기: 금액은 억·만원, 비율은 % 소수 1자리
  const won = v => { if (v == null || isNaN(v)) return '—'; const e = Math.floor(v / 1e8), m = Math.round((v % 1e8) / 1e4); return e && m ? `${e}억 ${m.toLocaleString('ko-KR')}만원` : e ? `${e}억원` : m ? `${m.toLocaleString('ko-KR')}만원` : '0원'; };
  const pc = (v, sign) => v == null || isNaN(v) ? '—' : (sign && v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
  function kpiTable(R){
    const d = R.direct || {}, f = R.franchise || {}, tot = (d.mtdSales || 0) + (f.mtdSales || 0), mon = +String(R.month || '').slice(5), thru = R.salesThroughDay;
    const row = (k, x) => `<tr><th>${k}</th><td>${H(x.stores ?? '—')}곳</td><td class="num">${H(won(x.mtdSales))}</td><td class="num${x.growthVsPrevMonth < 0 ? ' neg' : ''}">${H(pc(x.growthVsPrevMonth, true))}</td><td class="num">${H(won(x.dailyAvgPerStore))}</td><td class="num">${H(pc(x.deliveryRatio))}</td></tr>`;
    return `<p class="np-kick">${mon ? mon + '월 ' : ''}${thru ? '1–' + thru + '일 ' : ''}누적 매출</p>
      <h1 class="np-h1">${H(won(tot))}</h1>
      <dl class="np-dek">${[['직영', d], ['가맹', f]].map(([k, x]) => `<div><dt>${k}</dt><dd>${H(won(x.mtdSales))}</dd><dd class="${x.growthVsPrevMonth < 0 ? 'neg' : ''}">전월 대비 ${H(pc(x.growthVsPrevMonth, true))}</dd></div>`).join('')}</dl>
      <table class="np-kpi"><thead><tr><th>구분</th><th>매장</th><th>매출(VAT 포함)</th><th>전월 대비</th><th>점포당 일평균</th><th>배송 비율</th></tr></thead>
      <tbody>${row('직영', d)}${row('가맹', f)}</tbody></table>`;
  }
  function riskTable(R){
    const L = (R.riskStores || []).slice(0, 8); if (!L.length) return '';
    const cnt = {}; (R.riskStores || []).forEach(x => (x.why || []).forEach(w => { const k = /매출 없음/.test(w) ? '매출 없음' : /일평균/.test(w) ? '매출 급감' : /사입/.test(w) ? '사입 의심' : w; cnt[k] = (cnt[k] || 0) + 1; }));
    return `<section class="np-risk"><h2>주의 매장</h2><details><summary><h3>주의 매장 ${H(R.riskStoreCount ?? L.length)}곳, 상위 ${(R.riskStores || []).length}곳 중 ${H(Object.entries(cnt).map(([k, n]) => k + ' ' + n + '곳').join(', '))}</h3></summary>
      <table class="np-kpi"><thead><tr><th>매장</th><th>구분</th><th>사유</th><th>담당</th><th>누적 매출</th></tr></thead>
      <tbody>${L.map(x => `<tr><th>${H(x.name)}</th><td>${H(x.type)}</td><td>${H((x.why || []).join(', '))}</td><td>${H(x.person || '미배정')}</td><td class="num">${H(won(x.mtdSales))}</td></tr>`).join('')}</tbody></table></details></section>`;
  }
  const dLabel = ds => { const t = new Date(ds + 'T00:00:00'); return `${t.getFullYear()}년 ${t.getMonth() + 1}월 ${t.getDate()}일 ${'일월화수목금토'[t.getDay()]}요일`; };
  async function showBrief(d){
    ST.brief = d;
    const el = $('#aiBrief'); if (!el) return;
    const {data, error} = await SBC.from('ai_briefs').select('*').eq('date', d).maybeSingle();
    if (ST.brief !== d) return;
    $('#npDate').textContent = dLabel(d);
    if (error || !data) { $('#npStamp').textContent = ''; el.innerHTML = `<p class="hint np-pad">${H(error ? error.message : '이 날짜 브리핑이 없습니다')}</p>`; return; }
    $('#npStamp').textContent = `${new Date(data.created_at).toLocaleString('sv', {timeZone: 'Asia/Seoul'}).slice(5, 16).replace('-', '.')} 작성 · 비서실장 울트론`;
    // 머리글의 경위 설명은 싣지 않는다. 수집이 멈춰 '오늘 숫자 아님'일 때만 한 줄 경고로.
    const R = data.facts && data.facts.report && (data.facts.report.direct || data.facts.report.franchise) ? data.facts.report : null;
    CUR_R = R;
    const P = parseBrief(data.body), stale = (P.intro.find(x => /오늘 숫자 아님/.test(x)) || '').slice(0, 80), concl = items(P.sec['결론']), prop = items(P.sec['울트론의 제안'] || P.sec['한결의 제안'] || P.sec['제안']);
    const day = scDay(d), first = day.find(r => !r.all_day) || day[0];
    // 이날 하루 (8–20시)
    const S0 = 8, E0 = 20, pct = h => Math.max(0, Math.min(100, (h - S0) / (E0 - S0) * 100));
    const hh = s => { const t = new Date(new Date(s).toLocaleString('en-US', {timeZone: 'Asia/Seoul'})); return t.getHours() + t.getMinutes() / 60; };
    let line = '';
    for (let h = S0; h <= E0; h += 2) line += `<div class="tick" style="left:${pct(h)}%"><span>${h}</span></div>`;
    day.filter(r => !r.all_day).forEach(r => { const a = hh(r.starts_at), b = r.ends_at ? hh(r.ends_at) : a + 1;
      line += `<button type="button" class="ev" data-ceo="${H(r.id)}" style="left:${pct(a)}%;width:${Math.max(6, pct(b) - pct(a))}%" title="${H(kt(r.starts_at))} ${H(r.title)}">${H(r.title)}</button>`; });
    if (!day.length) line += '<div class="empty">이날 잡힌 일정이 없습니다</div>';
    const nowH = hh(new Date()); if (kd(new Date()) === d && nowH >= S0 && nowH <= E0) line += `<div class="now" style="left:${pct(nowH)}%"><i>지금</i></div>`;
    // 다가오는 날 (브리핑 날 다음부터 2주, 5건)
    const ahead = []; for (let i = 1; i <= 14 && ahead.length < 5; i++) { const ds = kd(new Date(new Date(d + 'T12:00:00+09:00').getTime() + i * 864e5)); scDay(ds).forEach(r => { if (ahead.length < 5 && kd(r.starts_at) === ds) ahead.push([ds, r]); }); }
    const other = Object.keys(P.sec).filter(k => !['결론', '한결의 제안', '울트론의 제안', '제안', '직원 보고', '오늘 일정'].includes(k));
    const staffRep = items(P.sec['직원 보고']).map(x => { const m = /^(\S+)\s*·\s*(.+)$/.exec(x); return m ? npRow(m[1], m[2], /이상 없음/.test(m[2])) : npRow('직원', x); });
    const right = [...prop.map((x, i) => npRow('제안 ' + (i + 1), x)), ...other.flatMap(k => items(P.sec[k]).map(x => npRow(k, x, /없음/.test(x))))];
    el.innerHTML = `<div class="np-lead">
        <div class="np-main">${R ? kpiTable(R) : `<h1 class="np-h1">${H(headline(concl[0] || '오늘의 브리핑'))}</h1>`}
          ${stale ? `<p class="np-warn">${H(stale)}</p>` : ''}</div>
        <div class="np-side">
          <section><h2>첫 일정과 승인</h2><div class="np-first">
            <div><b>첫 일정</b><strong>${first ? (first.all_day ? '하루 종일' : H(kt(first.starts_at))) : '없음'}</strong><small>${first ? H(first.title) + (first.place ? ' · ' + H(first.place) : '') : '이날 잡힌 일정이 없습니다'}</small></div>
            <div><b>승인 대기</b><strong>${ST.open.length}건</strong><small>${ST.open[0] ? H(ST.open[0].title) + (ST.open.length > 1 ? ` 외 ${ST.open.length - 1}건` : '') : '기다리는 건이 없습니다'}</small></div></div></section>
          <section><h2>이날 하루</h2><div class="np-day">${line}</div>
            <ul class="np-evs">${day.map(r => `<li><time>${H(r.all_day ? '종일' : kt(r.starts_at))}</time><div><b>${H(r.title)}</b>${r.place ? `<br><span>${H(r.place)}</span>` : ''}</div></li>`).join('')}</ul></section>
        </div></div>
      <div class="np-cols">
        <section><h2>결론</h2><ul class="np-list">${concl.map((c, i) => npRow(String(i + 1), c)).join('') || npRow('—', '결론이 따로 적혀 있지 않습니다', true)}</ul></section>
        <section>${staffRep.length ? `<h2>직원 보고</h2><ul class="np-list">${staffRep.join('')}</ul>` : ''}<h2${staffRep.length ? ' class="np-gap"' : ''}>제안과 승인</h2><ul class="np-list">${right.join('') || npRow('—', '오늘 정하실 제안이 없습니다', true)}</ul></section>
      </div>
      ${R ? riskTable(R) : ''}
      <div class="np-ahead"><h2>다가오는 날</h2><div class="np-steps">${ahead.length ? ahead.map(([ds, r]) => `<button type="button" data-ceo="${H(r.id)}"><b>${H(dLabel(ds).replace(/^\d+년 /, ''))}</b><strong>${H(r.title)}</strong><small>${H(scTime(r))}${r.place ? ' · ' + H(r.place) : ''}</small></button>`).join('') : '<p class="hint">앞으로 2주 잡힌 일정이 없습니다</p>'}</div></div>
      `;
    window.CAL_EXTRA.bind(el);
  }

  // 승인함 (디자인부 시안 A 지면형): 부서 색 띠 · 제목 · 근거 숫자 칸 · "승인하면" 한 줄 · 메모와 버튼
  const apSplit = t => {   // 초안 글에서 숫자 칸과 남는 글을 나눈다
    const parts = String(t || '').replace(/\*\*/g, '').split(/[.。]\s+|,\s+|;\s*|\n+/).map(x => x.trim().replace(/[.。]$/, '')).filter(Boolean);
    const num = [], txt = [];
    parts.forEach(x => { const m = NUMRX.exec(x); if (m && m[1].length <= 18 && num.length < 4) num.push([m[1].replace(/[(:：]\s*$/, '').trim(), m[2].trim()]); else txt.push(x); });
    return {num, txt: txt.join('. ')};
  };
  const card = (r, i) => {
    const effect = (KIND[r.kind] || [, '승인으로 기록됩니다.'])[1];
    const st = STAFF.find(x => x.k === r.staff) || {}, tone = TONE[r.staff] || 'var(--np-ink)';
    const rv = r.review_ok == null ? ['검수 전', ''] : r.review_ok ? ['꼼꼼 검수 통과', 'ok'] : ['꼼꼼 검수 지적 있음', 'bad'];
    const {num, txt} = apSplit(r.draft);
    return `<article class="ap-item" data-id="${H(r.id)}" style="--tone:${tone};animation-delay:${Math.min(i, 6) * 40}ms">
      <div class="ap-band" aria-hidden="true"></div>
      <div class="ap-body"><p class="ap-who"><b>${H(st.dept || st.role || r.staff || '')}</b> · ${H(st.name || '')} · ${H(when(r.created_at))}</p>
        <h3>${H(r.title)}</h3>
        ${num.length ? `<div class="ap-nums">${num.map(([k, v]) => `<div><b>${H(k)}</b><strong class="${/^[-–]|0원$|없음/.test(v) ? 'neg' : ''}">${H(v)}</strong></div>`).join('')}</div>` : ''}
        ${txt ? `<p class="ap-txt">${H(txt)}</p>` : ''}
        <p class="ap-then"><b>승인하면</b> ${H(effect.replace(/^승인하면\s*/, ''))}</p>
        <p class="ap-check ${rv[1]}">${H(rv[0])}</p>
        ${r.review ? `<details class="ap-rev"><summary>검수 의견 보기</summary><div class="report">${md(r.review)}</div></details>` : ''}</div>
      <div class="ap-act"><button type="button" class="ap-memo-t" aria-expanded="false">메모 남기기</button>
        <label class="ap-memo"><span>메모</span><textarea maxlength="500" rows="2" placeholder="반려 이유나 지시" data-memo></textarea></label>
        <div class="ap-btns"><button type="button" class="ghost" data-do="반려">반려</button><button type="button" data-do="승인">승인</button></div></div>
    </article>`;
  };

  function decide(r, decision, memo){
    const fm = $('#dlgForm'), ok = decision === '승인';
    fm.innerHTML = `<h3>${ok ? '승인' : '반려'}할까요?</h3><p class="desc"><b>${H(r.title)}</b><br>${H(kindName(r.kind))} · ${H(r.staff || '')}<br>${ok ? H((KIND[r.kind] || [, '승인으로 기록됩니다.'])[1]) : 'AI 직원에게 반려로 돌아갑니다.'}${memo ? `<br>메모: ${H(memo)}` : ''}</p>
      <p class="hint">한 번 처리하면 되돌릴 수 없습니다.</p>
      <div class="btns"><span></span><div><button value="cancel" class="ghost">취소</button><button value="ok"${ok ? '' : ' class="danger"'}>${ok ? '승인' : '반려'}</button></div></div>`;
    fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value !== 'ok') return; ev.preventDefault(); $('#dlg').close();
      try { const x = await rpc('portal_ai_decide', {p_id: r.id, p_decision: decision, p_memo: memo || null});
        toast(ok ? (x && x.status === '완료' ? '승인했습니다. 바로 반영됐습니다' : '승인했습니다') : '반려했습니다');
      } catch (e) { toast('처리하지 못했습니다: ' + e.message); }
      await load(); renderAll(); };
    $('#dlg').showModal();
  }

  async function render(){
    const sec = $('#tab-ai');
    if (!sec.dataset.built) {
      sec.dataset.built = 1;
      const TABS = [['note', '숫자 노트'], ['brief', '아침 브리핑'], ['ap', '승인함'], ['staff', '직원'], ['cal', '내 일정'], ['done', '처리 기록']];
      sec.innerHTML = `<div class="nt" id="nt">
        <section class="nt-hero"><h1 class="nt-h1" id="ntH1"></h1><p class="nt-lede" id="ntLede"></p>
          <form class="nt-ask" id="ntAsk"><input id="ntQ" aria-label="울트론에게 묻기" maxlength="2000" placeholder="예: 이번 주 가맹 매출 어땠어?"><button type="submit">묻기</button></form>
          <div class="nt-chips" id="ntChips"></div><div id="ntAns"></div></section>
        <div class="nt-book"><div class="nt-bar"><div class="nt-tabs" role="tablist" id="ntTabs">${TABS.map(([k, t], i) => `<button type="button" role="tab" data-pane="${k}" aria-selected="${i === 0}">${t}</button>`).join('')}<i class="nt-ind" aria-hidden="true"></i></div>
          <span class="nt-sp"></span><div class="nt-seg" id="ntSeg" aria-label="매장 구분">${['전체', '직영', '가맹'].map((k, i) => `<button type="button" data-seg="${k}" aria-pressed="${i === 0}">${k}</button>`).join('')}<i class="nt-pill" aria-hidden="true"></i></div><span class="nt-at" id="ntAt"></span></div>
        <div class="nt-pane on" data-pane="note"><div class="nt-grid" id="ntGrid"></div></div>
        <div class="nt-pane" data-pane="brief"><div class="card np" id="aiBriefCard">
        <div class="np-head"><div><span class="np-tab">아침 브리핑</span><p class="np-date" id="npDate">오늘의 브리핑</p></div>
          <div class="np-stamp"><span id="npStamp"></span><select id="aiDates" class="dr-sel" aria-label="브리핑 날짜"></select></div></div>
        <div id="aiBrief"></div></div></div>
      <div class="nt-pane" data-pane="staff"><div id="aiStaffSlot"></div></div>
      <div class="nt-pane" data-pane="cal"><div class="card npcal"><div class="npcal-h"><div><span class="np-tab">내 일정</span><p class="np-date" id="npCalTitle"></p></div>
        <div class="npcal-nav"><button type="button" class="ghost" id="npPrev" title="지난달">이전</button><button type="button" class="ghost" id="npToday">오늘</button><button type="button" class="ghost" id="npNext" title="다음달">다음</button><button type="button" id="aiSchedAdd">울트론에게 일정 맡기기</button></div></div>
        <div id="aiSchedList"></div></div></div>
      <div class="nt-pane" data-pane="ap"><div class="card np ap" id="aiApCard"><span class="np-tab">승인함</span>
        <header class="ap-head"><h2 class="ap-h1" id="aiOpenN">승인 대기</h2><div class="ap-meta"><span id="aiOpenAt"></span><button type="button" class="ghost" id="aiReload">새로고침</button></div></header>
        <div id="aiOpen"></div></div></div>
      <div class="nt-pane" data-pane="done"><div class="card ai-done-card"><div class="card-h"><h3>최근 처리한 건</h3></div><div class="scroll"><table class="tbl" id="aiDone"></table></div></div></div>
      </div></div>`;
      ntWire();
      $('#npPrev').onclick = () => { CALM.m--; if (CALM.m < 0) { CALM.m = 11; CALM.y--; } renderSchedList(); };
      $('#npNext').onclick = () => { CALM.m++; if (CALM.m > 11) { CALM.m = 0; CALM.y++; } renderSchedList(); };
      $('#npToday').onclick = () => { const t = new Date(kd(new Date()) + 'T00:00:00'); CALM.y = t.getFullYear(); CALM.m = t.getMonth(); renderSchedList(); };
      $('#aiReload').onclick = async () => { await load(); SF.at = 0; await refreshSched(); renderAll(); toast('새로 불러왔습니다'); };
      $('#aiSchedAdd').onclick = () => openStaff('비서실장');
      $('#aiDates').onchange = e => showBrief(e.target.value);
      await load();
    }
    renderNote().catch(e => console.error(e));
    if (ST.err) { $('#aiOpen').innerHTML = `<div class="ap-err" role="alert"><p class="ap-e1">승인함을 불러오지 못했습니다</p><p class="hint">새로고침을 눌러 다시 불러와 주세요. 이미 누른 승인은 저장돼 있습니다. (${H(ST.err)})</p></div>`; return; }
    $('#aiOpenN').innerHTML = `승인 대기 ${ST.open.length}건${ST.open.length ? '<small>오늘 정하실 것</small>' : ''}`;
    $('#aiOpenAt').textContent = new Date().toTimeString().slice(0, 5) + ' 갱신';
    $('#aiOpen').innerHTML = ST.open.length ? ST.open.map(card).join('')
      : '<div class="ap-empty"><p class="ap-e1">오늘 정하실 것이 없습니다</p><p class="hint">직원들이 새로 올리면 여기와 아침 브리핑에 함께 뜹니다.</p></div>';
    $('#aiOpen').querySelectorAll('.ap-item').forEach(el => {
      const r = ST.open.find(x => x.id === el.dataset.id), t = el.querySelector('.ap-memo-t');
      t.onclick = () => { const o = el.classList.toggle('memo-on'); t.setAttribute('aria-expanded', o); if (o) el.querySelector('[data-memo]').focus(); };
      el.querySelectorAll('[data-do]').forEach(b => b.onclick = () => decide(r, b.dataset.do, el.querySelector('[data-memo]').value.trim()));
    });
    $('#aiDates').innerHTML = ST.briefs.map(b => `<option value="${H(b.date)}"${b.date === ST.brief ? ' selected' : ''}>${H(b.date)}</option>`).join('') || '<option>브리핑 없음</option>';
    if (ST.brief) showBrief(ST.brief); else $('#aiBrief').innerHTML = '<p class="hint">아직 브리핑이 없습니다. 매일 10시에 비서실장 울트론이 씁니다.</p>';
    renderStaff().catch(e => console.error(e)); renderSchedList();
    $('#aiDone').innerHTML = ST.done.length ? `<thead><tr><th class="l">처리</th><th class="l">구분</th><th class="l">건</th><th class="l">결과</th><th class="l">메모</th></tr></thead><tbody>${ST.done.map(r => `<tr><td class="l">${H(when(r.decided_at))}</td><td class="l">${H(kindName(r.kind))}</td><td class="l">${H(r.title)}</td><td class="l"><span class="ai-st st-${r.status === '반려' ? 'no' : 'yes'}">${H(r.status)}</span></td><td class="l hint">${H(r.memo || '')}</td></tr>`).join('')}</tbody>` : '<tbody><tr><td class="l hint">아직 처리한 건이 없습니다.</td></tr></tbody>';
  }

  /* ---------- 숫자 노트 (디자인부 통합 시안, 흑백) ----------
     바탕: 탭과 전체·직영·가맹 거르개가 모든 숫자판을 바꾼다. 위에 울트론에게 묻는 창,
     오늘 흐름(매장 → 대표 결정), 이번 주 띠와 결정 창, 매장 지도, 직원 실시간 기록.
     모션: M42 제목, M34 칩, M37 답·카드, M35 탭, M32 거르개, M29 숫자, M15 흐름, M04 막힌 칸, M16 도넛, M13 막대, M41 결정 창, M43 지도·목록, M12 실시간, M02·M03 불러오는 중 */
  const NT = {seg: '전체', chip: '오늘 브리핑', ap: null, latest: null, at: 0, io: null};
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  function ntSlide(box, sel, ind){   // M35 탭 밑줄 · M32 거르개 알약을 고른 칸으로 미끄러뜨린다
    const b = box.querySelector(sel), i = box.querySelector(ind); if (!b || !i) return;
    i.style.width = b.offsetWidth + 'px'; i.style.transform = `translateX(${b.offsetLeft}px)`;
  }
  function ntPane(k){
    $('#ntTabs').querySelectorAll('[data-pane]').forEach(b => b.setAttribute('aria-selected', b.dataset.pane === k));
    document.querySelectorAll('#nt .nt-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === k));
    $('#ntSeg').hidden = k !== 'note'; ntSlide($('#ntTabs'), '[aria-selected=true]', '.nt-ind');
    if (k === 'note') ntReveal();
  }
  function ntWire(){
    $('#ntTabs').querySelectorAll('[data-pane]').forEach(b => b.onclick = () => ntPane(b.dataset.pane));
    $('#ntSeg').querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { NT.seg = b.dataset.seg;
      $('#ntSeg').querySelectorAll('[data-seg]').forEach(x => x.setAttribute('aria-pressed', x === b)); ntSlide($('#ntSeg'), '[aria-pressed=true]', '.nt-pill'); ntGrid(); });
    $('#ntAsk').onsubmit = e => { e.preventDefault(); const q = $('#ntQ').value.trim(); openStaff('비서실장'); const t = $('#sdBody'); if (t && q) { t.value = q; t.focus(); } };
    addEventListener('resize', () => { if (!$('#ntTabs')) return; ntSlide($('#ntTabs'), '[aria-selected=true]', '.nt-ind'); ntSlide($('#ntSeg'), '[aria-pressed=true]', '.nt-pill'); });
    requestAnimationFrame(() => { ntSlide($('#ntTabs'), '[aria-selected=true]', '.nt-ind'); ntSlide($('#ntSeg'), '[aria-pressed=true]', '.nt-pill'); });
  }
  // M29 숫자 롤링: 자릿수마다 0–9 기둥을 세워 위로 굴린다
  const roll = s => H(s).replace(/\d/g, d => `<span class="rd" style="--d:${d}" aria-hidden="true"><span>${[...'0123456789'].map(n => `<i>${n}</i>`).join('')}</span></span>`);
  const rollA = s => `<span class="nt-sr">${H(s)}</span>${roll(s)}`;   // 읽기 프로그램에는 숫자 그대로
  // M37 페이드 업 + M43 스태거: 화면에 들어온 카드만 차례로
  function ntReveal(){
    const ws = [...document.querySelectorAll('#ntGrid .nt-w:not(.in)')];
    if (RM.matches || !('IntersectionObserver' in window)) { ws.forEach(w => w.classList.add('in')); return; }
    if (!NT.io) NT.io = new IntersectionObserver(es => { let n = 0; es.forEach(e => { if (e.isIntersecting) { const w = e.target; w.style.setProperty('--i', n++); requestAnimationFrame(() => w.classList.add('in')); NT.io.unobserve(w); } }); }, {threshold: .12});
    ws.forEach(w => NT.io.observe(w));
  }
  const nKind = r => r.type === '직영' ? '직영' : r.type === '가맹' ? '가맹' : '';
  function monthly(ty){
    if (typeof DATA === 'undefined' || !DATA || !DATA.stores || !DATA.months) return [];
    return DATA.months.map(m => [m, DATA.stores.filter(r => ty === '전체' ? nKind(r) : nKind(r) === ty).reduce((a, r) => a + ((((r.sales || {})[m]) || [])[0] || 0), 0)]);
  }
  const pts = (v, w, h) => { const mx = Math.max(...v, 1) * 1.08; return v.map((x, i) => `${(v.length > 1 ? i / (v.length - 1) * w : w / 2).toFixed(1)},${(h - x / mx * h).toFixed(1)}`).join(' '); };
  const ntAnswer = () => {
    const R = NT.latest && NT.latest.R, P = NT.latest && NT.latest.P, open = ST.open;
    const A = {
      '오늘 브리핑': () => { const c = P ? items(P.sec['결론']) : []; return ['울트론 · ' + (NT.latest ? when(NT.latest.created_at) + ' 보고' : '브리핑 없음'), c[0] ? headline(c[0]).replace(/:.*$/, '') : '아직 오늘 브리핑이 없습니다', c[1] ? c[1].replace(/:.*$/, '') : '매일 10시에 울트론이 씁니다.', 'brief']; },
      '정하실 것': () => ['울트론 · 승인함', open.length ? `정하실 것 ${open.length}건이 기다립니다` : '오늘 정하실 것이 없습니다', open[0] ? `가장 먼저 올라온 건: ${open[0].title}` : '올라오면 오늘 흐름의 마지막 칸이 검게 바뀝니다.', 'ntAp'],
      '잘한 매장': () => { const t = R && R.topStoresLastDay && R.topStoresLastDay[0]; return ['모아 취합 · 울트론 정리', t ? `최근 하루 매출 1위는 ${t.name}입니다` : '매장 매출 자료가 아직 없습니다', t ? `${t.type} · ${won(t.sales)}` : '', 'ntSt']; },
      '주의 매장': () => { const L = (R && R.riskStores) || []; return ['울트론 · 주의 매장', L.length ? `주의 매장 ${R.riskStoreCount ?? L.length}곳이 있습니다` : '주의 매장이 없습니다', L.slice(0, 3).map(x => x.name).join(', '), 'ntMap']; },
    };
    const [a, b, c, go] = A[NT.chip]();
    return `<div class="nt-ans" role="status"><small>${H(a)}</small><b>${H(b)}</b>${c ? `<p>${H(c)}</p>` : ''}<button type="button" data-go="${go}">관련 숫자판 보기</button></div>`;
  };
  function ntChips(){
    $('#ntChips').innerHTML = ['오늘 브리핑', '정하실 것', '잘한 매장', '주의 매장'].map(k => `<button type="button" data-chip="${k}" aria-pressed="${k === NT.chip}">${k}</button>`).join('');
    $('#ntAns').innerHTML = ntAnswer();
    $('#ntChips').querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { NT.chip = b.dataset.chip; ntChips(); });
    $('#ntAns').querySelectorAll('[data-go]').forEach(b => b.onclick = () => ntGo(b.dataset.go));
  }
  function ntGo(id){
    if (['brief', 'ap', 'staff', 'cal', 'done'].includes(id)) { ntPane(id); $('#ntTabs').scrollIntoView({behavior: RM.matches ? 'auto' : 'smooth', block: 'start'}); return; }
    ntPane('note'); const e = $('#' + id); if (!e) return;
    e.scrollIntoView({behavior: RM.matches ? 'auto' : 'smooth', block: 'center'}); e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash');
  }
  function ntDecide(){
    const L = ST.open, box = $('#ntAp'); if (!box) return;
    if (!L.length) { box.innerHTML = `<h2>결정 창 <span>0건</span></h2><p class="nt-empty">오늘 정하실 것이 없습니다. 올라오면 이번 주 띠가 검게 바뀌고 여기에 열립니다.</p>`; return; }
    const r = L.find(x => x.id === NT.ap) || L[0]; NT.ap = r.id;
    const st = STAFF.find(x => x.k === r.staff) || {}, {num, txt} = apSplit(r.draft), effect = (KIND[r.kind] || [, '승인으로 기록됩니다.'])[1];
    box.innerHTML = `<h2>결정 창 <span>${L.length}건 대기</span></h2><div class="nt-dec" key="${H(r.id)}">
      <p class="nt-who">${H(when(r.created_at))} · ${H(st.dept || st.role || r.staff || '')} ${H(st.name || '')}</p><h3>${H(r.title)}</h3>
      ${num.length ? `<dl class="nt-nums">${num.map(([k, v]) => `<div><dt>${H(k)}</dt><dd>${H(v)}</dd></div>`).join('')}</dl>` : ''}
      ${txt ? `<p class="nt-txt">${H(txt)}</p>` : ''}<p class="nt-then"><b>승인하면</b> ${H(effect.replace(/^승인하면\s*/, ''))}</p>
      <label class="nt-memo"><span>메모 (반려 이유나 지시)</span><textarea rows="2" maxlength="500" data-memo></textarea></label>
      <div class="nt-btns"><button type="button" class="nt-gh" data-do="반려">반려</button><button type="button" class="nt-pri" data-do="승인">승인</button></div></div>
      ${L.length > 1 ? `<div class="nt-more">${L.map(x => { const s = STAFF.find(y => y.k === x.staff) || {}; return `<button type="button" data-ap="${H(x.id)}" aria-pressed="${x.id === r.id}">${H(s.name || x.staff)} · ${H(x.title.slice(0, 14))}${x.title.length > 14 ? '…' : ''}</button>`; }).join('')}</div>` : ''}`;
    box.querySelectorAll('[data-do]').forEach(b => b.onclick = () => decide(r, b.dataset.do, box.querySelector('[data-memo]').value.trim()));
    box.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => { NT.ap = b.dataset.ap; ntDecide(); ntWeekSel(); });
  }
  const ntWeekSel = () => document.querySelectorAll('#ntWeek [data-ap]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ap === NT.ap));
  function ntGrid(){
    const g = $('#ntGrid'); if (!g) return;
    const R = NT.latest && NT.latest.R, d = (R && R.direct) || {}, f = (R && R.franchise) || {}, seg = NT.seg;
    const X = seg === '직영' ? d : seg === '가맹' ? f : {mtdSales: (d.mtdSales || 0) + (f.mtdSales || 0), growthVsPrevMonth: d.mtdSales != null && f.mtdSales != null && d.growthVsPrevMonth != null && f.growthVsPrevMonth != null ? ((d.mtdSales + f.mtdSales) / (d.mtdSales / (1 + d.growthVsPrevMonth) + f.mtdSales / (1 + f.growthVsPrevMonth)) - 1) : null};
    const mon = R && R.month ? +String(R.month).slice(5) + '월' : '이번 달', thru = R && R.salesThroughDay ? ` 1–${R.salesThroughDay}일` : '';
    const full = L => L.filter(x => typeof DATA === 'undefined' || !DATA || x[0] !== DATA.cur);   // 진행 중인 달은 덜 찬 숫자라 추이에서 뺀다
    const M = full(monthly(seg)), MD = full(monthly('직영')).map(x => x[1]), MF = full(monthly('가맹')).map(x => x[1]);
    const spark = v => v.length > 1 ? `<svg class="nt-spark" viewBox="0 0 200 26" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts(v, 200, 26)}"/></svg>` : '';
    const kpi = [[seg + ' ' + mon + ' 매출', won(X.mtdSales), X.growthVsPrevMonth, M.map(x => x[1])], ['직영', won(d.mtdSales), d.growthVsPrevMonth, MD], ['가맹', won(f.mtdSales), f.growthVsPrevMonth, MF], ['정하실 것', ST.open.length + '건', null, null]];
    // 오늘 흐름
    const sQ = staffState(STAFF.find(x => x.k === '검수')), sB = staffState(STAFF.find(x => x.k === '발주')), sM = staffState(STAFF.find(x => x.k === '취합'));
    const nStores = typeof DATA !== 'undefined' && DATA && DATA.stores ? DATA.stores.filter(r => r.status !== '폐점').length : null;
    const flow = [['01 매출 수집', nStores != null ? nStores + '곳' : '—', '모아 · ' + (sM.task || sM.state), 'ntMap'], ['02 숫자 검수', sQ.state, '꼼꼼 · ' + (sQ.task || '기록 없음'), 'staff'], ['03 발주 점검', sB.state, '채움 · ' + (sB.task || '기록 없음'), 'staff'],
      ['04 울트론 보고', NT.latest ? when(NT.latest.created_at).slice(6) : '—', NT.latest ? NT.latest.date.slice(5).replace('-', '.') + ' 브리핑' : '브리핑 없음', 'brief'], ['05 대표 결정', ST.open.length + '건', ST.open.length ? '여기서 기다립니다' : '기다리는 일 없음', 'ntAp']];
    // 이번 주 (월–일)
    const today = kd(new Date()), t0 = new Date(today + 'T12:00:00+09:00'), dow = (t0.getUTCDay() + 6) % 7;
    const days = Array.from({length: 7}, (_, i) => kd(new Date(t0.getTime() + (i - dow) * 864e5)));
    const idx = s => { const k = kd(s); return k < days[0] ? 0 : k > days[6] ? 6 : days.indexOf(k); };
    const bar = (a, b, txt, cls, attr) => `<button type="button" class="nt-bar ${cls}" ${attr} style="--a:${a};--b:${b - a + 1}">${H(txt)}</button>`;
    const rows = [];
    rows.push(['내 일정', '울트론 관리', days.map((ds, i) => { const L = scDay(ds); return L.length ? `<button type="button" class="nt-bar ev" data-ceo="${H(L[0].id)}" style="--a:${i};--b:1" title="${H(L.map(x => scTime(x) + ' ' + x.title).join(' / '))}">${H(L[0].all_day ? '' : kt(L[0].starts_at) + ' ')}${H(L[0].title)}${L.length > 1 ? ' 외 ' + (L.length - 1) : ''}</button>` : ''; }).join('')]);
    ST.open.slice(0, 4).forEach(r => { const s = STAFF.find(x => x.k === r.staff) || {}; rows.push([r.title.length > 12 ? r.title.slice(0, 12) + '…' : r.title, (s.dept || s.role || r.staff) + ' ' + (s.name || ''), bar(idx(r.created_at), days.indexOf(today), (s.name || r.staff) + ' · 결정 대기', 'wait', `data-ap="${H(r.id)}" aria-pressed="${r.id === NT.ap}"`)]); });
    SF.reqs.filter(q => kd(q.created_at) >= days[0]).slice(0, 3).forEach(q => { const s = STAFF.find(x => x.k === q.staff) || {}; rows.push([String(q.body || '').slice(0, 12) + (String(q.body || '').length > 12 ? '…' : ''), '맡긴 일 · ' + (s.name || q.staff), bar(idx(q.created_at), q.status === '완료' || q.status === '취소' ? idx(q.created_at) : days.indexOf(today), (s.name || q.staff) + ' · ' + q.status, q.status === '완료' ? 'done' : '', `data-staff="${H(q.staff)}"`)]); });
    // 매장 지도
    const risk = new Set(((R && R.riskStores) || []).map(x => x.name));
    const all = typeof DATA !== 'undefined' && DATA && DATA.stores ? DATA.stores.filter(r => nKind(r) && (seg === '전체' || nKind(r) === seg)) : [];
    const cnt = {ok: 0, g: 0, c: 0}; const cells = all.map((r, i) => { const c = r.status === '폐점' ? 'c' : risk.has(r.name) ? 'g' : 'ok'; cnt[c]++; return `<i class="${c}" style="--i:${i}" title="${H(r.name)}${c === 'c' ? ' · 폐점' : c === 'g' ? ' · 주의' : ''}"></i>`; }).join('');
    const top = ((R && R.topStoresLastDay) || []).filter(x => seg === '전체' || x.type === seg).slice(0, 6);
    const teams = (R && R.teams) || [], tmx = Math.max(...teams.map(m => m.mtdSales || 0), 1);
    const r0 = 56, c0 = 2 * Math.PI * r0, tot = (d.mtdSales || 0) + (f.mtdSales || 0), fr = tot ? (f.mtdSales || 0) / tot : 0;
    const dRatio = X.deliveryRatio != null ? X.deliveryRatio : null;
    const act = SF.act.filter(x => x.phase !== '시작').slice(0, 8);
    g.innerHTML = `
      <section class="nt-w c12 nt-kpi" id="ntKpi">${kpi.map(([k, v, gr, s]) => `<div><dt>${H(k)}</dt><dd class="nt-num">${rollA(v)}${gr != null ? `<em class="${gr < 0 ? 'neg' : ''}">${H(pc(gr, true))}</em>` : ''}</dd>${s ? spark(s) : '<span class="nt-spark"></span>'}</div>`).join('')}</section>
      <section class="nt-w c12"><h2>오늘 흐름 <span>매장에서 대표님까지 · 칸을 누르면 그 일로</span></h2><div class="nt-flow">${flow.map(([k, b, s, go], i) => `<button type="button" class="${i === 4 && ST.open.length ? 'hot' : ''}" style="--i:${i}" data-go="${go}"><small>${H(k)}</small><b>${H(b)}</b><span>${H(s)}</span></button>`).join('')}</div></section>
      <section class="nt-w c5"><h2>월별 매출 <span>${H(seg)} · 지난 ${M.length}개월 (이번 달 제외)</span></h2>${M.length > 1 ? `<svg class="nt-line" viewBox="0 0 600 170" preserveAspectRatio="none" aria-label="${H(seg)} 월별 매출">${[.25, .5, .75].map(y => `<line x1="0" x2="600" y1="${170 * y}" y2="${170 * y}"/>`).join('')}<polyline points="${pts(M.map(x => x[1]), 600, 170)}"/></svg><p class="nt-axis">${M.map(x => `<span>${+x[0].slice(5)}월</span>`).join('')}</p>` : '<p class="nt-empty">매장 자료가 아직 없습니다</p>'}</section>
      <section class="nt-w c4"><h2>매출 비중 <span>${H(mon)}${H(thru)}</span></h2><div class="nt-don"><svg viewBox="0 0 140 140" aria-label="가맹 ${Math.round(fr * 100)}% 직영 ${100 - Math.round(fr * 100)}%"><circle cx="70" cy="70" r="${r0}" class="d0"/><circle cx="70" cy="70" r="${r0}" class="d1" style="--c:${c0};--to:${c0 * (1 - fr)}" transform="rotate(-90 70 70)"/></svg><div><b>${H(won(tot).replace(/ \d.*$/, '').replace('원', ''))}</b><small>가맹 ${Math.round(fr * 100)} · 직영 ${100 - Math.round(fr * 100)}</small></div></div><p class="nt-leg"><span><i class="k1"></i>가맹</span><span><i class="k2"></i>직영</span></p></section>
      <section class="nt-w c3 nt-big"><h2>${H(seg)} ${H(mon)} 매출</h2><span class="n nt-num">${rollA(won(X.mtdSales))}</span><span class="d">${H(pc(X.growthVsPrevMonth, true))} 전월 대비</span>
        ${dRatio != null ? `<div class="nt-goal"><small>배송 비율 ${H(pc(dRatio))}</small><i><b style="--f:${Math.min(1, dRatio)}"></b></i></div>` : X.dailyAvgPerStore ? `<p class="nt-sub">점포당 일평균 ${H(won(X.dailyAvgPerStore))}</p>` : ''}</section>
      <section class="nt-w c7"><h2>이번 주 <span>검은 띠가 결정 대기 · 누르면 결정 창에</span></h2><div class="nt-wkw"><div class="nt-wk" id="ntWeek" style="--now:${(days.indexOf(today) + .5) / 7}"><div class="h"></div>${days.map(ds => { const t = new Date(ds + 'T12:00:00+09:00'); return `<div class="h${ds === today ? ' t' : ''}">${t.getUTCMonth() + 1}.${t.getUTCDate()} ${'월화수목금토일'[(t.getUTCDay() + 6) % 7]}</div>`; }).join('')}
        ${rows.map(([n, s, lane], i) => `<div class="n">${H(n)}<small>${H(s)}</small></div><div class="lane" style="--i:${i}">${lane}</div>`).join('')}<span class="now" aria-hidden="true"></span></div></div></section>
      <section class="nt-w c5" id="ntAp"></section>
      <section class="nt-w c7" id="ntSt"><h2>최근 하루 매출 상위 <span>${H(seg)}</span></h2>${top.length ? `<table class="nt-tb"><thead><tr><th>매장</th><th>구분</th><th class="r">매출</th></tr></thead><tbody>${top.map((x, i) => `<tr style="--i:${i}"><td>${H(x.name)}</td><td class="nt-s">${H(x.type)}</td><td class="r">${H(won(x.sales))}</td></tr>`).join('')}</tbody></table>` : '<p class="nt-empty">이 구분의 매장 자료가 없습니다</p>'}</section>
      <section class="nt-w c5"><h2>담당 팀별 <span>${H(mon)} 누적</span></h2>${teams.length ? `<div class="nt-rg">${teams.map((m, i) => `<div style="--i:${i}"><span>${H(m.team)}</span><i><b style="--f:${(m.mtdSales || 0) / tmx}"></b></i><span>${H(won(m.mtdSales).replace(/만원$/, '만'))}</span></div>`).join('')}</div>` : '<p class="nt-empty">팀 자료가 없습니다</p>'}</section>
      <section class="nt-w c7" id="ntMap"><h2>매장 ${all.length}곳 지금 상태 <span>한 칸이 한 매장</span></h2>${all.length ? `<div class="nt-map" aria-label="매장 상태">${cells}</div><p class="nt-leg"><span><i class="ok"></i>운영 ${cnt.ok}</span><span><i class="g"></i>주의 ${cnt.g}</span><span><i class="c"></i>폐점 ${cnt.c}</span></p>` : '<p class="nt-empty">매장 자료가 아직 없습니다</p>'}</section>
      <section class="nt-w c5" id="ntLog"><h2><span class="nt-live"><i></i>직원 실시간 기록</span> <span>${SF.actErr ? '기록표 연결 전' : '최근 ' + act.length + '건'}</span></h2>${act.length ? `<ul class="nt-log">${act.map((x, i) => { const s = STAFF.find(y => y.k === x.staff) || {}; return `<li style="--i:${i}"><time>${H(kt(x.created_at))}</time><span><b>${H(s.name || x.staff)}</b> ${H(x.task || '')}${x.summary ? ' · ' + H(String(x.summary).slice(0, 60)) : ''}</span></li>`; }).join('')}</ul>` : '<p class="nt-empty">아직 기록이 없습니다</p>'}</section>`;
    ntDecide();
    g.querySelectorAll('[data-go]').forEach(b => b.onclick = () => ntGo(b.dataset.go));
    g.querySelectorAll('#ntWeek [data-ap]').forEach(b => b.onclick = () => { NT.ap = b.dataset.ap; ntDecide(); ntWeekSel(); const w = $('#ntAp'); w.classList.remove('pop'); void w.offsetWidth; w.classList.add('pop'); });
    g.querySelectorAll('#ntWeek [data-staff]').forEach(b => b.onclick = () => openStaff(b.dataset.staff));
    window.CAL_EXTRA.bind(g);
    ntReveal();
  }
  async function renderNote(){
    const g = $('#ntGrid'); if (!g) return;
    if (!g.innerHTML) g.innerHTML = Array.from({length: 6}, (_, i) => `<div class="nt-w nt-skel ${i ? 'c4' : 'c12'}"><i></i><i></i><i></i></div>`).join('');   // M02·M03
    if (ST.err) { g.innerHTML = `<div class="nt-w c12 nt-err in" role="alert"><b>내 ERP를 불러오지 못했습니다</b><p>인터넷 연결을 확인한 뒤 새로고침해 주세요. 이미 누른 승인은 저장돼 있습니다.</p><p class="nt-s">${H(ST.err)}</p></div>`; return; }
    const top = ST.briefs[0];
    if (top && (!NT.latest || NT.latest.date !== top.date || NT.latest.created_at !== top.created_at)) {
      const {data} = await SBC.from('ai_briefs').select('date, created_at, body, facts').eq('date', top.date).maybeSingle();
      if (data) { const R = data.facts && data.facts.report && (data.facts.report.direct || data.facts.report.franchise) ? data.facts.report : null; NT.latest = {...data, R, P: parseBrief(data.body)}; }
    }
    try { await loadStaff(); } catch (e) {}
    const R = NT.latest && NT.latest.R, mon = R && R.month ? +String(R.month).slice(5) + '월' : '이번 달';
    const h1 = `${mon} 매출, 어디서 늘었을까`;
    if ($('#ntH1').dataset.t !== h1) { $('#ntH1').dataset.t = h1; $('#ntH1').innerHTML = h1.split(' ').map((w, i) => `<span class="wd"><span style="--i:${i}">${w === '어디서' ? `<em>${H(w)}</em>` : H(w)}</span></span>`).join(' '); }   // M42
    const nd = new Date(), dl = `${nd.getMonth() + 1}월 ${nd.getDate()}일 ${'일월화수목금토'[nd.getDay()]}요일`;
    $('#ntLede').textContent = `${dl} · 울트론에게 묻거나, 아래 거르개를 바꿔 직접 뒤져 보세요`;
    $('#ntAt').textContent = new Date().toTimeString().slice(0, 5) + ' 갱신';
    ntChips(); ntGrid();
  }

  DR.tab({id: 'ai', label: '내 ERP', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M8 9.5h8M8 13h5"/><path d="m13.5 16.5 1.7 1.7 3.3-3.4"/></svg>'});
  const btn = document.querySelector('#tabs [data-tab="ai"]');
  // AI 직원은 내 ERP 앱(?app=erp)에서만 연다. 운영 포털에서는 이 메뉴를 늘 숨기고(ai.erp 권한은 앱에서만 준다),
  // 대표이사에게는 내 ERP를 새 창으로 여는 링크만 둔다.
  btn.dataset.perm = 'ai.erp'; btn.classList.add('hidden');
  const dot = btn.querySelector('.dr-new'); if (dot) dot.remove();
  // 메뉴 순서: 대시보드 바로 다음
  const dash = document.querySelector('#tabs [data-tab="dash"]'); if (dash) dash.after(btn);

  /* ---------- 대시보드 'AI 직원 현황' 카드 ----------
     ai_activity(작업 기록)의 직원별 마지막 줄 + 승인 대기 + 마지막 브리핑. 1분마다 새로 받는다. */
  const STAFF = [
    {k: '비서실장', ex: '내일 오후 2시 강동구청점 방문 일정 잡아 줘', name: '울트론', role: '비서실장', next: '매일 10:00 아침 브리핑', look: 'tie'},
    {k: '취합', ex: '어제 매출이 빠진 매장 찾아 줘', name: '모아', role: '취합부장', dept: '취합부', next: '매일 아침 수집·연결 점검', look: 'headset',
      members: [{name: '살핌', role: '수집 점검', look: 'scope'}, {name: '이음', role: '매장 연결', look: 'link'}, {name: '찾음', role: '문서 검색', look: 'book'}, {name: '배움', role: '학습', look: 'cap'}]},
    {k: '발주', ex: '이번 주 가맹점 미발주 매장 다시 봐 줘', name: '채움', role: '발주부장', dept: '발주부', next: '매일 아침 공백·요청 점검', look: 'helmet',
      members: [{name: '메움', role: '미발주·사입', look: 'box'}, {name: '맞춤', role: '발주서·정산', look: 'pencil'}, {name: '돌봄', role: '매장 요청', look: 'wrench'}]},
    {k: '검수', ex: '지난주 승인 요청 숫자 다시 맞춰 봐 줘', name: '꼼꼼', role: '검수부장', dept: '검수부', next: '매일 아침 숫자·표기 검수', look: 'glasses',
      members: [{name: '셈', role: '숫자 재계산', look: 'calc'}, {name: '다듬', role: '보고 표기', look: 'pen'}]},
    {k: '디자인', ex: '내 ERP 첫 화면을 더 예쁘게 시안 두 개 만들어 줘', name: '결', role: '디자인부장', dept: '디자인부', next: '맡기면 시안 두 개와 추천안', look: 'beret',
      members: [{name: '이름', role: '화면 시안', look: 'palette'}, {name: '빈틈', role: '화면 검수', look: 'eye'}]},
    {k: '정산', ex: '', name: '맞춤', role: '정산', next: '2단계 예정'},
  ];
  // 내 ERP 앱은 흑백(대표이사 지시 2026-12-17): 부서 색 대신 검정에서 회색까지 단계로 나눈다
  const TONE = document.documentElement.dataset.app === 'erp'
    ? {'비서실장': '#111111', '취합': '#3a3a3a', '발주': '#5c5c5c', '검수': '#7a7a7a', '디자인': '#2a2a2a'}
    : {'비서실장': '#e3120b', '취합': '#2e6f8e', '발주': '#c27a12', '검수': '#5b4a9e', '디자인': '#2f7d5b'};
  // 캐릭터: 둥근 네모 얼굴 + 직원마다 다른 소품. 일하는 중이면 눈이 화면을 보고 몸이 살짝 흔들린다.
  function face(look, tone, size){
    const acc = {
      tie: `<path d="M30 52l4 6 4-6-4-3z" fill="${tone}"/>`,
      headset: `<path d="M14 30a20 20 0 0 1 40 0" stroke="#1d1d1d" stroke-width="3" fill="none"/><rect x="10" y="28" width="7" height="12" rx="2" fill="#1d1d1d"/><path d="M17 40q4 8 12 7" stroke="#1d1d1d" stroke-width="2" fill="none"/>`,
      helmet: `<path d="M13 25q21-18 42 0v3H13z" fill="${tone}"/><rect x="31" y="11" width="6" height="7" fill="#fff" opacity=".7"/>`,
      glasses: `<rect x="19" y="29" width="12" height="9" rx="2" stroke="#1d1d1d" stroke-width="2.2" fill="none"/><rect x="37" y="29" width="12" height="9" rx="2" stroke="#1d1d1d" stroke-width="2.2" fill="none"/><path d="M31 33h6" stroke="#1d1d1d" stroke-width="2"/>`,
      scope: `<circle cx="51" cy="47" r="6" stroke="#1d1d1d" stroke-width="2.4" fill="#fff" opacity=".9"/><path d="M55 51l5 5" stroke="#1d1d1d" stroke-width="3"/>`,
      link: `<rect x="44" y="45" width="10" height="6" rx="3" stroke="#1d1d1d" stroke-width="2" fill="none"/><rect x="50" y="49" width="10" height="6" rx="3" stroke="#1d1d1d" stroke-width="2" fill="none"/>`,
      book: `<rect x="44" y="44" width="15" height="11" fill="#fff" stroke="#1d1d1d" stroke-width="2"/><path d="M51.5 44v11" stroke="#1d1d1d" stroke-width="1.5"/>`,
      cap: `<path d="M16 22l18-8 18 8-18 7z" fill="#1d1d1d"/><path d="M48 24v8" stroke="#1d1d1d" stroke-width="2"/>`,
      box: `<rect x="45" y="44" width="14" height="12" fill="#e8c28a" stroke="#1d1d1d" stroke-width="2"/><path d="M45 49h14" stroke="#1d1d1d" stroke-width="1.5"/>`,
      pencil: `<path d="M46 58l12-12 3 3-12 12h-3z" fill="#f3c24f" stroke="#1d1d1d" stroke-width="1.8"/>`,
      wrench: `<path d="M47 57l9-9m0 0a4 4 0 1 0 4-4l-2 3-2-1-1-2 3-2a4 4 0 0 0-2 6" stroke="#1d1d1d" stroke-width="2.4" fill="none"/>`,
      calc: `<rect x="45" y="42" width="13" height="16" rx="2" fill="#fff" stroke="#1d1d1d" stroke-width="2"/><path d="M48 46h7M48 50h2M53 50h2M48 54h2M53 54h2" stroke="#1d1d1d" stroke-width="1.6"/>`,
      beret: `<path d="M14 24q20-16 40 0q-20 5-40 0z" fill="#1d1d1d"/><path d="M34 12v-3" stroke="#1d1d1d" stroke-width="3" stroke-linecap="round"/>`,
      palette: `<path d="M45 50q0-9 8-9t9 7q0 4-4 4h-3q-2 0-2 2t-2 3q-6 0-6-7z" fill="#fff" stroke="#1d1d1d" stroke-width="1.8"/><circle cx="50" cy="47" r="1.6" fill="#e3120b"/><circle cx="55" cy="45" r="1.6" fill="#2e6f8e"/><circle cx="59" cy="49" r="1.6" fill="#c27a12"/>`,
      eye: `<path d="M44 50q8-8 16 0q-8 8-16 0z" fill="#fff" stroke="#1d1d1d" stroke-width="1.8"/><circle cx="52" cy="50" r="2.6" fill="${tone}"/>`,
      pen: `<path d="M46 59l3-9 9-9 3 3-9 9z" fill="${tone}" stroke="#1d1d1d" stroke-width="1.6"/>`,
    }[look] || '';
    return `<svg class="ch" viewBox="0 0 68 68" width="${size}" height="${size}" aria-hidden="true">
      <g class="ch-body"><rect x="12" y="14" width="44" height="44" rx="14" fill="${tone}"/><rect x="16" y="19" width="36" height="30" rx="10" fill="#fff"/>
      <g class="ch-eyes"><rect x="24" y="30" width="5" height="7" rx="2.5" fill="#1d1d1d"/><rect x="39" y="30" width="5" height="7" rx="2.5" fill="#1d1d1d"/></g>
      <path class="ch-mouth" d="M29 42q5 4 10 0" stroke="#1d1d1d" stroke-width="2.2" fill="none" stroke-linecap="round"/>${acc}</g></svg>`;
  }
  const SF = {at: 0, act: [], actErr: '', open: [], lastReq: {}, brief: null, busy: null, reqs: [], reqErr: ''};
  const ago = s => { const m = Math.round((Date.now() - new Date(s)) / 6e4); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  async function loadStaff(force){
    if (!force && Date.now() - SF.at < 6e4) return;
    if (SF.busy) return SF.busy;
    SF.busy = (async () => {
      const [a, o, r, b, q] = await Promise.all([
        SBC.from('ai_activity').select('staff, task, phase, summary, output, run_id, created_at').order('created_at', {ascending: false}).limit(300),
        SBC.from('ai_approvals').select('id, staff').eq('status', '대기'),
        SBC.from('ai_approvals').select('staff, title, created_at').order('created_at', {ascending: false}).limit(100),
        SBC.from('ai_briefs').select('date, created_at').order('date', {ascending: false}).limit(1),
        SBC.from('ai_requests').select('*').order('created_at', {ascending: false}).limit(100)]);
      SF.reqErr = q.error ? q.error.message : ''; SF.reqs = q.data || [];
      SF.actErr = a.error ? a.error.message : ''; SF.act = a.data || [];
      SF.open = o.data || []; SF.lastReq = {};
      (r.data || []).forEach(x => { if (!SF.lastReq[x.staff]) SF.lastReq[x.staff] = x; });
      SF.brief = (b.data || [])[0] || null; SF.at = Date.now();
    })().finally(() => { SF.busy = null; });
    return SF.busy;
  }
  // 같은 run_id에 끝 줄이 있으면 끝난 것으로 본다(시작·끝이 같은 시각에 들어와도 '진행 중'으로 남지 않게)
  const rowState = (rows) => {
    const last = rows[0]; if (!last) return null;
    const fin = last.run_id && rows.find(x => x.run_id === last.run_id && x.phase !== '시작');
    const top = fin || last;
    if (top.phase === '시작') {
      const old = Date.now() - new Date(top.created_at) > 2 * 36e5;
      return {cls: old ? 'warn' : 'run', state: old ? '응답 없음' : '일하는 중', task: top.task, when: top.created_at, sum: top.summary || '', out: {}, prev: rows.find(x => x.phase !== '시작' && x.run_id !== top.run_id)};
    }
    return {cls: top.phase === '실패' ? 'bad' : 'idle', state: top.phase === '실패' ? '막힘' : '대기', task: top.task, when: top.created_at, sum: top.summary || '', out: top.output || {}};
  };
  function staffState(st){
    const r = rowState(SF.act.filter(x => x.staff === st.k && !(st.members || []).some(m => String(x.task || '').startsWith(m.name + ' ·'))));
    if (r) return r;
    if (st.k === '비서실장' && SF.brief) return {cls: 'idle', state: '대기', task: '아침 브리핑', when: SF.brief.created_at, sum: `${SF.brief.date} 브리핑을 저장했습니다.`, out: {brief: SF.brief.date}};
    const q = SF.lastReq[st.k];
    if (q) return {cls: 'idle', state: '대기', task: '승인 요청', when: q.created_at, sum: q.title, out: {}};
    return {cls: st.k === '정산' ? 'off' : 'none', state: st.k === '정산' ? '준비 중' : '기록 없음', task: '', when: null, sum: '', out: {}};
  }
  const memberOf = (x, name) => String(x.task || '').startsWith(name + ' ·') || [].concat((x.output || {}).member || []).includes(name);
  function memberState(st, m){
    const rows = SF.act.filter(x => x.staff === st.k && memberOf(x, m.name));
    return rowState(rows) || {cls: 'none', state: '기록 없음', task: '', when: null, sum: '', out: {}};
  }
  const outHtml = (o, st) => {
    const bits = [];
    if (o.brief) bits.push(`<button type="button" class="ghost ai-go" data-go="ai">${H(String(o.brief).slice(5).replace('-', '.'))} 브리핑 보기</button>`);
    const n = Array.isArray(o.approvals) ? o.approvals.length : 0;
    if (n) bits.push(`<button type="button" class="ghost ai-go" data-go="ai">승인 요청 ${n}건</button>`);
    if (o.count != null && !n) bits.push(`<span class="hint">${H(o.count)}건 확인</span>`);
    const wait = SF.open.filter(x => x.staff === st.k).length;
    if (wait) bits.push(`<button type="button" class="ai-go ai-wait" data-go="ai">승인 대기 ${wait}건</button>`);
    return bits.join('');
  };
  const stLine = S => `<span class="og-st s-${S.cls}">${S.cls === 'run' ? '<i class="og-dots"></i>' : '<i class="og-bar"></i>'}${H(S.state)}</span>`;
  async function renderStaff(){
    const slot = $('#aiStaffSlot'); if (!slot || !ME || !ME.perms.has('ai.ceo')) return;
    let box = $('#aiStaff');
    if (!box) { slot.innerHTML = '<div class="card og" id="aiStaff" aria-live="polite"></div>'; box = $('#aiStaff'); }
    await loadStaff();
    const first = !box.dataset.shown; box.dataset.shown = 1;
    const chief = STAFF[0], CS = staffState(chief), depts = STAFF.filter(x => x.members);
    const wait = k => SF.open.filter(x => x.staff === k).length;
    const reqN = k => SF.reqs.filter(x => x.staff === k && ['대기', '진행 중'].includes(x.status)).length;
    const work = depts.reduce((n, d) => n + d.members.filter(m => memberState(d, m).cls === 'run').length + (staffState(d).cls === 'run' ? 1 : 0), CS.cls === 'run' ? 1 : 0);
    const people = 1 + depts.reduce((n, d) => n + 1 + d.members.length, 0);
    const deptHtml = (d, i) => {
      const S = staffState(d), tone = TONE[d.k], w = wait(d.k), rq = reqN(d.k);
      return `<section class="og-dept${first ? ' og-in' : ''}" style="--tone:${tone};--d:${i * 90 + 120}ms">
        <header class="og-dh"><span>${H(d.dept)}</span><small>${d.members.length + 1}명</small></header>
        <div class="og-head s-${S.cls}" role="button" tabindex="0" data-staff="${H(d.k)}" aria-label="${H(d.name)} 자세히 보기·업무 맡기기">
          ${face(d.look, tone, 64)}
          <div class="og-who"><b>${H(d.name)}</b><small>${H(d.role)}</small>${stLine(S)}</div>
          <p class="og-task">${S.task ? H(S.task) : '<span class="hint">아직 기록 없음</span>'}${S.when ? ` <small>${H(ago(S.when))}</small>` : ''}</p>
          ${S.sum ? `<p class="og-sum">${H(S.sum)}</p>` : ''}
          ${w || rq ? `<p class="og-flags">${w ? `<button type="button" class="og-flag" data-go="ai">승인 대기 ${w}건</button>` : ''}${rq ? `<span class="og-flag">맡긴 일 ${rq}건</span>` : ''}</p>` : ''}
        </div>
        <ul class="og-team">${d.members.map(m => { const M = memberState(d, m);
          return `<li class="og-mem s-${M.cls}" role="button" tabindex="0" data-staff="${H(d.k)}" title="${H(M.sum || m.role)}">${face(m.look, tone, 40)}<div><b>${H(m.name)}</b><small>${H(m.role)}</small>${stLine(M)}${M.task ? `<em>${H(M.task.replace(m.name + ' · ', ''))} · ${H(ago(M.when))}</em>` : ''}</div></li>`; }).join('')}</ul>
        <footer class="og-next">${H(d.next)}</footer>
      </section>`;
    };
    box.innerHTML = `<div class="og-top"><div><span class="np-tab">AI 직원</span><p class="np-date">세 부서, ${people}명이 일합니다</p></div>
        <div class="og-kpi"><div><b>지금 일하는 중</b><strong>${work}명</strong></div><div><b>승인 대기</b><strong>${SF.open.length}건</strong></div><div><b>맡긴 일</b><strong>${SF.reqs.filter(x => ['대기', '진행 중'].includes(x.status)).length}건</strong></div><small>${SF.actErr ? '작업 기록표 연결 전' : SF.at ? '갱신 ' + new Date(SF.at).toTimeString().slice(0, 5) : ''}</small></div></div>
      <div class="og-chief${first ? ' og-in' : ''} s-${CS.cls}" role="button" tabindex="0" data-staff="비서실장" style="--tone:${TONE['비서실장']}" aria-label="울트론 자세히 보기·업무 맡기기">
        ${face(chief.look, TONE['비서실장'], 72)}
        <div class="og-who"><b>울트론</b><small>비서실장 · 대표님께 보고</small>${stLine(CS)}</div>
        <p class="og-task">${CS.task ? H(CS.task) : ''}${CS.when ? ` <small>${H(ago(CS.when))}</small>` : ''}</p>
        ${CS.out && CS.out.brief ? `<p class="og-flags"><button type="button" class="og-flag" data-go="ai">${H(String(CS.out.brief).slice(5).replace('-', '.'))} 브리핑 보기</button></p>` : ''}
      </div>
      <div class="og-wire" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="og-depts">${depts.map(deptHtml).join('')}</div>
      <p class="og-foot">정산부는 2단계에 생깁니다. 직원 카드를 누르면 지금 하는 일을 보고 일을 맡길 수 있습니다.</p>`;
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = e => { e.stopPropagation(); DR.go(b.dataset.go); });
    box.querySelectorAll('[data-staff]').forEach(c => { c.onclick = () => openStaff(c.dataset.staff); c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStaff(c.dataset.staff); } }; });
  }

  /* ---------- 직원 상세 창: 지금 하는 일 · 최근 작업 · 맡긴 일 · 업무 맡기기 ----------
     맡기기·취소는 portal_ai_request / portal_ai_request_cancel (대표이사만). 울트론이 평일 9–18시 1분마다 확인한다(예약 작업).
     울트론(비서실장)에게 맡긴 일은 서버 함수 hangyeol-instant 도 부른다. 키가 없으면 '대기'로 남아 예약 작업이 처리한다. */
  const REQ_CLS = {'대기': 'wait', '진행 중': 'run', '완료': 'ok', '실패': 'bad', '취소': 'off'};
  const BUSY = new Set();   // 울트론 즉시 처리 함수를 기다리는 업무 id (그동안 취소 단추를 숨긴다)
  const nextCheck = () => {
    const d = new Date(new Date().toLocaleString('en-US', {timeZone: 'Asia/Seoul'})), h = d.getHours(), wd = d.getDay();
    if (wd >= 1 && wd <= 5 && h < 19) return h < 9 ? '오늘 09시에' : '1분 안에';
    return wd === 5 || wd === 6 || wd === 0 ? '월요일 09시에' : '내일 09시에';
  };
  function openStaff(k){
    const st = STAFF.find(x => x.k === k); if (!st) return;
    const S = staffState(st), rows = SF.act.filter(x => x.staff === k).slice(0, 10), reqs = SF.reqs.filter(x => x.staff === k).slice(0, 15);
    const wait = SF.open.filter(x => x.staff === k).length, can = k !== '정산' && !SF.reqErr;
    const fm = $('#dlgForm');
    fm.dataset.staff = k;
    fm.innerHTML = `<div class="ai-sd">
      <div class="ai-sd-h"><div><b>${H(st.name)}</b> <small>${H(st.role)}</small></div><span class="ai-sc-st s-${S.cls}">${H(S.state)}</span></div>
      <section><h4>지금</h4><p>${S.task ? `<b>${H(S.task)}</b>${S.when ? ` <small class="hint">${H(ago(S.when))}</small>` : ''}` : '<span class="hint">아직 남긴 작업 기록이 없습니다</span>'}</p>${S.sum ? `<p class="hint">${H(S.sum)}</p>` : ''}
        <div class="ai-sc-o">${outHtml(S.out, st)}</div><p class="hint">${H(st.next)}</p></section>
      <section><h4>업무 맡기기</h4>${can ? `<textarea id="sdBody" rows="3" maxlength="2000" placeholder="예: ${H(st.ex)}"></textarea>
        <p class="hint">${k === '비서실장' ? `${H(nextCheck())} 울트론이 확인해 처리합니다(평일 9–18시, 1분마다 확인).` : `${H(nextCheck())} 울트론이 확인해 ${H(st.name)}에게 맡깁니다(평일 9–18시, 1분마다 확인).`} 발주 전송·상신처럼 승인이 필요한 일은 승인 요청으로 돌아옵니다.</p>
        <div class="ai-act"><span></span><button type="button" id="sdSend">맡기기</button></div>`
        : `<p class="hint">${k === '정산' ? '정산 직원은 2단계에 생깁니다.' : '업무함이 아직 연결되지 않았습니다.'}</p>`}</section>
      <section><h4>맡긴 일 <span class="hint">${reqs.length}건</span></h4>${reqs.length ? `<div class="ai-sd-list">${reqs.map(r => `<div class="ai-sd-req r-${REQ_CLS[r.status] || 'off'}"><div><span class="ai-sd-tag">${BUSY.has(r.id) && r.status === '대기' ? '울트론이 처리 중' : H(r.status)}</span> <small class="hint">${H(ago(r.created_at))}</small>${r.status === '대기' && !BUSY.has(r.id) ? ` <button type="button" class="ghost ai-sd-cancel" data-cancel="${H(r.id)}">취소</button>` : ''}</div><p>${H(r.body)}</p>${r.result ? `<p class="ai-sd-res">${H(r.result)}</p>` : ''}</div>`).join('')}</div>` : '<p class="hint">맡긴 일이 없습니다</p>'}</section>
      <section><h4>최근 작업 기록 <span class="hint">${rows.length}건</span></h4>${rows.length ? `<table class="ai-sd-tb"><tbody>${rows.map(x => `<tr><td>${H(new Date(x.created_at).toLocaleString('sv', {timeZone: 'Asia/Seoul'}).slice(5, 16))}</td><td>${H(x.task)}</td><td class="p-${x.phase === '실패' ? 'bad' : x.phase === '시작' ? 'run' : 'ok'}">${H(x.phase)}</td><td>${H(x.summary || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">기록이 없습니다</p>'}</section>
    </div>
    <div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>닫기</button></div></div>`;
    fm.onsubmit = null;
    fm.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { $('#dlg').close(); DR.go(b.dataset.go); });
    const send = $('#sdSend');
    if (send) send.onclick = async () => {
      const body = $('#sdBody').value.trim(); if (!body) { $('#sdBody').focus(); return; }
      send.disabled = true;
      let id;
      try { id = await rpc('portal_ai_request', {p_staff: k, p_body: body}); }
      catch (e) { toast('맡기지 못했습니다: ' + (e.message || e)); send.disabled = false; return; }
      // 창을 닫았거나 다른 직원 창으로 바꿨으면 다시 열지 않는다
      const refresh = async () => { SF.at = 0; await loadStaff(true); if ($('#dlg').open && fm.dataset.staff === k) openStaff(k); renderStaff().catch(() => {}); };
      if (k !== '비서실장' || !id) { toast(`${st.name}에게 맡겼습니다. ${nextCheck()} 시작합니다.`); await refresh(); return; }
      // 울트론: 즉시 처리 함수(hangyeol-instant). 키가 없거나 바로 할 수 없는 일이면 '대기'로 남아 1분마다 도는 예약 작업이 처리한다.
      BUSY.add(id); toast('울트론이 처리 중입니다'); await refresh();
      let r;
      try { r = await callFn('hangyeol-instant', {id}); } catch (e) { r = {handled: false}; }
      BUSY.delete(id);
      await refresh();
      // 함수가 오류로 끝나도(502) 업무가 이미 실패로 바뀌었을 수 있으니 다시 읽은 상태를 따른다
      const now = (SF.reqs.find(x => x.id === id) || {}).status || (r && r.status) || '대기';
      const res = (r && r.result) || (SF.reqs.find(x => x.id === id) || {}).result || '';
      if (now === '완료') toast(res || '울트론이 처리했습니다');
      else if (now === '실패') toast('울트론이 처리하지 못했습니다' + (res ? ': ' + res : ''));
      else if (now === '대기') toast(`울트론에게 맡겼습니다. ${nextCheck()} 처리합니다.`);
      else toast('울트론이 처리 중입니다. 결과는 맡긴 일 목록에 나옵니다.');
      if (now === '완료') refreshSched();
    };
    fm.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await rpc('portal_ai_request_cancel', {p_id: b.dataset.cancel}); toast('취소했습니다.'); await loadStaff(true); openStaff(k); renderStaff().catch(() => {}); }
      catch (e) { toast('취소하지 못했습니다: ' + (e.message || e)); b.disabled = false; }
    });
    if (!$('#dlg').open) $('#dlg').showModal();
  }
  const prevRender = window.DR_RENDER;
  window.DR_RENDER = () => { if (prevRender) prevRender(); };
  setInterval(() => { if (APP.tab === 'ai' && ME && ME.perms.has('ai.ceo') && !document.hidden) { SF.at = 0; renderStaff().catch(() => {}); } }, 6e4);

  /* ---------- 대표이사 일정 (ai_schedule) → 대시보드 업무 캘린더 ----------
     비서실장 울트론이 넣고 고친다. 포털에서는 보기만. app.js renderCal/calDay 가 window.CAL_EXTRA 를 부른다. */
  const SC = {rows: [], at: 0, err: ''};
  const kd = s => new Date(s).toLocaleDateString('sv', {timeZone: 'Asia/Seoul'});
  const kt = s => new Date(s).toLocaleTimeString('sv', {timeZone: 'Asia/Seoul'}).slice(0, 5);
  const scDay = ds => SC.rows.filter(r => r.status !== '취소' && kd(r.starts_at) <= ds && kd(r.ends_at || r.starts_at) >= ds)
    .sort((a, b) => (a.all_day === b.all_day ? 0 : a.all_day ? -1 : 1) || a.starts_at.localeCompare(b.starts_at));
  const scTime = r => r.all_day ? '하루 종일' : kt(r.starts_at) + (r.ends_at ? '–' + kt(r.ends_at) : '');
  async function loadSched(){
    const from = new Date(Date.now() - 62 * 864e5).toISOString(), to = new Date(Date.now() + 120 * 864e5).toISOString();
    const {data, error} = await SBC.from('ai_schedule').select('*').gte('starts_at', from).lte('starts_at', to).order('starts_at', {ascending: true});
    SC.err = error ? error.message : ''; SC.rows = data || []; SC.at = Date.now();
  }
  // 내 일정: 달력(한 달). 칸을 누르면 그날 일정, 일정을 누르면 자세히.
  const CALM = (() => { const t = new Date(kd(new Date()) + 'T00:00:00'); return {y: t.getFullYear(), m: t.getMonth()}; })();
  function renderSchedList(){
    const el = $('#aiSchedList'); if (!el) return;
    if (SC.err) { el.innerHTML = `<p class="hint np-pad">일정표를 불러오지 못했습니다: ${H(SC.err)}</p>`; return; }
    const t = $('#npCalTitle'); if (t) t.textContent = `${CALM.y}년 ${CALM.m + 1}월`;
    const td = kd(new Date()), f = new Date(CALM.y, CALM.m, 1), start = new Date(CALM.y, CALM.m, 1 - f.getDay());
    const pad = n => String(n).padStart(2, '0'), ymd = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const x = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), ds = ymd(x), L = scDay(ds);
      if (i === 35 && x.getMonth() !== CALM.m) break;
      cells += `<div class="npc-d${x.getMonth() !== CALM.m ? ' out' : ''}${ds === td ? ' today' : ''}${x.getDay() === 0 ? ' sun' : x.getDay() === 6 ? ' sat' : ''}">
        <span class="npc-n">${x.getDate()}</span>${L.slice(0, 3).map(r => `<button type="button" class="npc-e${r.status === '완료' ? ' done' : ''}" data-ceo="${H(r.id)}" title="${H(scTime(r))} · ${H(r.title)}${r.place ? ' · ' + H(r.place) : ''}">${r.all_day ? '' : `<em>${H(kt(r.starts_at))}</em>`}${H(r.title)}</button>`).join('')}${L.length > 3 ? `<span class="npc-more">외 ${L.length - 3}건</span>` : ''}</div>`;
    }
    el.innerHTML = `<div class="npc"><div class="npc-w">${'일월화수목금토'.split('').map(w => `<span>${w}</span>`).join('')}</div><div class="npc-g">${cells}</div></div>`;
    window.CAL_EXTRA.bind(el);
  }
  function openSched(id){
    const r = SC.rows.find(x => x.id === id); if (!r) return;
    const fm = $('#dlgForm');
    fm.innerHTML = `<h3>${H(r.title)}</h3><p class="desc"><b>${H(kd(r.starts_at))} · ${H(scTime(r))}</b>${r.place ? `<br>장소: ${H(r.place)}` : ''}${r.memo ? `<br>${H(r.memo)}` : ''}<br>상태: ${H(r.status)}</p>
      <p class="hint">대표이사 일정 · 비서실장 울트론이 관리합니다. 바꾸거나 취소하려면 울트론에게 말씀하세요.</p>
      <div class="btns"><span></span><div><button value="cancel" class="ghost">닫기</button></div></div>`;
    fm.onsubmit = null;
    if (!$('#dlg').open) $('#dlg').showModal();
  }
  window.CAL_EXTRA = {
    chips: ds => !ME || !ME.perms.has('ai.ceo') ? [] : scDay(ds).map(r => `<button type="button" class="ct ceo-ev${r.status === '완료' ? ' done' : ''}" data-ceo="${H(r.id)}" title="내 일정 · ${H(scTime(r))} · ${H(r.title)}${r.place ? ' · ' + H(r.place) : ''}"><span>${r.all_day ? '' : `<em class="ct-who">${H(kt(r.starts_at))}</em>`}${H(r.title)}</span></button>`),
    count: ds => !ME || !ME.perms.has('ai.ceo') ? 0 : scDay(ds).length,
    dayList: ds => {
      if (!ME || !ME.perms.has('ai.ceo')) return '';
      const L = scDay(ds); if (!L.length) return '';
      return `<section class="cd-sec"><h4>내 일정 <span class="hint">${L.length}건 · 울트론이 관리</span></h4><div class="cl-list">${L.map(r => `<button type="button" class="cl ceo-cl" data-ceo="${H(r.id)}"><i aria-hidden="true"></i><span><b>${H(r.title)}</b><small>${H(scTime(r))}${r.place ? ' · ' + H(r.place) : ''}${r.status === '완료' ? ' · 끝남' : ''}</small></span></button>`).join('')}</div></section>`;
    },
    bind: root => root.querySelectorAll('[data-ceo]').forEach(b => b.onclick = e => { e.stopPropagation(); openSched(b.dataset.ceo); }),
  };
  async function refreshSched(){ try { await loadSched(); if (APP.tab === 'dash' && typeof renderCal === 'function') renderCal(); renderSchedList(); } catch (e) {} }
  setInterval(() => { if (ME && ME.perms.has('ai.ceo') && !document.hidden) refreshSched(); }, 6e4);

  // 로그인 뒤 대표이사인지 한 번 확인해 메뉴를 켠다 (함수가 아직 없거나 대표이사가 아니면 계속 숨김)
  // 로그인 화면에 오래 머물러도 놓치지 않게, 로그인할 때까지 계속 기다린다
  const ERP = document.documentElement.dataset.app === 'erp';
  // 주소가 이미 #ai 여도 메뉴가 켜지기 전에 대시보드가 먼저 그려졌을 수 있어, 켜진 화면을 보고 내 ERP를 직접 누른다
  const erpOnly = () => { const on = document.querySelector('#tabs button.on'); if (!on || on.dataset.tab !== 'ai' || location.hash.slice(1).split('/')[0] !== 'ai') DR.go('ai'); };
  // 운영 포털: 대표이사에게만 내 ERP를 새 창으로 여는 링크 (메뉴 자리는 대시보드 바로 다음)
  const erpLink = () => {
    if (document.getElementById('erpLink')) return;
    const a = document.createElement('button');   // 메뉴 모양(.tabs button)을 그대로 쓰려고 button, data-tab 은 없다
    a.type = 'button'; a.id = 'erpLink'; a.className = btn.className.replace(/\b(hidden|on)\b/g, '').trim();
    a.title = '내 ERP(AI 직원·내 일정·승인)를 새 창으로 엽니다';
    a.onclick = () => { const w = window.open('./?app=erp#ai', 'erp'); if (w) w.focus(); else location.href = './?app=erp#ai'; };
    a.innerHTML = btn.innerHTML; const sp = a.querySelector('span'); if (sp) sp.textContent = '내 ERP 열기';
    (document.querySelector('#tabs [data-tab="dash"]') || btn).after(a);
  };
  const check = setInterval(async () => {
    if (!ME || !ORG) return;
    clearInterval(check);
    let ceo = false;
    try { ceo = await rpc('ai_is_ceo', {}) === true; } catch (e) {}
    if (ceo) { ME.perms.add('ai.ceo'); if (ERP) ME.perms.add('ai.erp'); await load(); await refreshSched(); renderAll(); const old = $('#tab-dash #aiStaff'); if (old) old.remove(); }
    if (!ERP) { if (ceo) erpLink(); return; }
    // 내 ERP 전용 앱: 다른 화면으로 가지 않게 늘 내 ERP에 둔다
    if (ceo) { addEventListener('hashchange', erpOnly); erpOnly(); return; }
    document.querySelector('main').innerHTML = `<div class="card erp-deny"><h3>대표이사 계정만 쓸 수 있습니다</h3><p class="hint">내 ERP는 대표이사 전용입니다. 다른 계정은 운영 포털을 쓰세요.</p><p><a href="https://wkdi48697-coder.github.io/ops-portal-web/">운영 포털로 가기</a></p></div>`;
  }, 500);
  if (ERP) {
    const t = document.getElementById('appleTitle'); if (t) t.content = '내 ERP';
    const b = document.querySelector('#topbar .brand b'), s = document.querySelector('#topbar .brand small');
    if (b) b.textContent = '내 ERP'; if (s) s.textContent = 'AI 직원 · 대표이사 전용';
    const lt = document.getElementById('loginTitle'), ld = document.getElementById('loginDesc');
    if (lt) lt.textContent = '내 ERP'; if (ld) ld.textContent = '대표이사 계정으로 로그인하세요. 운영 포털과 같은 아이디입니다.';
  }
})();
}
