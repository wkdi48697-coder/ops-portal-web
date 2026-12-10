/* app.js 의 함수·자료는 window.APP 으로 받습니다 (app.js 가 블록 { } 안에 있어 바로 보이지 않음) */
with (APP) {
/* 가안 C — 현장 모드 (담당자·SV 휴대폰)
   질문: "포털에 점주 소통 0건·지시 업무 0건 — 왜 안 쓰나?" → 현장에서 쓰기 어렵기 때문.
   → 휴대폰 한 손으로: 오늘 갈 매장 추천(위험·연속 하락·방문 공백·후속조치) → 방문 시작 → 6가지 점검을 누르기만 → 저장.
     저장은 기존 ‘점주 소통’(portal_comm_save, 유형 ‘방문’)으로 들어가서 새 표 없이 바로 쌓이고, 주의 보고서·AI 비서가 그 기록을 씀.
     내 업무는 버튼 하나로 ‘진행 중’·‘완료 보고’. 본부장은 담당자별 방문 현황을 봄. */
(() => {
  const H = DR.esc;
  const ST = {view: 'today', who: null, visits: null, follow: null, form: null, q: ''};
  const CHECK = [['clean', '청결·위생'], ['service', '서비스·응대'], ['stock', '재고·발주'], ['facility', '시설·장비'], ['staff', '인력·근무'], ['sales', '매출·상권']];
  const LV = [['ok', '양호'], ['warn', '주의'], ['bad', '문제']];

  async function loadVisits(force){
    if (ST.visits && !force) return;
    const since = (() => { const d = new Date(); d.setDate(d.getDate() - 120); return d.toLocaleDateString('sv'); })();
    const {data} = await SBC.from('portal_comms').select('id, store_id, date, kind, owner, title, followup, due, status, topics, created_by').gte('date', since).order('date', {ascending: false}).limit(2000).then(x => x, () => ({data: []}));
    ST.visits = {}; ST.lastAny = {}; ST.follow = []; ST.rows = data || [];
    (data || []).forEach(c => {
      if (c.kind === '방문' && c.status === '예정') return;   // 방문 일정(아직 안 감)은 방문으로 세지 않음
      if (c.kind === '방문' && !ST.visits[c.store_id]) ST.visits[c.store_id] = c;
      if (!ST.lastAny[c.store_id]) ST.lastAny[c.store_id] = c;
      if (c.followup && c.status !== '완료' && c.due) ST.follow.push(c);
    });
  }
  const people = () => ORG.people.filter(p => Object.values(ORG.assign).includes(p.id));
  function scope(){
    if (!ST.who) ST.who = ME.person && Object.values(ORG.assign).includes(ME.person) ? ME.person : (can('view.all') ? (people()[0] || {}).id : ME.person);
    const ids = Object.keys(ORG.assign).filter(sid => ORG.assign[sid] === ST.who);
    return storeRows(DATA.cur).filter(r => ids.includes(r.id) && r.status !== '폐점');
  }
  const ago = d => d ? Math.round((new Date(today()) - new Date(d)) / 864e5) : null;
  function plan(rows){
    const all = storeRows(DATA.cur), medF = median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio));
    const X = DR.X && DR.X.ok ? DR.X : null;
    return rows.map(r => {
      const why = [], k = risks(r, medF, true); let p = 0;
      if (k.some(x => x[0] === 'crit')) { p += 3; why.push(k.filter(x => x[0] === 'crit').map(x => x[1]).join('·')); }
      else if (k.length) { p += 1; why.push(k.map(x => x[1]).join('·')); }
      const n = DR.streak(r.s, DATA.cur); if (n >= 2) { p += n >= 3 ? 2 : 1; why.push(`${n}개월 연속 하락`); }
      const v = ST.visits[r.id], a = ago(v && v.date);
      if (a == null) { p += 2; why.push('방문 기록 없음'); } else if (a > 30) { p += 2; why.push(`방문 ${a}일 전`); } else if (a > 14) { p += 1; why.push(`방문 ${a}일 전`); }
      const f = ST.follow.filter(c => c.store_id === r.id); if (f.length) { p += 1; why.push(`후속조치 ${f.length}건`); }
      if (X) { const b = X.by(r.id); const of = b.fac.filter(DR.isOpen).length; if (of) { p += 1; why.push(`시설 요청 ${of}건`); } if (b.iv[0] && b.iv[0].grade === '긴급') { p += 2; why.push('면담 긴급'); } }
      if (ORG.tasks.some(t => (t.stores || []).includes(r.id) && taskState(t).k === 'late')) { p += 1; why.push('기한 지난 업무'); }
      return {r, p, why, a};
    }).sort((x, y) => y.p - x.p || (y.a ?? 999) - (x.a ?? 999));
  }
  const myTasks = () => ORG.tasks.filter(t => ST.who ? (t.who === ST.who || (!t.who && t.dept === deptOf(ST.who))) : t.dept === ME.dept);

  async function render(){
    const el = $('#tab-field'); if (!el || !DATA) return;
    document.body.classList.add('dr-field-on');
    if (!ST.visits) { el.innerHTML = '<div class="dr-loading"><span></span>내 매장을 불러오는 중…</div>'; await Promise.all([loadVisits(), DR.ext()]); if (tab !== 'field') return; }
    if (ST.form) return renderForm(el);
    const rows = scope(), P = plan(rows), T = myTasks(), late = T.filter(t => taskState(t).k === 'late'), todayDue = T.filter(t => t.due === today() && !['보고', '확인'].includes(t.lane));
    const fol = ST.follow.filter(c => rows.some(r => r.id === c.store_id)).sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const noVisit = P.filter(x => x.a == null || x.a > 30).length, me = ORG.people.find(p => p.id === ST.who);
    const hd = `<div class="fm-top"><div><span class="dr-kicker">현장 모드 · ${new Date().toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})}</span><h2>${H(me ? me.name : ME.name)}님 담당 ${rows.length}곳</h2></div>
      ${can('view.all') ? `<select id="cWho" class="dr-sel" aria-label="담당자 보기">${people().map(p => `<option value="${H(p.id)}"${p.id === ST.who ? ' selected' : ''}>${H(p.name)}</option>`).join('')}</select>` : ''}</div>`;
    let body = '';
    if (ST.view === 'today') {
      body = `<div class="fm-stats"><div class="${late.length ? 'bad' : ''}"><b>${late.length}</b><span>기한 지난 업무</span></div><div><b>${todayDue.length}</b><span>오늘 마감</span></div><div class="${noVisit ? 'warn' : ''}"><b>${noVisit}</b><span>30일 넘게 미방문</span></div><div><b>${fol.length}</b><span>후속조치</span></div></div>
        ${window.VISITS ? planBlock(rows) : ''}
        <h3 class="fm-h">오늘 방문 추천</h3>
        <div class="fm-list">${P.slice(0, 5).map((x, i) => `<div class="fm-card pri-${x.p >= 4 ? 'hi' : x.p >= 2 ? 'mid' : 'lo'}" style="--d:${i * 60}ms"><div class="fm-c-h"><b>${H(x.r.name)}</b><span class="hint">${x.a == null ? '방문 기록 없음' : x.a === 0 ? '오늘 방문함' : x.a + '일 전 방문'}</span></div>
          <p>${H(x.why.join(' · ') || '특이사항 없음')}</p><div class="fm-c-a"><button type="button" data-visit="${H(x.r.id)}">방문 시작</button>${window.VISITS ? `<button type="button" class="ghost" data-vplanstore="${H(x.r.id)}">일정</button>` : ''}${callBtn(x.r.id)}<button type="button" class="ghost" data-rep="${H(x.r.id)}">보고서</button></div></div>`).join('') || '<p class="hint">담당 매장이 없습니다. 매장 배정 탭에서 배정해 주세요.</p>'}</div>
        <h3 class="fm-h">내 업무</h3>${taskList(T.filter(t => !['확인'].includes(t.lane)).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9'))).slice(0, 6))}
        ${fol.length ? `<h3 class="fm-h">후속조치 기한</h3><div class="fm-list">${fol.slice(0, 6).map(c => `<div class="fm-row ${c.due < today() ? 'late' : ''}"><div><b>${H((DATA.stores.find(s => s.id === c.store_id) || {}).name || '')}</b><p>${H(c.followup)}</p></div><em>${H(String(c.due).slice(5).replace('-', '/'))}</em></div>`).join('')}</div>` : ''}
        ${can('view.all') ? teamVisits() : ''}`;
    } else if (ST.view === 'stores') {
      const list = P.filter(x => !ST.q || x.r.name.includes(ST.q)).sort((a, b) => a.r.name.localeCompare(b.r.name, 'ko'));
      body = `<input type="search" id="cQ" class="fm-search" placeholder="매장 찾기" value="${H(ST.q)}">
        <div class="fm-list">${list.map((x, i) => `<div class="fm-card" style="--d:${Math.min(i, 20) * 30}ms"><div class="fm-c-h"><b>${H(x.r.name)}</b><span class="tag ${x.r.type === '직영' ? 'd' : 'f'}">${x.r.type}</span></div>
          <div class="fm-nums"><span><small>하루</small>${x.r.avg ? eok(x.r.avg) : '–'}</span><span><small>전월 대비</small>${delta(x.r.chg)}</span><span><small>${x.r.type === '가맹' ? '사입' : '식재료'}</small>${pct(x.r.ratio)}</span><span><small>방문</small>${x.a == null ? '없음' : x.a + '일 전'}</span></div>
          ${x.why.length ? `<p>${H(x.why.join(' · '))}</p>` : ''}<div class="fm-c-a"><button type="button" data-visit="${H(x.r.id)}">방문 기록</button>${window.VISITS ? `<button type="button" class="ghost" data-vplanstore="${H(x.r.id)}">일정</button>` : ''}${callBtn(x.r.id)}<button type="button" class="ghost" data-rep="${H(x.r.id)}">보고서</button></div></div>`).join('') || '<p class="hint">매장이 없습니다.</p>'}</div>`;
    } else if (ST.view === 'tasks') {
      const g = [['late', '기한 지남', T.filter(t => taskState(t).k === 'late')], ['open', '진행', T.filter(t => taskState(t).k === 'open')], ['done', '완료', T.filter(t => ['done', 'lateDone'].includes(taskState(t).k))]];
      body = g.map(([k, n, ts]) => `<h3 class="fm-h">${n} <span class="hint">${ts.length}</span></h3>${taskList(ts.sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9'))))}`).join('');
    } else if (ST.view === 'log') {
      const mine = ST.rows.filter(c => rows.some(r => r.id === c.store_id)).slice(0, 40);
      body = `<h3 class="fm-h">최근 기록 <span class="hint">${mine.length}건</span></h3><div class="fm-list">${mine.map(c => `<div class="fm-row"><div><b>${H((DATA.stores.find(s => s.id === c.store_id) || {}).name || '')} · ${H(c.kind || '')}</b><p>${H(c.title || '')}</p></div><em>${H(String(c.date).slice(5).replace('-', '/'))}</em></div>`).join('') || '<p class="hint">아직 기록이 없습니다. 방문을 저장하면 여기에 쌓입니다.</p>'}</div>`;
    }
    el.innerHTML = `<div class="dr dr-c fm">${hd}${DR.extBanner()}<div class="fm-body">${body}</div>
      <nav class="fm-nav" aria-label="현장 모드 메뉴">${[['today', '오늘', '<path d="M4 11.5 12 5l8 6.5V20H4z"/>'], ['stores', '내 매장', '<path d="M4 9.5 5.5 4h13L20 9.5M5.5 12v8h13v-8"/>'], ['tasks', '업무', '<path d="M5 6h14M5 12h14M5 18h9"/>'], ['log', '기록', '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>']].map(([k, n, ic]) => `<button type="button" class="${ST.view === k ? 'on' : ''}" data-v="${k}" aria-current="${ST.view === k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg>${n}</button>`).join('')}<button type="button" data-v="exit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>나가기</button></nav></div>`;
    bind(el);
  }
  // 내(또는 고른 담당자) 방문 일정: 미실시 · 오늘 · 7일 안
  function planBlock(rows){
    const VS = window.VISITS, td = today(), wk = new Date(); wk.setDate(wk.getDate() + 7); const wks = wk.toLocaleDateString('sv');
    const ids = new Set(rows.map(r => r.id));
    const ps = (ST.rows || []).filter(c => c.kind === '방문' && c.status === '예정' && ids.has(c.store_id) && c.date <= wks).sort((a, b) => (a.date + VS.timeOf(a)).localeCompare(b.date + VS.timeOf(b)));
    const nm = c => (DATA.stores.find(s => s.id === c.store_id) || {}).name || c.store_id;
    const card = (c, i) => { const s = c.date < td ? 'miss' : c.date === td ? 'today' : 'plan';
      return `<div class="fm-card fm-plan p-${s}" style="--d:${i * 60}ms"><div class="fm-c-h"><b>${H(nm(c))}</b><span class="fm-pd">${s === 'miss' ? '미실시 · ' : s === 'today' ? '오늘 · ' : ''}${H(c.date.slice(5).replace('-', '/'))}${VS.timeOf(c) ? ' ' + VS.timeOf(c) : ''}</span></div>
        <p>${H(VS.purposeOf(c) || '방문')}</p><div class="fm-c-a"><button type="button" data-visit="${H(c.store_id)}" data-plan="${H(c.id)}">${s === 'plan' ? '미리 기록' : '방문 시작'}</button><button type="button" class="ghost" data-vedit="${H(c.id)}" data-vdate="${H(c.date)}">바꾸기</button></div></div>`; };
    return `<div class="fm-h-row"><h3 class="fm-h">방문 일정 <span class="hint">${ps.length}건</span></h3><button type="button" class="ghost fm-add" data-vplanstore="">+ 일정 잡기</button></div>
      <div class="fm-list">${ps.slice(0, 6).map(card).join('') || '<p class="hint">잡힌 방문 일정이 없습니다. ‘+ 일정 잡기’로 잡으면 업무 캘린더에 보입니다.</p>'}</div>`;
  }
  // 캘린더의 방문 일정에서 ‘방문 기록하기’를 누르면
  window.DR_C_visit = (sid, plan) => { ST.form = {sid, plan, date: today(), chk: {}, req: '', fol: '', due: '', memo: ''}; ST.visits = ST.visits || null; if (tab !== 'field') DR.go('field'); else render(); window.scrollTo(0, 0); };
  function callBtn(sid){ const I = DR.X && DR.X.ok ? (DR.X.stores[sid] || {}) : {}; const ph = I.phone || I.mphone; return ph ? `<a class="ghost fm-call" href="tel:${H(String(ph).replace(/[^\d+]/g, ''))}">전화</a>` : ''; }
  function taskList(ts){
    if (!ts.length) return '<p class="hint">없습니다.</p>';
    return `<div class="fm-list">${ts.map(t => { const st = taskState(t);
      return `<div class="fm-task s-${st.k}"><div><b>${H(t.title)}</b><small>${t.due ? (st.k === 'late' ? '기한 지남 ' : '기한 ') + H(t.due.slice(5).replace('-', '/')) : '기한 없음'} · ${LANES.find(l => l[0] === t.lane)[1]}${st.k === 'late' && !t.noPen ? ` · KPI −${TASK_PEN[t.pri] || 2}` : ''}</small></div>
        <div class="fm-lanes">${t.lane === '확인' ? '<span class="tag ok">총괄 확인됨</span>' : [['진행', '진행 중'], ['보고', '완료 보고']].map(([k, n]) => `<button type="button" class="${t.lane === k ? 'on' : 'ghost'}" data-lane="${k}" data-tid="${H(t.id)}">${n}</button>`).join('')}</div></div>`; }).join('')}</div>`;
  }
  function teamVisits(){
    const m = today().slice(0, 7), ps = people();
    const rows = ps.map(p => { const sids = Object.keys(ORG.assign).filter(s => ORG.assign[s] === p.id), v = ST.rows.filter(c => c.kind === '방문' && c.status !== '예정' && c.date >= m + '-01' && c.date <= today() && sids.includes(c.store_id));
      const cover = new Set(v.map(c => c.store_id)).size; return {p, n: sids.length, v: v.length, cover}; }).sort((a, b) => a.cover / (a.n || 1) - b.cover / (b.n || 1));
    return `<h3 class="fm-h">담당자별 이번 달 방문 <span class="hint">본부장 보기</span></h3><div class="fm-list">${rows.map(x => `<div class="fm-row"><div><b>${H(x.p.name)}</b><p>${x.v}회 · 담당 ${x.n}곳 중 ${x.cover}곳 방문</p></div>${DR.meter(x.cover / (x.n || 1), {cls: x.cover / (x.n || 1) < .3 ? 'crit' : 'ok'})}</div>`).join('')}</div>`;
  }
  function bind(el){
    el.querySelectorAll('.fm-nav [data-v]').forEach(b => b.onclick = () => { if (b.dataset.v === 'exit') { document.body.classList.remove('dr-field-on'); return DR.go('dash'); } ST.view = b.dataset.v; render(); window.scrollTo(0, 0); });
    if ($('#cWho')) $('#cWho').onchange = e => { ST.who = e.target.value; render(); };
    if ($('#cQ')) $('#cQ').oninput = e => { clearTimeout(ST._t); ST._t = setTimeout(() => { ST.q = e.target.value.trim(); render(); const q = $('#cQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 200); };
    el.querySelectorAll('[data-visit]').forEach(b => b.onclick = () => { ST.form = {sid: b.dataset.visit, plan: b.dataset.plan || null, date: today(), chk: {}, req: '', fol: '', due: '', memo: ''}; render(); window.scrollTo(0, 0); });
    if (window.VISITS) {
      el.querySelectorAll('[data-vplanstore]').forEach(b => b.onclick = () => window.VISITS.plan({sid: b.dataset.vplanstore || undefined}));
      el.querySelectorAll('[data-vedit]').forEach(b => b.onclick = () => window.VISITS.load(b.dataset.vdate.slice(0, 7)).then(() => window.VISITS.openVisit(b.dataset.vedit)));
    }
    el.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => { document.body.classList.remove('dr-field-on'); openRisk(b.dataset.rep, [b.dataset.rep]); });
    el.querySelectorAll('[data-lane]').forEach(b => b.onclick = () => { const t = ORG.tasks.find(x => x.id === b.dataset.tid); if (!t || t.lane === b.dataset.lane) return;
      mutate(() => { t.lane = b.dataset.lane; (t.log = t.log || []).push([new Date().toLocaleString('sv'), `→ ${LANES.find(x => x[0] === t.lane)[1]}`]); });
      toast(b.dataset.lane === '보고' ? '완료 보고했습니다' : '진행 중으로 바꿨습니다'); });
  }

  function renderForm(el){
    const F = ST.form, r = storeRows(DATA.cur).find(x => x.id === F.sid); if (!r) { ST.form = null; return render(); }
    const v = ST.visits[r.id];
    el.innerHTML = `<div class="dr dr-c fm fm-form">
      <div class="fm-top"><button type="button" class="ghost" id="fBack">← 취소</button><div><span class="dr-kicker">방문 기록</span><h2>${H(r.name)}</h2><span class="hint">${F.plan ? '잡아 둔 방문 일정을 기록으로 바꿉니다 · ' : ''}${v ? `지난 방문 ${H(v.date)} · ${H(v.title || '')}` : '첫 방문 기록'}</span></div></div>
      <label class="fm-lbl" for="fDate">날짜</label><input type="date" id="fDate" value="${H(F.date)}">
      <h3 class="fm-h">점검 <span class="hint">누르면 양호 → 주의 → 문제</span></h3>
      <div class="fm-checks">${CHECK.map(([k, n]) => { const s = F.chk[k] || ''; return `<button type="button" class="fm-chk ${s}" data-k="${k}" aria-label="${n} ${s ? LV.find(x => x[0] === s)[1] : '안 봄'}"><b>${n}</b><span>${s ? LV.find(x => x[0] === s)[1] : '안 봄'}</span></button>`; }).join('')}</div>
      <label class="fm-lbl" for="fReq">점주 요청</label><textarea id="fReq" rows="3" placeholder="예) 맥주 디스펜서 수리 요청, 주말 인력 부족">${H(F.req)}</textarea>
      <label class="fm-lbl" for="fFol">후속조치 (내가·본사가 할 일)</label><textarea id="fFol" rows="3" placeholder="예) 시설팀 A/S 접수, 다음 주 재방문">${H(F.fol)}</textarea>
      <div class="fm-2"><div><label class="fm-lbl" for="fDue">후속조치 기한</label><input type="date" id="fDue" value="${H(F.due)}"></div></div>
      <label class="fm-lbl" for="fMemo">메모</label><textarea id="fMemo" rows="2" placeholder="현장 분위기, 점주 반응 등">${H(F.memo)}</textarea>
      <button type="button" class="fm-save" id="fSave">방문 저장</button>
      <p class="hint">저장하면 ‘점주 소통’에 방문 기록으로 들어가고, 주의 보고서·AI 비서가 이 기록을 함께 봅니다.</p></div>`;
    const keep = () => Object.assign(F, {date: $('#fDate').value, req: $('#fReq').value, fol: $('#fFol').value, due: $('#fDue').value, memo: $('#fMemo').value});
    $('#fBack').onclick = () => { ST.form = null; render(); };
    el.querySelectorAll('.fm-chk').forEach(b => b.onclick = () => { keep(); const k = b.dataset.k, order = ['', 'ok', 'warn', 'bad']; F.chk[k] = order[(order.indexOf(F.chk[k] || '') + 1) % order.length]; renderForm(el); });
    $('#fSave').onclick = async () => {
      keep();
      const probs = CHECK.filter(([k]) => ['warn', 'bad'].includes(F.chk[k])), seen = CHECK.filter(([k]) => F.chk[k]);
      if (!seen.length && !F.req.trim() && !F.fol.trim() && !F.memo.trim()) return toast('점검을 하나 이상 누르거나 내용을 적어 주세요');
      const chkTxt = seen.map(([k, n]) => `${n}: ${LV.find(x => x[0] === F.chk[k])[1]}`).join(', ');
      const title = `${r.name} 방문${probs.length ? ' — ' + probs.map(x => x[1]).join('·') + ' 확인 필요' : ' — 특이사항 없음'}`;
      const raw = [`[점검] ${chkTxt || '없음'}`, F.req && `[점주 요청] ${F.req}`, F.fol && `[후속조치] ${F.fol}`, F.memo && `[메모] ${F.memo}`].filter(Boolean).join('\n');
      const lines = t => t.split(/\n+/).map(x => x.trim()).filter(Boolean);
      const body = typeof CMX !== 'undefined' && CMX.minutes ? CMX.minutes({date: F.date, kind: '방문', storeName: r.name, owner: ME.name, topics: probs.map(x => x[1]), requests: lines(F.req), followups: lines(F.fol), etc: [chkTxt && '점검: ' + chkTxt, F.memo].filter(Boolean), due: F.due, status: F.fol.trim() ? '진행' : '완료'}) : raw;
      $('#fSave').disabled = true; $('#fSave').textContent = '저장 중…';
      // 이 매장에 잡아 둔 방문 일정(오늘까지, 내가 잡은 것)이 있으면 그 줄을 방문 기록으로 바꿈
      const planId = F.plan || (window.VISITS ? ((ST.rows || []).filter(c => c.kind === '방문' && c.status === '예정' && c.store_id === r.id && c.date <= F.date && window.VISITS.mine(c)).sort((a, b) => b.date.localeCompare(a.date))[0] || {}).id : null);
      try {
        await rpc('portal_comm_save', {p: {id: planId || undefined, store_id: r.id, date: F.date, kind: '방문', title, requests: lines(F.req).join(' / '), followup: lines(F.fol).join(' / '), due: F.due || null, status: F.fol.trim() ? '진행' : '완료', body, raw, topics: probs.map(x => x[1])}});
        el.querySelector('.fm-form').insertAdjacentHTML('beforeend', `<div class="fm-done" role="status"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg><b>방문을 저장했습니다</b></div>`);
        ST.form = null; await loadVisits(true); if (window.VISITS && planId) window.VISITS.refresh();
        setTimeout(() => { if (tab === 'field') render(); }, 1100);
      } catch (e) { toast('저장하지 못했습니다: ' + e.message); $('#fSave').disabled = false; $('#fSave').textContent = '방문 저장'; }
    };
  }

  // 현장 모드를 떠나면 휴대폰 아래 메뉴를 다시 보이게
  document.addEventListener('click', e => { if (e.target.closest('#tabs button') && !e.target.closest('[data-tab="field"]')) document.body.classList.remove('dr-field-on'); }, true);
  DR.tab({id: 'field', label: '현장 모드', home: window.PORTAL_DRAFT === 'C', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/></svg>'});
})();
}
