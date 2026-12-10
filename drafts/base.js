/* app.js 의 함수·자료는 window.APP 으로 받습니다 (app.js 가 블록 { } 안에 있어 바로 보이지 않음) */
with (APP) {
/* 가안 A~D 공통 — ../app.js 의 함수·자료(DATA, ORG, storeRows, risks, taskState …)를 그대로 씁니다.
   - DR.tab(): 왼쪽 메뉴에 새 화면을 붙임
   - DR.ext(): 포털이 아직 안 쓰던 자료(면담·시설·인력 요청·계약·임대·직영 매출 구성) — 서버 함수 portal_ext 가 있을 때만
   - DR.health(): 부족한 자료·기능 자동 점검
   - 작은 그림: 선(spark), 막대, 고리 */
window.DR = (() => {
  const R = {};
  const H = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  R.esc = H;

  /* ---------- 메뉴에 화면 붙이기 ---------- */
  const VIEWS = {};
  R.tab = ({id, label, icon, render, home}) => {
    const nav = $('#tabs'), b = document.createElement('button');
    b.type = 'button'; b.dataset.tab = id; b.className = 'dr-tab';
    b.innerHTML = `${icon}<span>${H(label)}</span><em class="dr-new" aria-hidden="true"></em>`;
    const prev = [...nav.querySelectorAll('.dr-tab')].pop() || nav.querySelector('[data-tab="dash"]'); prev.after(b);
    $('main').insertAdjacentHTML('beforeend', `<section id="tab-${id}" class="tab dr-sec" aria-label="${H(label)}"></section>`);
    b.onclick = () => {
      tab = id;
      document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + id));
      location.hash = id; renderAll();
    };
    VIEWS[id] = render;
    if (home && !location.hash) history.replaceState(history.state, '', '#' + id);   // 뒤로가기 번호(app.js)를 지우지 않게
  };
  // app.js 의 renderAll 끝에서 불림 (window.DR_RENDER)
  window.DR_RENDER = () => { const t = APP.tab; if (APP.ORG && VIEWS[t]) { try { const p = VIEWS[t](); if (p && p.catch) p.catch(fail(t)); } catch (e) { fail(t)(e); } } };
  const fail = t => e => { console.error(e); const s = $('#tab-' + t); if (s) s.innerHTML = `<div class="empty">화면을 그리지 못했습니다: ${H(e.message)}</div>`; };
  R.rerender = () => { if (VIEWS[tab]) renderAll(); };
  R.go = id => { const b = document.querySelector(`#tabs [data-tab="${id}"]`); if (b) b.click(); };

  /* ---------- 확장 자료 ---------- */
  let extP = null;
  R.X = null;
  R.ext = () => {
    if (!extP) extP = rpc('portal_ext', {}).then(x => { R.X = index(x); R.X.ok = true; return R.X; },
      e => { R.X = {ok: false, err: e.message, stores: {}, interviews: [], facility: [], staffreq: [], mix: [], cat: [], changes: [], by: () => ({}) }; return R.X; });
    return extP;
  };
  function index(x){
    const g = {};
    const put = (k, sid, v) => { ((g[sid] = g[sid] || {})[k] = g[sid][k] || []).push(v); };
    (x.interviews || []).forEach(v => put('iv', v.sid, v));
    (x.facility || []).forEach(v => put('fac', v.sid, v));
    (x.staffreq || []).forEach(v => put('req', v.sid, v));
    (x.mix || []).forEach(v => put('mix', v.sid, v));
    (x.cat || []).forEach(v => put('cat', v.sid, v));
    x.by = sid => Object.assign({iv: [], fac: [], req: [], mix: [], cat: []}, g[sid] || {}, {info: (x.stores || {})[sid] || {}});
    return x;
  }
  const isOpen = v => !v.status || !/완료|보류/.test(v.status);
  R.isOpen = isOpen;
  R.extBanner = () => {
    if (!R.X || R.X.ok) return '';
    return `<div class="dr-ext-off"><b>추가 자료 연결 전</b> — 직영점 면담·시설 고장·인력 요청·계약·임대 만료·직영 매출 구성(안주/주류)이 아직 포털로 들어오지 않습니다.
      ${can('users') ? `<span>슈퍼베이스 <b>SQL Editor</b>에서 <code>2026-12-10_drafts_ext.sql</code> 을 한 번 실행하면 이 화면에 바로 붙습니다.</span>` : '<span>관리자에게 연결을 요청하세요.</span>'}</div>`;
  };
  // 계약·임대 만료일(엑셀 글자) → 날짜
  R.leaseDate = t => { if (!t) return null; const m = String(t).match(/(20\d{2})[.\-/년\s]*(\d{1,2})[.\-/월\s]*(\d{1,2})?/); if (!m) return null; return `${m[1]}-${m[2].padStart(2, '0')}-${(m[3] || '28').padStart(2, '0')}`; };
  R.daysTo = d => d ? Math.round((new Date(d) - new Date(today())) / 864e5) : null;

  /* ---------- 숫자 도우미 ---------- */
  R.dim = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
  // 진행 중인 달: 지금까지 매출 ÷ 지난 날 × 그 달 날수 (단순 비례). 끝난 달은 실적 그대로
  R.forecast = (sales, month) => month === DATA.cur && DATA.curDay ? sales / DATA.curDay * R.dim(month) : sales;
  R.won = v => v == null || !isFinite(v) ? '–' : eok(v) + '원';
  R.sgn = v => v == null || !isFinite(v) ? '–' : (v >= 0 ? '+' : '') + pct(v);
  R.perDay = (s, m) => { const a = m && s.sales[m]; return a && a[3] ? a[1] / a[3] : null; };
  R.ratio = (s, m) => { const a = m && s.sales[m]; return a && a[2] ? ((s.fg || {})[m] || 0) / a[2] : null; };
  R.streak = (s, month) => { const ms = DATA.months; let n = 0; for (let i = ms.indexOf(month); i > 0; i--) { const a = R.perDay(s, ms[i]), b = R.perDay(s, ms[i - 1]); if (a != null && b != null && a < b) n++; else break; } return n; };
  R.pctRank = (v, arr) => { const a = arr.filter(x => x != null && isFinite(x)); if (v == null || !a.length) return null; return a.filter(x => x < v).length / Math.max(1, a.length - 1); };
  R.teamCol = did => typeof teamCol === 'function' ? teamCol(did) : '#888';

  /* ---------- 작은 그림 ---------- */
  R.spark = (vals, {w = 120, h = 34, cls = '', dot = true} = {}) => {
    const v = vals.map(x => x == null || !isFinite(x) ? null : x), ok = v.filter(x => x != null);
    if (ok.length < 2) return `<svg class="dr-spark ${cls}" width="${w}" height="${h}" aria-hidden="true"></svg>`;
    const mn = Math.min(...ok), mx = Math.max(...ok), sx = (w - 6) / Math.max(1, v.length - 1), y = x => h - 4 - (mx === mn ? .5 : (x - mn) / (mx - mn)) * (h - 8);
    let d = '', last = null; v.forEach((x, i) => { if (x == null) return; d += (d ? 'L' : 'M') + (3 + i * sx).toFixed(1) + ' ' + y(x).toFixed(1); last = [3 + i * sx, y(x)]; });
    return `<svg class="dr-spark ${cls}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path pathLength="1" d="${d}"/>${dot && last ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3"/>` : ''}</svg>`;
  };
  R.ring = (p, {size = 64, stroke = 7, label = ''} = {}) => {
    const r = size / 2 - stroke / 2 - 1, C = 2 * Math.PI * r, q = Math.max(0, Math.min(1, p || 0));
    return `<svg class="dr-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${H(label)}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="${stroke}"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(C * q).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
  };
  R.meter = (p, {mark = null, cls = ''} = {}) => `<span class="dr-meter ${cls}"><i style="width:${Math.max(0, Math.min(100, (p || 0) * 100)).toFixed(1)}%"></i>${mark != null ? `<b style="left:${Math.max(0, Math.min(100, mark * 100)).toFixed(1)}%"></b>` : ''}</span>`;

  /* ---------- 부족한 자료·기능 점검 ---------- */
  R.health = async () => {
    const out = [], add = (lv, title, detail, fix, go) => out.push({lv, title, detail, fix, go});
    const op = DATA.stores.filter(s => s.status === '운영');
    const noAssign = op.filter(s => !ORG.assign[s.id]);
    if (noAssign.length) add(noAssign.length > op.length / 3 ? 'crit' : 'warn', `담당자 없는 운영 매장 ${noAssign.length}곳 / ${op.length}곳`, '배정이 없으면 팀 KPI·주의 매장 담당·현장 모드에 안 잡힙니다.', '매장 배정 탭에서 끌어다 놓기', 'assign');
    const noFg = op.filter(s => !s.fgCode), noSales = op.filter(s => !Object.keys(s.sales || {}).length);
    if (noFg.length) add('warn', `동원(푸드가이드) 연결 없는 운영 매장 ${noFg.length}곳`, '식재료율·사입 비율이 0으로 보여 주의 매장으로 잘못 잡힐 수 있습니다.', '데이터 연결 탭에서 사업장 선택', 'data');
    if (noSales.length) add('warn', `OKPOS 매출 없는 운영 매장 ${noSales.length}곳`, '코드가 바뀌었거나(양도양수) 연결이 빠진 매장입니다.', '데이터 연결 탭에서 OKPOS 매장 지정', 'data');
    const gen = String(DATA.generated || ''), age = gen ? (Date.now() - new Date(gen.replace(' ', 'T')).getTime()) / 36e5 : 999;
    if (age > 30) add('crit', `매출 자료가 ${Math.round(age / 24)}일 전 것입니다`, `마지막 갱신 ${gen}. 수집 PC가 매일 돌지 않으면 모든 화면이 옛 숫자를 보여 줍니다.`, '수집 PC 작업 스케줄러에 매일 아침 갱신 등록', 'data');
    try { const {count, error} = await SBC.from('portal_daily').select('date', {count: 'exact', head: true}); if (!error && !count) add('crit', '일별 매출 기록이 없습니다 (portal_daily 0건)', '그래서 어제 매출·주간 흐름·요일 패턴·조기 경보를 못 냅니다. 지금은 월 누계만 있습니다.', '수집 PC가 갱신 때마다 매장별 월 누계를 portal_daily 에 남기도록 켜기 (표는 이미 있음)'); } catch (e) {}
    try { const {count, error} = await SBC.from('portal_comms').select('id', {count: 'exact', head: true}); if (!error && !count) add('warn', '점주 소통 기록 0건', '면담·통화가 포털에 안 쌓여서 소통 공백·후속조치 추적이 안 됩니다.', '현장 모드에서 방문 기록 → 자동으로 점주 소통에 저장', 'comms'); } catch (e) {}
    if (!ORG.tasks.length) add('warn', '지시 업무 0건', '캘린더·기한 감점·주의 매장 조치 추적이 비어 있습니다.', '주의 매장 보고서의 ‘업무 지시하기’로 시작');
    const nInputs = Object.keys(INPUTS || {}).length;
    const waitKpi = ORG.depts.reduce((a, d) => a + d.kpi.filter(k => { const L = linkOf(k); return L[1] === 'calc' || L[1] === 'input'; }).length, 0);
    if (!nInputs) add('warn', `입력·업로드 자료 0건 → KPI ${waitKpi}개 항목이 점수 대기`, '인건비·근태·VOC·시설 A/S·미수금이 없어 팀 평가가 매출·식재료 위주로만 계산됩니다.', '입력·업로드 탭에서 엑셀 올리기', 'input');
    const m = DATA.cur, tg = (ORG.targets || {})[m] || {};
    if (!Object.keys(tg).length) add('warn', `${m} 매장 매출 목표 없음`, '목표가 없어 ‘목표 달성률’ KPI와 월말 부족분을 못 냅니다.', '목표·예측 화면에서 전월·작년 기준으로 한 번에 채우기', 'goal');
    await R.ext(); if (!R.X.ok) add('warn', '면담·시설·계약 자료가 포털에 연결 전', '슈퍼베이스에 이미 있는 직영점 면담 33건·시설 고장 41건·인력 요청 46건·임대 만료 135건을 화면에서 못 씁니다.', 'SQL Editor에서 2026-12-10_drafts_ext.sql 실행 (읽기 전용 함수 추가)');
    else {
      const ivSids = new Set(R.X.interviews.map(x => x.sid)), dOp = op.filter(s => s.type === '직영');
      if (dOp.length && ivSids.size < dOp.length) add('info', `면담 기록 없는 직영점 ${dOp.length - [...ivSids].filter(x => dOp.some(s => s.id === x)).length}곳`, '면담은 2026-11 한 번만 들어와 있습니다.', '월 1회 면담을 현장 모드 방문 기록으로 남기기');
      const fOpen = R.X.facility.filter(isOpen).length; if (fOpen) add('info', `처리 상태가 비어 있는 시설 고장 ${fOpen}건`, '누가 언제까지 고치는지 추적이 안 됩니다.', '아침 브리핑·현장 모드에서 업무로 만들기');
    }
    const fr = op.filter(s => s.type === '가맹').length;
    add('info', `가맹 ${fr}곳은 품목별 사입 자료가 없습니다`, '직영점만 동원 대분류(주류·안주 재료)별 금액이 있어, 가맹은 ‘무엇을 밖에서 사는지’까지는 못 봅니다.', '푸드가이드 가맹 품목별 실적 내려받기를 수집 PC에 추가');
    const qs = await SBC.from('portal_qsc').select('store_id', {count: 'exact', head: true}).eq('month', m).eq('status', 'submitted').then(x => x.count || 0, () => null);
    if (qs != null && qs < op.length / 4) add('info', `${m} QSC 점검 ${qs}곳 / ${op.length}곳`, 'QSC 점수가 적으면 팀 평가의 QSC 항목이 잠정으로 남습니다.', 'QSC 점검 탭 · 현장 모드에서 바로 시작', 'qsc');
    const order = {crit: 0, warn: 1, info: 2};
    return out.sort((a, b) => order[a.lv] - order[b.lv]);
  };
  R.healthHtml = list => `<div class="dr-health">${list.map((x, i) => `<div class="dr-h lv-${x.lv}" style="--d:${i * 50}ms"><i aria-hidden="true"></i><div><b>${H(x.title)}</b><p>${H(x.detail)}</p><small>해결: ${H(x.fix)}</small></div>${x.go ? `<button type="button" class="ghost" data-go="${x.go}">열기</button>` : ''}</div>`).join('')}</div>`;
  R.bindGo = root => root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => R.go(b.dataset.go));

  /* ---------- 공통 머리 ---------- */
  R.head = (kicker, title, sub, right = '') => `<header class="dr-head"><div><span class="dr-kicker">${H(kicker)}</span><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${right ? `<div class="dr-head-r">${right}</div>` : ''}</header>`;
  R.monthSel = (id, val) => `<select id="${id}" class="dr-sel">${DATA.months.slice().reverse().map(m => `<option value="${m}"${m === val ? ' selected' : ''}>${m}${m === DATA.cur ? ` (1~${DATA.curDay}일)` : ''}</option>`).join('')}</select>`;
  return R;
})();
}
