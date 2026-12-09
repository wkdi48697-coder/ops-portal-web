/* app.js 의 함수·자료는 window.APP 으로 받습니다 (app.js 가 블록 { } 안에 있어 바로 보이지 않음) */
with (APP) {
/* 가안 D — 목표·예측·시뮬레이션
   질문: "본부장이 월초에 ‘이번 달 어디까지 갈 수 있나’를 물으면 지금 포털은 답을 못 한다" → 목표가 0건이기 때문.
   → ① 매장 월 목표를 전월·3개월 평균 기준으로 한 번에 채우고(본부장), 매장별로 고칠 수 있게
     ② 오늘까지 매출로 월말을 내다보고, 목표까지 남은 날 하루에 얼마가 필요한지
     ③ 팀 KPI: "성장률이 +2%면? 기한 지난 업무를 다 치우면?" → 점수·등급이 어떻게 바뀌는지, 다음 등급까지 가장 쉬운 길 */
(() => {
  const H = DR.esc;
  const nextMonth = m => { const d = new Date(+m.slice(0, 4), +m.slice(5), 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const ST = {m: null, team: '', type: '', sort: 'gap', q: '', base: 'prev', up: 3, only: 'empty', sim: null, simOver: {}, simNoPen: false};
  const canEdit = () => can('org.edit');
  const months = () => [DATA.cur, nextMonth(DATA.cur)];
  const T = m => (ORG.targets || {})[m] || {};
  const prevOf = m => { const ms = DATA.months; const i = ms.indexOf(m); return i > 0 ? ms[i - 1] : i === -1 ? ms[ms.length - 1] : null; };
  // 기준 일매출: 전월 / 직전 3개월 평균
  function basePerDay(s, m, how){
    const ms = DATA.months, i = ms.indexOf(m) === -1 ? ms.length : ms.indexOf(m);
    const pick = how === 'avg3' ? ms.slice(Math.max(0, i - 3), i) : [prevOf(m)];
    const v = pick.map(x => DR.perDay(s, x)).filter(x => x != null && x > 0);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }
  const round10 = v => Math.round(v / 1e5) * 1e5;

  function rowsOf(m){
    const isData = DATA.months.includes(m), dim = DR.dim(m), left = m === DATA.cur ? dim - DATA.curDay : isData ? 0 : dim;
    const rows = (isData ? storeRows(m) : storeRows(DATA.cur).map(r => Object.assign({}, r, {sil: 0, avg: null, days: 0}))).filter(r => r.status !== '폐점');
    return rows.map(r => {
      const t = T(m)[r.id] || null, fc = isData ? DR.forecast(r.sil, m) : null;
      const need = t && left > 0 ? Math.max(0, t - r.sil) / left : null, now = isData && m === DATA.cur && DATA.curDay ? r.sil / DATA.curDay : null;
      const ach = t && fc != null ? fc / t : null;
      const st = !t ? 'none' : ach == null ? 'plan' : ach >= 1 ? 'good' : ach >= .9 ? 'warn' : 'crit';
      return Object.assign(r, {t, fc, need, now, ach, st, gap: t && fc != null ? fc - t : null});
    });
  }
  const sumBy = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);

  // ---------- 팀 KPI 시뮬레이션 ----------
  function simScore(d, m, over, noPen){
    const B = scoreTeam(d, m); if (!B.S || B.unscored) return null;
    const S2 = Object.assign({}, B.S, over);
    if (over.risky != null) S2.riskShare = S2.n ? over.risky / S2.n : null;
    const fins = B.items.map(x => { if (x.saved || x.src !== 'auto') return x.fin; const ar = autoRule(x, d, S2, m); return ar && ar.f != null ? Math.round(ar.f * x.pts * 2) / 2 : x.fin; });
    const got = B.items.map((x, i) => [x, fins[i]]).filter(([, f]) => f != null), max = got.reduce((a, [x]) => a + x.pts, 0);
    const raw = max ? got.reduce((a, [, f]) => a + f, 0) / max * 100 : null, pen = noPen ? 0 : (B.pen ? B.pen.pts : 0);
    return {raw, total: raw == null ? null : Math.max(0, raw - pen), fins, B};
  }
  // 지렛대 하나씩 움직여 처음으로 점수가 오르는 지점
  function paths(d, m){
    const B = scoreTeam(d, m); if (!B.S || B.unscored || B.total == null) return [];
    const S = B.S, base = simScore(d, m, {}, false).total, out = [];
    const tryL = (label, key, from, to, step, fmt, extra) => {
      for (let v = from + step; step > 0 ? v <= to + 1e-9 : v >= to - 1e-9; v += step) {
        const r = simScore(d, m, {[key]: v}, false);
        if (r && r.total > base + 0.05) { out.push({label, need: fmt(v), gain: r.total - base, extra: extra ? extra(v) : ''}); return; }
      }
    };
    if (S.growth != null) tryL('일평균 매출 성장', 'growth', S.growth, S.growth + .25, .0025, v => `전월 대비 ${DR.sgn(v)} 이상`);
    if (S.food != null && d.kind === '직영') tryL('식재료율 낮추기', 'food', S.food, Math.max(0, S.food - .1), -.0025, v => `${pct(v)} 이하`);
    if (S.food != null && d.kind === '가맹') tryL('사입 비율 올리기', 'food', S.food, S.food + .15, .0025, v => `${pct(v)} 이상`);
    if (S.openRate != null) tryL('영업일 지키기', 'openRate', S.openRate, 1, .005, v => `${pct(v)} 이상`);
    if (S.risky) tryL('위험 매장 줄이기', 'risky', S.risky, 0, -1, v => `${v}곳 이하 (지금 ${S.risky}곳)`);
    if (B.pen && B.pen.pts) { const r = simScore(d, m, {}, true); out.push({label: '기한 지난 업무 처리·사유 면제', need: `${B.pen.list.length}건`, gain: r.total - base}); }
    const miss = B.items.filter(x => x.fin == null); if (miss.length) out.push({label: '미입력 항목 채우기', need: miss.map(x => x.item).slice(0, 3).join(', ') + (miss.length > 3 ? ` 외 ${miss.length - 3}개` : ''), gain: null, extra: '입력 전 항목은 점수에서 빠져 있어 등급이 잠정입니다'});
    return out.sort((a, b) => (b.gain ?? -1) - (a.gain ?? -1));
  }

  function render(){
    const el = $('#tab-goal'); if (!el || !DATA) return; if (!ORG.targets || typeof ORG.targets !== 'object') ORG.targets = {};
    ST.m = months().includes(ST.m) ? ST.m : DATA.cur;
    const m = ST.m, isCur = m === DATA.cur, dim = DR.dim(m), left = isCur ? dim - DATA.curDay : dim;
    const all = rowsOf(m), op = all.filter(r => r.status === '운영');
    const withT = op.filter(r => r.t), tgt = sumBy(withT, 't'), silT = sumBy(withT, 'sil'), fcT = sumBy(withT, 'fc');
    const silAll = sumBy(op, 'sil'), fcAll = isCur || DATA.months.includes(m) ? sumBy(op, 'fc') : null;
    const ach = tgt && isCur ? fcT / tgt : null, pace = isCur ? DATA.curDay / dim : null, sofar = tgt ? silT / tgt : null;
    const needDay = tgt && left > 0 ? Math.max(0, tgt - silT) / left : null, nowDay = isCur && DATA.curDay ? silT / DATA.curDay : null;
    const cls = ach == null ? '' : ach >= 1 ? 'good' : ach >= .95 ? 'warn' : 'crit';

    const monthSel = `<div class="dr-seg" role="group" aria-label="목표 월">${months().map(x => `<button type="button" data-m="${x}" class="${x === m ? 'on' : ''}">${x}${x === DATA.cur ? ' · 이번 달' : ' · 다음 달'}</button>`).join('')}</div>`;
    const hero = `<div class="gd-hero ${cls}">
      <div class="gd-hero-l"><span class="dr-kicker">${H(m)} ${isCur ? `· ${DATA.curDay}일 지남 · ${left}일 남음` : '· 계획'}</span>
        <div class="gd-big">${tgt ? `<b data-roll>${eok(isCur ? fcT : tgt)}</b><small>원 ${isCur ? '월말 예상' : '목표'}</small>` : '<b>목표 없음</b>'}</div>
        <p>${!tgt ? (canEdit() ? '아래 ‘목표 한 번에 채우기’로 시작하세요. 전월 실적 기준으로 매장 ' + op.length + '곳 목표가 바로 들어갑니다.' : '본부장이 목표를 넣으면 여기서 달성 예상이 보입니다.')
          : isCur ? `목표 ${eok(tgt)}원 대비 <b>${pct(ach, 1)}</b> · ${ach >= 1 ? `${eok(fcT - tgt)}원 초과 예상` : `<b>${eok(tgt - fcT)}원 부족</b> 예상`}` : `목표 매장 ${withT.length}곳 · 전월 대비 ${DR.sgn(tgt / Math.max(1, sumBy(withT.map(r => ({x: (DR.perDay(r.s, DATA.cur) || 0) * DR.dim(DATA.cur)})), 'x')) - 1)}`}</p></div>
      ${tgt && isCur ? `<div class="gd-pace"><div class="gd-bar" role="img" aria-label="목표 대비 현재 ${pct(sofar, 0)}, 시간 경과 ${pct(pace, 0)}"><i class="now" style="width:${Math.min(100, sofar * 100).toFixed(1)}%"></i><i class="fc" style="width:${Math.min(100, ach * 100).toFixed(1)}%"></i><b style="left:${(pace * 100).toFixed(1)}%"><span>오늘 ${pct(pace, 0)}</span></b></div>
        <div class="gd-legend"><span><i class="now"></i>지금까지 ${eok(silT)}원 (${pct(sofar, 0)})</span><span><i class="fc"></i>이 속도면 월말 ${pct(ach, 0)}</span></div>
        <div class="gd-need"><div><small>지금 하루 평균</small><b>${eok(nowDay)}원</b></div><div class="arr" aria-hidden="true">→</div><div><small>목표까지 남은 ${left}일 하루에</small><b>${eok(needDay)}원</b></div>
        <div><small>더 필요한 만큼</small><b class="${needDay > nowDay ? 'down' : 'up'}">${needDay > nowDay ? '+' + pct(needDay / nowDay - 1, 1) : '여유'}</b></div></div></div>` : ''}
    </div>`;

    // 상태 띠
    const cnt = k => op.filter(r => r.st === k).length;
    const band = `<div class="gd-band">${[['good', '달성 예상'], ['warn', '근접 (90~100%)'], ['crit', '위험 (90% 미만)'], ['none', '목표 없음']].filter(([k]) => isCur || k === 'none' || k === 'plan').map(([k, n]) => `<button type="button" class="gd-b ${k}${ST.stF === k ? ' on' : ''}" data-st="${k}"><b>${cnt(k)}</b><span>${n}</span></button>`).join('')}${!isCur ? `<div class="gd-b plan"><b>${cnt('plan')}</b><span>목표 입력됨</span></div>` : ''}</div>`;

    // 한 번에 채우기
    const fill = canEdit() ? `<details class="card gd-fill" ${tgt ? '' : 'open'}><summary><b>목표 한 번에 채우기</b><span class="hint">본부장 전용 · 매장별로 아래 표에서 고칠 수 있습니다</span></summary>
      <div class="gd-fill-b"><label>기준<select id="gBase" class="dr-sel"><option value="prev"${ST.base === 'prev' ? ' selected' : ''}>직전 달 하루 평균 × ${dim}일</option><option value="avg3"${ST.base === 'avg3' ? ' selected' : ''}>직전 3개월 하루 평균 × ${dim}일</option></select></label>
        <label>올리기<span class="gd-num"><input type="number" id="gUp" step="0.5" value="${ST.up}" aria-label="기준 대비 증감 %">%</span></label>
        <label>대상<select id="gOnly" class="dr-sel"><option value="empty"${ST.only === 'empty' ? ' selected' : ''}>목표 없는 매장만</option><option value="all"${ST.only === 'all' ? ' selected' : ''}>전체 다시 계산</option></select></label>
        <div class="gd-prev" id="gPrev"></div><button type="button" id="gApply">채우기</button>${tgt ? '<button type="button" class="ghost" id="gClear">이 달 목표 지우기</button>' : ''}</div></details>` : '';

    // 팀 표
    const depts = ORG.depts.filter(d => d.kind !== '지원');
    const teamRows = depts.map(d => { const rs = op.filter(r => r.did === d.id), wt = rs.filter(r => r.t), t = sumBy(wt, 't'), f = sumBy(wt, 'fc'), s = sumBy(wt, 'sil');
      const sc = DATA.months.includes(m) ? scoreTeam(d, m) : null;
      return {d, n: rs.length, nt: wt.length, t, f, s, ach: t && isCur ? f / t : null, need: t && left > 0 ? Math.max(0, t - s) / left : null, now: isCur && DATA.curDay ? s / DATA.curDay : null, sc}; });
    const teams = `<section class="card"><div class="card-h"><h3>팀별 목표 진행</h3><span class="hint">팀 점수는 평가 탭과 같은 계산 · 누르면 아래 시뮬레이션</span></div>
      <div class="dr-tbl-wrap"><table class="tbl dr-tbl gd-teams"><thead><tr><th class="l">팀</th><th>목표 매장</th><th>목표</th>${isCur ? '<th>지금까지</th><th>월말 예상</th><th class="l">달성</th><th>남은 날 하루 필요</th>' : ''}<th>KPI</th></tr></thead><tbody>
      ${teamRows.map(x => `<tr data-team="${H(x.d.id)}" tabindex="0"><td class="l"><span class="dot" style="background:${DR.teamCol(x.d.id)}"></span><b>${H(x.d.name)}</b></td><td>${x.nt}/${x.n}</td><td>${x.t ? eok(x.t) : '<span class="hint">–</span>'}</td>
        ${isCur ? `<td>${x.t ? eok(x.s) : '–'}</td><td>${x.t ? eok(x.f) : '–'}</td><td class="l">${x.ach == null ? '<span class="hint">–</span>' : `<span class="gd-ach ${x.ach >= 1 ? 'good' : x.ach >= .9 ? 'warn' : 'crit'}">${DR.meter(Math.min(1, x.ach), {mark: 1})}<b>${pct(x.ach, 0)}</b></span>`}</td>
        <td>${x.need == null ? '–' : `${eok(x.need)}${x.now ? ` <small class="${x.need > x.now ? 'down' : 'up'}">${x.need > x.now ? '+' + pct(x.need / x.now - 1, 0) : '여유'}</small>` : ''}`}</td>` : ''}
        <td>${x.sc && x.sc.total != null ? `<span class="gr g-${grade(x.sc.total)[1]}">${Math.round(x.sc.total)} ${grade(x.sc.total)[1]}</span>` : '<span class="hint">–</span>'}</td></tr>`).join('')}</tbody></table></div></section>`;

    // 매장 표
    let list = all.filter(r => r.status === '운영' && (!ST.team || r.did === ST.team) && (!ST.type || r.type === ST.type) && (!ST.stF || r.st === ST.stF) && (!ST.q || r.name.includes(ST.q)));
    const S = {gap: (a, b) => (a.gap ?? 1e15) - (b.gap ?? 1e15), ach: (a, b) => (a.ach ?? 9) - (b.ach ?? 9), t: (a, b) => (b.t || 0) - (a.t || 0), name: (a, b) => a.name.localeCompare(b.name, 'ko')};
    list.sort(S[ST.sort] || S.gap);
    const stores = `<section class="card"><div class="card-h"><h3>매장별 목표 <span class="hint">${list.length}곳</span></h3>
      <div class="dr-tools"><select id="gTeam" class="dr-sel" aria-label="팀"><option value="">전체 팀</option>${depts.map(d => `<option value="${H(d.id)}"${ST.team === d.id ? ' selected' : ''}>${H(d.name)}</option>`).join('')}<option value="-"${ST.team === '-' ? ' selected' : ''}>담당 없음</option></select>
        <select id="gType" class="dr-sel" aria-label="유형"><option value="">직영·가맹</option><option${ST.type === '직영' ? ' selected' : ''}>직영</option><option${ST.type === '가맹' ? ' selected' : ''}>가맹</option></select>
        <select id="gSort" class="dr-sel" aria-label="정렬"><option value="gap"${ST.sort === 'gap' ? ' selected' : ''}>부족 금액 큰 순</option><option value="ach"${ST.sort === 'ach' ? ' selected' : ''}>달성률 낮은 순</option><option value="t"${ST.sort === 't' ? ' selected' : ''}>목표 큰 순</option><option value="name"${ST.sort === 'name' ? ' selected' : ''}>이름순</option></select>
        <input type="search" id="gQ" class="dr-sel" placeholder="매장 찾기" value="${H(ST.q)}" aria-label="매장 찾기">${tgt ? '<button type="button" class="ghost" id="gCsv">엑셀(CSV)</button>' : ''}</div></div>
      <div class="dr-tbl-wrap"><table class="tbl dr-tbl gd-stores"><thead><tr><th class="l">매장</th><th class="l">담당</th><th>목표 <small>(만원)</small></th>${isCur ? '<th>지금까지</th><th>월말 예상</th><th class="l">달성</th><th>하루 필요 / 지금</th>' : '<th>기준 하루 평균</th>'}</tr></thead><tbody>
      ${list.map(r => `<tr class="st-${r.st}"><td class="l"><b>${H(r.name)}</b> <span class="tag ${r.type === '직영' ? 'd' : 'f'}">${r.type}</span></td><td class="l hint">${H(r.person || '–')}</td>
        <td>${canEdit() ? `<input type="number" class="gd-in" data-sid="${H(r.id)}" min="0" step="10" value="${r.t ? Math.round(r.t / 1e4) : ''}" placeholder="${(() => { const b = basePerDay(r.s, m, ST.base); return b ? Math.round(round10(b * dim * (1 + ST.up / 100)) / 1e4) : ''; })()}" aria-label="${H(r.name)} 목표 (만원)">` : r.t ? eok(r.t) : '<span class="hint">–</span>'}</td>
        ${isCur ? `<td>${eok(r.sil)}</td><td>${eok(r.fc)}</td><td class="l">${r.ach == null ? '<span class="hint">–</span>' : `<span class="gd-ach ${r.st}">${DR.meter(Math.min(1, r.ach), {mark: 1})}<b>${pct(r.ach, 0)}</b></span>`}</td>
          <td>${r.need == null ? '–' : `${eok(r.need)} <small class="hint">/ ${eok(r.now)}</small>`}</td>` : `<td>${(() => { const b = basePerDay(r.s, m, ST.base); return b ? eok(b) : '–'; })()}</td>`}</tr>`).join('') || `<tr><td colspan="7" class="hint">해당 매장이 없습니다.</td></tr>`}</tbody></table></div></section>`;

    // 시뮬레이션
    const simM = DATA.months.includes(m) ? m : DATA.cur;
    ST.sim = depts.some(d => d.id === ST.sim) ? ST.sim : (depts.find(d => !scoreTeam(d, simM).unscored) || depts[0] || {}).id;
    const sd = ORG.depts.find(d => d.id === ST.sim);
    let sim = '';
    if (sd) {
      const B = scoreTeam(sd, simM);
      if (B.unscored || B.total == null) sim = `<p class="hint">${H(sd.name)}은 ${B.unscored ? '배정 매장이 없어' : '점수 입력 전이라'} 시뮬레이션할 수 없습니다.</p>`;
      else {
        const O = ST.simOver, R = simScore(sd, simM, O, ST.simNoPen), g0 = grade(B.total), g1 = grade(R.total);
        const nx = GR().slice().reverse().find(g => g[0] > R.total);
        const sl = (key, label, val, min, max, step, fmt) => val == null ? '' : `<label class="gd-sl"><span>${label}<b>${fmt(O[key] ?? val)}</b><small>지금 ${fmt(val)}</small></span><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${O[key] ?? val}"></label>`;
        const S0 = B.S;
        sim = `<div class="gd-sim">
          <div class="gd-sim-l">
            ${sl('growth', '일평균 전월 대비', S0.growth, -.2, .2, .005, v => DR.sgn(+v))}
            ${sl('food', sd.kind === '가맹' ? '사입 비율' : '식재료율', S0.food, Math.max(0, +(S0.food - .1).toFixed(3)), +(S0.food + .1).toFixed(3), .0025, v => pct(+v))}
            ${sl('openRate', '영업일 준수', S0.openRate, .8, 1, .005, v => pct(+v))}
            ${S0.n ? sl('risky', '위험 매장 수', S0.risky, 0, S0.n, 1, v => (+v) + '곳') : ''}
            ${B.pen && B.pen.pts ? `<label class="gd-ck"><input type="checkbox" id="gNoPen"${ST.simNoPen ? ' checked' : ''}> 기한 지난 업무 ${B.pen.list.length}건 모두 처리 (−${B.pen.pts}점 없앰)</label>` : ''}
            <button type="button" class="ghost" id="gSimReset">처음 값으로</button></div>
          <div class="gd-sim-r"><div class="gd-score"><div><small>지금</small><b>${B.total.toFixed(1)}</b><span class="gr g-${g0[1]}">${g0[1]} · ${H(g0[2])}</span></div><div class="arr" aria-hidden="true">→</div>
            <div><small>바꾸면</small><b class="${R.total > B.total + .05 ? 'up' : R.total < B.total - .05 ? 'down' : ''}">${R.total.toFixed(1)}</b><span class="gr g-${g1[1]}">${g1[1]} · ${H(g1[2])}</span></div></div>
            <p class="hint">${nx ? `다음 등급 ${nx[1]}까지 <b>${(nx[0] - R.total).toFixed(1)}점</b>` : '최고 등급입니다'} · 확정 점수가 입력된 항목·입력 자료 항목은 그대로 둡니다.</p>
            <h4>다음 점수를 가장 쉽게 올리는 길</h4><ol class="gd-path">${paths(sd, simM).map(p => `<li><b>${H(p.label)}</b><span>${H(p.need)}</span>${p.gain != null ? `<em>+${p.gain.toFixed(1)}점</em>` : ''}${p.extra ? `<small>${H(p.extra)}</small>` : ''}</li>`).join('') || '<li class="hint">자동 계산 항목이 모두 만점 구간입니다.</li>'}</ol></div></div>`;
      }
    }
    const simCard = `<section class="card"><div class="card-h"><h3>팀 KPI 시뮬레이션 <span class="hint">${simM}</span></h3><select id="gSim" class="dr-sel" aria-label="시뮬레이션 팀">${depts.map(d => `<option value="${H(d.id)}"${d.id === ST.sim ? ' selected' : ''}>${H(d.name)}</option>`).join('')}</select></div>${sim}</section>`;

    el.innerHTML = `<div class="dr dr-d">${DR.head('가안 D · 목표·예측', '이번 달, 어디까지 갈 수 있나', `오늘까지 매출로 월말을 내다보고, 목표까지 하루에 얼마가 더 필요한지 봅니다.${isCur ? ` 예상은 ‘지금까지 ÷ ${DATA.curDay}일 × ${dim}일’ 단순 비례입니다(일별 매출이 쌓이면 요일 보정).` : ''}`, monthSel)}
      ${hero}${tgt ? band : ''}${fill}${teams}${stores}${simCard}
      <p class="dr-foot">전체 운영 매장 ${op.length}곳 매출 ${isCur ? `지금까지 ${eok(silAll)}원 · 월말 예상 ${eok(fcAll)}원` : ''} · 목표는 조직 설정과 함께 저장되어 모든 화면이 같은 값을 씁니다.</p></div>`;
    bind(el, m, op, dim);
  }

  function preview(m, op, dim){
    const cur = T(m), tg = op.filter(r => ST.only === 'all' || !cur[r.id]), out = {};
    tg.forEach(r => { const b = basePerDay(r.s, m, ST.base); if (b) out[r.id] = round10(b * dim * (1 + ST.up / 100)); });
    return {out, n: Object.keys(out).length, skip: tg.length - Object.keys(out).length, sum: Object.values(out).reduce((a, b) => a + b, 0)};
  }
  function bind(el, m, op, dim){
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { ST.m = b.dataset.m; ST.stF = null; render(); });
    el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { ST.stF = ST.stF === b.dataset.st ? null : b.dataset.st; render(); });
    const on = (id, ev, f) => { const x = el.querySelector('#' + id); if (x) x[ev] = f; };
    const pv = () => { const p = preview(m, op, dim), e = el.querySelector('#gPrev'); if (e) e.innerHTML = `<b>${p.n}곳</b> · 합계 <b>${eok(p.sum)}원</b>${p.skip ? ` <span class="hint">(기준 매출 없는 ${p.skip}곳 제외)</span>` : ''}`; return p; };
    on('gBase', 'onchange', e => { ST.base = e.target.value; pv(); });
    on('gUp', 'oninput', e => { ST.up = +e.target.value || 0; pv(); });
    on('gOnly', 'onchange', e => { ST.only = e.target.value; pv(); });
    if (el.querySelector('#gPrev')) pv();
    on('gApply', 'onclick', () => { const p = pv(); if (!p.n) return toast('채울 매장이 없습니다');
      if (!confirm(`${m} 목표를 ${p.n}곳에 채웁니다 (합계 ${eok(p.sum)}원). 계속할까요?`)) return;
      mutate(() => { ORG.targets[m] = Object.assign({}, ORG.targets[m] || {}, p.out); }); toast(`목표 ${p.n}곳을 채웠습니다`); });
    on('gClear', 'onclick', () => { if (!confirm(`${m} 목표를 모두 지울까요?`)) return; mutate(() => { delete ORG.targets[m]; }); toast('지웠습니다'); });
    el.querySelectorAll('.gd-in').forEach(i => i.onchange = () => { const v = i.value === '' ? null : Math.max(0, Math.round(+i.value)) * 1e4;
      mutate(() => { const o = ORG.targets[m] = ORG.targets[m] || {}; if (v) o[i.dataset.sid] = v; else delete o[i.dataset.sid]; }); });
    on('gTeam', 'onchange', e => { ST.team = e.target.value; render(); });
    on('gType', 'onchange', e => { ST.type = e.target.value; render(); });
    on('gSort', 'onchange', e => { ST.sort = e.target.value; render(); });
    on('gQ', 'oninput', e => { clearTimeout(ST._t); ST._t = setTimeout(() => { ST.q = e.target.value.trim(); render(); const q = $('#gQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); });
    on('gCsv', 'onclick', () => {
      const rs = rowsOf(m).filter(r => r.status === '운영'), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = '﻿' + [['매장', '유형', '팀', '담당', '목표', '지금까지', '월말 예상', '달성률', '하루 필요'].map(q).join(',')].concat(rs.map(r => [r.name, r.type, r.dept, r.person, r.t || '', r.sil || '', r.fc ? Math.round(r.fc) : '', r.ach ? (r.ach * 100).toFixed(1) + '%' : '', r.need ? Math.round(r.need) : ''].map(q).join(','))).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv'})); a.download = `매장목표_${m}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
    el.querySelectorAll('[data-team]').forEach(tr => { const go = () => { ST.sim = tr.dataset.team; ST.simOver = {}; ST.simNoPen = false; render(); el.querySelector('.gd-sim, #gSim').scrollIntoView({behavior: 'smooth', block: 'center'}); };
      tr.onclick = go; tr.onkeydown = k => { if (k.key === 'Enter') go(); }; });
    on('gSim', 'onchange', e => { ST.sim = e.target.value; ST.simOver = {}; ST.simNoPen = false; render(); });
    el.querySelectorAll('.gd-sl input').forEach(i => i.oninput = () => { ST.simOver[i.dataset.k] = +i.value; clearTimeout(ST._s); ST._s = setTimeout(() => { const y = window.scrollY; render(); window.scrollTo(0, y); const n = el.querySelector(`.gd-sl input[data-k="${i.dataset.k}"]`); if (n) n.focus(); }, 60); });
    on('gNoPen', 'onchange', e => { ST.simNoPen = e.target.checked; const y = window.scrollY; render(); window.scrollTo(0, y); });
    on('gSimReset', 'onclick', () => { ST.simOver = {}; ST.simNoPen = false; const y = window.scrollY; render(); window.scrollTo(0, y); });
  }

  DR.tab({id: 'goal', label: '목표·예측', home: window.PORTAL_DRAFT === 'D', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/></svg>'});
})();
}
