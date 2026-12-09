'use strict';
/* 새 화면(v2)의 틀과 움직임만 다룹니다. 기능은 ../app.js 가 그대로 맡습니다.
   - 화면 제목, 밝게/어둡게
   - 매출 차트: 지난 달 빗금 막대 + 고른 달 진한 막대, 평균 점선, 검은 말풍선, 막대가 자라는 움직임
   - 숫자판: 최근 달 작은 막대 / % 원형, 숫자 올라가기
   - 원형 점수·막대·표 막대: 차오르는 움직임
   움직임은 처음 열 때와 메뉴(또는 조직 화면의 보기)를 바꿀 때만. 필터를 바꿀 때마다 움직이면 느리게 느껴져서 뺌. */
(() => {
  const d = document.documentElement, $ = s => document.querySelector(s);
  const title = $('#pageTitle');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const EASE = 'cubic-bezier(.23,1,.32,1)';
  const cssv = n => getComputedStyle(d).getPropertyValue(n).trim();

  /* ---------- 움직임을 켤 때 ---------- */
  let armedUntil = Date.now() + 15000, firstDone = false;   // 처음 데이터가 오기까지 넉넉히
  const arm = (ms = 2500) => { armedUntil = Date.now() + ms; };
  const armed = () => !reduce.matches && Date.now() < armedUntil;

  /* ---------- 화면 제목 · 메뉴 ---------- */
  let quiet = false;   // 색만 바꿔 다시 그릴 때는 움직임 없음
  const setTitle = () => { const b = $('#tabs button.on'); if (!b) return; const t = b.textContent.trim(); title.textContent = t; document.title = `${t} · 운영본부 포털`; };
  $('#tabs').addEventListener('click', e => {
    if (!e.target.closest('button') || quiet) return;
    arm(); setTimeout(() => { setTitle(); window.scrollTo(0, 0); }, 0);
  }, true);
  document.addEventListener('click', e => { if (!quiet && e.target.closest('#orgView button, #inDs button')) arm(); }, true);
  setTitle();

  /* ---------- 밝게/어둡게 ---------- */
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  function redraw(){ const b = $('#tabs button.on'); if (!b) return; quiet = true; try { b.click(); } finally { quiet = false; } }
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
      if (armed()) o.animation = {duration: 900, easing: 'easeOutQuart', delay: ctx => ctx.type === 'data' && ctx.mode === 'default' ? ctx.dataIndex * 55 + ctx.datasetIndex * 25 : 0};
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
  function animate(root){
    // 판이 차례로 들어오기 (처음·메뉴 바꿀 때)
    root.querySelectorAll('.tab.on .kpi, .tab.on .card, .tab.on .dn').forEach((el, i) => {
      if (!once(el) || el.closest('dialog') || el.offsetParent === null) return;
      el.style.animationDelay = Math.min(i, 10) * 45 + 'ms'; el.classList.add('v2-in');
      el.addEventListener('animationend', () => { el.classList.remove('v2-in'); el.style.animationDelay = ''; }, {once: true});
    });
    // 숫자
    root.querySelectorAll('.kpi .val, .cell .v, .legend2 b, .dn svg text, #evRing svg text, #tkDonut svg text, #dashGauge .gnum, .it .pts').forEach((el, i) => {
      if (!once(el)) return;
      const tn = [...el.childNodes].find(n => n.nodeType === 3 && NUM.test(n.nodeValue));
      if (tn && !(el.tagName === 'text' && !/^\s*-?\d+(\.\d+)?\s*$/.test(tn.nodeValue))) countText(tn, Math.min(i, 12) * 30);
    });
    // 막대·원
    root.querySelectorAll('.mini i, .bullet i, .bar2 i, .tbl .bar, .kviz .kb').forEach((el, i) => {
      if (!once(el)) return;
      if (el.tagName === 'rect') { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'bottom'; el.animate([{transform: 'scaleY(0)'}, {transform: 'scaleY(1)'}], {duration: 800, delay: 120 + i * 60, easing: EASE, fill: 'backwards'}); }
      else grow(el, Math.min(i, 30) * 18);
    });
    root.querySelectorAll('svg circle[stroke-dasharray]').forEach((c, i) => { if (once(c)) fill(c, Math.min(i, 12) * 40); });
    root.querySelectorAll('#dashGauge path[stroke-dasharray]').forEach(c => { if (once(c)) fill(c, 100); });
    root.querySelectorAll('#dashGauge .gk').forEach(k => { if (once(k)) k.animate([{opacity: 0, transform: 'scale(.4)'}, {opacity: 1, transform: 'scale(1)'}], {duration: 400, delay: 950, easing: EASE, fill: 'backwards'}); });
  }

  /* ---------- 화면이 다시 그려질 때 ---------- */
  let queued = false;
  new MutationObserver(() => {
    if (queued) return; queued = true;
    queueMicrotask(() => {
      queued = false;
      kpiViz();
      if (!armed()) return;
      animate($('main'));
      if (!firstDone && $('#kpis .kpi')) { firstDone = true; arm(1500); }
    });
  }).observe($('main'), {childList: true, subtree: true});
})();
