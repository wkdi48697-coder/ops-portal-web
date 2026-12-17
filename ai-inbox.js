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

  async function showBrief(d){
    ST.brief = d;
    const el = $('#aiBrief'); if (!el) return;
    document.querySelectorAll('#aiDates .rep-item').forEach(x => x.classList.toggle('on', x.dataset.d === d));
    const {data, error} = await SBC.from('ai_briefs').select('*').eq('date', d).maybeSingle();
    if (ST.brief !== d) return;
    if (error || !data) { el.innerHTML = `<p class="hint">${H(error ? error.message : '이 날짜 브리핑이 없습니다')}</p>`; return; }
    $('#aiBriefT').textContent = `${d} 아침 브리핑`;
    el.innerHTML = md(data.body) + `<p class="hint rep-meta">작성 ${H(new Date(data.created_at).toLocaleString('sv').slice(0, 16))} · 비서실장 한결</p>`;
  }

  const card = r => {
    const [kn, effect] = KIND[r.kind] || [r.kind, '승인으로 기록됩니다.'];
    const rv = r.review_ok == null ? '<span class="ai-rv wait">검수 전</span>' : r.review_ok ? '<span class="ai-rv ok">꼼꼼 검수 통과</span>' : '<span class="ai-rv bad">꼼꼼 검수 지적 있음</span>';
    return `<article class="ai-req" data-id="${H(r.id)}">
      <div class="ai-req-h"><div><small>${H(kn)} · ${H(r.staff || '')} · ${H(when(r.created_at))}</small><h4>${H(r.title)}</h4></div>${rv}</div>
      ${r.draft ? `<div class="report ai-draft">${md(r.draft)}</div>` : ''}
      ${r.review ? `<details class="ai-review"><summary>검수 의견 보기</summary><div class="report">${md(r.review)}</div></details>` : ''}
      <p class="hint">${H(effect)}</p>
      <div class="ai-act"><input type="text" maxlength="500" placeholder="메모 (선택) — 반려 이유나 지시 사항" aria-label="메모" data-memo>
        <button type="button" class="ghost" data-do="반려">반려</button><button type="button" data-do="승인">승인</button></div>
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
      sec.innerHTML = `<div id="aiStaffSlot"></div>
      <div class="card ai-sched"><div class="card-h"><h3>내 일정 <span class="hint">앞으로 2주</span></h3><button type="button" class="ghost" id="aiSchedAdd">한결에게 일정 맡기기</button></div><div id="aiSchedList"></div></div>
      <div class="ai-grid">
        <div class="card"><div class="card-h"><h3>승인 대기 <span class="hint" id="aiOpenN"></span></h3><button type="button" class="ghost" id="aiReload">새로고침</button></div><div id="aiOpen"></div></div>
        <div class="card"><div class="card-h"><h3 id="aiBriefT">아침 브리핑</h3><select id="aiDates" class="dr-sel" aria-label="브리핑 날짜"></select></div><article class="report" id="aiBrief"></article></div>
        <div class="card ai-done-card"><div class="card-h"><h3>최근 처리한 건</h3></div><div class="scroll"><table class="tbl" id="aiDone"></table></div></div>
      </div>`;
      $('#aiReload').onclick = async () => { await load(); SF.at = 0; await refreshSched(); renderAll(); toast('새로 불러왔습니다'); };
      $('#aiSchedAdd').onclick = () => openStaff('비서실장');
      $('#aiDates').onchange = e => showBrief(e.target.value);
      await load();
    }
    if (ST.err) { $('#aiOpen').innerHTML = `<p class="hint">불러오지 못했습니다: ${H(ST.err)}</p>`; return; }
    $('#aiOpenN').textContent = ST.open.length ? `${ST.open.length}건` : '';
    $('#aiOpen').innerHTML = ST.open.length ? ST.open.map(card).join('') : '<p class="hint">승인 기다리는 건이 없습니다. AI 직원이 승인 요청을 올리면 여기에 나타납니다.</p>';
    $('#aiOpen').querySelectorAll('.ai-req').forEach(el => {
      const r = ST.open.find(x => x.id === el.dataset.id);
      el.querySelectorAll('[data-do]').forEach(b => b.onclick = () => decide(r, b.dataset.do, el.querySelector('[data-memo]').value.trim()));
    });
    $('#aiDates').innerHTML = ST.briefs.map(b => `<option value="${H(b.date)}"${b.date === ST.brief ? ' selected' : ''}>${H(b.date)}</option>`).join('') || '<option>브리핑 없음</option>';
    if (ST.brief) showBrief(ST.brief); else $('#aiBrief').innerHTML = '<p class="hint">아직 브리핑이 없습니다. 매일 10시에 비서실장 한결이 씁니다.</p>';
    renderStaff().catch(e => console.error(e)); renderSchedList();
    $('#aiDone').innerHTML = ST.done.length ? `<thead><tr><th class="l">처리</th><th class="l">구분</th><th class="l">건</th><th class="l">결과</th><th class="l">메모</th></tr></thead><tbody>${ST.done.map(r => `<tr><td class="l">${H(when(r.decided_at))}</td><td class="l">${H(kindName(r.kind))}</td><td class="l">${H(r.title)}</td><td class="l"><span class="ai-st st-${r.status === '반려' ? 'no' : 'yes'}">${H(r.status)}</span></td><td class="l hint">${H(r.memo || '')}</td></tr>`).join('')}</tbody>` : '<tbody><tr><td class="l hint">아직 처리한 건이 없습니다.</td></tr></tbody>';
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
    {k: '비서실장', ex: '내일 오후 2시 강동구청점 방문 일정 잡아 줘', name: '한결', role: '비서실장', next: '매일 10:00 아침 브리핑'},
    {k: '발주', ex: '이번 주 가맹점 미발주 매장 다시 봐 줘', name: '채움', role: '발주', next: '매주 월 10:30 미발주 점검'},
    {k: '취합', ex: '어제 매출이 빠진 매장 찾아 줘', name: '모아', role: '취합', next: '격주 월 11:00 학습 업데이트'},
    {k: '검수', ex: '지난주 승인 요청 숫자 다시 맞춰 봐 줘', name: '꼼꼼', role: '검수', next: '다른 직원 작업 뒤 수치 검수'},
    {k: '디자인', ex: '내 ERP 첫 화면을 더 예쁘게 시안 두 개 만들어 줘', name: '결', role: '디자인', next: '맡기면 시안 A·B와 추천안'},
    {k: '정산', ex: '', name: '맞춤', role: '정산', next: '2단계 예정'},
  ];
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
  function staffState(st){
    const rows = SF.act.filter(x => x.staff === st.k), last = rows[0];
    const done = rows.find(x => x.phase !== '시작');
    if (!last) {   // 작업 기록이 아직 없을 때: 브리핑·승인 요청으로 마지막 결과만
      if (st.k === '비서실장' && SF.brief) return {cls: 'idle', state: '쉬는 중', task: '아침 브리핑', when: SF.brief.created_at, sum: `${SF.brief.date} 브리핑을 저장했습니다.`, out: {brief: SF.brief.date}};
      const q = SF.lastReq[st.k];
      if (q) return {cls: 'idle', state: '쉬는 중', task: '승인 요청', when: q.created_at, sum: q.title, out: {}};
      return {cls: st.k === '정산' ? 'off' : 'none', state: st.k === '정산' ? '준비 중' : '기록 없음', task: '', when: null, sum: '', out: {}};
    }
    if (last.phase === '시작') {
      const old = Date.now() - new Date(last.created_at) > 2 * 36e5;
      return {cls: old ? 'warn' : 'run', state: old ? '응답 없음' : '진행 중', task: last.task, when: last.created_at, sum: last.summary || '', out: {}, prev: done};
    }
    return {cls: last.phase === '실패' ? 'bad' : 'idle', state: last.phase === '실패' ? '실패' : '쉬는 중', task: last.task, when: last.created_at, sum: last.summary || '', out: last.output || {}};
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
  async function renderStaff(){
    const slot = $('#aiStaffSlot'); if (!slot || !ME || !ME.perms.has('ai.ceo')) return;
    let box = $('#aiStaff');
    if (!box) { slot.innerHTML = '<div class="card ai-staff" id="aiStaff" aria-live="polite"></div>'; box = $('#aiStaff'); }
    await loadStaff();
    const cards = STAFF.map(st => {
      const S = staffState(st);
      const rq = SF.reqs.filter(x => x.staff === st.k && ['대기', '진행 중'].includes(x.status)).length;
      return `<div class="ai-sc s-${S.cls}" role="button" tabindex="0" data-staff="${H(st.k)}" aria-label="${H(st.name)} 자세히 보기·업무 맡기기">
        <div class="ai-sc-h"><b>${H(st.name)}</b><small>${H(st.role)}</small><span class="ai-sc-st">${H(S.state)}</span></div>
        <div class="ai-sc-t">${S.task ? H(S.task) : '<span class="hint">아직 남긴 작업 기록이 없습니다</span>'}${S.when ? ` <small>${H(ago(S.when))}</small>` : ''}</div>
        ${S.sum ? `<p class="ai-sc-s">${H(S.sum)}</p>` : ''}
        ${S.prev ? `<p class="ai-sc-s hint">직전: ${H(S.prev.task)} ${H(S.prev.phase)} · ${H(ago(S.prev.created_at))}</p>` : ''}
        <div class="ai-sc-o">${outHtml(S.out, st)}</div>
        <small class="ai-sc-n">${H(st.next)}${rq ? ` · 맡긴 일 ${rq}건` : ''}</small>
      </div>`;
    }).join('');
    box.innerHTML = `<div class="card-h"><h3>AI 직원 현황</h3><span class="hint">${SF.actErr ? '작업 기록표 연결 전: 브리핑·승인 요청 기록만 보여 줍니다' : SF.at ? '갱신 ' + new Date(SF.at).toTimeString().slice(0, 5) : ''}</span></div><div class="ai-sc-row">${cards}</div>`;
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = e => { e.stopPropagation(); DR.go(b.dataset.go); });
    box.querySelectorAll('[data-staff]').forEach(c => { c.onclick = () => openStaff(c.dataset.staff); c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStaff(c.dataset.staff); } }; });
  }

  /* ---------- 직원 상세 창: 지금 하는 일 · 최근 작업 · 맡긴 일 · 업무 맡기기 ----------
     맡기기·취소는 portal_ai_request / portal_ai_request_cancel (대표이사만). 한결이 평일 9–18시 1분마다 확인한다(예약 작업).
     한결(비서실장)에게 맡긴 일은 서버 함수 hangyeol-instant 도 부른다. 키가 없으면 '대기'로 남아 예약 작업이 처리한다. */
  const REQ_CLS = {'대기': 'wait', '진행 중': 'run', '완료': 'ok', '실패': 'bad', '취소': 'off'};
  const BUSY = new Set();   // 한결 즉시 처리 함수를 기다리는 업무 id (그동안 취소 단추를 숨긴다)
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
        <p class="hint">${k === '비서실장' ? `${H(nextCheck())} 한결이 확인해 처리합니다(평일 9–18시, 1분마다 확인).` : `${H(nextCheck())} 한결이 확인해 ${H(st.name)}에게 맡깁니다(평일 9–18시, 1분마다 확인).`} 발주 전송·상신처럼 승인이 필요한 일은 승인 요청으로 돌아옵니다.</p>
        <div class="ai-act"><span></span><button type="button" id="sdSend">맡기기</button></div>`
        : `<p class="hint">${k === '정산' ? '정산 직원은 2단계에 생깁니다.' : '업무함이 아직 연결되지 않았습니다.'}</p>`}</section>
      <section><h4>맡긴 일 <span class="hint">${reqs.length}건</span></h4>${reqs.length ? `<div class="ai-sd-list">${reqs.map(r => `<div class="ai-sd-req r-${REQ_CLS[r.status] || 'off'}"><div><span class="ai-sd-tag">${BUSY.has(r.id) && r.status === '대기' ? '한결이 처리 중' : H(r.status)}</span> <small class="hint">${H(ago(r.created_at))}</small>${r.status === '대기' && !BUSY.has(r.id) ? ` <button type="button" class="ghost ai-sd-cancel" data-cancel="${H(r.id)}">취소</button>` : ''}</div><p>${H(r.body)}</p>${r.result ? `<p class="ai-sd-res">${H(r.result)}</p>` : ''}</div>`).join('')}</div>` : '<p class="hint">맡긴 일이 없습니다</p>'}</section>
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
      // 한결: 즉시 처리 함수(hangyeol-instant). 키가 없거나 바로 할 수 없는 일이면 '대기'로 남아 1분마다 도는 예약 작업이 처리한다.
      BUSY.add(id); toast('한결이 처리 중입니다'); await refresh();
      let r;
      try { r = await callFn('hangyeol-instant', {id}); } catch (e) { r = {handled: false}; }
      BUSY.delete(id);
      await refresh();
      // 함수가 오류로 끝나도(502) 업무가 이미 실패로 바뀌었을 수 있으니 다시 읽은 상태를 따른다
      const now = (SF.reqs.find(x => x.id === id) || {}).status || (r && r.status) || '대기';
      const res = (r && r.result) || (SF.reqs.find(x => x.id === id) || {}).result || '';
      if (now === '완료') toast(res || '한결이 처리했습니다');
      else if (now === '실패') toast('한결이 처리하지 못했습니다' + (res ? ': ' + res : ''));
      else if (now === '대기') toast(`한결에게 맡겼습니다. ${nextCheck()} 처리합니다.`);
      else toast('한결이 처리 중입니다. 결과는 맡긴 일 목록에 나옵니다.');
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
     비서실장 한결이 넣고 고친다. 포털에서는 보기만. app.js renderCal/calDay 가 window.CAL_EXTRA 를 부른다. */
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
  function renderSchedList(){
    const el = $('#aiSchedList'); if (!el) return;
    if (SC.err) { el.innerHTML = `<p class="hint">일정표를 불러오지 못했습니다: ${H(SC.err)}</p>`; return; }
    const td = kd(new Date()), end = kd(new Date(Date.now() + 14 * 864e5)), days = [];
    for (let i = 0; i <= 14; i++) { const ds = kd(new Date(Date.now() + i * 864e5)); const L = scDay(ds); if (L.length) days.push([ds, L]); }
    el.innerHTML = days.length ? `<div class="ai-sl">${days.map(([ds, L]) => { const d0 = new Date(ds + 'T00:00:00'); return `<div class="ai-sl-d${ds === td ? ' today' : ''}"><div class="ai-sl-k"><b>${+ds.slice(5, 7)}.${+ds.slice(8)}</b><small>${ds === td ? '오늘' : '일월화수목금토'[d0.getDay()] + '요일'}</small></div><div class="cl-list">${L.map(r => `<button type="button" class="cl ceo-cl" data-ceo="${H(r.id)}"><i aria-hidden="true"></i><span><b>${H(r.title)}</b><small>${H(scTime(r))}${r.place ? ' · ' + H(r.place) : ''}${r.status === '완료' ? ' · 끝남' : ''}</small></span></button>`).join('')}</div></div>`; }).join('')}</div>`
      : `<p class="hint">${H(td)}부터 ${H(end)}까지 잡힌 일정이 없습니다. '한결에게 일정 맡기기'로 넣거나 erp-ai 세션에서 한결에게 말씀하세요.</p>`;
    window.CAL_EXTRA.bind(el);
  }
  function openSched(id){
    const r = SC.rows.find(x => x.id === id); if (!r) return;
    const fm = $('#dlgForm');
    fm.innerHTML = `<h3>${H(r.title)}</h3><p class="desc"><b>${H(kd(r.starts_at))} · ${H(scTime(r))}</b>${r.place ? `<br>장소: ${H(r.place)}` : ''}${r.memo ? `<br>${H(r.memo)}` : ''}<br>상태: ${H(r.status)}</p>
      <p class="hint">대표이사 일정 · 비서실장 한결이 관리합니다. 바꾸거나 취소하려면 한결에게 말씀하세요.</p>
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
      return `<section class="cd-sec"><h4>내 일정 <span class="hint">${L.length}건 · 한결이 관리</span></h4><div class="cl-list">${L.map(r => `<button type="button" class="cl ceo-cl" data-ceo="${H(r.id)}"><i aria-hidden="true"></i><span><b>${H(r.title)}</b><small>${H(scTime(r))}${r.place ? ' · ' + H(r.place) : ''}${r.status === '완료' ? ' · 끝남' : ''}</small></span></button>`).join('')}</div></section>`;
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
    document.querySelector('main').innerHTML = `<div class="card erp-deny"><h3>대표이사 계정만 쓸 수 있습니다</h3><p class="hint">내 ERP는 대표이사 전용입니다. 다른 계정은 운영 포털을 쓰세요.</p><p><a href="./">운영 포털로 가기</a></p></div>`;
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
