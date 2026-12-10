/* app.js 의 함수·자료는 window.APP 으로 받습니다 */
if (!document.querySelector('link[href*="drafts/lab.css"]')) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${(document.currentScript && document.currentScript.src || '').replace(/drafts\/[a-z]+\.js.*$/, '')}drafts/lab.css?v=20261211all">`);
with (APP) {
/* 매장 건강 점수 — 규모 × 성장 (새 판: 점 지도 대신 ‘네 칸 판’)
   왜 바꿨나: 점 40여 개를 흩뿌린 지도는 어느 점이 어느 매장인지 읽을 수 없음.
   이제: ① 맨 위 한 줄 막대 = 네 무리가 몇 곳씩인지
         ② 2×2 판 — 가로 = 하루 매출이 같은 구분(직영/가맹) 중앙값보다 작음/큼, 세로 = 전월보다 오름/내림
            칸마다 매장 이름 · 정확한 하루 매출 · 전월 대비 막대와 숫자 · 건강 점수를 한 줄씩
   같은 막대 눈금(가운데 0)을 네 칸이 함께 써서 칸끼리도 길이를 견줄 수 있음.
   움직임: 칸이 차례로 떠오르고, 숫자가 세어 올라가고, 막대가 가운데 0에서 양옆으로 자람. */
(() => {
  const H = DR.esc;
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const man = v => v >= 1e8 ? (v / 1e8).toFixed(2) + '억' : Math.round(v / 1e4).toLocaleString('ko-KR') + '만';
  const won = v => Math.round(v).toLocaleString('ko-KR') + '원';
  const sg = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + '%';
  const xf = r => '×' + (+r.toFixed(2));
  // 칸: 화면 배치(위 = 오름, 아래 = 내림 / 왼쪽 = 작음, 오른쪽 = 큼) · 휴대폰에서는 급한 순서로 쌓음
  const Q = {
    nw: {name: '작지만 오르는 매장', act: '키우기', tone: 'nw', ord: 3, help: '성장세를 이어 가도록 지원'},
    ne: {name: '크고 오르는 매장', act: '지키기', tone: 'ne', ord: 4, help: '잘되는 이유를 다른 매장에 퍼뜨리기'},
    sw: {name: '작고 내려가는 매장', act: '먼저 챙기기', tone: 'sw', ord: 1, help: '방문·원인 확인을 가장 먼저'},
    se: {name: '크지만 꺾이는 매장', act: '원인 확인', tone: 'se', ord: 2, help: '큰 매장이라 하락 금액이 큼'},
  };
  const BN = {crit: '위험', warn: '주의', mid: '보통', ok: '건강', n: '–'};
  const SHOW = 6;
  const open = {};      // 칸별 ‘더 보기’ 펼침
  let shownOnce = false;

  /* items: [{id, name, type, person, avg, pavg, chg, score, band}] · med: {직영, 가맹} */
  function prep(items, med){
    const it = items.filter(d => d.avg > 0 && d.chg != null && isFinite(d.chg) && med[d.type])
      .map(d => ({...d, med: med[d.type], rel: d.avg / med[d.type]}));
    it.forEach(d => d.q = (d.chg >= 0 ? 'n' : 's') + (d.avg >= d.med ? 'e' : 'w'));
    const ab = it.map(d => Math.abs(d.chg)).sort((a, b) => a - b);
    const p = ab.length ? ab[Math.min(ab.length - 1, Math.floor(ab.length * .95))] : .1;
    const scale = [.05, .1, .15, .2, .3, .5, 1].find(v => v >= p) || 1;     // 막대 끝 = ±scale
    const by = {}; Object.keys(Q).forEach(k => {
      const rs = it.filter(d => d.q === k).sort((a, b) => k[0] === 's' ? a.chg - b.chg : b.chg - a.chg);
      const sumNow = rs.reduce((a, d) => a + d.avg, 0), sumPrev = rs.reduce((a, d) => a + (d.pavg || 0), 0);
      by[k] = {rs, n: rs.length, day: sumNow, diff: sumNow - sumPrev, crit: rs.filter(d => d.band === 'crit').length};
    });
    return {it, med, scale, by, one: [...new Set(it.map(d => d.type))].length === 1 ? it[0].type : null};
  }

  const bar = (v, scale) => { const w = Math.min(1, Math.abs(v) / scale) * 50, over = Math.abs(v) > scale;
    return `<span class="qb-bar" aria-hidden="true"><i class="${v >= 0 ? 'qb-pos' : 'qb-neg'}${over ? ' over' : ''}" style="--w:${w.toFixed(1)}%"></i></span>`; };

  function row(d, i, P){
    return `<li><button type="button" class="qb-row" data-sid="${H(d.id)}" style="--i:${i}" aria-label="${H(d.name)} ${H(d.type)}, 하루 ${won(d.avg)}, 전월 대비 ${sg(d.chg)}, 건강 점수 ${d.score == null ? '없음' : Math.round(d.score) + '점'}">
      <span class="qb-nm"><b>${H(d.name)}</b><span class="tag ${d.type === '직영' ? 'd' : 'f'}">${d.type === '직영' ? '직' : '가'}</span></span>
      <span class="qb-day" title="하루 ${won(d.avg)} · ${H(d.type)} 중앙값 ${won(d.med)}의 ${xf(d.rel)}"><b>${man(d.avg)}</b><small>${xf(d.rel)}</small></span>
      ${bar(d.chg, P.scale)}
      <span class="qb-chg ${d.chg >= 0 ? 'qb-pos' : 'qb-neg'}">${sg(d.chg)}</span>
      <span class="qb-sc bd-${d.band}" title="건강 점수 ${d.score == null ? '없음' : Math.round(d.score) + '점 · ' + BN[d.band]}">${d.score == null ? '–' : Math.round(d.score)}</span>
    </button></li>`;
  }

  function cell(k, P, st){
    const q = Q[k], B = P.by[k], more = B.n > SHOW, rs = open[k] ? B.rs : B.rs.slice(0, SHOW);
    return `<section class="qb-cell t-${q.tone}${st.quad === k ? ' on' : ''}${st.quad && st.quad !== k ? ' dim' : ''}" style="--o:${q.ord}" aria-labelledby="qbh-${k}">
      <header class="qb-h">
        <div><h4 id="qbh-${k}">${q.name}</h4><p>${q.act} · ${q.help}</p></div>
        <div class="qb-n"><b class="qb-count" data-n="${B.n}">${B.n}</b><span>곳</span></div>
      </header>
      <div class="qb-sum">하루 합계 <b>${man(B.day)}원</b> · 전월보다 <b class="${B.diff >= 0 ? 'qb-pos' : 'qb-neg'}">${B.diff >= 0 ? '+' : '−'}${man(Math.abs(B.diff))}원</b>${B.crit ? ` · 위험 점수 <b class="qb-neg">${B.crit}곳</b>` : ''}</div>
      ${B.n ? `<div class="qb-cols" aria-hidden="true"><span>매장</span><span>하루 매출</span><span class="c">전월 대비</span><span>점수</span></div>
      <ol class="qb-list">${rs.map((d, i) => row(d, i, P)).join('')}</ol>
      <div class="qb-foot">${more ? `<button type="button" class="ghost qb-more" data-more="${k}" aria-expanded="${!!open[k]}">${open[k] ? '접기' : `${B.n - SHOW}곳 더 보기`}</button>` : ''}
        <button type="button" class="ghost qb-only" data-quad="${k}" aria-pressed="${st.quad === k}">${st.quad === k ? '전체 매장 보기' : '아래 목록을 이 칸으로'}</button></div>`
      : '<p class="qb-empty">해당 매장이 없습니다.</p>'}
    </section>`;
  }

  function html(P, st){
    const N = P.it.length;
    if (!N) return `<section class="card qd-card"><div class="card-h"><h3>규모 × 성장</h3></div><p class="hint">전월과 견줄 수 있는 매장이 없습니다.</p></section>`;
    const order = ['sw', 'se', 'nw', 'ne'];
    const medTxt = P.one ? `${P.one} 중앙값 하루 ${man(P.med[P.one])}원` : `직영 중앙값 하루 ${man(P.med['직영'] || 0)}원 · 가맹 ${man(P.med['가맹'] || 0)}원`;
    return `<section class="card qd-card qb">
      <div class="card-h"><h3>규모 × 성장</h3><span class="hint">${N}곳 · 줄을 누르면 매장 360</span></div>
      <div class="qb-mix" role="group" aria-label="네 무리 비율 — 누르면 아래 목록을 그 무리로 좁힘">
        ${order.filter(k => P.by[k].n).map((k, i) => `<button type="button" class="qb-seg t-${Q[k].tone}${st.quad === k ? ' on' : ''}" data-quad="${k}" style="flex:${P.by[k].n};--i:${i}" aria-pressed="${st.quad === k}" title="${Q[k].name} ${P.by[k].n}곳">
          <b>${P.by[k].n}</b><span>${Q[k].name.replace(' 매장', '')}</span><em>${Math.round(P.by[k].n / N * 100)}%</em></button>`).join('')}
      </div>
      <p class="qb-key">기준 — <b>크다/작다</b>: ${medTxt}보다 큰지 · <b>오른다/내린다</b>: 하루 매출이 전월보다 · 막대 끝 = ±${Math.round(P.scale * 100)}% (넘으면 끝에 줄무늬)</p>
      <div class="qb-board">
        <div class="qb-ax qb-ax-y" aria-hidden="true"><span>▲ 오름</span><span>▼ 내림</span></div>
        <div class="qb-ax qb-ax-x" aria-hidden="true"><span>◀ 중앙값보다 작음</span><span>중앙값보다 큼 ▶</span></div>
        <div class="qb-grid">${['nw', 'ne', 'sw', 'se'].map(k => cell(k, P, st)).join('')}</div>
      </div>
    </section>`;
  }

  function bind(el, {open: openStore, setQuad}){
    const root = el.querySelector('.qb'); if (!root) return;
    const rm = RM();
    if (!rm) {
      if (!shownOnce) root.classList.add('qb-intro');
      // 숫자 세기
      root.querySelectorAll('.qb-count').forEach(t => { const n = +t.dataset.n, t0 = performance.now(), dur = 800;
        const step = now => { const k = Math.min(1, (now - t0) / dur); t.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); });
    }
    shownOnce = true;
    wire(root);
    function wire(scope){
    scope.querySelectorAll('.qb-row').forEach(b => b.onclick = () => openStore(b.dataset.sid));
    scope.querySelectorAll('[data-quad]').forEach(b => b.onclick = () => setQuad(b.dataset.quad));
    scope.querySelectorAll('[data-more]').forEach(b => b.onclick = () => {
      const k = b.dataset.more; open[k] = !open[k];
      const P = DR.quad._last; if (!P) return;
      const c = b.closest('.qb-cell'), tmp = document.createElement('div');
      tmp.innerHTML = cell(k, P, DR.quad._st || {}); const nc = tmp.firstElementChild;
      nc.classList.add('qb-swap'); c.replaceWith(nc); wire(nc);
      if (!open[k]) nc.scrollIntoView({block: 'nearest', behavior: rm ? 'auto' : 'smooth'});
    });
    }
  }

  // b.js 가 부르는 이름 그대로 (prep → html → bind)
  DR.quad = {prep: (i, m) => (DR.quad._last = prep(i, m)), html: (P, st) => { DR.quad._st = st; return html(P, st); }, bind, Q};
})();
}
