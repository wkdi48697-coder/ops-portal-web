/* app.js 의 함수·자료는 window.APP 으로 받습니다 (app.js 가 블록 { } 안에 있어 바로 보이지 않음) */
with (APP) {
/* 가안 B — 매장 360 · 건강 점수
   질문: "주의 매장(빨간불)만 보면 늦다. 모든 매장을 같은 잣대로 줄 세우고, 한 매장의 모든 자료를 한 장에서 볼 수 있나?"
   → 다섯 가지(매출 흐름·규모·원가/사입·운영·관리)로 0~100점. 자료가 없는 갈래는 빼고 나머지로 다시 100점 환산(어떤 갈래가 빠졌는지 표시).
     전체 지도(규모 × 성장 4분면) → 매장 타일 → 매장 360(계약·임대·면담·시설·인력·매출 구성·식자재·업무·소통). */
(() => {
  const H = DR.esc;
  const ST = {type: '', team: '', q: '', sort: 'low', sid: null, qsc: null, quad: null};
  const W = {trend: 25, size: 20, cost: 20, ops: 15, care: 20};
  const NAME = {trend: '매출 흐름', size: '규모(동료 대비)', cost: '원가·사입', ops: '운영', care: '관리'};
  const BAND = s => s == null ? ['n', '자료 없음'] : s >= 80 ? ['ok', '건강'] : s >= 60 ? ['mid', '보통'] : s >= 40 ? ['warn', '주의'] : ['crit', '위험'];
  const cl = v => Math.max(0, Math.min(1, v));

  async function loadQsc(){
    if (ST.qsc) return ST.qsc;
    const {data} = await SBC.from('portal_qsc').select('store_id, month, score').eq('status', 'submitted').order('month', {ascending: false}).then(x => x, () => ({data: []}));
    const m = {}; (data || []).forEach(r => { if (!m[r.store_id]) m[r.store_id] = r; });
    return (ST.qsc = m);
  }
  // 한 매장 점수 + 갈래별 근거
  function score(r, ctx){
    const s = r.s, month = ctx.month, X = DR.X && DR.X.ok ? DR.X.by(r.id) : null, parts = {};
    if (r.chg != null) { const m3 = DATA.months[DATA.months.indexOf(month) - 3], a3 = DR.perDay(s, m3), c3 = r.avg && a3 ? r.avg / a3 - 1 : null;
      const f = cl(.5 + r.chg * 2.5) * (c3 == null ? 1 : .6) + (c3 == null ? 0 : cl(.5 + c3 * 1.5) * .4);
      parts.trend = {f, ev: `전월 대비 ${DR.sgn(r.chg)}${c3 != null ? ` · 3개월 전 대비 ${DR.sgn(c3)}` : ''}${DR.streak(s, month) >= 2 ? ` · ${DR.streak(s, month)}개월 연속 하락` : ''}`}; }
    if (r.avg) { const p = DR.pctRank(r.avg, ctx.peer[r.type]); parts.size = {f: p ?? .5, ev: `하루 ${eok(r.avg)}원 · 같은 ${r.type} 중 상위 ${Math.round((1 - (p ?? .5)) * 100)}%`}; }
    if (r.sil && r.type === '가맹') parts.cost = {f: !r.fg ? 0 : cl(r.ratio / (ctx.medF || r.ratio)), ev: r.fg ? `사입 비율 ${pct(r.ratio)} · 중앙값 ${pct(ctx.medF)}` : '동원 배송 없음'};
    else if (r.sil && r.ratio != null) parts.cost = {f: r.ratio <= .27 ? 1 : r.ratio <= .30 ? .8 : r.ratio <= .33 ? .6 : .4, ev: `식재료율 ${pct(r.ratio)} (27% 이하 만점)`};
    if (r.status === '운영') { const span = month === DATA.cur ? DATA.curDay : DR.dim(month), o = r.days ? Math.min(1, r.days / span) : 0;
      parts.ops = {f: r.sil ? o : 0, ev: r.sil ? `영업 ${r.days}일 / ${span}일` : '이 달 매출 없음'}; }
    const care = [], cev = [];
    const q = ctx.qsc[r.id]; if (q && q.score != null) { care.push(cl(q.score / 100)); cev.push(`QSC ${q.score}점(${q.month})`); }
    if (X) {
      const iv = X.iv[0]; if (iv) { care.push({긴급: .2, 주의: .6, 양호: 1}[iv.grade] ?? .7); cev.push(`면담 ${iv.grade}`); }
      const of = X.fac.filter(DR.isOpen).length + X.req.filter(DR.isOpen).length; if (X.fac.length || X.req.length) { care.push(cl(1 - of * .12)); cev.push(`열린 요청 ${of}건`); }
      const d = DR.daysTo(DR.leaseDate(X.info.lease)); if (d != null) { care.push(d < 0 ? .5 : d <= 90 ? .4 : d <= 180 ? .8 : 1); cev.push(`임대 만료 ${d < 0 ? '지남' : 'D-' + d}`); }
    }
    const openT = ORG.tasks.filter(t => (t.stores || []).includes(r.id) && taskState(t).k === 'late').length;
    if (openT) { care.push(.3); cev.push(`기한 지난 업무 ${openT}건`); }
    if (care.length) parts.care = {f: care.reduce((a, b) => a + b, 0) / care.length, ev: cev.join(' · ')};
    const ks = Object.keys(parts), wt = ks.reduce((a, k) => a + W[k], 0);
    const total = wt ? ks.reduce((a, k) => a + parts[k].f * W[k], 0) / wt * 100 : null;
    const weak = ks.slice().sort((a, b) => parts[a].f - parts[b].f)[0];
    return {total, parts, weak, missing: Object.keys(W).filter(k => !parts[k])};
  }
  function ctxOf(month){
    const all = storeRows(month), ops = all.filter(r => r.status === '운영' && r.avg);
    return {month, all, medF: median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio)),
      peer: {직영: ops.filter(r => r.type === '직영').map(r => r.avg), 가맹: ops.filter(r => r.type === '가맹').map(r => r.avg)}, qsc: ST.qsc || {}};
  }

  async function render(){
    const el = $('#tab-health'); if (!el || !DATA) return;
    if (!DR.X || !ST.qsc) { el.innerHTML = '<div class="dr-loading"><span></span>매장 자료를 모으는 중…</div>'; await Promise.all([DR.ext(), loadQsc()]); if (tab !== 'health') return; }
    if (ST.sid) return render360(el);
    const month = $('#fMonth').value || DATA.cur, C = ctxOf(month);
    let rows = C.all.filter(r => r.status !== '폐점' && (can('view.all') || r.did === ME.dept)).map(r => ({r, S: score(r, C)}));
    const base = rows;
    rows = rows.filter(x => (!ST.type || x.r.type === ST.type) && (!ST.team || (ST.team === '-' ? !x.r.did : x.r.did === ST.team)) && (!ST.q || (x.r.name + x.r.region + (x.r.person || '')).includes(ST.q)));
    rows.sort((a, b) => ST.sort === 'low' ? (a.S.total ?? 101) - (b.S.total ?? 101) : ST.sort === 'high' ? (b.S.total ?? -1) - (a.S.total ?? -1) : (b.r.sil || 0) - (a.r.sil || 0));
    const bands = ['crit', 'warn', 'mid', 'ok'].map(b => ({b, n: rows.filter(x => BAND(x.S.total)[0] === b).length})), N = rows.length || 1;
    const avgS = rows.filter(x => x.S.total != null).reduce((a, x, _, A) => a + x.S.total / A.length, 0);
    const teams = ORG.depts.filter(d => d.kind !== '지원');
    // 4분면: x = 규모 백분위, y = 전월 대비
    const QP = DR.quad ? DR.quad.prep(rows.map(x => ({id: x.r.id, name: x.r.name, type: x.r.type, person: x.r.person, avg: x.r.avg, pavg: x.r.pavg, chg: x.r.chg, score: x.S.total, band: BAND(x.S.total)[0]})), {직영: median(C.peer['직영']), 가맹: median(C.peer['가맹'])}) : null;
    const tilesRows = QP && ST.quad ? rows.filter(x => { const d = QP.it.find(y => y.id === x.r.id); return d && d.q === ST.quad; }) : rows;
    const Wd = 640, Hd = 330, P = 34;
    const oldQuad = () => `<section class="card"><div class="card-h"><h3>규모 × 성장 지도</h3><span class="hint">점을 누르면 매장 360</span></div>
          <svg class="dr-quad" viewBox="0 0 ${Wd} ${Hd}" role="img" aria-label="매장 규모와 성장 4분면">
            <rect x="${P}" y="${P / 2}" width="${Wd - 2 * P}" height="${Hd - P}" rx="14" class="q-bg"/>
            <line x1="${Wd / 2}" x2="${Wd / 2}" y1="${P / 2}" y2="${Hd - P / 2}" class="q-ax"/><line x1="${P}" x2="${Wd - P}" y1="${Hd / 2}" y2="${Hd / 2}" class="q-ax"/>
            <text x="${Wd - P - 8}" y="${P + 6}" text-anchor="end" class="q-lb">크고 오르는 매장</text><text x="${P + 8}" y="${P + 6}" class="q-lb">작지만 오르는 매장</text>
            <text x="${Wd - P - 8}" y="${Hd - P}" text-anchor="end" class="q-lb">크지만 꺾이는 매장</text><text x="${P + 8}" y="${Hd - P}" class="q-lb warn">작고 내려가는 매장</text>
            <text x="${Wd / 2}" y="${Hd - 4}" text-anchor="middle" class="q-ax-t">← 하루 매출 작음 · 같은 구분 안에서 · 큼 →</text>
            ${dots.map((d, i) => `<circle class="q-dot bd-${BAND(d.x.S.total)[0]}" cx="${d.cx.toFixed(1)}" cy="${d.cy.toFixed(1)}" r="${d.x.r.type === '직영' ? 7 : 5.5}" style="--d:${Math.min(i, 120) * 8}ms" data-sid="${H(d.x.r.id)}" tabindex="0"><title>${H(d.x.r.name)} · ${d.x.S.total == null ? '–' : Math.round(d.x.S.total) + '점'} · 전월 대비 ${DR.sgn(d.x.r.chg)}</title></circle>`).join('')}
          </svg><p class="desc">세로 = 하루 매출 전월 대비(±30%에서 자름), 가로 = 같은 구분 안 하루 매출 순위. 큰 점 = 직영.</p></section>`;
    const dots = rows.filter(x => x.r.avg && x.r.chg != null).map(x => { const px = DR.pctRank(x.r.avg, C.peer[x.r.type]) ?? .5, py = Math.max(-.3, Math.min(.3, x.r.chg));
      return {x, cx: P + px * (Wd - 2 * P), cy: Hd / 2 - py / .3 * (Hd / 2 - P)}; });
    el.innerHTML = `<div class="dr dr-b">
      ${DR.head(`${month}${month === DATA.cur ? ` 1~${DATA.curDay}일` : ''} · 매장 ${rows.length}곳`, '매장 건강 점수', '매출 흐름·규모·원가/사입·운영·관리 다섯 갈래로 모든 매장을 같은 잣대로 봅니다. 낮은 점수부터.',
        `<div class="dr-avg">${DR.ring(avgS / 100, {size: 76, stroke: 8, label: `평균 ${Math.round(avgS)}점`})}<span><b>${Math.round(avgS)}</b><small>평균 점수</small></span></div>`)}
      ${DR.extBanner()}
      <div class="dr-filters">
        <div class="dr-seg">${[['', '전체'], ['직영', '직영'], ['가맹', '가맹']].map(([v, n]) => `<button type="button" class="chip${ST.type === v ? ' on' : ''}" data-type="${v}">${n}</button>`).join('')}</div>
        <select id="bTeam" class="dr-sel"><option value="">전체 팀</option>${teams.map(d => `<option value="${H(d.id)}"${ST.team === d.id ? ' selected' : ''}>${H(d.name)}</option>`).join('')}<option value="-"${ST.team === '-' ? ' selected' : ''}>미배정</option></select>
        <select id="bSort" class="dr-sel"><option value="low"${ST.sort === 'low' ? ' selected' : ''}>낮은 점수부터</option><option value="high"${ST.sort === 'high' ? ' selected' : ''}>높은 점수부터</option><option value="sales"${ST.sort === 'sales' ? ' selected' : ''}>매출 큰 순</option></select>
        <input type="search" id="bQ" class="dr-sel" placeholder="매장·지역·담당 찾기" value="${H(ST.q)}">
      </div>
      <div class="dr-bands" role="img" aria-label="${bands.map(x => BAND({crit: 30, warn: 50, mid: 70, ok: 90}[x.b])[1] + ' ' + x.n + '곳').join(', ')}">${bands.map((x, i) => x.n ? `<div class="bd-${x.b}" style="flex:${x.n};--d:${i * 90}ms"><b>${x.n}</b><span>${BAND({crit: 30, warn: 50, mid: 70, ok: 90}[x.b])[1]}</span></div>` : '').join('')}</div>
      <div class="dr-grid2 b-top${QP ? ' qd-on' : ''}">
        ${QP ? DR.quad.html(QP, ST) : oldQuad()}
        <section class="card"><div class="card-h"><h3>점수 계산</h3></div>
          <ul class="dr-wlist">${Object.keys(W).map(k => `<li><b>${NAME[k]}</b><em>${W[k]}점</em><span>${{trend: '하루 매출 전월·3개월 전 대비', size: '같은 직영/가맹 안에서 하루 매출 순위', cost: '가맹: 사입 비율 ÷ 중앙값 · 직영: 식재료율 구간', ops: '영업일 ÷ 달력 날수', care: 'QSC · 면담 등급 · 열린 시설/인력 요청 · 임대 만료 · 기한 지난 업무'}[k]}</span></li>`).join('')}</ul>
          <p class="desc">자료가 없는 갈래는 빼고 나머지로 100점 환산합니다. 80점 이상 건강 · 60 보통 · 40 주의 · 그 아래 위험.</p></section>
      </div>
      <div class="dr-tiles">${tilesRows.slice(0, 120).map((x, i) => { const b = BAND(x.S.total);
        return `<button type="button" class="dr-tile bd-${b[0]}" data-sid="${H(x.r.id)}" style="--d:${Math.min(i, 40) * 18}ms">
          <span class="t-top"><b>${H(x.r.name)}</b><span class="tag ${x.r.type === '직영' ? 'd' : 'f'}">${x.r.type === '직영' ? '직' : '가'}</span></span>
          <span class="t-mid"><strong>${x.S.total == null ? '–' : Math.round(x.S.total)}</strong>${DR.spark(DATA.months.map(m => DR.perDay(x.r.s, m)), {w: 92, h: 30})}</span>
          <span class="t-bot">${x.S.weak ? `약한 곳: ${NAME[x.S.weak]}` : '자료 없음'}<em>${H(x.r.person || '미배정')}</em></span></button>`; }).join('')}
        ${tilesRows.length > 120 ? `<p class="hint">${tilesRows.length - 120}곳 더 있음 — 찾기로 좁혀 보세요</p>` : ''}${!tilesRows.length ? '<p class="hint">조건에 맞는 매장이 없습니다.</p>' : ''}</div>
    </div>`;
    el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { ST.type = b.dataset.type; render(); });
    $('#bTeam').onchange = e => { ST.team = e.target.value; render(); };
    $('#bSort').onchange = e => { ST.sort = e.target.value; render(); };
    $('#bQ').oninput = e => { clearTimeout(ST._t); ST._t = setTimeout(() => { ST.q = e.target.value.trim(); render(); $('#bQ').focus(); const v = $('#bQ').value; $('#bQ').setSelectionRange(v.length, v.length); }, 250); };
    el.querySelectorAll(QP ? '.dr-tile[data-sid]' : '[data-sid]').forEach(b => { b.onclick = () => open(b.dataset.sid); b.onkeydown = e => { if (e.key === 'Enter') open(b.dataset.sid); }; });
    if (QP) DR.quad.bind(el, {open, setQuad: q => { ST.quad = ST.quad === q ? null : q; render(); }});
  }

  function open(sid){ ST.sid = sid; if (tab !== 'health') DR.go('health'); else render(); window.scrollTo(0, 0); }
  window.DR_B_open = open;

  async function render360(el){
    const month = $('#fMonth').value || DATA.cur, C = ctxOf(month), r = C.all.find(x => x.id === ST.sid);
    if (!r) { ST.sid = null; return render(); }
    const S = score(r, C), b = BAND(S.total), X = DR.X && DR.X.ok ? DR.X.by(r.id) : null, I = X ? X.info : {}, s = r.s;
    const ms = DATA.months, vals = ms.map(m => DR.perDay(s, m)), mx = Math.max(1, ...vals.filter(Boolean));
    const lease = DR.leaseDate(I.lease), dl = DR.daysTo(lease), mix = X ? X.mix.filter(v => v.month === month)[0] || X.mix.slice(-1)[0] : null;
    const cats = X ? X.cat.filter(v => v.month === (mix ? mix.month : month)).sort((a, b) => b.amt - a.amt) : [], catT = cats.reduce((a, v) => a + +v.amt, 0) || 1;
    const rentR = I.rent && r.sil ? I.rent / DR.forecast(r.sil, month) : null;
    const tasks = ORG.tasks.filter(t => (t.stores || []).includes(r.id));
    const yrs = I.contract ? ((new Date() - new Date(I.contract)) / 31557600000) : null;
    el.innerHTML = `<div class="dr dr-b dr-360">
      <div class="why-top"><button type="button" class="ghost" id="bBack">← 전체 매장</button><div class="rk-act" style="color:inherit"><button type="button" id="bTask">업무 지시</button><button type="button" class="ghost" id="bRisk">주의 보고서</button><button type="button" class="ghost" id="bAi">AI에게 묻기</button></div></div>
      <div class="b360-hero bd-${b[0]}">
        <div class="b360-dial">${DR.ring((S.total || 0) / 100, {size: 132, stroke: 12, label: `${Math.round(S.total || 0)}점`})}<span><b>${S.total == null ? '–' : Math.round(S.total)}</b><small>${b[1]}</small></span></div>
        <div class="b360-id"><span class="dr-kicker">${H(r.type)} · ${H([s.region, s.gu].filter(Boolean).join(' '))} · ${H(r.person || '담당 미배정')}${r.dept ? ' · ' + H(r.dept) : ''}</span><h2>${H(r.name)}</h2>
          <div class="b360-facts">${[I.owner ? `점주 ${H(I.owner)}` : '', I.contract ? `계약 ${H(I.contract)} (${yrs.toFixed(1)}년차)` : I.open ? `오픈 ${H(I.open)}` : '', I.transfers ? `양도 ${I.transfers}회` : '', I.area ? `${(+I.area).toFixed(0)}㎡` : '', I.hours ? `영업 ${H(I.hours)}` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('')}
            ${I.phone ? `<a class="chip" href="tel:${H(String(I.phone).replace(/[^\d+]/g, ''))}">점주 전화</a>` : ''}${I.mphone ? `<a class="chip" href="tel:${H(String(I.mphone).replace(/[^\d+]/g, ''))}">매장 전화</a>` : ''}</div></div>
        <ul class="b360-parts">${Object.keys(W).map((k, i) => { const p = S.parts[k]; return `<li style="--d:${i * 80}ms"><span>${NAME[k]}<em>${W[k]}</em></span>${DR.meter(p ? p.f : 0, {cls: p ? (p.f < .4 ? 'crit' : p.f < .7 ? 'warn' : 'ok') : 'none'})}<small>${p ? H(p.ev) : '자료 없음 — 점수에서 뺌'}</small></li>`; }).join('')}</ul>
      </div>
      ${DR.extBanner()}
      <div class="kpis rk-kpis">
        <div class="kpi"><div class="lab">${H(month)} 매출</div><div class="val">${r.sil ? eok(r.sil) + '원' : '0원'}</div><div class="sub">${month === DATA.cur ? `월말 예상 ${eok(DR.forecast(r.sil, month))}` : `영업 ${r.days || 0}일`}</div></div>
        <div class="kpi"><div class="lab">하루 매출</div><div class="val">${r.avg ? eok(r.avg) + '원' : '–'}</div><div class="sub">전월 대비 ${delta(r.chg)}</div></div>
        <div class="kpi"><div class="lab">${r.type === '가맹' ? '사입 비율' : '식재료율'}</div><div class="val">${pct(r.ratio)}</div><div class="sub">${r.type === '가맹' ? '가맹 중앙값 ' + pct(C.medF) : '동원 ÷ 매출 가액'}</div></div>
        <div class="kpi"><div class="lab">임대 만료</div><div class="val">${dl == null ? '–' : dl < 0 ? '지남' : 'D-' + dl}</div><div class="sub">${lease || '자료 없음'}${rentR ? ` · 임대료/매출 ${pct(rentR)}` : ''}</div></div>
      </div>
      <div class="rk-grid">
        <section class="card"><div class="card-h"><h3>월별 하루 매출</h3></div>
          <div class="rk-bars">${ms.map((m, i) => `<div class="${m === month ? 'on' : ''}"><em>${vals[i] ? eok(vals[i]) : '–'}</em><i style="height:${vals[i] ? Math.max(4, vals[i] / mx * 100) : 0}%;--d:${i * 50}ms"></i><span>${m.slice(5)}월</span></div>`).join('')}</div></section>
        <section class="card"><div class="card-h"><h3>매출 구성 · 식자재</h3><span class="hint">${mix ? `${H(mix.month)} 직영 자료` : ''}</span></div>
          ${mix && (mix.snack || mix.drink) ? (() => { const t = (+mix.snack || 0) + (+mix.drink || 0) || 1; return `<div class="b-mix"><div style="flex:${mix.drink || 0}"><b>주류 ${pct((mix.drink || 0) / t, 0)}</b><span>${eok(mix.drink || 0)}</span></div><div style="flex:${mix.snack || 0}"><b>안주 ${pct((mix.snack || 0) / t, 0)}</b><span>${eok(mix.snack || 0)}</span></div></div>`; })() : `<p class="hint">${X ? (r.type === '가맹' ? '가맹점은 주류/안주 매출 구분 자료가 없습니다.' : '이 달 구성 자료가 없습니다.') : '추가 자료 연결 후 보입니다.'}</p>`}
          ${cats.length ? `<h4 class="rk-h4">동원 식자재 분류</h4><div class="b-cats">${cats.slice(0, 7).map((v, i) => `<div style="--d:${i * 60}ms"><span>${H(v.cat)}</span>${DR.meter(v.amt / catT)}<em>${pct(v.amt / catT, 0)}</em></div>`).join('')}</div>` : ''}</section>
      </div>
      <div class="rk-grid">
        <section class="card"><div class="card-h"><h3>면담</h3>${X && X.iv[0] ? `<span class="tag ${{긴급: 'crit', 주의: 'warn'}[X.iv[0].grade] || 'ok'}">${H(X.iv[0].grade)}</span>` : ''}</div>
          ${X && X.iv.length ? X.iv.slice(0, 2).map(v => `<div class="b-iv"><small>${H(v.date || v.month)} · ${H(v.by || '')}</small><p>${H(v.summary || '')}</p>${v.ops ? `<p><em>운영 요청</em>${H(v.ops)}</p>` : ''}${v.supply ? `<p><em>물품 요청</em>${H(v.supply)}</p>` : ''}${(v.inst || []).length ? `<p><em>지시</em>${H(v.inst.join(' · '))}</p>` : ''}</div>`).join('') : `<p class="hint">${X ? '면담 기록이 없습니다.' : '추가 자료 연결 후 보입니다.'}</p>`}</section>
        <section class="card"><div class="card-h"><h3>시설 · 인력 요청</h3>${X ? `<span class="pill">열림 ${X.fac.filter(DR.isOpen).length + X.req.filter(DR.isOpen).length}건</span>` : ''}</div>
          ${X && (X.fac.length || X.req.length) ? `<div class="b-reqs">${[...X.fac.map(v => ({...v, k: 'facility', t: v.cat || '시설'})), ...X.req.map(v => ({...v, k: 'staffreq', t: v.item || v.kind || '요청'}))].map(v => `<div class="b-req ${DR.isOpen(v) ? '' : 'done'}"><span class="tag ${/높|긴급/.test(v.urgency || '') ? 'crit' : /보통/.test(v.urgency || '') ? 'warn' : ''}">${H(v.urgency || '-')}</span><div><b>${H(v.t)}</b><p>${H(v.content || '')}</p><small>${H(v.status || '처리 상태 없음')}${v.owner ? ' · ' + H(v.owner) : ''}</small></div><button type="button" class="ghost" data-req="${v.k}:${v.id}">업무로</button></div>`).join('')}</div>` : `<p class="hint">${X ? '요청이 없습니다.' : '추가 자료 연결 후 보입니다.'}</p>`}</section>
      </div>
      <section class="card"><div class="card-h"><h3>이 매장 지시 업무</h3><span class="hint">${tasks.length}건</span></div>
        <div class="cl-list">${tasks.map(t => { const st = taskState(t); return `<button type="button" class="cl s-${st.k}" data-tid="${H(t.id)}" style="--tc:${DR.teamCol(t.dept)}"><i aria-hidden="true"></i><span><b>${H(t.title)}</b><small>${H(deptName(t.dept))} · ${TASK_ST[st.k]}</small></span><em>${t.due ? H(t.due.slice(5).replace('-', '/')) : ''}</em></button>`; }).join('') || '<p class="hint">없습니다.</p>'}</div></section>
    </div>`;
    $('#bBack').onclick = () => { ST.sid = null; render(); };
    $('#bRisk').onclick = () => openRisk(r.id, [r.id]);
    $('#bAi').onclick = () => aiStore(r.id);
    const due = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv'); };
    $('#bTask').onclick = () => editTask(null, {dept: r.did, due: due(7), stores: [r.id], title: `${r.name} — ${S.weak ? NAME[S.weak] + ' 개선' : '점검'}`, note: S.weak ? S.parts[S.weak].ev : ''});
    el.querySelectorAll('[data-tid]').forEach(x => x.onclick = () => editTask(ORG.tasks.find(t => t.id === x.dataset.tid)));
    el.querySelectorAll('[data-req]').forEach(x => x.onclick = () => { const [k, id] = x.dataset.req.split(':'), v = (k === 'facility' ? X.fac : X.req).find(y => String(y.id) === id); if (!v) return;
      editTask(null, {dept: r.did, due: due(/높|긴급/.test(v.urgency || '') ? 3 : 14), stores: [r.id], pri: /높|긴급/.test(v.urgency || '') ? 'h' : 'm', title: `${r.name} ${k === 'facility' ? '시설' : '요청'}: ${v.cat || v.item || ''} 처리`.slice(0, 120), note: v.content || ''}); });
  }

  DR.tab({id: 'health', label: '매장 건강 점수', home: window.PORTAL_DRAFT === 'B', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12h4l2-5 4 10 2-5h5"/></svg>'});
})();
}
