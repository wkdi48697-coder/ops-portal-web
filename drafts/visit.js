/* app.js 의 함수·자료는 window.APP 으로 받습니다 */
if (!document.querySelector('link[href*="drafts/lab.css"]')) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${(document.currentScript && document.currentScript.src || '').replace(/drafts\/[a-z]+\.js.*$/, '')}drafts/lab.css?v=20261211all">`);
with (APP) {
/* SV(담당자) 매장 방문 일정 — 테스트 판
   저장: 새 표 없이 기존 ‘점주 소통’(portal_comms)에 유형 ‘방문’, 상태 ‘예정’으로 넣음 (portal_comm_save).
         현장 모드에서 방문을 기록하면 같은 줄이 ‘완료/진행’ 방문 기록으로 바뀜 → 일정과 결과가 한 줄로 이어짐.
   보임: 업무 캘린더(누가 → 어디), 현장 모드(내 일정), 아침 브리핑·대표 보고, 일일 보고서(그날 방문 현황).
   상태: 예정(오늘·앞으로) · 미실시(예정인데 날짜 지남) · 완료(방문 기록) */
(() => {
  const H = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const PURPOSE = ['정기 점검', '매출 점검', 'QSC 점검', '점주 면담', '시설 확인', '신메뉴·행사 안내', '교육', '기타'];
  const ST_NAME = {plan: '예정', miss: '미실시', done: '방문함'};
  const C = {};          // 달(YYYY-MM) → 방문 줄 []
  const P = {};          // 달 → 불러오는 중 Promise
  const V = {mode: 'all'};   // 캘린더 보기: all · task · visit
  const st = c => c.status === '예정' ? (c.date < today() ? 'miss' : 'plan') : 'done';
  const timeOf = c => { const m = String(c.title || '').match(/(\d{1,2}:\d{2})/); return m ? m[1] : ''; };
  const sName = c => c.store_name || ((DATA && DATA.stores.find(s => s.id === c.store_id)) || {}).name || c.store_id;
  const short = n => String(n || '').replace(/점$/, '');
  const teamOf = c => deptOf(ORG.assign[c.store_id]) || '';
  const purposeOf = c => (c.topics || []).filter(x => PURPOSE.includes(x)).join('·') || String(c.title || '').replace(/^.*?방문 예정\s*·?\s*/, '').replace(/\d{1,2}:\d{2}\s*·?\s*/, '');
  const mine = c => c.created_by === ME.user_id || (c.owner && c.owner === ME.name);
  const canEdit = c => mine(c) || ['admin', 'head'].includes(ME.role);
  const ymOf = d => d.slice(0, 7);
  const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };

  function load(ym, force){
    if (C[ym] && !force) return Promise.resolve(C[ym]);
    if (P[ym] && !force) return P[ym];
    return (P[ym] = SBC.from('portal_comms').select('id, store_id, store_name, date, kind, owner, title, requests, followup, status, topics, created_by, created_at')
      .eq('kind', '방문').gte('date', ym + '-01').lte('date', lastDay(ym)).order('date').limit(3000)
      .then(x => (C[ym] = (x.data || []).filter(c => !DATA || can('view.all') || visible(c))), () => (C[ym] = []))
      .finally(() => { delete P[ym]; }));
  }
  const visible = c => { const pid = ORG.assign[c.store_id]; return mine(c) || pid === ME.person || (ME.dept && deptOf(pid) === ME.dept); };
  async function range(from, to){
    const ms = []; for (let d = new Date(from.slice(0, 7) + '-01'); d.toLocaleDateString('sv') <= to; d.setMonth(d.getMonth() + 1)) ms.push(d.toLocaleDateString('sv').slice(0, 7));
    const all = (await Promise.all(ms.map(m => load(m)))).flat();
    return all.filter(c => c.date >= from && c.date <= to);
  }
  function refresh(ym){
    Object.keys(C).forEach(k => { if (!ym || k === ym) delete C[k]; });
    if (window.APP.renderCal) APP.renderCal();
    if (['field', 'brief'].includes(APP.tab)) renderAll();
  }

  /* ---------- 캘린더 ---------- */
  // 그 달 방문 (없으면 불러오고 다 되면 캘린더를 다시 그림)
  function forMonth(ym){
    if (C[ym]) return C[ym];
    load(ym).then(() => { if (window.APP.renderCal) APP.renderCal(); });
    return null;
  }
  const filt = (rows, team) => (rows || []).filter(c => !team || teamOf(c) === team);
  const chip = c => { const s = st(c), t = timeOf(c);
    return `<button type="button" class="cv v-${s}" data-vid="${H(c.id)}" style="--tc:${teamCol(teamOf(c))}" title="${H(c.owner || '')} → ${H(sName(c))}${t ? ' ' + t : ''} · ${ST_NAME[s]}${purposeOf(c) ? ' · ' + H(purposeOf(c)) : ''}">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.5s5-4.3 5-8.2A5 5 0 0 0 3 6.3c0 3.9 5 8.2 5 8.2z"/><circle cx="8" cy="6.3" r="1.7"/></svg><span><b>${H(c.owner || '?')}</b> ${H(short(sName(c)))}</span></button>`; };
  function side(ym, team){
    const rows = filt(C[ym], team), td = today(), wk = new Date(); wk.setDate(wk.getDate() + 7); const wks = wk.toLocaleDateString('sv');
    // 다음 주까지는 다음 달 자료도 봄
    const nx = ymOf(wks) !== ym && C[ymOf(wks)] ? filt(C[ymOf(wks)], team) : [];
    const up = [...rows, ...nx].filter(c => st(c) === 'plan' && c.date >= td && c.date <= wks).sort((a, b) => (a.date + timeOf(a)).localeCompare(b.date + timeOf(b)));
    const miss = rows.filter(c => st(c) === 'miss');
    const n = k => rows.filter(c => st(c) === k).length;
    const row = c => `<button type="button" class="cl cvl v-${st(c)}" data-vid="${H(c.id)}" style="--tc:${teamCol(teamOf(c))}"><i aria-hidden="true"></i><span><b>${H(c.owner || '?')} → ${H(sName(c))}</b><small>${H(purposeOf(c) || '방문')}${timeOf(c) ? ' · ' + timeOf(c) : ''}</small></span><em>${c.date === td ? '오늘' : H(c.date.slice(5).replace('-', '/'))}</em></button>`;
    return `<div class="cv-side"><h4>SV 방문 <span class="hint">이 달</span></h4>
      <div class="cal-sum cv-sum"><div><small>예정</small><b>${n('plan')}</b></div><div><small>방문함</small><b class="good">${n('done')}</b></div><div><small>미실시</small><b class="${n('miss') ? 'bad' : ''}">${n('miss')}</b></div></div>
      <h4>7일 안 방문 일정 <span class="hint">${up.length}건</span></h4><div class="cl-list">${up.slice(0, 8).map(row).join('') || '<p class="hint">잡힌 일정이 없습니다</p>'}</div>
      ${miss.length ? `<h4>미실시 <span class="hint">${miss.length}건 · 날짜가 지났는데 기록 없음</span></h4><div class="cl-list">${miss.slice(0, 5).map(row).join('')}</div>` : ''}</div>`;
  }
  function bind(root){
    root.querySelectorAll('[data-vid]').forEach(b => b.onclick = e => { e.stopPropagation(); openVisit(b.dataset.vid); });
    root.querySelectorAll('[data-vplan]').forEach(b => b.onclick = e => { e.stopPropagation(); plan({date: b.dataset.vplan || undefined}); });
    root.querySelectorAll('[data-vmode]').forEach(b => b.onclick = e => { e.stopPropagation(); V.mode = b.dataset.vmode; APP.renderCal(); });
  }
  const find = id => Object.values(C).flat().find(c => c.id === id);
  const modeBar = () => `<div class="cv-mode" role="group" aria-label="캘린더에 보일 것">${[['all', '모두'], ['task', '업무 마감'], ['visit', 'SV 방문']].map(([k, n]) => `<button type="button" class="chip${V.mode === k ? ' on' : ''}" data-vmode="${k}" aria-pressed="${V.mode === k}">${n}</button>`).join('')}</div>`;

  /* ---------- 방문 일정 잡기 ---------- */
  function storeChoices(){
    const rows = storeRows(DATA.cur).filter(r => r.status !== '폐점');
    const mineS = rows.filter(r => ORG.assign[r.id] === ME.person), team = rows.filter(r => !mineS.includes(r) && ME.dept && r.did === ME.dept);
    const rest = can('view.all') ? rows.filter(r => !mineS.includes(r) && !team.includes(r)) : [];
    const og = (lab, rs) => rs.length ? `<optgroup label="${lab}">${rs.map(r => `<option value="${H(r.id)}">${H(r.name)}${r.person && lab !== '내 담당' ? ' · ' + H(r.person) : ''}</option>`).join('')}</optgroup>` : '';
    return og('내 담당', mineS) + og('우리 팀', team) + og('그 밖의 매장', rest);
  }
  function plan({date, sid, id} = {}){
    const old = id ? find(id) : null, f = $('#dlgForm');
    const d0 = old ? old.date : date && date >= today() ? date : today(), ps = old ? (old.topics || []).filter(x => PURPOSE.includes(x)) : [];
    f.innerHTML = `<h3>${old ? '방문 일정 고치기' : '매장 방문 일정 잡기'}</h3>
      <p class="desc">잡은 일정은 업무 캘린더에 <b>${H(ME.name)} → 매장</b>으로 보이고, 방문을 기록하면 이 일정이 ‘방문함’으로 바뀝니다.</p>
      <div class="cv-form">
        <label>매장<select id="vStore" required>${storeChoices()}</select></label>
        <div class="cv-2"><label>날짜<input type="date" id="vDate" value="${H(d0)}"${old ? '' : ` min="${today()}"`} required></label><label><span>시간 <span class="hint">선택</span></span><input type="time" id="vTime" value="${H(old ? timeOf(old) : '')}" step="600"></label></div>
        <fieldset class="cv-pur"><legend>목적 <span class="hint">여러 개 고를 수 있음</span></legend>${PURPOSE.map(p => `<label class="chip${ps.includes(p) ? ' on' : ''}"><input type="checkbox" value="${H(p)}"${ps.includes(p) ? ' checked' : ''}>${H(p)}</label>`).join('')}</fieldset>
        <label><span>메모 <span class="hint">선택</span></span><textarea id="vMemo" rows="2" placeholder="예) 점주 요청으로 주방 동선 확인">${H(old ? String(old.requests || '') : '')}</textarea></label>
      </div>
      <div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>닫기</button><button value="ok" id="vSave">${old ? '고치기' : '일정 잡기'}</button></div></div>`;
    const sel = $('#vStore'); sel.value = old ? old.store_id : sid || (sel.querySelector('option') || {}).value || '';
    f.querySelectorAll('.cv-pur input').forEach(i => i.onchange = () => i.parentElement.classList.toggle('on', i.checked));
    f.onsubmit = async e => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      const s = sel.value, dt = $('#vDate').value, tm = $('#vTime').value, pur = [...f.querySelectorAll('.cv-pur input:checked')].map(i => i.value), memo = $('#vMemo').value.trim();
      if (!s || !dt) return toast('매장과 날짜를 고르세요');
      const r = storeRows(DATA.cur).find(x => x.id === s) || {name: s};
      const title = ['방문 예정', tm, pur.join('·')].filter(Boolean).join(' · ');
      const raw = `[방문 예정] ${dt}${tm ? ' ' + tm : ''} ${r.name}\n목적: ${pur.join(', ') || '미정'}${memo ? '\n메모: ' + memo : ''}`;
      $('#vSave').disabled = true;
      try {
        await rpc('portal_comm_save', {p: {id: old ? old.id : undefined, store_id: s, date: dt, kind: '방문', status: '예정', title, raw, body: raw, requests: memo, topics: pur}});
        $('#dlg').close(); toast(`${dt.slice(5).replace('-', '/')} ${r.name} 방문 일정을 잡았습니다`);
        refresh();
      } catch (err) { toast('저장하지 못했습니다: ' + err.message); $('#vSave').disabled = false; }
    };
    if (!$('#dlg').open) $('#dlg').showModal();
  }

  /* ---------- 방문 하나 보기 ---------- */
  function openVisit(id){
    const c = find(id); if (!c) return;
    const s = st(c), f = $('#dlgForm'), ed = canEdit(c);
    f.innerHTML = `<h3>${H(c.owner || '')} → ${H(sName(c))}</h3>
      <div class="cv-detail"><span class="cv-st v-${s}">${ST_NAME[s]}</span><span>${H(c.date)}${timeOf(c) ? ' ' + timeOf(c) : ''}</span><span>${H(deptName(teamOf(c)) || '')}</span></div>
      ${s === 'done' ? `<p><b>${H(c.title || '')}</b></p>${c.requests ? `<p><em class="hint">점주 요청</em> ${H(c.requests)}</p>` : ''}${c.followup ? `<p><em class="hint">후속조치</em> ${H(c.followup)}</p>` : ''}`
        : `<p>${H(purposeOf(c) || '목적 미정')}</p>${c.requests ? `<p class="hint">${H(c.requests)}</p>` : ''}${s === 'miss' ? '<p class="cv-warn">예정한 날이 지났는데 방문 기록이 없습니다. 다녀왔다면 기록을 남기고, 못 갔다면 날짜를 바꾸세요.</p>' : ''}`}
      <div class="btns"><span>${ed && s !== 'done' ? '<button type="button" class="ghost cv-del" id="vDel">일정 취소</button>' : ''}</span><div><button value="cancel" class="ghost" formnovalidate>닫기</button>
        ${s !== 'done' ? `<button type="button" class="ghost" id="vRisk">매장 보고서</button>${ed ? '<button type="button" class="ghost" id="vEdit">날짜·내용 바꾸기</button><button type="button" id="vGo">방문 기록하기</button>' : ''}` : '<button type="button" class="ghost" id="vRisk">매장 보고서</button>'}</div></div>`;
    f.onsubmit = null;
    const on = (sel, fn) => { const b = f.querySelector(sel); if (b) b.onclick = fn; };
    on('#vRisk', () => { $('#dlg').close(); openRisk(c.store_id, [c.store_id]); });
    on('#vEdit', () => plan({id}));
    on('#vGo', () => { $('#dlg').close(); if (window.DR_C_visit) window.DR_C_visit(c.store_id, c.id); });
    on('#vDel', async () => { if (!confirm(`${sName(c)} ${c.date} 방문 일정을 취소할까요?`)) return;
      try { await rpc('portal_comm_delete', {p_id: c.id}); $('#dlg').close(); toast('일정을 취소했습니다'); refresh(); } catch (e) { toast('취소하지 못했습니다: ' + e.message); } });
    if (!$('#dlg').open) $('#dlg').showModal();
  }
  // 그날 방문 (캘린더 ‘더 보기’ 창에 덧붙임)
  const dayList = ds => { const rows = (C[ymOf(ds)] || []).filter(c => c.date === ds); return rows.length ? `<h4 class="cv-h4">SV 방문 ${rows.length}건</h4><div class="cl-list">${rows.map(c => `<button type="button" class="cl cvl v-${st(c)}" data-vid="${H(c.id)}" style="--tc:${teamCol(teamOf(c))}"><i aria-hidden="true"></i><span><b>${H(c.owner || '?')} → ${H(sName(c))}</b><small>${ST_NAME[st(c)]}${timeOf(c) ? ' · ' + timeOf(c) : ''} · ${H(purposeOf(c) || '방문')}</small></span></button>`).join('')}</div>` : ''; };

  /* ---------- 보고서에 넣을 글 ---------- */
  // 그날(d) 기준: 방문함 · 미실시 · 다음 날부터 7일 일정 · 이달 담당자별
  async function summary(d){
    const end = new Date(d); end.setDate(end.getDate() + 7); const ends = end.toLocaleDateString('sv');
    const rows = await range(ymOf(d) + '-01', ends > lastDay(ymOf(d)) ? ends : lastDay(ymOf(d)));
    const day = rows.filter(c => c.date === d), done = day.filter(c => st(c) === 'done'), miss = rows.filter(c => c.date <= d && c.status === '예정' && c.date < today());
    const next = rows.filter(c => c.date > d && c.date <= ends && c.status === '예정').sort((a, b) => (a.date + timeOf(a)).localeCompare(b.date + timeOf(b)));
    const month = rows.filter(c => c.date <= d && ymOf(c.date) === ymOf(d));
    const by = {}; month.forEach(c => { const k = c.owner || '?'; if (st(c) === 'plan') return; (by[k] = by[k] || {done: 0, miss: 0, stores: new Set()}); if (st(c) === 'done') { by[k].done++; by[k].stores.add(c.store_id); } else if (st(c) === 'miss') by[k].miss++; });
    return {d, day, done, plannedDay: day.filter(c => c.status === '예정'), miss, next, by};
  }
  const who = c => `${c.owner || '?'}→${sName(c)}`;
  async function reportMd(d){
    const S = await summary(d);
    const L = [`## SV 매장 방문 (${d})`,
      `- 이날 방문함 ${S.done.length}건${S.done.length ? ': ' + S.done.map(c => `${who(c)}${c.title ? ` (${String(c.title).replace(/^.*?방문\s*—?\s*/, '')})` : ''}`).join(', ') : ''}`,
      S.plannedDay.length ? `- ${d >= today() ? '이날 방문 예정' : '이날 예정이었으나 기록 없음'} ${S.plannedDay.length}건: ${S.plannedDay.map(c => who(c) + (timeOf(c) ? ' ' + timeOf(c) : '')).join(', ')}` : '',
      S.miss.length ? `- 이달 미실시 누적 ${S.miss.length}건 (날짜 지남·기록 없음)` : '',
      `- 다음 7일 방문 일정 ${S.next.length}건${S.next.length ? ': ' + S.next.slice(0, 10).map(c => `${c.date.slice(5).replace('-', '/')} ${who(c)}`).join(', ') + (S.next.length > 10 ? ' 외' : '') : ''}`,
      Object.keys(S.by).length ? `- 이달 담당자별: ${Object.entries(S.by).map(([k, v]) => `${k} ${v.done}회(${v.stores.size}곳)${v.miss ? ` 미실시 ${v.miss}` : ''}`).join(' · ')}` : ''];
    return L.filter(Boolean).join('\n');
  }
  // 아침 보고 한 줄
  async function briefLine(){
    const S = await summary(today());
    const y = new Date(); y.setDate(y.getDate() - 1); const ys = y.toLocaleDateString('sv');
    const yd = (await range(ys, ys)).filter(c => st(c) === 'done');
    return `5. SV 방문: 오늘 ${S.plannedDay.length + S.done.length}건${S.plannedDay.length ? ` (${S.plannedDay.slice(0, 5).map(who).join(', ')}${S.plannedDay.length > 5 ? ' 외' : ''})` : ''} · 어제 방문함 ${yd.length}건 · 이달 미실시 ${S.miss.length}건 · 다음 7일 ${S.next.length}건.`;
  }

  window.VISITS = {load, range, forMonth, chip, side, bind, modeBar, plan, openVisit, dayList, reportMd, briefLine, summary, st, timeOf, sName, purposeOf, teamOf, mine, refresh, ST_NAME, get mode(){ return V.mode; }};
})();
}
