'use strict';
/* 화면의 틀과 움직임만 다룹니다. 기능은 app.js 가 그대로 맡습니다.
   움직임: 필터를 바꿀 때도 매번, 숫자판 자릿수 굴리기, 게이지 바늘이 호를 따라 이동,
   메뉴 선택 알약이 미끄러짐, 제목 글자 드러내기, 화면에 들어올 때 판·표 줄이 차례로 등장, 스크롤 진행 선, 90점 이상 축하.
   - 화면 제목, 밝게/어둡게
   - 매출 차트: 지난 달 빗금 막대 + 고른 달 진한 막대, 평균 점선, 검은 말풍선, 막대가 자라는 움직임
   - 숫자판: 최근 달 작은 막대 / % 원형, 숫자 올라가기
   - 원형 점수·막대·표 막대: 차오르는 움직임
   움직임은 처음 열 때와 메뉴(또는 조직 화면의 보기)를 바꿀 때만. 필터를 바꿀 때마다 움직이면 느리게 느껴져서 뺌. */
(() => {
  const d = document.documentElement, $ = s => document.querySelector(s);
  const SR = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
  // 옛 화면이 캐시에 남아 새 모양 파일을 안 불렀을 때 스스로 붙임
  [['motion.css', '20261209feat'], ['features.css', '20261209feat']].forEach(([f, v]) => {
    if (document.querySelector(`link[href*="${f}"]`)) return;
    const me = document.currentScript, l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = new URL(`${f}?v=${v}`, me ? me.src : location.href).href; document.head.appendChild(l);
  });
  const title = $('#pageTitle');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const EASE = 'cubic-bezier(.23,1,.32,1)';
  const cssv = n => getComputedStyle(d).getPropertyValue(n).trim();

  /* ---------- 움직임을 켤 때 ---------- */
  let hushUntil = 0, gen = 0;   // 색만 바꿔 다시 그릴 때 잠깐 조용히 / 메뉴를 바꿀 때마다 판 등장 다시
  const arm = () => { gen++; };
  const armed = () => !reduce.matches && Date.now() > hushUntil;

  /* ---------- 화면 제목 · 메뉴 ---------- */
  let quiet = false;   // 색만 바꿔 다시 그릴 때는 움직임 없음
  const setTitle = (show) => { const b = $('#tabs button.on'); if (!b) return; const t = b.textContent.trim(); document.title = document.documentElement.dataset.app === 'erp' ? '내 ERP' : `${t} · 운영본부 포털`;
    if (title.dataset.t === t) return; title.dataset.t = t;
    if (!show || reduce.matches) { title.textContent = t; return; }
    title.innerHTML = `<span class="lab-sr" style="${SR}">${t}</span>` + t.split(/(\s+)/).map((w, i) => /^\s+$/.test(w) ? w : `<span class="lw" aria-hidden="true" style="display:inline-block;overflow:hidden;vertical-align:bottom"><span style="display:inline-block;animation-delay:${i * 40}ms">${w.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span></span>`).join(''); };
  $('#tabs').addEventListener('click', e => {
    if (!e.target.closest('button') || quiet) return;
    arm(); setTimeout(() => { setTitle(true); window.scrollTo(0, 0); moveInd(); }, 0);
  }, true);
  document.addEventListener('click', e => { if (!quiet && e.target.closest('#orgView button, #inDs button')) arm(); }, true);
  setTitle();

  /* ---------- 밝게/어둡게 ---------- */
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  function redraw(){ const b = $('#tabs button.on'); if (!b) return; quiet = true; hushUntil = Date.now() + 400; try { b.click(); } finally { quiet = false; } }
  function applyTheme(t, re){
    d.dataset.themeSet = t; d.dataset.theme = t === 'auto' ? (dark.matches ? 'dark' : 'light') : t;
    $('#themeBtn').setAttribute('aria-pressed', String(d.dataset.theme === 'dark'));
    if (re) redraw();
  }
  $('#themeBtn').onclick = () => { const t = d.dataset.theme === 'dark' ? 'light' : 'dark'; store('v2:theme', t); applyTheme(t, true); };
  dark.addEventListener('change', () => { if (d.dataset.themeSet === 'auto') applyTheme('auto', true); });
  applyTheme(d.dataset.themeSet || 'auto');

  /* ---------- 빗금 무늬 ---------- */
  const hexA = (c, a) => /^#[0-9a-f]{6}$/i.test(c) ? c + Math.round(a * 255).toString(16).padStart(2, '0') : c;
  const pats = {};
  function hatch(color){
    const key = color + d.dataset.theme; if (pats[key]) return pats[key];
    const c = document.createElement('canvas'), s = 7 * (devicePixelRatio || 1); c.width = c.height = s;
    const x = c.getContext('2d');
    x.fillStyle = hexA(color, .1); x.fillRect(0, 0, s, s);
    x.strokeStyle = hexA(color, d.dataset.theme === 'dark' ? .55 : .42); x.lineWidth = 1.1 * (devicePixelRatio || 1);
    x.beginPath(); for (let i = -s; i <= s * 2; i += s) { x.moveTo(i, s); x.lineTo(i + s, 0); } x.stroke();
    return (pats[key] = x.createPattern(c, 'repeat'));
  }

  /* ---------- 매출 차트 꾸미기 (Chart.js 플러그인) ---------- */
  const solidOf = ds => { const b = Array.isArray(ds.backgroundColor) ? ds.backgroundColor.find(v => typeof v === 'string' && v.length === 7) || ds.backgroundColor[0] : ds.backgroundColor; return typeof b === 'string' ? b.slice(0, 7) : cssv('--c1'); };
  function selIndex(labels){
    const m = ($('#fMonth') && $('#fMonth').value) || '', mm = m.slice(5);
    const i = labels.findIndex(l => String(l).startsWith(mm + '월'));
    return i >= 0 ? i : labels.length - 1;
  }
  if (window.Chart) Chart.register({
    id: 'v2look',
    beforeInit(chart){
      if (chart.canvas.id !== 'cTrend') return;
      const o = chart.config.options, data = chart.config.data, sel = selIndex(data.labels);
      data.datasets.forEach(ds => {
        const c = solidOf(ds); ds._v2c = c;
        ds.backgroundColor = data.labels.map((_, i) => i === sel ? c : hatch(c));
        ds.hoverBackgroundColor = data.labels.map(() => c);
        ds.borderRadius = 999; ds.borderSkipped = false; ds.maxBarThickness = 30; ds.categoryPercentage = .62; ds.barPercentage = .82;
      });
      o.plugins = o.plugins || {};
      o.plugins.tooltip = Object.assign({}, o.plugins.tooltip, {backgroundColor: '#141414', titleColor: '#fff', bodyColor: '#d6d6d2', padding: 12, cornerRadius: 14,
        titleFont: {weight: '700', size: 13}, bodyFont: {size: 12.5}, boxPadding: 5, usePointStyle: true, caretSize: 0, borderColor: 'rgba(255,255,255,.08)', borderWidth: 1});
      if (o.scales) {
        if (o.scales.y) { o.scales.y.grid = Object.assign({}, o.scales.y.grid, {color: cssv('--line')}); o.scales.y.border = {display: false, dash: [3, 4]}; }
        if (o.scales.x) o.scales.x.ticks = Object.assign({}, o.scales.x.ticks, {color: ctx => ctx.index === sel ? cssv('--ink') : cssv('--ink3'), font: ctx => ({weight: ctx.index === sel ? '700' : '500'})});
      }
      if (armed()) o.animation = {duration: 1100, easing: 'easeOutBack', delay: ctx => ctx.type === 'data' && ctx.mode === 'default' ? ctx.dataIndex * 70 + ctx.datasetIndex * 35 : 0};
      else o.animation = false;
      o.transitions = Object.assign({}, o.transitions, {active: {animation: {duration: 250}}});
    },
    afterDatasetsDraw(chart){
      if (chart.canvas.id !== 'cTrend') return;
      const {ctx, chartArea: a, scales: {y}} = chart, labels = chart.data.labels;
      chart.data.datasets.forEach((ds, k) => {
        if (chart.getDatasetMeta(k).hidden) return;
        const vals = ds.data.filter((v, i) => v && !/진행/.test(labels[i]));   // 진행 중인 달은 평균에서 뺌
        if (vals.length < 2) return;
        const avg = vals.reduce((s, v) => s + v, 0) / vals.length, py = y.getPixelForValue(avg);
        ctx.save(); ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.strokeStyle = hexA(ds._v2c || cssv('--ink'), .7);
        ctx.beginPath(); ctx.moveTo(a.left, py); ctx.lineTo(a.right, py); ctx.stroke(); ctx.setLineDash([]);
        const txt = `${ds.label} 평균 ${avg >= 1e8 ? (avg / 1e8).toFixed(1) + '억' : Math.round(avg / 1e4).toLocaleString('ko-KR') + '만'}`;
        ctx.font = '600 11px Urbanist, Pretendard Variable, sans-serif'; const w = ctx.measureText(txt).width + 12;
        ctx.fillStyle = cssv('--card'); ctx.fillRect(a.right - w, py - 9 - k * 0, w, 18);
        ctx.fillStyle = cssv('--ink2'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(txt, a.right - 6, py);
        ctx.restore();
      });
    }
  });

  /* ---------- 숫자판 작은 그림 ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  function kpiViz(){
    const k = $('#kpis'); if (!k || !k.children.length) return;
    const ch = window.Chart && Chart.getChart($('#cTrend'));
    // 1) 매출 카드: 최근 5개월 매출 막대 (고른 달 진하게)
    const first = k.children[0];
    if (ch && first && !first.querySelector('.kviz')) {
      const labels = ch.data.labels, sel = selIndex(labels);
      const tot = labels.map((_, i) => ch.data.datasets.reduce((s, ds) => s + (+ds.data[i] || 0), 0));
      const from = Math.max(0, sel - 4), arr = tot.slice(from, sel + 1), mx = Math.max(1, ...arr);
      const W = 84, H = 46, bw = 13, gap = (W - bw * arr.length) / Math.max(1, arr.length - 1);
      const svg = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${arr.map((v, i) => { const h = Math.max(6, v / mx * H); const last = i === arr.length - 1;
        return `<rect class="kb" x="${i * (bw + gap)}" y="${H - h}" width="${bw}" height="${h}" rx="6.5" fill="currentColor" opacity="${last ? 1 : .32}"/>`; }).join('')}</svg>`;
      first.insertAdjacentHTML('beforeend', `<div class="kviz" title="최근 ${arr.length}개월 매출">${svg}</div>`); first.classList.add('has-viz');
    }
    // 2) % 카드: 원형
    [...k.children].forEach(c => {
      const v = c.querySelector('.val'); if (!v || c.querySelector('.kviz')) return;
      const m = (v.dataset.final || v.textContent).match(/(-?\d+(?:\.\d+)?)\s*%/); if (!m) return;
      const p = Math.max(0, Math.min(100, +m[1])), r = 21, C = 2 * Math.PI * r;
      c.insertAdjacentHTML('beforeend', `<div class="kviz ring" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-width="5"/>
        <circle class="kr" cx="26" cy="26" r="${r}" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C * p / 100} ${C}" transform="rotate(-90 26 26)"/></svg></div>`);
      c.classList.add('has-viz');
    });
  }

  /* ---------- 움직임 ---------- */
  const NUM = /-?\d[\d,]*(?:\.\d+)?/;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const running = new WeakMap();
  function countText(node, delay = 0){
    const txt = node.nodeValue, m = txt && txt.match(NUM); if (!m) return;
    const raw = m[0], target = parseFloat(raw.replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
    const dec = (raw.split('.')[1] || '').length, comma = raw.includes(',') || Math.abs(target) >= 1000;
    const pre = txt.slice(0, m.index), post = txt.slice(m.index + raw.length), dur = 900;
    const fmt = v => comma ? v.toLocaleString('ko-KR', {minimumFractionDigits: dec, maximumFractionDigits: dec}) : v.toFixed(dec);
    const el = node.parentNode; if (el && el.dataset) el.dataset.final = txt;
    const id = {}; running.set(node, id);
    let t0 = null;
    const step = now => {
      if (running.get(node) !== id || !node.isConnected) return;
      if (t0 == null) t0 = now + delay;
      const k = Math.max(0, Math.min(1, (now - t0) / dur));
      node.nodeValue = k < 1 ? pre + fmt(target * easeOut(k)) + post : txt;
      if (k < 1) requestAnimationFrame(step); else running.delete(node);
    };
    node.nodeValue = pre + fmt(0) + post;
    requestAnimationFrame(step);
  }
  const grow = (el, delay) => {
    const w = el.style.width; if (!w || parseFloat(w) === 0) return;
    el.animate([{width: '0'}, {width: w}], {duration: 850, delay, easing: EASE, fill: 'backwards'});
  };
  const fill = (c, delay) => {
    const da = c.getAttribute('stroke-dasharray'); if (!da) return;
    const parts = da.split(/[\s,]+/), C = parts[1] || parts[0];
    c.animate([{strokeDasharray: `0 ${C}`}, {strokeDasharray: da}], {duration: 1000, delay, easing: EASE, fill: 'backwards'});
  };
  const seen = new WeakSet();
  const once = el => { if (seen.has(el)) return false; seen.add(el); return true; };
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /* 숫자판: 자릿수마다 위로 굴러 올라가기 (모션 29 숫자 롤링) */
  function roll(el, delay){
    const txt = el.querySelector('.rw') && el.dataset.final ? el.dataset.final : el.textContent.trim(); if (!/\d/.test(txt)) return;
    el.dataset.final = txt;
    const ch = [...txt], nd = ch.filter(c => /\d/.test(c)).length;
    const cell = 'display:inline-block;height:1em;line-height:1em;vertical-align:top', blk = 'display:block;height:1em;line-height:1em';
    el.innerHTML = `<span class="lab-sr" style="${SR}">${esc(txt)}</span><span class="rw" aria-hidden="true" style="display:inline-block;white-space:nowrap">` + ch.map(c => /\d/.test(c)
      ? `<span class="rd" style="${cell};overflow:hidden"><span class="rs" style="display:block">${'01234567890123456789'.split('').map(x => `<span style="${blk}">${x}</span>`).join('')}</span><span class="rg" style="display:none">${c}</span></span>` : `<span style="${cell}">${esc(c)}</span>`).join('') + '</span>';
    el.querySelectorAll('.rd').forEach((d, i) => {
      const n = +d.lastChild.textContent + 10;
      d.firstChild.animate([{transform: 'translateY(0)'}, {transform: `translateY(${-n}em)`}], {duration: 900 + (nd - i) * 110, delay: delay + i * 45, easing: 'cubic-bezier(.2,1.25,.35,1)', fill: 'both'});
    });
  }
  /* 게이지: 바늘(손잡이)이 호를 따라 이동, 눈금이 차례로 켜지고 숫자가 따라 오름 */
  const backOut = t => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  function gauge(svg){
    const m = (svg.getAttribute('aria-label') || '').match(/([\d.]+)점/); if (!m) return;
    const p = Math.max(0, Math.min(100, +m[1])) / 100, cx = 140, cy = 140, r = 104, L = Math.PI * r;
    const arc = svg.querySelectorAll('path')[1], knob = svg.querySelector('.gk'), num = svg.querySelector('.gnum'), ticks = [...svg.querySelectorAll('line')];
    if (!arc || !knob || !num) return;
    if (!num.dataset.final) num.dataset.final = num.textContent;
    const final = num.dataset.final, target = parseFloat(final) || 0, on = ticks.map(t => +t.getAttribute('stroke-opacity') > .5);
    const dur = 1500; let t0 = null;
    const draw = q => {
      arc.setAttribute('stroke-dasharray', `${(L * q).toFixed(1)} ${L.toFixed(1)}`);
      const a = Math.PI * (1 - Math.min(1, q)); knob.setAttribute('cx', (cx + r * Math.cos(a)).toFixed(1)); knob.setAttribute('cy', (cy - r * Math.sin(a)).toFixed(1));
      ticks.forEach((t, i) => { if (on[i]) t.setAttribute('stroke-opacity', i / 30 <= q + 1e-6 ? '.9' : '.28'); });
    };
    draw(0); num.textContent = '0';
    const step = now => {
      if (!svg.isConnected) return;
      if (t0 == null) t0 = now + 200;
      const k = Math.max(0, Math.min(1, (now - t0) / dur));
      draw(p * Math.max(0, backOut(k)));
      num.textContent = k < 1 ? Math.round(target * easeOut(k)) : final;
      if (k < 1) requestAnimationFrame(step);
      else if (p >= .9) { try { if (!sessionStorage.getItem('lab:cheer')) { sessionStorage.setItem('lab:cheer', '1'); confetti(svg); } } catch (e) {} }
    };
    requestAnimationFrame(step);
  }
  /* 90점 이상: 색종이 (모션 21, 세션에 한 번) */
  function confetti(anchor){
    const b = anchor.getBoundingClientRect(), x0 = b.left + b.width / 2, y0 = b.top + b.height * .55, cs = ['#141414', '#8a8a86', '#3ddc84', '#f5b301', '#e5484d'];
    for (let i = 0; i < 36; i++) {
      const c = document.createElement('i'); c.className = 'lab-conf'; c.style.background = cs[i % cs.length]; c.style.left = x0 + 'px'; c.style.top = y0 + 'px'; document.body.appendChild(c);
      const a = Math.random() * Math.PI * 2, dd = 70 + Math.random() * 110;
      c.animate([{transform: 'translate(-50%,-50%) rotate(0)', opacity: 1}, {transform: `translate(${Math.cos(a) * dd}px,${Math.sin(a) * dd - 40}px) rotate(${Math.random() * 540}deg)`, opacity: 0}], {duration: 1000, easing: EASE}).onfinish = () => c.remove();
    }
  }
  const pop = (el, delay = 0) => el.animate([{transform: 'scale(.6)', opacity: 0}, {transform: 'scale(1.15)', opacity: 1, offset: .6}, {transform: 'scale(1)'}], {duration: 420, delay, easing: EASE, fill: 'backwards'});
  const rise = (el, delay = 0, y = 14) => el.animate([{opacity: 0, transform: `translateY(${y}px)`}, {opacity: 1, transform: 'none'}], {duration: 520, delay, easing: EASE, fill: 'backwards'});
  /* 화면에 들어올 때 등장 (모션 37 페이드 업 · 41 스케일 인 · 43 스태거) */
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.unobserve(e.target); const el = e.target;
    el.classList.remove('lab-pre'); el.classList.add('lab-in');
    el.addEventListener('animationend', () => el.classList.remove('lab-in'), {once: true});
  }), {rootMargin: '0px 0px -6% 0px'}) : null;
  const cardGen = new WeakMap();
  function animate(root){
    // 판: 메뉴를 바꿀 때마다 화면에 들어오는 순서대로
    let vis = 0;
    root.querySelectorAll('.tab.on .kpi, .tab.on .card, .tab.on .dn').forEach(el => {
      if (cardGen.get(el) === gen || el.closest('dialog') || el.offsetParent === null) return; cardGen.set(el, gen);
      const r = el.getBoundingClientRect();
      if (io && r.top > innerHeight) { el.classList.add('lab-pre'); io.observe(el); return; }
      el.style.animationDelay = Math.min(vis++, 10) * 55 + 'ms'; el.classList.add('lab-in');
      el.addEventListener('animationend', () => { el.classList.remove('lab-in'); el.style.animationDelay = ''; }, {once: true});
    });
    // 숫자판 숫자: 자릿수 굴리기 / 나머지 숫자: 올라가기
    root.querySelectorAll('.kpi .val').forEach((el, i) => { if (once(el)) roll(el, i * 70); });
    root.querySelectorAll('.cell .v, .legend2 b, .dn svg text, #evRing svg text, #tkDonut svg text, .it .pts, #tab-dash .tbl tbody tr:nth-child(-n+40) td, #tab-why .tbl tbody tr:nth-child(-n+40) td, #tab-risk .tbl tbody tr:nth-child(-n+40) td').forEach((el, i) => {
      if (!once(el)) return;
      const tn = [...el.childNodes].find(n => n.nodeType === 3 && NUM.test(n.nodeValue));
      if (tn && !(el.tagName === 'text' && !/^\s*-?\d+(\.\d+)?\s*$/.test(tn.nodeValue))) countText(tn, Math.min(i, 40) * 12);
    });
    // 오름·내림 알약, 태그: 톡 튀기
    root.querySelectorAll('.tab.on .up, .tab.on .down, .tab.on .risk .tag, .tab.on .gr').forEach((el, i) => { if (once(el) && el.offsetParent) pop(el, 200 + Math.min(i, 30) * 25); });
    // 표 줄: 차례로 올라오기
    root.querySelectorAll('.tab.on .tbl tbody tr').forEach(tr => {
      if (!once(tr) || tr.querySelector('input, select, textarea')) return; const i = tr.sectionRowIndex; if (i > 40) return;
      rise(tr, Math.min(i, 40) * 22, 10);
    });
    // 주의 매장 카드: 차례로 커지며
    root.querySelectorAll('.tab.on .risk').forEach((el, i) => { if (once(el)) el.animate([{opacity: 0, transform: 'scale(.92)'}, {opacity: 1, transform: 'none'}], {duration: 480, delay: Math.min(i, 24) * 35, easing: EASE, fill: 'backwards'}); });
    // 막대·원
    root.querySelectorAll('.mini i, .bullet i, .bar2 i, .tbl .bar, .kviz .kb').forEach((el, i) => {
      if (!once(el)) return;
      if (el.tagName === 'rect') { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'bottom'; el.animate([{transform: 'scaleY(0)'}, {transform: 'scaleY(1.08)', offset: .75}, {transform: 'scaleY(1)'}], {duration: 900, delay: 300 + i * 80, easing: EASE, fill: 'backwards'}); }
      else grow(el, 150 + Math.min(i, 30) * 22);
    });
    root.querySelectorAll('svg circle[stroke-dasharray]').forEach((c, i) => { if (once(c)) fill(c, 250 + Math.min(i, 12) * 60); });
    root.querySelectorAll('#dashGauge svg.gauge').forEach(g => { if (once(g)) gauge(g); });
    // 주의 매장 수 배지 (모션 10)
    const rc = $('#riskCount'); if (rc && rc.textContent && rc.dataset.was !== rc.textContent) { rc.dataset.was = rc.textContent; pop(rc, 300); }
  }

  /* ---------- 메뉴: 선택 알약이 미끄러져 따라감 (모션 32·35) ---------- */
  const tabs = $('#tabs'), ind = document.createElement('i'); ind.className = 'lab-ind'; ind.setAttribute('aria-hidden', 'true'); tabs.prepend(ind);
  function moveInd(){
    const b = tabs.querySelector('button.on');
    if (!b || b.offsetParent === null) { ind.style.opacity = 0; return; }
    ind.style.opacity = 1; ind.style.width = b.offsetWidth + 'px'; ind.style.height = b.offsetHeight + 'px';
    ind.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`;
  }
  ind.style.transition = 'none'; moveInd(); requestAnimationFrame(() => requestAnimationFrame(() => { ind.style.transition = ''; }));
  new MutationObserver(rs => { if (rs.some(r => r.target !== ind)) moveInd(); }).observe(tabs, {subtree: true, attributes: true, attributeFilter: ['class', 'hidden']});
  addEventListener('resize', moveInd);

  /* ---------- 스크롤: 맨 위 진행 선 (모션 17·44), 위 바 줄어들기 (모션 39) ---------- */
  const prog = document.createElement('div'); prog.className = 'lab-prog'; prog.setAttribute('aria-hidden', 'true'); document.body.appendChild(prog);
  const top = $('#topbar'); let sq = false;
  addEventListener('scroll', () => { if (sq) return; sq = true; requestAnimationFrame(() => {
    sq = false; const h = document.documentElement.scrollHeight - innerHeight;
    prog.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`;
    if (top) top.classList.toggle('lab-scrolled', scrollY > 8);
  }); }, {passive: true});

  /* ---------- 마우스를 올리거나 누르면 다시 움직이기 ---------- */
  {
    const lastRun = new WeakMap();
    const again = (els, fn) => els.forEach((el, i) => { el.getAnimations().forEach(a => a.cancel()); fn(el, i); });
    function replay(card){
      if (reduce.matches || Date.now() < hushUntil) return;
      const t = Date.now(); if (t - (lastRun.get(card) || 0) < 1600) return; lastRun.set(card, t);
      const q = s => [...card.querySelectorAll(s)];
      (card.matches('.kpi') ? [card.querySelector('.val')] : q('.kpi .val')).filter(Boolean).forEach((el, i) => roll(el, i * 60));
      q('.cell .v, .legend2 b, .dn svg text, #evRing svg text, #tkDonut svg text, .it .pts').forEach((el, i) => {
        const tn = [...el.childNodes].find(n => n.nodeType === 3 && NUM.test(n.nodeValue)); if (!tn) return;
        if (el.dataset.final) tn.nodeValue = el.dataset.final;
        if (!(el.tagName === 'text' && !/^\s*-?\d+(\.\d+)?\s*$/.test(tn.nodeValue))) countText(tn, Math.min(i, 12) * 30);
      });
      again(q('.mini i, .bullet i, .bar2 i, .tbl tbody tr:nth-child(-n+30) .bar, .rk-bars i'), (el, i) => el.tagName === 'I' && el.closest('.rk-bars') ? el.animate([{transform: 'scaleY(0)'}, {transform: 'scaleY(1)'}], {duration: 800, delay: i * 50, easing: EASE, fill: 'backwards'}) : grow(el, Math.min(i, 30) * 20));
      again(q('.kviz .kb'), (el, i) => el.animate([{transform: 'scaleY(0)'}, {transform: 'scaleY(1.08)', offset: .75}, {transform: 'scaleY(1)'}], {duration: 800, delay: i * 70, easing: EASE, fill: 'backwards'}));
      again(q('svg circle[stroke-dasharray]'), (c, i) => fill(c, Math.min(i, 12) * 50));
      q('.up, .down, .gr').slice(0, 20).forEach((el, i) => pop(el, i * 25));
      q('#dashGauge svg.gauge').forEach(gauge);
      q('canvas').forEach(cv => { const ch = window.Chart && Chart.getChart(cv); if (!ch) return;
        ch.config.options.animation = {duration: 1000, easing: 'easeOutBack', delay: c => c.type === 'data' && c.mode === 'default' ? c.dataIndex * 60 + c.datasetIndex * 30 : 0};
        ch.reset(); ch.update(); });
      q('.ct, .rk-w, .rk-todo li').slice(0, 40).forEach((el, i) => el.animate([{opacity: 0, transform: 'translateY(8px) scale(.96)'}, {opacity: 1, transform: 'none'}], {duration: 420, delay: i * 18, easing: EASE, fill: 'backwards'}));
    }
    const SEL = '.kpi, .card, .dn, .gauge-card';
    const main = $('main');
    main.addEventListener('mouseover', e => {
      const c = e.target.closest(SEL); if (!c || !main.contains(c) || (e.relatedTarget && c.contains(e.relatedTarget))) return;
      const inner = c.matches('.card') && e.target.closest('.kpi, .dn'); if (inner && inner !== c) return;   // 판 안의 작은 판은 그것만
      replay(c);
    });
    main.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || e.target.closest('button, a, input, select, textarea, tr[data-sid], .ct, .cl')) return; const c = e.target.closest(SEL); if (c) replay(c); });
  }

  /* ---------- 화면이 다시 그려질 때 ---------- */
  let queued = false;
  new MutationObserver(() => {
    if (queued) return; queued = true;
    queueMicrotask(() => {
      queued = false;
      kpiViz(); moveInd();
      if (!armed()) return;
      animate($('main'));
    });
  }).observe($('main'), {childList: true, subtree: true});
})();
