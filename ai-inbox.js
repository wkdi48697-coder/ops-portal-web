/* AI 보고·승인 — AI 직원(비서실장 한결 등)의 아침 브리핑과 승인 요청을 대표이사가 보고 승인·반려하는 화면.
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
    if (lab) lab.textContent = ST.open.length ? `AI 보고·승인 (${ST.open.length})` : 'AI 보고·승인';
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
      sec.innerHTML = `<div class="ai-grid">
        <div class="card"><div class="card-h"><h3>승인 대기 <span class="hint" id="aiOpenN"></span></h3><button type="button" class="ghost" id="aiReload">새로고침</button></div><div id="aiOpen"></div></div>
        <div class="card"><div class="card-h"><h3 id="aiBriefT">아침 브리핑</h3><select id="aiDates" class="dr-sel" aria-label="브리핑 날짜"></select></div><article class="report" id="aiBrief"></article></div>
        <div class="card ai-done-card"><div class="card-h"><h3>최근 처리한 건</h3></div><div class="scroll"><table class="tbl" id="aiDone"></table></div></div>
      </div>`;
      $('#aiReload').onclick = async () => { await load(); renderAll(); toast('새로 불러왔습니다'); };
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
    $('#aiDone').innerHTML = ST.done.length ? `<thead><tr><th class="l">처리</th><th class="l">구분</th><th class="l">건</th><th class="l">결과</th><th class="l">메모</th></tr></thead><tbody>${ST.done.map(r => `<tr><td class="l">${H(when(r.decided_at))}</td><td class="l">${H(kindName(r.kind))}</td><td class="l">${H(r.title)}</td><td class="l"><span class="ai-st st-${r.status === '반려' ? 'no' : 'yes'}">${H(r.status)}</span></td><td class="l hint">${H(r.memo || '')}</td></tr>`).join('')}</tbody>` : '<tbody><tr><td class="l hint">아직 처리한 건이 없습니다.</td></tr></tbody>';
  }

  DR.tab({id: 'ai', label: 'AI 보고·승인', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M8 9.5h8M8 13h5"/><path d="m13.5 16.5 1.7 1.7 3.3-3.4"/></svg>'});
  const btn = document.querySelector('#tabs [data-tab="ai"]');
  btn.dataset.perm = 'ai.ceo'; btn.classList.add('hidden');
  const dot = btn.querySelector('.dr-new'); if (dot) dot.remove();
  // 메뉴 순서: 대시보드 바로 다음
  const dash = document.querySelector('#tabs [data-tab="dash"]'); if (dash) dash.after(btn);

  // 로그인 뒤 대표이사인지 한 번 확인해 메뉴를 켠다 (함수가 아직 없거나 대표이사가 아니면 계속 숨김)
  let tries = 0;
  const check = setInterval(async () => {
    if (!ME || !ORG) { if (++tries > 240) clearInterval(check); return; }
    clearInterval(check);
    try { if (await rpc('ai_is_ceo', {}) === true) { ME.perms.add('ai.ceo'); await load(); renderAll(); } } catch (e) {}
  }, 500);
})();
}
