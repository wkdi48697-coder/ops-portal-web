/* app.js 의 함수·자료는 window.APP 으로 받습니다 */
with (APP) {
/* 매장 건강 점수 — 규모 × 성장 지도 (새 판)
   가로 = 하루 매출을 같은 구분(직영/가맹) 중앙값과 견준 배수 (로그 눈금: ×0.5 · 중앙값 · ×2)
          한 구분만 고르면 눈금에 실제 하루 매출(만 원)을 씀
   세로 = 하루 매출 전월 대비 % (자료 분포에 맞춰 눈금 자동, 넘치는 매장은 가장자리 화살표로)
   점 색 = 건강 점수 구간, 큰 점 = 직영
   움직임: 처음엔 가운데에서 퍼져 나가고, 조건을 바꾸면 각 점이 새 자리로 미끄러짐. 마우스를 올리면 십자선·정확한 수치. */
(() => {
  const H = DR.esc;
  const prev = {};             // 매장 → 지난번 위치 (조건 바꿀 때 미끄러지기)
  let shown = false;
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const won = v => Math.round(v).toLocaleString('ko-KR') + '원';
  const man = v => v >= 1e8 ? (v / 1e8).toFixed(2) + '억' : (v / 1e4 >= 100 ? Math.round(v / 1e4) : (v / 1e4).toFixed(1).replace(/\.0$/, '')) + '만';
  const sg = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + '%';
  const xf = r => r >= 1 ? '×' + (+r.toFixed(2)) : '×' + (+r.toFixed(2));
  const QN = {ne: '크고 오르는', nw: '작지만 오르는', se: '크지만 꺾이는', sw: '작고 내려가는'};
  const QH = {ne: '지키기', nw: '키우기', se: '원인 확인', sw: '먼저 챙기기'};
  const BN = {crit: '위험', warn: '주의', mid: '보통', ok: '건강', n: '자료 없음'};
  const quadOf = d => (d.chg >= 0 ? 'n' : 's') + (d.avg >= d.med ? 'e' : 'w');
  const NICE = [.1, .15, .2, .3, .4, .5, .75, 1, 1.5, 2];
  let Wd, Hd, L, R, T, B, pw, ph;
  const size = () => { const n = innerWidth < 640; Wd = n ? 380 : 760; Hd = n ? 470 : 420; L = n ? 44 : 58; R = n ? 10 : 20; T = 20; B = 50; pw = Wd - L - R; ph = Hd - T - B; };
  let G = null;    // 마지막으로 그린 눈금·점 (마우스 처리용)

  /* items: [{id, name, type, person, avg, pavg, chg, score, band}] · med: {직영, 가맹} */
  function prep(items, med){
    size();
    const it = items.filter(d => d.avg > 0 && d.chg != null && isFinite(d.chg) && med[d.type]).map(d => ({...d, med: med[d.type], lr: Math.log2(d.avg / med[d.type])}));
    it.forEach(d => d.q = quadOf(d));
    const one = [...new Set(it.map(d => d.type))].length === 1 ? it[0].type : null;
    const xm = Math.min(3, Math.max(1, Math.ceil(Math.max(0, ...it.map(d => Math.abs(d.lr))) * 2) / 2));
    const ab = it.map(d => Math.abs(d.chg)).sort((a, b) => a - b), p = ab.length ? ab[Math.min(ab.length - 1, Math.floor(ab.length * .95))] : .1;
    const ym = NICE.find(v => v >= p * 1.1) || 2;
    const X = v => L + (Math.max(-xm, Math.min(xm, v)) + xm) / (2 * xm) * pw;
    const Y = v => T + (ym - Math.max(-ym, Math.min(ym, v))) / (2 * ym) * ph;
    it.forEach(d => { d.cx = X(d.lr); d.cy = Y(d.chg); d.out = Math.abs(d.chg) > ym ? Math.sign(d.chg) : 0; d.r = d.type === '직영' ? 7.5 : 5.5; });
    // 그리는 순서: 큰 점 먼저(뒤), 위험이 맨 위
    const ord = {ok: 0, mid: 1, n: 1, warn: 2, crit: 3};
    it.sort((a, b) => (ord[a.band] - ord[b.band]) || (b.r - a.r));
    return {it, med, one, xm, ym, X, Y};
  }

  function labels(it){
    // 몇 곳만 이름표: 작고 내려가는 곳 중 점수 낮은 4곳, 크고 오르는 곳 중 점수 높은 3곳
    const pick = [...it.filter(d => d.q === 'sw' && d.score != null).sort((a, b) => a.score - b.score).slice(0, 4),
      ...it.filter(d => d.q === 'ne' && d.score != null).sort((a, b) => b.score - a.score).slice(0, 3)];
    const boxes = [], out = [];
    pick.forEach(d => {
      const w = d.name.length * 11.5 + 8, right = d.cx + w + 14 < Wd - R, x = right ? d.cx + d.r + 6 : d.cx - d.r - 6 - w, y = d.cy - 8;
      const b = [x, y - 10, x + w, y + 6];
      if (boxes.some(o => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]))) return;
      boxes.push(b); out.push({d, x: right ? x : x + w, y: y + 2, anchor: right ? 'start' : 'end'});
    });
    return out;
  }

  function html(P, st){
    const {it, med, one, xm, ym, X, Y} = P;
    if (!it.length) return `<section class="card qd-card"><div class="card-h"><h3>규모 × 성장 지도</h3></div><p class="hint">전월과 견줄 수 있는 매장이 없습니다.</p></section>`;
    G = P;
    const x0 = X(0), y0 = Y(0), N = it.length;
    const cnt = q => it.filter(d => d.q === q).length;
    const bands = ['crit', 'warn', 'mid', 'ok'].map(b => ({b, n: it.filter(d => d.band === b).length})).filter(x => x.n);
    // 가로 눈금
    const xt = []; for (let k = -Math.floor(xm); k <= Math.floor(xm); k++) xt.push(k);
    const xl = k => k === 0 ? (one ? `중앙값 ${man(med[one])}` : '중앙값') : one ? man(med[one] * 2 ** k) : xf(2 ** k);
    // 세로 눈금
    const stp = [.05, .1, .2, .25, .5, 1].find(v => Math.abs(ym / v - Math.round(ym / v)) < 1e-9 && ym / v <= 3) || ym, ys = [];
    for (let v = -ym; v <= ym + 1e-9; v += stp) ys.push(Math.round(v * 1000) / 1000);
    const corner = (q, x, y, anchor) => `<g class="qd-q q-${q}${st.quad === q ? ' on' : ''}" data-quad="${q}" role="button" tabindex="0" aria-pressed="${st.quad === q}" aria-label="${QN[q]} 매장 ${cnt(q)}곳 — 아래 목록 좁히기">
        <rect class="qd-qhit" x="${anchor === 'end' ? x - 160 : x - 8}" y="${y - 24}" width="168" height="50" rx="10"/>
        <text x="${x}" y="${y}" text-anchor="${anchor}" class="qd-qn"><tspan class="qd-qc" data-n="${cnt(q)}">${cnt(q)}</tspan><tspan dx="4">곳</tspan></text>
        <text x="${x}" y="${y + 17}" text-anchor="${anchor}" class="qd-ql">${QN[q]} · ${QH[q]}</text></g>`;
    const L2 = labels(it);
    return `<section class="card qd-card"><div class="card-h"><h3>규모 × 성장 지도</h3><span class="hint">${N}곳 · 점에 마우스를 올리면 정확한 수치 · 누르면 매장 360</span></div>
      <div class="qd-legend" role="group" aria-label="점수 구간 강조">
        ${bands.map(x => `<button type="button" class="qd-lg bd-${x.b}" data-band="${x.b}" aria-pressed="false"><i aria-hidden="true"${x.b === 'crit' ? ' class="ring"' : ''}></i>${BN[x.b]}<b>${x.n}</b></button>`).join('')}
        <span class="qd-shape"><i class="big" aria-hidden="true"></i>직영 <i aria-hidden="true"></i>가맹</span>
        ${st.quad ? `<button type="button" class="chip on qd-clear" data-quad="${st.quad}">${QN[st.quad]} ${cnt(st.quad)}곳만 보는 중 ✕</button>` : ''}
      </div>
      <div class="qd-wrap">
        <svg class="qd-svg" viewBox="0 0 ${Wd} ${Hd}" role="img" aria-label="매장 ${N}곳의 규모와 성장. 크고 오르는 ${cnt('ne')}곳, 작지만 오르는 ${cnt('nw')}곳, 크지만 꺾이는 ${cnt('se')}곳, 작고 내려가는 ${cnt('sw')}곳. 자세한 수치는 아래 표로 보기.">
          <defs><clipPath id="qdClip"><rect x="${L}" y="${T}" width="${pw}" height="${ph}" rx="14"/></clipPath></defs>
          <g clip-path="url(#qdClip)">
            <rect x="${L}" y="${T}" width="${pw}" height="${ph}" class="qd-bg"/>
            <rect x="${x0}" y="${T}" width="${L + pw - x0}" height="${y0 - T}" class="qd-tint t-ne${st.quad && st.quad !== 'ne' ? ' dim' : ''}" style="transform-origin:${x0}px ${y0}px"/>
            <rect x="${L}" y="${y0}" width="${x0 - L}" height="${T + ph - y0}" class="qd-tint t-sw${st.quad && st.quad !== 'sw' ? ' dim' : ''}" style="transform-origin:${x0}px ${y0}px"/>
            ${['nw', 'se'].map(q => st.quad === q ? `<rect x="${q === 'nw' ? L : x0}" y="${q === 'nw' ? T : y0}" width="${q === 'nw' ? x0 - L : L + pw - x0}" height="${q === 'nw' ? y0 - T : T + ph - y0}" class="qd-tint t-${q}"/>` : '').join('')}
          </g>
          <g class="qd-grid" aria-hidden="true">
            ${ys.map(v => `<line x1="${L}" x2="${L + pw}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'zero' : ''}"/>`).join('')}
            ${xt.map(k => `<line y1="${T}" y2="${T + ph}" x1="${X(k)}" x2="${X(k)}" class="${k === 0 ? 'zero' : ''}"/>`).join('')}
          </g>
          <g class="qd-ax" aria-hidden="true">
            ${ys.map((v, i) => `<text x="${L - 10}" y="${Y(v) + 4}" text-anchor="end" style="--d:${i * 40}ms" class="${v === 0 ? 'zero' : ''}">${v === 0 ? '0%' : (v > 0 ? '+' : '−') + Math.round(Math.abs(v) * 100) + '%'}</text>`).join('')}
            ${xt.map((k, i) => `<text x="${X(k)}" y="${T + ph + 20}"  text-anchor="middle" style="--d:${i * 40}ms" class="${k === 0 ? 'zero' : ''}">${xl(k)}</text>`).join('')}
            <text x="${L + pw / 2}" y="${Hd - 6}" text-anchor="middle" class="qd-axt">하루 매출 — ${one ? `${one} 중앙값 ${won(med[one])} 기준` : `같은 구분 중앙값 대비 (직영 ${man(med['직영'] || 0)} · 가맹 ${man(med['가맹'] || 0)})`} →</text>
            <g transform="translate(14 ${T + ph / 2}) rotate(-90)"><text text-anchor="middle" class="qd-axt">← 꺾임 · 하루 매출 전월 대비 · 오름 →</text></g>
          </g>
          ${corner('nw', L + 14, T + 26, 'start')}${corner('ne', L + pw - 14, T + 26, 'end')}
          ${corner('sw', L + 14, T + ph - 30, 'start')}${corner('se', L + pw - 14, T + ph - 30, 'end')}
          <g class="qd-cross" aria-hidden="true"><line class="cx"/><line class="cy"/><g class="px"><rect rx="9" height="20"/><text text-anchor="middle"/></g><g class="py"><rect rx="9" height="20"/><text text-anchor="end"/></g></g>
          <g class="qd-dots">
            ${it.map(d => `<g class="qd-dot bd-${d.band}${st.quad && d.q !== st.quad ? ' off' : ''}" data-sid="${H(d.id)}" data-q="${d.q}" data-band="${d.band}" style="transform:translate(${d.cx.toFixed(1)}px,${d.cy.toFixed(1)}px)" tabindex="0" role="button" aria-label="${H(d.name)} ${H(d.type)}, 하루 ${won(d.avg)}, 중앙값의 ${xf(d.avg / d.med)}, 전월 대비 ${sg(d.chg)}, 건강 점수 ${d.score == null ? '없음' : Math.round(d.score) + '점'}">
              <circle r="${d.r + 9}" class="hit"/>${d.band === 'crit' ? `<circle r="${d.r + 3.5}" class="ring"/>` : ''}<circle r="${d.r}" class="m"/>${d.out ? `<path d="${d.out > 0 ? 'M-4 -11 L0 -16 L4 -11' : 'M-4 11 L0 16 L4 11'}" class="ar"/>` : ''}</g>`).join('')}
          </g>
          <g class="qd-names" aria-hidden="true">${L2.map((l, i) => `<text x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" text-anchor="${l.anchor}" class="bd-${l.d.band}${st.quad && l.d.q !== st.quad ? ' off' : ''}" style="--d:${700 + i * 70}ms" data-for="${H(l.d.id)}">${H(l.d.name)}</text>`).join('')}</g>
        </svg>
        <div class="qd-tip" role="status" aria-live="polite" hidden></div>
      </div>
      <details class="qd-tbl"><summary>표로 보기 (${N}곳)</summary>
        <div class="qd-tblw"><table class="tbl"><thead><tr><th class="l">매장</th><th>구분</th><th>하루 매출</th><th>중앙값 대비</th><th>전월 하루</th><th>전월 대비</th><th>점수</th><th class="l">자리</th></tr></thead><tbody>
        ${['sw', 'se', 'nw', 'ne'].flatMap(q => it.filter(d => d.q === q).sort((a, b) => (a.score ?? 999) - (b.score ?? 999))).map(d => `<tr><td class="l">${H(d.name)}</td><td>${H(d.type)}</td><td>${won(d.avg)}</td><td>${xf(d.avg / d.med)}</td><td>${d.pavg ? won(d.pavg) : '–'}</td><td class="${d.chg >= 0 ? 'up' : 'down'}">${sg(d.chg)}</td><td>${d.score == null ? '–' : Math.round(d.score)}</td><td class="l">${QN[d.q]}</td></tr>`).join('')}
        </tbody></table></div></details>
      <p class="desc">가로는 하루 매출을 <b>같은 구분(직영/가맹) 중앙값</b>과 견준 값이라 직영·가맹을 한 판에서 공정하게 봅니다. 세로 ±${Math.round(ym * 100)}% 밖의 매장은 가장자리에 화살표로 표시합니다. 네 칸 숫자를 누르면 아래 매장 목록이 그 칸으로 좁혀집니다.</p>
    </section>`;
  }

  function bind(el, {open, setQuad}){
    const svg = el.querySelector('.qd-svg'); if (!svg || !G) return;
    const P = G, wrap = el.querySelector('.qd-wrap'), tip = el.querySelector('.qd-tip'), cross = svg.querySelector('.qd-cross');
    const dots = [...svg.querySelectorAll('.qd-dot')], byId = Object.fromEntries(P.it.map(d => [d.id, d]));
    const rm = RM();
    // ---- 들어오는 움직임 (처음엔 지도가 화면에 보이는 순간 시작) ----
    const intro = !shown;
    const go = () => {
      const x0 = P.X(0), y0 = P.Y(0), maxD = Math.hypot(P.X(P.xm) - x0, P.Y(P.ym) - y0) || 1;
      dots.forEach(g => {
        const d = byId[g.dataset.sid], to = `translate(${d.cx}px,${d.cy}px)`, was = prev[d.id];
        if (was && !intro) {
          if (Math.abs(was[0] - d.cx) + Math.abs(was[1] - d.cy) > .5) g.animate([{transform: `translate(${was[0]}px,${was[1]}px)`}, {transform: to}], {duration: 550, easing: 'cubic-bezier(.2,.8,.2,1)'});
        } else {
          const delay = !intro ? 0 : Math.hypot(d.cx - x0, d.cy - y0) / maxD * 520;
          g.animate([{transform: `translate(${x0}px,${y0}px) scale(.2)`, opacity: 0}, {transform: to, opacity: 1}], {duration: 750, delay, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards'});
        }
      });
      if (intro) svg.classList.add('qd-intro');
      // 네 칸 숫자 세기
      svg.querySelectorAll('.qd-qc').forEach(t => { const n = +t.dataset.n, t0 = performance.now(), dur = 700;
        const step = now => { const k = Math.min(1, (now - t0) / dur); t.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); });
      P.it.forEach(d => prev[d.id] = [d.cx, d.cy]);
      shown = true;
    };
    if (rm) { P.it.forEach(d => prev[d.id] = [d.cx, d.cy]); shown = true; }
    else if (intro && 'IntersectionObserver' in window) {
      svg.classList.add('qd-wait');
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); svg.classList.remove('qd-wait'); go(); } }, {threshold: .25});
      io.observe(svg);
    } else go();

    // ---- 마우스·키보드: 십자선 + 정확한 수치 ----
    const pill = (g, x, y, txt, anchor) => { const t = g.querySelector('text'), r = g.querySelector('rect'); t.textContent = txt; const w = txt.length * 7.4 + 16;
      t.setAttribute('x', anchor === 'end' ? x - 8 : x); t.setAttribute('y', y + 4); r.setAttribute('width', w); r.setAttribute('x', anchor === 'end' ? x - w : x - w / 2); r.setAttribute('y', y - 10); };
    const show = g => {
      const d = byId[g.dataset.sid]; if (!d) return;
      svg.classList.add('qd-hover'); dots.forEach(x => x.classList.toggle('hl', x === g));
      const cx = cross.querySelector('.cx'), cy = cross.querySelector('.cy');
      cx.setAttribute('x1', d.cx); cx.setAttribute('x2', d.cx); cx.setAttribute('y1', d.cy); cx.setAttribute('y2', T + ph);
      cy.setAttribute('x1', L); cy.setAttribute('x2', d.cx); cy.setAttribute('y1', d.cy); cy.setAttribute('y2', d.cy);
      pill(cross.querySelector('.px'), Math.max(L + 40, Math.min(L + pw - 40, d.cx)), T + ph + 20, P.one ? man(d.avg) : xf(d.avg / d.med));
      pill(cross.querySelector('.py'), L - 4, d.cy, sg(d.chg), 'end');
      cross.classList.add('on');
      tip.innerHTML = `<div class="qt-h"><b>${H(d.name)}</b><span class="tag ${d.type === '직영' ? 'd' : 'f'}">${d.type === '직영' ? '직' : '가'}</span></div>
        <div class="qt-band bd-${d.band}"><i></i>${BN[d.band]}${d.score == null ? '' : ` <b>${Math.round(d.score)}점</b>`}<span>${QN[d.q]}</span></div>
        <dl><dt>하루 매출</dt><dd>${won(d.avg)}</dd><dt>${d.type} 중앙값</dt><dd>${won(d.med)} <em>${xf(d.avg / d.med)}</em></dd>
        <dt>전월 하루</dt><dd>${d.pavg ? won(d.pavg) : '–'}</dd><dt>전월 대비</dt><dd class="${d.chg >= 0 ? 'up' : 'down'}">${sg(d.chg)}</dd></dl>
        <small>${H(d.person || '담당 미배정')} · 누르면 매장 360</small>`;
      tip.hidden = false;
      const wr = wrap.getBoundingClientRect(), br = g.querySelector('.m').getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let lx = br.left - wr.left + br.width / 2 + 16, ly = br.top - wr.top - th / 2;
      if (lx + tw > wr.width - 4) lx = br.left - wr.left - tw - 16;
      ly = Math.max(4, Math.min(wr.height - th - 4, ly));
      tip.style.transform = `translate(${lx}px,${ly}px)`;
      requestAnimationFrame(() => tip.classList.add('on'));
    };
    const hide = () => { svg.classList.remove('qd-hover'); dots.forEach(x => x.classList.remove('hl')); cross.classList.remove('on'); tip.classList.remove('on'); tip.hidden = true; };
    dots.forEach(g => {
      g.onmouseenter = () => show(g); g.onfocus = () => show(g);
      g.onmouseleave = hide; g.onblur = hide;
      g.onclick = () => open(g.dataset.sid);
      g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(g.dataset.sid); } };
    });
    // 구간 강조
    el.querySelectorAll('.qd-lg').forEach(b => b.onclick = () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      el.querySelectorAll('.qd-lg').forEach(x => x.setAttribute('aria-pressed', x === b && on ? 'true' : 'false'));
      svg.classList.toggle('qd-band', on); dots.forEach(g => g.classList.toggle('bsel', on && g.dataset.band === b.dataset.band));
    });
    // 네 칸 누르면 목록 좁히기
    el.querySelectorAll('[data-quad]').forEach(q => { q.onclick = () => setQuad(q.dataset.quad); q.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQuad(q.dataset.quad); } }; });
  }

  DR.quad = {prep, html, bind, quadOf, QN};
})();
}
