'use strict';
/* 새 화면(v2)의 틀만 다룹니다: 화면 제목, 휴대폰 메뉴 서랍, 밝게/어둡게·강조색, 첫 화면 숫자 올라오기.
   기능은 ../app.js 가 그대로 맡습니다. */
(() => {
  const d = document.documentElement, $ = s => document.querySelector(s);
  const shell = $('.shell'), side = $('#side'), menuBtn = $('#menuBtn'), title = $('#pageTitle');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- 화면 제목 = 고른 메뉴 ---- */
  let quiet = false;   // 색만 바꿔 다시 그릴 때는 제목·스크롤·숫자 움직임 없음
  const setTitle = () => { const b = $('#tabs button.on'); if (b) { title.textContent = b.textContent.trim(); document.title = `${b.textContent.trim()} · 운영본부 포털`; } };
  $('#tabs').addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    if (quiet) return;
    setTimeout(() => { setTitle(); arm(); closeNav(); window.scrollTo(0, 0); }, 0);
  });
  setTitle();

  /* ---- 휴대폰: 메뉴 서랍 ---- */
  const openNav = () => { shell.classList.add('nav-open'); menuBtn.setAttribute('aria-expanded', 'true'); const b = $('#tabs button.on') || $('#tabs button'); b && b.focus(); };
  function closeNav(){ if (!shell.classList.contains('nav-open')) return; shell.classList.remove('nav-open'); menuBtn.setAttribute('aria-expanded', 'false'); }
  menuBtn.onclick = () => shell.classList.contains('nav-open') ? closeNav() : openNav();
  $('#scrim').onclick = closeNav;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shell.classList.contains('nav-open')) { closeNav(); menuBtn.focus(); } });

  /* ---- 위쪽 바: 내리면 아래 선 ---- */
  const tb = $('#topbar');
  addEventListener('scroll', () => tb.classList.toggle('scrolled', scrollY > 4), {passive: true});

  /* ---- 밝게/어둡게/자동 · 강조색 ---- */
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  function redraw(){ const b = $('#tabs button.on'); if (!b) return; quiet = true; try { b.click(); } finally { quiet = false; } }   // 차트·도넛 색을 새 색으로 다시 그림
  function applyTheme(t, re){
    d.dataset.themeSet = t;
    d.dataset.theme = t === 'auto' ? (dark.matches ? 'dark' : 'light') : t;
    document.querySelectorAll('[data-theme-set]').forEach(b => { if (b !== d) b.setAttribute('aria-pressed', String(b.dataset.themeSet === t)); });
    if (re) redraw();
  }
  function applyPal(p, re){
    d.dataset.pal = p;
    document.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pal === p)));
    if (re) redraw();
  }
  document.querySelectorAll('.lk').forEach(b => b.onclick = () => { store('v2:theme', b.dataset.themeSet); applyTheme(b.dataset.themeSet, true); });
  document.querySelectorAll('.sw').forEach(b => b.onclick = () => { store('v2:pal', b.dataset.pal); applyPal(b.dataset.pal, true); });
  dark.addEventListener('change', () => { if (d.dataset.themeSet === 'auto') applyTheme('auto', true); });
  applyTheme(d.dataset.themeSet || 'auto'); applyPal(d.dataset.pal || 'mono');

  /* ---- 첫 화면 숫자 올라오기: 처음 열 때와 메뉴를 바꿀 때만 (필터를 바꿀 때마다 움직이면 느리게 느껴짐) ---- */
  let armedUntil = 0;
  function arm(){ armedUntil = Date.now() + 4000; }
  arm();
  const NUM = /-?\d[\d,]*(?:\.\d+)?/;
  const ease = t => 1 - Math.pow(1 - t, 3);
  function count(el){
    const txt = el.textContent, m = txt.match(NUM);
    if (!m || el._running || txt === el._done) return;
    const raw = m[0], target = parseFloat(raw.replace(/,/g, '')), dec = (raw.split('.')[1] || '').length, comma = raw.includes(',') || Math.abs(target) >= 1000;
    if (!isFinite(target) || target === 0) return;
    const pre = txt.slice(0, m.index), post = txt.slice(m.index + raw.length), t0 = performance.now(), dur = 750;
    const fmt = v => comma ? v.toLocaleString('ko-KR', {minimumFractionDigits: dec, maximumFractionDigits: dec}) : v.toFixed(dec);
    el._final = txt; el._running = true; el.classList.add('counting');
    const step = now => {
      if (el._final !== txt) { el._running = false; return; }   // 그사이 화면이 다시 그려짐
      const k = Math.min(1, (now - t0) / dur), v = target * ease(k);
      if (k < 1) { el.textContent = pre + fmt(v) + post; requestAnimationFrame(step); }
      else { el._done = txt; el.textContent = txt; el._running = false; el.classList.remove('counting'); }
    };
    requestAnimationFrame(step);
  }
  new MutationObserver(muts => {
    if (reduce.matches || Date.now() > armedUntil) return;
    const seen = new Set();
    for (const m of muts) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t) continue;
      if (t.matches && t.matches('.kpi .val')) { seen.add(t); continue; }
      if (t.querySelectorAll) t.querySelectorAll('.kpi .val').forEach(v => seen.add(v));
    }
    seen.forEach(count);
  }).observe($('main'), {childList: true, subtree: true, characterData: true});
})();
