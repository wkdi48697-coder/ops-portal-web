'use strict';
{
/* ================= 공통 ================= */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won = v => Math.round(v || 0).toLocaleString('ko-KR');
const eok = v => { v = v || 0; const a = Math.abs(v); return a >= 1e8 ? (v/1e8).toFixed(2)+'억' : a >= 1e4 ? Math.round(v/1e4).toLocaleString('ko-KR')+'만' : won(v); };
const pct = (v, d=1) => v == null || !isFinite(v) ? '–' : (v*100).toFixed(d)+'%';
const delta = v => v == null || !isFinite(v) ? '<span class="hint">–</span>' : `<span class="${v>=0?'up':'down'}">${v>=0?'▲':'▼'} ${Math.abs(v*100).toFixed(1)}%</span>`;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const uid = p => p + '-' + Math.random().toString(36).slice(2, 8);
const median = a => { const s = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n-1)/2] : (s[n/2-1]+s[n/2])/2) : null; };
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2200); }
/* ================= 슈퍼베이스 연결 · 로그인한 사람 ================= */
let SBC = null, CFG = null, ME = null;   // ME = {user_id, login, name, role, person, dept, special, perms:Set}
const LAB = true;   // 수치 근거 화면·업무 캘린더·업무 기한 감점·주의 매장 보고서 (2026-12-09 적용). 끄려면 false
const ROLE_NAME = {admin: '관리자', head: '본부장', ceo: '대표', lead: '팀장', staff: '팀원', system: '수집 PC'};
// 직급별 권한 (실제 막는 것은 슈퍼베이스의 권한 검사 함수·RLS. 화면은 같은 규칙으로 버튼을 숨긴다)
const PERMS = {
  admin: ['qsc.view', 'qsc.do', 'qsc.rule', 'comms.view', 'comms.sync', 'comms.setup', 'comms.report', 'comms.reportview', 'view.all', 'org.edit', 'score.edit', 'score.view', 'task.create', 'task.confirm', 'task.edit', 'assign.edit', 'input.edit', 'report.view', 'report.make', 'data.refresh', 'data.map', 'users'],
  head: ['qsc.view', 'qsc.do', 'qsc.rule', 'comms.view', 'comms.sync', 'comms.setup', 'comms.report', 'comms.reportview', 'view.all', 'org.edit', 'score.edit', 'score.view', 'task.create', 'task.confirm', 'task.edit', 'assign.edit', 'input.edit', 'report.view', 'report.make', 'data.refresh', 'data.map', 'users'],
  ceo: ['qsc.view', 'comms.view', 'comms.reportview', 'view.all', 'score.view', 'task.view', 'report.view', 'task.create', 'task.confirm'],   // 업무 지시는 SQL 2026-12-11_ceo_tasks 적용 후 저장됨
  lead: ['qsc.view', 'qsc.do', 'comms.view', 'comms.sync', 'score.view', 'task.create', 'task.edit', 'assign.edit', 'input.edit'],
  staff: ['qsc.view', 'qsc.do', 'comms.view', 'comms.sync', 'task.edit', 'input.edit'],
  system: [],
};
const can = p => !!ME && ME.perms.has(p);
const specialOf = d => !d ? '' : d.special || (/데스크/.test(d.name) ? 'desk' : /감찰/.test(d.name) ? 'audit' : '');
function computeMe(profile){
  const p = (ORG.people || []).find(x => x.id === profile.person);
  const dept = p ? ORG.depts.find(d => d.id === p.dept) : null;
  const special = ['lead', 'staff'].includes(profile.role) ? specialOf(dept) : '';
  const perms = new Set(PERMS[profile.role] || []);
  if (special) perms.add('view.all');
  if (special === 'audit') perms.add('score.audit');
  if (['admin', 'head', 'ceo', 'lead'].includes(profile.role)) perms.add('task.view');
  ME = {...profile, dept: dept ? dept.id : '', special, perms};
}
async function rpc(name, args){ const {data, error} = await SBC.rpc(name, args); if (error) throw new Error(error.message); return data; }
async function selAll(table, cols = '*', q){
  const out = [];
  for (let from = 0; ; from += 1000) {
    let b = SBC.from(table).select(cols).range(from, from + 999);
    if (q) b = q(b);
    const {data, error} = await b;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
async function callFn(name, body){
  const {data, error} = await SBC.functions.invoke(name, {body});
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch (e) {} throw new Error(m); }
  if (data && data.error) throw new Error(data.error);
  return data;
}

let ORG = null, DATA = null, BASE = null, INPUTS = {};
const undo = [];
let saveTimer = null;

/* ================= 조직 데이터 ================= */
// 업무 대분류: R&R·KPI 항목을 묶는 큰 갈래 (조직·R&R 편집에서 항목마다 바꿀 수 있음)
const DEFAULT_CATS = [['sales', '매출'], ['profit', '수익성'], ['hr', '인사·근태'], ['ops', '영업·운영'], ['quality', '품질·고객'],
  ['facility', '시설·안전'], ['franchise', '가맹 관리'], ['system', '시스템·IT'], ['admin', '행정·계약·법무'], ['audit', '감찰']];
const CAT_RULES = [['audit', /감찰|점검|감독/], ['system', /POS|테이블오더|배달 플랫폼|인터넷|시스템|통신/], ['facility', /시설|유지보수|A\/S|방역|경비업체|보안/],
  ['hr', /채용|퇴사|인력|근태|매니저|직원|결원/], ['quality', /QSC|VOC|고객|위생|청결|서비스|품질/], ['franchise', /사입|구매 이탈|폐점|미수금|가맹점별|가맹점 운영/],
  ['profit', /수익|식재료|인건비|로스|비용|경비|렌탈/], ['sales', /매출|목표 달성|성장률|프로모션|판매|핵심상품|LSM/], ['admin', /행정|문서|보고|정보공개서|계약|법/]];
const guessCat = t => (CAT_RULES.find(([, re]) => re.test(t || '')) || ['ops'])[0];
const catName = id => ((ORG && ORG.cats || DEFAULT_CATS).find(c => c[0] === id) || [id, '기타'])[1];
function normalize(o){
  o.cats = o.cats && o.cats.length ? o.cats : DEFAULT_CATS.map(c => c.slice());
  o.people = (o.people || []).map(p => ({id: p.id || uid('p'), name: p.name || '', role: p.role || '', dept: p.dept || 'hq', note: p.note || ''}));
  o.depts = (o.depts || []).map(d => ({
    id: d.id || uid('d'), name: d.name || '새 조직', kind: d.kind || '지원', scope: d.scope || '', desc: d.desc || '', special: d.special || '',
    rr: (d.rr || []).map(x => typeof x === 'string' ? {id: uid('r'), text: x, cat: guessCat(x)} : {id: x.id || uid('r'), text: x.text || '', cat: x.cat || guessCat(x.text)}),
    kpi: (d.kpi || []).map(x => Array.isArray(x) ? {id: uid('k'), area: x[0], item: x[1], pts: +x[2] || 0, cat: guessCat(x[0] + ' ' + x[1])}
      : {id: x.id || uid('k'), area: x.area || '', item: x.item || '', pts: +x.pts || 0, cat: x.cat || guessCat(x.area + ' ' + x.item)}),
  }));
  o.assign = o.assign || {};
  o.grades = o.grades || [];
  o.scores = o.scores || {};   // {월: {조직id: {v: {KPI id: 점수}, note, locked}}}
  o.tasks = o.tasks || [];     // 업무 지시
  o.targets = o.targets && typeof o.targets === 'object' ? o.targets : {};   // 매장 월 매출 목표 {월: {매장id: 원}} — 본부장이 정함
  const mn = o.menus && typeof o.menus === 'object' ? o.menus : {};   // 메뉴 보기: {roles: {직급: [숨길 메뉴]}, users: {계정id: [숨길 메뉴]}} — 관리자·본부장이 정함
  o.menus = {roles: mn.roles && typeof mn.roles === 'object' ? mn.roles : {}, users: mn.users && typeof mn.users === 'object' ? mn.users : {}};
  return o;
}
function setSave(t, cls){ const e = $('#saveState'); e.textContent = t; e.className = 'save-state ' + (cls || ''); }
function mutate(fn, rerender = true){
  undo.push(JSON.stringify(ORG)); if (undo.length > 80) undo.shift();
  $('#undo').disabled = false;
  fn();
  scheduleSave();
  if (rerender) renderAll();
}
function scheduleSave(){
  setSave('저장 대기…', 'dirty');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 500);
}
// 마지막으로 받은 판(BASE)과 지금(ORG)의 차이만 슈퍼베이스에 보낸다. 권한 밖의 변경은 서버가 막는다.
const STRUCT = o => ({title: o.title, goal: o.goal, grades: o.grades, cats: o.cats, people: o.people, depts: o.depts, draftApplied: !!o.draftApplied, source: o.source, targets: o.targets || {}, menus: o.menus || {roles: {}, users: {}}});
let saving = false;
async function saveNow(){
  if (saving) { scheduleSave(); return; }
  saving = true;
  const base = JSON.parse(BASE), cur = JSON.parse(JSON.stringify(ORG)), J = JSON.stringify, denied = [];
  try {
    if (J(STRUCT(base)) !== J(STRUCT(cur))) {
      if (can('org.edit')) await rpc('portal_save_org', {p_doc: STRUCT(cur)}); else denied.push('조직·R&R·KPI 편집');
    }
    const ach = {};
    new Set([...Object.keys(base.assign), ...Object.keys(cur.assign)]).forEach(k => { if (base.assign[k] !== cur.assign[k]) ach[k] = cur.assign[k] || null; });
    if (Object.keys(ach).length) { const r = await rpc('portal_set_assign', {p: ach}); if (r.denied) denied.push(`매장 배정 ${r.denied}건`); }
    for (const m of new Set([...Object.keys(base.scores), ...Object.keys(cur.scores)])) {
      for (const d of new Set([...Object.keys(base.scores[m] || {}), ...Object.keys(cur.scores[m] || {})])) {
        const b = (base.scores[m] || {})[d] || {v: {}}, c = (cur.scores[m] || {})[d] || {v: {}};
        for (const k of new Set([...Object.keys(b.v || {}), ...Object.keys(c.v || {})])) {
          if ((b.v || {})[k] !== (c.v || {})[k]) {
            try { await rpc('portal_set_score', {p_month: m, p_dept: d, p_kpi: k, p_value: (c.v || {})[k] ?? null}); } catch (e) { denied.push(e.message); }
          }
        }
        if ((b.note || '') !== (c.note || '') || !!b.locked !== !!c.locked) {
          try { await rpc('portal_set_score_meta', {p_month: m, p_dept: d, p_note: c.note || '', p_locked: !!c.locked, p_locked_at: c.lockedAt || null}); } catch (e) { denied.push(e.message); }
        }
      }
    }
    const bt = Object.fromEntries(base.tasks.map(t => [t.id, t])), ct = Object.fromEntries(cur.tasks.map(t => [t.id, t])), pushEv = [];
    for (const id of new Set([...Object.keys(bt), ...Object.keys(ct)])) {
      if (J(bt[id]) === J(ct[id])) continue;
      try {
        if (!ct[id]) await rpc('portal_delete_task', {p_id: id});
        else {
          const r = await rpc('portal_save_task', {p: ct[id]}); if (r.denied && r.denied.length) denied.push('업무 수정 일부');
          // 앱을 닫아도 오는 알림: 새 지시(또는 담당자 변경) → 담당자, 완료 보고 → 지시한 사람·총괄
          const was = bt[id], now = ct[id];
          if (now.lane === '지시' && (!was || (was.who || '') !== (now.who || ''))) pushEv.push({id, kind: 'new'});
          if (now.lane === '보고' && (!was || was.lane !== '보고')) pushEv.push({id, kind: 'report'});
        }
      } catch (e) { denied.push(e.message); }
    }
    if (pushEv.length) callFn('portal-push', {action: 'task', events: pushEv}).catch(() => {});   // 서버 알림이 아직 없으면 조용히 넘어감
    if (denied.length) { toast('권한이 없어 저장하지 않은 변경: ' + [...new Set(denied)].join(', ')); await loadOrg(); renderAll(); }
    else BASE = J(cur);
    setSave('저장됨 ' + new Date().toTimeString().slice(0, 5));
  } catch (e) {
    setSave('저장 실패 — ' + e.message, 'err');
  } finally { saving = false; }
}
$('#undo').onclick = () => { if (!undo.length) return; ORG = JSON.parse(undo.pop()); $('#undo').disabled = !undo.length; scheduleSave(); renderAll(); toast('되돌렸습니다'); };
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.target.closest('[contenteditable],input,textarea')) { e.preventDefault(); $('#undo').click(); }
});
const deptOf = pid => (ORG.people.find(p => p.id === pid) || {}).dept;
const personName = pid => (ORG.people.find(p => p.id === pid) || {}).name || '';
const deptName = did => did === 'hq' ? '본부' : (ORG.depts.find(d => d.id === did) || {}).name || '';

/* ================= 뒤로가기 =================
   메뉴·조직 화면의 보기·수치 근거·주의 매장을 주소(#)에 남겨 휴대폰·브라우저 뒤로가기가 앞 화면으로 돌아가게 합니다.
   창(dialog)이 열리면 기록을 한 칸 쌓아, 뒤로가기는 창만 닫습니다. 상단 '뒤로' 단추는 앱으로 설치해 뒤로 단추가 없을 때를 위해. */
let navN = 0, navSkip = 0, navClosing = false;
const navBase = () => location.hash.slice(1).split('/')[0] || 'dash';
const navHash = h => { if (location.hash.slice(1) !== h) location.hash = h; };
const navState = extra => Object.assign({}, history.state, {n: navN}, extra);
function navBtn(){ const b = $('#navBack'); if (b) b.classList.toggle('hidden', !(navN > 0 || (ORG && tab !== 'dash'))); }
function navBack(){
  if (navN > 0) return history.back();
  const b = document.querySelector('#tabs [data-tab="dash"]');
  history.replaceState(navState({dlg: 0}), '', '#dash'); if (b) b.click();
}
function navSync(){   // 새로 쌓인 기록에는 몇 번째인지 적고, 뒤로/앞으로 온 기록이면 그 번호로
  const st = history.state;
  if (st && typeof st.n === 'number') navN = st.n; else { navN++; history.replaceState(navState(), ''); }
  navBtn();
}
function goHash(){
  const raw = location.hash.slice(1) || 'dash', i = raw.indexOf('/'), h = i < 0 ? raw : raw.slice(0, i), sub = i < 0 ? '' : decodeURIComponent(raw.slice(i + 1));
  if (!ORG) return;
  if (h === 'why' && LAB && WHY_NAME[sub]) { if (tab !== 'why' || WHY !== sub) openWhy(sub); return; }
  if (h === 'risk' && LAB && sub) { if (DATA && (tab !== 'risk' || RISK.id !== sub)) openRisk(sub); return; }
  const b = document.querySelector(`#tabs [data-tab="${h}"]`);
  if (b && !b.classList.contains('hidden') && h !== tab) b.click();
  if (h === 'org' && tab === 'org' && sub && sub !== orgView) { const o = document.querySelector(`#orgView [data-v="${sub}"]`); if (o && !o.classList.contains('hidden')) setOrgView(sub); }
}
{
  navN = (history.state && history.state.n) || 0;
  history.replaceState(Object.assign({}, history.state, {n: navN, dlg: 0}), '');
  addEventListener('popstate', () => {
    if (navSkip) { navSkip--; return; }   // 창을 닫으며 스스로 되돌린 것
    navSync();
    const d = document.querySelector('dialog[open]');
    if (d && !(history.state && history.state.dlg)) { navClosing = true; d.close(); }
  });
  addEventListener('hashchange', navSync);
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function(){
    show.call(this);
    if (!(history.state && history.state.dlg)) history.pushState(navState({dlg: 1}), '');
  };
  document.addEventListener('close', e => {
    if (!(e.target instanceof HTMLDialogElement)) return;
    if (navClosing) { navClosing = false; return; }   // 뒤로가기로 닫힘
    if (document.querySelector('dialog[open]')) return;   // 곧바로 다른 창이 열림
    if (history.state && history.state.dlg) { navSkip = 1; setTimeout(() => { navSkip = 0; }, 800); history.back(); }
  }, true);
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'navBack'; b.className = 'ghost nav-back hidden'; b.setAttribute('aria-label', '뒤로 가기');
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>뒤로</span>';
  b.onclick = navBack;
  $('#pageTitle').before(b);
}

/* ================= 탭 ================= */
let tab = 'dash';
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + tab));
  if (navBase() !== tab) location.hash = tab === 'org' ? 'org/' + orgView : tab;
  renderAll();
});
function renderAll(){
  if (!ORG) return;
  if (ME && applyMenus()) return;   // 지금 화면이 숨김 메뉴면 첫 메뉴로 옮기고 그쪽에서 다시 그림
  if (tab === 'dash') renderDash();
  if (tab === 'org') renderOrgTab();
  if (tab === 'assign') renderBoard();
  if (tab === 'input') renderInputs();
  if (tab === 'qsc') renderQsc();
  if (tab === 'comms') renderComms();
  if (tab === 'report') renderReports();
  if (tab === 'settings') renderSettings();
  if (tab === 'data') renderData();
  if (tab === 'why' && LAB) renderWhy();
  if (tab === 'risk' && LAB) renderRisk();
  navBtn();
  if (window.DR_RENDER) window.DR_RENDER();   // 가안(테스트 판) 화면만 — 원래 사이트에는 없음
  if (window.NOTIFY) window.NOTIFY.update();   // 업무 지시 알림 (notify.js)
}

/* ================= 끌어 놓기 도우미 ================= */
let drag = null;   // {k:'p'|'r'|'s', id, from}
function dz(el, accept, onDrop, listSel){
  el.addEventListener('dragover', e => {
    if (!drag || !accept.includes(drag.k)) return;
    e.preventDefault(); el.classList.add('drop');
    if (listSel) {
      el.querySelectorAll(listSel).forEach(x => x.classList.remove('insert'));
      const after = [...el.querySelectorAll(listSel)].find(x => e.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2);
      if (after) after.classList.add('insert');
    }
  });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) { el.classList.remove('drop'); el.querySelectorAll('.insert').forEach(x => x.classList.remove('insert')); } });
  el.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('drop');
    let idx = -1;
    if (listSel) { const items = [...el.querySelectorAll(listSel)]; idx = items.findIndex(x => x.classList.contains('insert')); items.forEach(x => x.classList.remove('insert')); }
    if (drag && accept.includes(drag.k)) onDrop(drag, idx);
    drag = null;
  });
}
function draggable(el, info){
  if (info.k === 's' ? !can('assign.edit') : !can('org.edit')) return;   // 권한 없으면 끌 수 없게
  el.draggable = true;
  el.addEventListener('dragstart', e => { drag = info; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', info.id); el.classList.add('dragging'); });
  el.addEventListener('dragend', () => { el.classList.remove('dragging'); });
}
function editable(el, get, set){
  if (!can('org.edit')) { el.contentEditable = 'false'; return; }
  el.contentEditable = 'true';
  el.spellcheck = false;
  el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') { el.textContent = get(); el.blur(); } });
  el.addEventListener('blur', () => { const v = el.textContent.trim(); if (v !== get()) mutate(() => set(v), false); });
}

/* ================= 조직·R&R·KPI ================= */
function personChip(p){
  const n = storeCount(p.id);
  const c = document.createElement('span');
  c.className = 'chip' + (/팀장|총괄|책임/.test(p.role) ? ' lead' : '');
  c.innerHTML = `<b>${esc(p.name)}</b><span class="r">${esc(p.role)}</span>${n ? `<span class="n" title="배정 매장">${n}곳</span>` : ''}${p.note ? `<span class="r">· ${esc(p.note)}</span>` : ''}<button type="button" class="x" title="삭제" aria-label="${esc(p.name)} 삭제">×</button>`;
  c.title = '끌어서 다른 조직으로 옮기거나, 눌러서 고치기';
  draggable(c, {k: 'p', id: p.id});
  c.onclick = e => { if (e.target.classList.contains('x')) { delPerson(p); } else editPerson(p); };
  return c;
}
function storeCount(pid){ return Object.values(ORG.assign).filter(v => v === pid).length; }
function delPerson(p){
  const n = storeCount(p.id);
  if (!confirm(`${p.name} 님을 삭제할까요?${n ? `\n배정된 매장 ${n}곳은 미배정으로 돌아갑니다.` : ''}`)) return;
  mutate(() => { ORG.people = ORG.people.filter(x => x.id !== p.id); for (const k in ORG.assign) if (ORG.assign[k] === p.id) delete ORG.assign[k]; });
}
function peopleZone(deptId){
  const z = document.createElement('div');
  z.className = 'people';
  ORG.people.filter(p => p.dept === deptId).forEach(p => z.appendChild(personChip(p)));
  if (!z.children.length) z.innerHTML = '<span class="hint">담당자를 여기로 끌어 놓으세요</span>';
  dz(z, ['p'], d => mutate(() => { ORG.people.find(p => p.id === d.id).dept = deptId; }));
  return z;
}
function renderOrg(){
  const t = $('#orgTitle'), g = $('#orgGoal');
  if (document.activeElement !== t) t.textContent = ORG.title || '';
  if (document.activeElement !== g) g.textContent = ORG.goal || '';
  // 본부
  const hq = $('#hqBox'); hq.innerHTML = '';
  const hc = document.createElement('div'); hc.className = 'hqcard';
  hc.innerHTML = `<b>${esc(ORG.title || '본부')}</b><div class="hint">총 ${totalStores()}개점 · 조직 ${ORG.depts.length}개 · 담당자 ${ORG.people.length}명</div>`;
  hc.appendChild(peopleZone('hq'));
  hq.appendChild(hc);
  // 조직 카드
  const box = $('#depts'); box.innerHTML = '';
  const valid = new Set(['hq', ...ORG.depts.map(d => d.id)]);
  const orphans = ORG.people.filter(p => !valid.has(p.dept));
  ORG.depts.forEach((d, di) => box.appendChild(deptCard(d, di)));
  if (orphans.length) {
    const o = document.createElement('div'); o.className = 'dept';
    o.innerHTML = '<h3>소속 없음</h3><p class="meta">삭제된 조직에 있던 담당자입니다. 다른 조직으로 끌어 옮기세요.</p>';
    const z = document.createElement('div'); z.className = 'people'; orphans.forEach(p => z.appendChild(personChip(p))); o.appendChild(z);
    box.appendChild(o);
  }
  $('#grades').innerHTML = ORG.grades.map((g, i) => `<span><b>${esc(g[1])}</b> ${esc(g[2])} · ${i === 0 ? g[0] + '~100점' : g[0] ? `${g[0]}~${ORG.grades[i-1][0]-1}점` : `${ORG.grades[i-1][0]}점 미만`}</span>`).join('');
}
function totalStores(){ return DATA ? DATA.stores.filter(s => s.status === '운영').length : '–'; }
function deptCard(d, di){
  const el = document.createElement('div');
  el.className = 'dept'; el.dataset.kind = d.kind;
  const assigned = DATA ? DATA.stores.filter(s => ORG.people.some(p => p.dept === d.id && ORG.assign[s.id] === p.id)).length : 0;
  el.innerHTML = `
    <div class="dept-h"><h3 class="nm"></h3><span><button type="button" class="kind" title="눌러서 구분 바꾸기">${esc(d.kind)}</button> <button type="button" class="kind del" title="조직 삭제">삭제</button></span></div>
    <div class="meta"><span class="sc"></span>${d.kind !== '지원' ? ` · 실제 배정 ${assigned}곳` : ''}</div>
    <div class="meta ds" style="margin-top:-4px"></div>
    <div class="sec-t">담당자 <button type="button" class="addp">+ 추가</button></div>
    <div class="pz"></div>
    <div class="sec-t">역할과 책임 (R&amp;R) · ${d.rr.length}개 <button type="button" class="addr">+ 추가</button></div>
    <ul class="rr"></ul>
    <details class="kpi-d"><summary>월간 KPI · ${d.kpi.reduce((a, k) => a + k.pts, 0)}점 / 100점</summary>
      <table class="kt"><tbody></tbody><tfoot><tr><td colspan="2">합계</td><td class="p"></td><td></td></tr></tfoot></table>
      <button type="button" class="ghost addk" style="margin-top:6px;min-height:28px;padding:2px 10px">+ KPI 항목</button>
    </details>`;
  editable(el.querySelector('.nm'), () => d.name, v => d.name = v || d.name); el.querySelector('.nm').textContent = d.name;
  editable(el.querySelector('.sc'), () => d.scope, v => d.scope = v); el.querySelector('.sc').textContent = d.scope || '범위 입력';
  editable(el.querySelector('.ds'), () => d.desc, v => d.desc = v); el.querySelector('.ds').textContent = d.desc || '설명 입력';
  el.querySelector('.kind:not(.del)').onclick = () => mutate(() => { const k = ['직영', '가맹', '지원']; d.kind = k[(k.indexOf(d.kind) + 1) % 3]; });
  el.querySelector('.del').onclick = () => { if (confirm(`'${d.name}' 조직을 삭제할까요? 소속 담당자는 '소속 없음'으로 남습니다.`)) mutate(() => { ORG.depts.splice(di, 1); }); };
  el.querySelector('.pz').replaceWith(peopleZone(d.id));
  el.querySelector('.addp').onclick = () => editPerson({id: '', name: '', role: '담당', dept: d.id, note: ''});
  // R&R
  const ul = el.querySelector('.rr');
  const catOrder = ORG.cats.map(c => c[0]);
  const shown = d.rr.slice().sort((a, b) => catOrder.indexOf(a.cat) - catOrder.indexOf(b.cat));
  let lastCat = null;
  shown.forEach(r => {
    if (r.cat !== lastCat) { lastCat = r.cat; const h = document.createElement('li'); h.className = 'rr-cat'; h.innerHTML = `<span class="catdot cat-${esc(r.cat)}"></span>${esc(catName(r.cat))}`; ul.appendChild(h); }
    const li = document.createElement('li');
    li.className = 'it'; li.dataset.id = r.id;
    li.innerHTML = `<span class="h" title="끌어서 옮기기">⠿</span><span class="t"></span>${can('org.edit') ? `<select class="catsel" aria-label="대분류">${ORG.cats.map(c => `<option value="${esc(c[0])}"${c[0] === r.cat ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>` : ''}<button type="button" class="x" title="삭제" aria-label="항목 삭제">×</button>`;
    const t = li.querySelector('.t'); t.textContent = r.text;
    editable(t, () => r.text, v => { if (v) r.text = v; });
    const cs = li.querySelector('.catsel'); if (cs) cs.onchange = () => mutate(() => { r.cat = cs.value; });
    li.querySelector('.x').onclick = () => mutate(() => { d.rr = d.rr.filter(x => x.id !== r.id); });
    // 손잡이(⠿)를 잡았을 때만 끌리게 해서, 글자를 고칠 때 드래그가 걸리지 않게 한다
    draggable(li, {k: 'r', id: r.id, from: d.id});
    li.draggable = false;
    li.querySelector('.h').addEventListener('mousedown', () => li.draggable = true);
    li.addEventListener('dragend', () => li.draggable = false);
    li.addEventListener('mouseup', () => li.draggable = false);
    ul.appendChild(li);
  });
  if (!d.rr.length) ul.innerHTML = '<li class="hint">R&amp;R 항목을 여기로 끌어 놓거나 + 추가</li>';
  dz(ul, ['r'], (dd, idx) => mutate(() => {
    // 놓은 자리 바로 아래 항목의 대분류를 따른다
    const items = [...ul.querySelectorAll('li.it')], target = idx >= 0 ? items[idx] : null;
    const src = ORG.depts.find(x => x.id === dd.from); const item = src.rr.find(x => x.id === dd.id);
    if (!item || (target && target.dataset.id === item.id)) return;
    src.rr.splice(src.rr.indexOf(item), 1);
    const tgt = target ? d.rr.find(x => x.id === target.dataset.id) : null;
    if (tgt) { item.cat = tgt.cat; d.rr.splice(d.rr.indexOf(tgt), 0, item); } else d.rr.push(item);
    if (src !== d) toast(`'${item.text.slice(0, 20)}' → ${d.name} · ${catName(item.cat)}`);
  }), 'li.it');
  el.querySelector('.addr').onclick = () => {
    const r = {id: uid('r'), text: '새 항목', cat: 'ops'};
    mutate(() => d.rr.push(r));
    const t = [...document.querySelectorAll('.rr .t')].find(x => x.closest('.dept') && x.textContent === '새 항목');
    if (t) { t.focus(); document.getSelection().selectAllChildren(t); }
  };
  // KPI
  const tb = el.querySelector('.kt tbody');
  d.kpi.forEach(k => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="a"></td><td class="i"></td><td class="p"></td><td>${can('org.edit') ? `<select class="catsel kc" aria-label="대분류">${ORG.cats.map(c => `<option value="${esc(c[0])}"${c[0] === k.cat ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select><button type="button" class="x" style="visibility:visible">×</button>` : `<span class="hint">${esc(catName(k.cat))}</span>`}</td>`;
    const [a, i, p] = tr.querySelectorAll('td');
    const kc = tr.querySelector('.kc'); if (kc) kc.onchange = () => mutate(() => { k.cat = kc.value; });
    a.textContent = k.area; i.textContent = k.item; p.textContent = k.pts;
    editable(a, () => k.area, v => k.area = v);
    editable(i, () => k.item, v => k.item = v);
    editable(p, () => String(k.pts), v => { k.pts = Math.max(0, parseInt(v, 10) || 0); setTimeout(renderAll); });
    const kx = tr.querySelector('.x'); if (kx) kx.onclick = () => mutate(() => { d.kpi = d.kpi.filter(x => x.id !== k.id); });
    tb.appendChild(tr);
  });
  if (!d.kpi.length) tb.innerHTML = '<tr><td colspan="4" class="hint">운영안에 이 조직의 KPI 항목이 비어 있습니다. + KPI 항목으로 추가하세요.</td></tr>';
  const sum = d.kpi.reduce((a, k) => a + k.pts, 0);
  const sc = el.querySelector('tfoot .p'); sc.textContent = sum; if (sum !== 100) { sc.classList.add('sum-bad'); sc.title = '합계가 100점이 아닙니다'; }
  el.querySelector('.addk').onclick = () => { mutate(() => d.kpi.push({id: uid('k'), area: '새 영역', item: '평가 항목', pts: 0})); };
  const det = el.querySelector('details'); det.open = !!openKpi[d.id]; det.ontoggle = () => openKpi[d.id] = det.open;
  return el;
}
const openKpi = {};
['title', 'goal'].forEach(k => { const el = k === 'title' ? $('#orgTitle') : $('#orgGoal'); editable(el, () => ORG[k] || '', v => ORG[k] = v); });
$('#addDept').onclick = () => mutate(() => ORG.depts.push({id: uid('d'), name: '새 조직', kind: '지원', scope: '', desc: '', rr: [], kpi: []}));
$('#addPerson').onclick = () => editPerson({id: '', name: '', role: '담당', dept: ORG.depts[0]?.id || 'hq', note: ''});
$('#printOrg').onclick = () => { document.querySelectorAll('details.kpi-d').forEach(d => d.open = true); window.print(); };
$('#exportOrg').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(ORG, null, 1)], {type: 'application/json'}));
  a.download = `운영본부_조직RR_${new Date().toLocaleDateString('sv')}.json`; a.click();
};

function editPerson(p){
  const isNew = !p.id;
  const f = $('#dlgForm');
  const opts = [['hq', '본부'], ...ORG.depts.map(d => [d.id, d.name])].map(([v, n]) => `<option value="${esc(v)}"${v === p.dept ? ' selected' : ''}>${esc(n)}</option>`).join('');
  f.innerHTML = `<h3>${isNew ? '담당자 추가' : '담당자 수정'}</h3>
    <label for="pn">이름</label><input id="pn" type="text" value="${esc(p.name)}" required>
    <label for="pr">직책·역할</label><input id="pr" type="text" value="${esc(p.role)}" placeholder="팀장, 담당, 운영 책임 …">
    <label for="pd">소속 조직</label><select id="pd">${opts}</select>
    <label for="pno">메모</label><input id="pno" type="text" value="${esc(p.note)}" placeholder="예: 영남권 5개점">
    <div class="btns">${isNew ? '<span></span>' : '<button type="button" class="danger" id="pdel">삭제</button>'}<div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok" id="pok">저장</button></div></div>`;
  const dlg = $('#dlg');
  f.onsubmit = e => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    const v = {name: $('#pn').value.trim(), role: $('#pr').value.trim(), dept: $('#pd').value, note: $('#pno').value.trim()};
    if (!v.name) { e.preventDefault(); return; }
    mutate(() => { if (isNew) ORG.people.push({id: uid('p'), ...v}); else Object.assign(ORG.people.find(x => x.id === p.id), v); });
  };
  const del = $('#pdel'); if (del) del.onclick = () => { dlg.close(); delPerson(p); };
  dlg.showModal(); $('#pn').focus();
}

/* ================= 매장 배정 ================= */
const sel = new Set();
let aType = '직영';
document.querySelectorAll('#aType button').forEach(b => b.onclick = () => { aType = b.dataset.v; sel.clear(); document.querySelectorAll('#aType button').forEach(x => x.classList.toggle('on', x === b)); renderBoard(); });
$('#aSearch').oninput = () => renderBoard();
function candidates(type){
  const ds = ORG.depts.filter(d => d.kind === type).map(d => d.id);
  return ORG.people.filter(p => ds.includes(p.dept)).sort((a, b) => ds.indexOf(a.dept) - ds.indexOf(b.dept));
}
function renderBoard(){
  const board = $('#board'); board.innerHTML = '';
  if (!DATA) { board.innerHTML = '<div class="empty">매장 목록은 데이터를 한 번 갱신해야 나타납니다(데이터 연결 탭).</div>'; return; }
  const q = $('#aSearch').value.trim();
  const people = candidates(aType);
  const stores = DATA.stores.filter(s => s.type === aType && s.status !== '폐점');
  const cm = DATA.cur;
  const cols = [{id: '', name: '미배정', sub: '아직 담당자가 없는 매장'}, ...people.map(p => ({id: p.id, name: p.name, sub: `${deptName(p.dept)} · ${p.role}${p.note ? ' · ' + p.note : ''}`}))];
  $('#aHint').textContent = `${aType} ${stores.length}곳 · 배정 ${stores.filter(s => people.some(p => p.id === ORG.assign[s.id])).length}곳`;
  $('#aPrev').classList.toggle('hidden', aType !== '가맹');
  for (const c of cols) {
    const mine = stores.filter(s => (people.some(p => p.id === ORG.assign[s.id]) ? ORG.assign[s.id] : '') === c.id);
    const sales = mine.reduce((a, s) => a + ((s.sales[cm] || [])[1] || 0), 0);
    const col = document.createElement('div'); col.className = 'col';
    col.innerHTML = `<div class="col-h"><b>${esc(c.name)}</b> <span class="hint">${mine.length}곳 · ${eok(sales)}원</span><div class="s">${esc(c.sub)}</div></div><div class="col-b"></div>`;
    const body = col.querySelector('.col-b');
    mine.filter(s => !q || (s.name + s.region + s.gu + (s.prevMgr || '')).includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'ko')).forEach(s => {
      const card = document.createElement('div'); card.className = 'scard' + (sel.has(s.id) ? ' sel' : '');
      const sv = (s.sales[cm] || [])[1];
      card.innerHTML = `<input type="checkbox" ${sel.has(s.id) ? 'checked' : ''} aria-label="${esc(s.name)} 선택"><span class="nm">${esc(s.name)}${s.risk ? ' <span class="tag crit">' + esc(s.risk) + '</span>' : ''}${s.status !== '운영' ? ' <span class="tag warn">' + esc(s.status) + '</span>' : ''}</span>
        <span class="mt">${esc([s.region, s.gu].filter(Boolean).join(' '))}${sv ? ' · 이번 달 ' + eok(sv) : ''}${s.prevMgr ? ' · 11월 담당 ' + esc(s.prevMgr) : ''}</span>`;
      card.querySelector('input').onchange = e => { e.target.checked ? sel.add(s.id) : sel.delete(s.id); card.classList.toggle('sel', e.target.checked); bulkBar(); };
      draggable(card, {k: 's', id: s.id});
      body.appendChild(card);
    });
    dz(body, ['s'], d => {
      const ids = sel.has(d.id) ? [...sel] : [d.id];
      mutate(() => ids.forEach(id => { if (c.id) ORG.assign[id] = c.id; else delete ORG.assign[id]; }));
      toast(`${ids.length}곳 → ${c.name}`); sel.clear(); bulkBar();
    });
    board.appendChild(col);
  }
  $('#bulkTo').innerHTML = cols.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  bulkBar();
}
function bulkBar(){ $('#bulk').classList.toggle('hidden', !sel.size); $('#bulkN').textContent = `${sel.size}곳 선택 →`; }
$('#bulkGo').onclick = () => { const to = $('#bulkTo').value; const n = sel.size; mutate(() => sel.forEach(id => { if (to) ORG.assign[id] = to; else delete ORG.assign[id]; })); sel.clear(); toast(`${n}곳을 옮겼습니다`); renderBoard(); };
$('#bulkClear').onclick = () => { sel.clear(); renderBoard(); };
$('#aPrev').onclick = () => {
  const people = candidates('가맹'); let n = 0; const miss = new Set();
  mutate(() => DATA.stores.filter(s => s.type === '가맹' && s.prevMgr && !ORG.assign[s.id]).forEach(s => {
    const p = people.find(p => p.name.startsWith(s.prevMgr) || s.prevMgr.startsWith(p.name));
    if (p) { ORG.assign[s.id] = p.id; n++; } else miss.add(s.prevMgr);
  }));
  toast(`${n}곳 채움${miss.size ? ` · 가맹운영팀에 없는 11월 담당(${[...miss].join(', ')}) 매장은 미배정으로 둠` : ''}`);
};
function applyDraft(){
  // 처음 한 번: 운영안 기준 초안 배정 (영남권 직영 → 제인, 11월 로건 담당 가맹 → 로건)
  if (ORG.draftApplied || !DATA) return;
  const jane = ORG.people.find(p => p.name.startsWith('제인')), logan = ORG.people.find(p => p.name === '로건');
  DATA.stores.forEach(s => {
    if (ORG.assign[s.id]) return;
    if (s.type === '직영' && jane && /부산|대구|울산|경남|경북|영남/.test(s.region)) ORG.assign[s.id] = jane.id;
    if (s.type === '가맹' && logan && s.prevMgr === '로건') ORG.assign[s.id] = logan.id;
  });
  ORG.draftApplied = true;
  scheduleSave();
}

/* ================= 대시보드 ================= */
let cTrend = null, sortKey = 'sil', sortDir = -1;
['#fMonth', '#fType', '#fDept', '#fPerson'].forEach(s => $(s).onchange = () => { if (s === '#fDept') $('#fPerson').value = ''; renderDash(); });
$('#fSearch').oninput = () => renderDash();
function storeRows(month){
  const ms = DATA.months, i = ms.indexOf(month), pm = i > 0 ? ms[i - 1] : null;
  return DATA.stores.map(s => {
    const a = s.sales[month] || [0, 0, 0, 0], b = (pm && s.sales[pm]) || [0, 0, 0, 0];
    const pid = ORG.assign[s.id] || '', did = pid ? deptOf(pid) : '';
    const fg = s.fg[month] || 0, pfg = (pm && s.fg[pm]) || 0;
    return {s, id: s.id, name: s.name, type: s.type, region: s.region, gu: s.gu, status: s.status, pid, did,
      person: personName(pid), dept: did ? deptName(did) : '', sil: a[1], ga: a[2], days: a[3], avg: a[3] ? a[1] / a[3] : null,
      pavg: b[3] ? b[1] / b[3] : null, psil: b[1], fg, pfg, ratio: a[2] ? fg / a[2] : null};
  }).map(r => (r.chg = r.avg != null && r.pavg ? r.avg / r.pavg - 1 : null, r));
}
function filtered(rows){
  const t = $('#fType').value, d = $('#fDept').value, p = $('#fPerson').value;
  return rows.filter(r => (!t || r.type === t) && (!d || (d === '-' ? !r.did : r.did === d)) && (!p || r.pid === p));
}
function risks(r, med, isCur){
  const out = [];
  if (r.status === '장기휴무') out.push(['warn', '장기휴무']);
  if (r.s.risk) out.push(['crit', r.s.risk]);
  if (r.status === '운영' && !r.sil && (!isCur || DATA.curDay > 3)) out.push(['crit', '매출 없음']);
  if (r.chg != null && r.chg <= -0.15) out.push(['crit', `일평균 ${pct(r.chg, 0)}`]);
  if (r.type === '가맹' && r.sil && (!isCur || DATA.curDay >= 7)) {
    if (!r.fg) out.push(['warn', '동원 배송 없음']);
    else if (med && r.ratio < med / 2) out.push(['warn', `사입 비율 ${pct(r.ratio)}`]);
  }
  return out;
}
function sum(rows, k){ return rows.reduce((a, r) => a + (r[k] || 0), 0); }
/* 대시보드 팀 평가 게이지 (새 화면 v2에만 자리가 있음) */
function renderDashGauge(month){
  const el = $('#dashGauge'); if (!el) return;
  const dv = $('#fDept').value, t = $('#fType').value;
  const teams = ORG.depts.filter(d => d.kind !== '지원' && (!dv || dv === '-' || d.id === dv) && (!t || d.kind === t));
  const T = teams.map(d => ({d, T: scoreTeam(d, month)})).filter(x => x.T.total != null);
  $('#dashGaugeSub').textContent = T.length ? `${month} · ${dv && dv !== '-' ? '선택한 팀' : T.length + '개 팀 평균'}` : month;
  if (!T.length) { el.innerHTML = '<p class="g-empty">이 달 평가 점수가 아직 없습니다. 조직·R&R·KPI 탭의 팀 성적표에서 점수를 넣으면 여기에 보입니다.</p>'; return; }
  const avg = T.reduce((a, x) => a + x.T.total, 0) / T.length, g = grade(avg), p = Math.max(0, Math.min(100, avg)) / 100;
  const cx = 140, cy = 140, r = 104, L = Math.PI * r, ang = Math.PI * (1 - p), kx = cx + r * Math.cos(ang), ky = cy - r * Math.sin(ang);
  const ticks = Array.from({length: 31}, (_, i) => { const a = Math.PI * (1 - i / 30), o = i % 5 ? 10 : 16, r1 = r + 18, r2 = r1 + o;
    return `<line x1="${(cx + r1 * Math.cos(a)).toFixed(1)}" y1="${(cy - r1 * Math.sin(a)).toFixed(1)}" x2="${(cx + r2 * Math.cos(a)).toFixed(1)}" y2="${(cy - r2 * Math.sin(a)).toFixed(1)}" stroke="currentColor" stroke-opacity="${i / 30 <= p ? .9 : .28}" stroke-width="${i % 5 ? 1.4 : 2}" stroke-linecap="round"/>`; }).join('');
  const sorted = T.slice().sort((a, b) => b.T.total - a.T.total), best = sorted[0], worst = sorted[sorted.length - 1], prov = T.some(x => x.T.missing);
  el.innerHTML = `<svg class="gauge" viewBox="0 0 280 168" role="img" aria-label="팀 평가 ${avg.toFixed(1)}점 ${g[1]}등급">
    ${ticks}
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="16" stroke-linecap="round"/>
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="url(#gGrad)" stroke-width="16" stroke-linecap="round" stroke-dasharray="${(L * p).toFixed(1)} ${L.toFixed(1)}"/>
    <defs><linearGradient id="gGrad" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor"/></linearGradient></defs>
    <circle class="gk" cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="11" fill="var(--g-knob, #fff)" stroke="currentColor" stroke-width="4"/>
    <text class="gnum" x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="46" font-weight="700" fill="currentColor">${Math.round(avg)}</text>
    <text x="${cx}" y="${cy + 10}" text-anchor="middle" font-size="13" fill="currentColor" fill-opacity=".6">100점 중</text></svg>
    <div class="g-grade"><span class="gr g-${g[1]}">${prov ? '잠정 ' : ''}${g[1]} · ${esc(g[2])}</span></div>
    ${T.length > 1 ? `<dl class="g-ext"><div><dt>가장 높은 팀</dt><dd>${esc(best.d.name)} <b>${best.T.total.toFixed(1)}</b></dd></div><div><dt>가장 낮은 팀</dt><dd>${esc(worst.d.name)} <b>${worst.T.total.toFixed(1)}</b></dd></div></dl>` : ''}
    <button type="button" class="g-link" id="dashGaugeGo">팀 성적표 보기</button>`;
  $('#dashGaugeGo').onclick = () => { const b = document.querySelector('#tabs [data-tab="org"]'); if (b) { b.click(); setOrgView('score'); } };
}
function renderDash(){
  if (!DATA && booting) return;
  if (!DATA) { $('#dashEmpty').classList.remove('hidden'); $('#dashBody').classList.add('hidden'); return; }
  $('#dashEmpty').classList.add('hidden'); $('#dashBody').classList.remove('hidden');
  // 필터 목록
  const fm = $('#fMonth');
  if (!fm.options.length) { fm.innerHTML = DATA.months.slice().reverse().map(m => `<option value="${m}">${m}${m === DATA.cur ? ` (1~${DATA.curDay}일)` : ''}</option>`).join(''); }
  const fd = $('#fDept'), dv = fd.value;
  fd.innerHTML = '<option value="">전체 조직</option>' + ORG.depts.filter(d => d.kind !== '지원').map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('') + '<option value="-">미배정</option>';
  fd.value = dv;
  const fp = $('#fPerson'), pv = fp.value;
  fp.innerHTML = '<option value="">전체 담당자</option>' + ORG.people.filter(p => (!fd.value || fd.value === '-' ? true : p.dept === fd.value) && Object.values(ORG.assign).includes(p.id)).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  fp.value = pv;
  $('#dataStamp').textContent = `데이터 ${DATA.generated} 기준 · 매장 기준표 ${DATA.excel}`;
  const month = fm.value, isCur = month === DATA.cur;
  const all = storeRows(month);
  const rows = filtered(all);
  const op = rows.filter(r => r.sil);
  const D = op.filter(r => r.type === '직영'), F = op.filter(r => r.type === '가맹');
  const avg = rs => { const d = sum(rs, 'days'); return d ? sum(rs, 'sil') / d : null; };
  const pavg = rs => { const d = rs.reduce((a, r) => a + (r.pavg ? (r.s.sales[DATA.months[DATA.months.indexOf(month) - 1]] || [0, 0, 0, 0])[3] : 0), 0); return d ? rs.reduce((a, r) => a + (r.pavg ? r.psil : 0), 0) / d : null; };
  const chgOf = rs => { const a = avg(rs.filter(r => r.pavg)), b = pavg(rs); return a && b ? a / b - 1 : null; };
  const medF = median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio));
  const riskRows = rows.map(r => ({r, k: risks(r, medF, isCur)})).filter(x => x.k.length);
  const dk = (ORG.depts.find(d => d.id === $('#fDept').value) || {}).kind;
  const t = $('#fType').value || (['직영', '가맹'].includes(dk) ? dk : '');
  const card =(lab, val, sub, k) => LAB ? `<div class="kpi click" data-why="${k}" tabindex="0" role="button" title="누르면 이 숫자를 어떻게 냈는지 봅니다"><div class="lab">${lab}</div><div class="val">${val}</div><div class="sub">${sub}</div><span class="why-go" aria-hidden="true">근거 보기 →</span></div>`
    : `<div class="kpi"><div class="lab">${lab}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>`;
  const per = isCur ? `${month} 1~${DATA.curDay}일` : month;
  $('#kpis').innerHTML = [
    card(`매출 (실매출, ${per})`, eok(sum(op, 'sil')) + '원', `직영 ${eok(sum(D, 'sil'))} · 가맹 ${eok(sum(F, 'sil'))} · ${op.length}곳`, 'sales'),
    card('점포당 일평균 매출', eok(avg(op)) + '원', `전월 대비 ${delta(chgOf(op))}`, 'avg'),
    card('동원 배송 (VAT 별도)', eok(sum(op, 'fg')) + '원', `직영 ${eok(sum(D, 'fg'))} · 가맹 ${eok(sum(F, 'fg'))}`, 'fg'),
    t !== '가맹' ? card('직영 식재료율 (동원 기준)', pct(sum(D, 'fg') / sum(D, 'ga')), '동원 배송 ÷ 매출 가액(VAT 제외)', 'food') : '',
    t !== '직영' ? card('가맹 사입 비율 (동원 기준)', pct(sum(F, 'fg') / sum(F, 'ga')), `가맹 매장 중앙값 ${pct(medF)}`, 'purchase') : '',
    card('주의 매장', riskRows.length + '곳', '아래 목록 참고', 'risk'),
  ].join('');
  if (LAB) {
    $('#kpis').querySelectorAll('[data-why]').forEach(e => { e.onclick = () => openWhy(e.dataset.why); e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); openWhy(e.dataset.why); } }; });
    calEnsure(); renderCal();
  }
  // 추이
  const ms = DATA.months;
  const tot = (type, m) => filtered(storeRows(m)).filter(r => r.type === type).reduce((a, r) => a + r.sil, 0);
  const sets = [['직영', css('--c1')], ['가맹', css('--c2')]].filter(([ty]) => !t || t === ty);
  $('#trendLegend').innerHTML = sets.map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('');
  $('#trendDesc').textContent = `실매출 합계(VAT 포함). ${DATA.cur}은 1~${DATA.curDay}일까지라 옅게 표시했습니다.`;
  if (cTrend) cTrend.destroy();
  cTrend = new Chart($('#cTrend'), {type: 'bar',
    data: {labels: ms.map(m => m === DATA.cur ? `${m.slice(5)}월(진행)` : `${m.slice(5)}월`),
      datasets: sets.map(([n, c]) => ({label: n, data: ms.map(m => tot(n, m)), backgroundColor: ms.map(m => m === DATA.cur ? c + '66' : c), borderRadius: 4, maxBarThickness: 34}))},
    options: {responsive: true, maintainAspectRatio: false, animation: false, interaction: {mode: 'index', intersect: false},
      plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => ` ${c.dataset.label} ${won(c.raw)}원`}}},
      scales: {x: {grid: {display: false}, ticks: {color: css('--ink2')}}, y: {beginAtZero: true, grid: {color: css('--grid')}, border: {display: false}, ticks: {color: css('--ink3'), callback: v => eok(v)}}}}});
  try { renderDashGauge(month); } catch (e) { console.warn(e); }
  // 담당자별
  const groups = [];
  ORG.depts.filter(d => d.kind !== '지원').forEach(d => {
    const rs = op.filter(r => r.did === d.id); if (!rs.length) return;
    groups.push({g: true, name: d.name, rs});
    ORG.people.filter(p => p.dept === d.id).forEach(p => { const x = rs.filter(r => r.pid === p.id); if (x.length) groups.push({name: p.name, rs: x}); });
  });
  const un = op.filter(r => !r.did); if (un.length) groups.push({g: true, name: '미배정', rs: un});
  const maxS = Math.max(1, ...groups.filter(x => !x.g).map(x => sum(x.rs, 'sil')), ...groups.filter(x => x.g).map(x => sum(x.rs, 'sil')));
  $('#tPeople').innerHTML = `<thead><tr><th class="l">조직 / 담당자</th><th>매장</th><th>매출</th><th>일평균 증감</th><th>동원 배송</th><th>비율</th><th>주의</th></tr></thead><tbody>` +
    groups.map(x => { const sl = sum(x.rs, 'sil'); const rk = x.rs.filter(r => riskRows.some(y => y.r === r)).length;
      return `<tr class="${x.g ? 'grp' : ''}"><td class="l">${x.g ? '' : '　'}${esc(x.name)}</td><td>${x.rs.length}</td><td>${eok(sl)}<span class="bar" style="width:${Math.round(sl / maxS * 60)}px"></span></td><td>${delta(chgOf(x.rs))}</td><td>${eok(sum(x.rs, 'fg'))}</td><td>${pct(sum(x.rs, 'fg') / sum(x.rs, 'ga'))}</td><td>${rk ? `<span class="tag crit">${rk}</span>` : ''}</td></tr>`; }).join('') + '</tbody>';
  // 주의 매장
  $('#riskCount').textContent = riskRows.length + '곳';
  $('#riskList').innerHTML = riskRows.sort((a, b) => b.k.filter(k => k[0] === 'crit').length - a.k.filter(k => k[0] === 'crit').length).map(({r, k}) =>
    `<div class="risk click" data-sid="${esc(r.id)}" tabindex="0" role="button" title="누르면 AI 비서가 이 매장을 분석합니다"><b>${esc(r.name)}</b> <span class="tag ${r.type === '직영' ? 'd' : 'f'}">${r.type}</span><div class="who">${esc(r.person || '미배정')}${r.dept ? ' · ' + esc(r.dept) : ''} · ${r.sil ? eok(r.sil) + '원' : '매출 없음'}</div>${k.map(([c, txt]) => `<span class="tag ${c}">${esc(txt)}</span>`).join('')}</div>`).join('') || '<span class="hint">해당 매장이 없습니다.</span>';
  // 상세표
  // 전월 대비 추이로 바로 정렬하는 단추 (열 제목을 눌러도 같음)
  if (!$('#tSortBar')) {
    $('#fSearch').insertAdjacentHTML('beforebegin', `<div id="tSortBar" class="sort-seg" role="group" aria-label="매장 정렬">${[['sil', '매출 순'], ['up', '▲ 많이 오른 순'], ['down', '▼ 많이 내린 순']].map(([k, n]) => `<button type="button" data-s="${k}" aria-pressed="false">${n}</button>`).join('')}</div>`);
    $('#tSortBar').querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.s; sortKey = k === 'sil' ? 'sil' : 'chg'; sortDir = k === 'down' ? 1 : -1; renderDash(); });
  }
  const sNow = sortKey === 'chg' ? (sortDir > 0 ? 'down' : 'up') : sortKey === 'sil' && sortDir < 0 ? 'sil' : '';
  $('#tSortBar').querySelectorAll('button').forEach(b => { const on = b.dataset.s === sNow; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const q = $('#fSearch').value.trim();
  const list = rows.filter(r => !q || (r.name + r.region + r.gu + r.person).includes(q)).sort((a, b) => { const x = a[sortKey], y = b[sortKey]; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * sortDir; });
  const cols = [['name', '매장', 'l'], ['person', '담당', 'l'], ['dept', '조직', 'l'], ['region', '지역', 'l'], ['sil', '매출'], ['days', '영업일'], ['avg', '일평균'], ['chg', '전월 대비'], ['fg', '동원 배송'], ['ratio', '비율'], ['flag', '상태', 'l']];
  $('#tStores').innerHTML = `<thead><tr>${cols.map(([k, n, c]) => `<th class="${c || ''}" data-k="${k}">${n}${sortKey === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>` +
    list.map((r, i) => { const k = risks(r, medF, isCur);
      return `<tr class="click" data-sid="${esc(r.id)}" style="--r:${i}" tabindex="0" title="누르면 AI 비서가 이 매장을 분석합니다"><td class="l">${esc(r.name)} <span class="tag ${r.type === '직영' ? 'd' : 'f'}">${r.type === '직영' ? '직' : '가'}</span></td><td class="l">${esc(r.person) || '<span class="hint">미배정</span>'}</td><td class="l">${esc(r.dept)}</td><td class="l">${esc(r.region)}</td><td>${r.sil ? won(r.sil) : '–'}</td><td>${r.days || '–'}</td><td>${r.avg ? won(r.avg) : '–'}</td><td${sortKey === 'chg' ? ' class="sort-col"' : ''}>${delta(r.chg)}</td><td>${r.fg ? won(r.fg) : '–'}</td><td>${pct(r.ratio)}</td><td class="l">${k.map(([c, x]) => `<span class="tag ${c}">${esc(x)}</span>`).join('')}</td></tr>`; }).join('') + '</tbody>';
  document.querySelectorAll('#tStores tr[data-sid], #riskList [data-sid]').forEach(el => { el.onclick = () => aiStore(el.dataset.sid); el.onkeydown = e => { if (e.key === 'Enter') aiStore(el.dataset.sid); }; });
  if (LAB) { const ids = [...document.querySelectorAll('#riskList [data-sid]')].map(x => x.dataset.sid);
    document.querySelectorAll('#riskList [data-sid]').forEach(el => { el.title = '누르면 이 매장 주의 보고서를 엽니다'; el.onclick = () => openRisk(el.dataset.sid, ids); el.onkeydown = e => { if (e.key === 'Enter') openRisk(el.dataset.sid, ids); }; }); }
  $('#tStores').querySelectorAll('th').forEach(th => th.onclick = () => { const k = th.dataset.k; if (k === 'flag') return; sortDir = sortKey === k ? -sortDir : (cols.find(c => c[0] === k)[2] ? 1 : -1); sortKey = k; renderDash(); });
}

/* ================= 데이터 연결 ================= */
let poll = null;
let AGENT = null;
const ago = s => s ? (Date.now() - new Date(String(s).replace(' ', 'T')).getTime()) / 1000 : 1e9;
async function refreshStatus(){
  let st = {state: 'idle', msg: '아직 갱신한 적이 없습니다'}, job = null;
  try {
    (await selAll('portal_meta', 'key, doc', b => b.in('key', ['refresh_status', 'agent']))).forEach(m => { if (m.key === 'refresh_status') st = m.doc; if (m.key === 'agent') AGENT = m.doc; });
    if (can('data.refresh')) { const {data} = await SBC.from('portal_jobs').select('*').order('id', {ascending: false}).limit(1); job = data && data[0]; }
  } catch (e) { st = {state: 'error', msg: e.message}; }
  const alive = AGENT && ago(AGENT.heartbeat) < 180;
  if (job && job.status === 'queued') st = {...st, state: 'running', steps: [], msg: alive ? '수집 PC가 요청을 가져가는 중…' : '수집 PC가 꺼져 있어 기다리는 중 — 수집 PC에서 수집PC_실행.bat 을 켜 주세요'};
  else if (job && job.status === 'running' && st.state !== 'running') st = {...st, state: 'running'};
  if (st.state === 'running' && ago(st.at) > 300 && !(job && job.status === 'queued')) st = {...st, state: 'error', msg: '이전 갱신이 끝나지 않고 멈췄습니다. 다시 갱신하세요'};
  $('#refreshMsg').textContent = `${st.msg || ''}${st.at ? ' · ' + st.at.slice(11) : ''}`;
  document.querySelectorAll('.btn-refresh').forEach(b => { b.disabled = st.state === 'running'; b.textContent = st.state === 'running' ? '갱신 중…' : b.dataset.label; });
  if ($('#dlgRefresh').open) drawRefresh(st);
  if (st.state === 'running') { if (!poll) poll = setInterval(refreshStatus, 2000); }
  else if (poll) { clearInterval(poll); poll = null;
    if (st.state === 'done') { await loadData(); toast('데이터를 새로 받았습니다'); setTimeout(() => $('#dlgRefresh').close(), 1200); } }
}
async function startRefresh(){
  drawRefresh({state: 'running', msg: '갱신을 시작합니다', steps: []});
  $('#dlgRefresh').showModal();
  try { await rpc('portal_request_refresh', {}); } catch (e) { toast(e.message); }
  refreshStatus();
}
$('#btnRefresh').onclick = startRefresh;
$('#btnRefresh').classList.add('btn-refresh'); $('#btnRefresh').dataset.label = '지금 갱신';
{ const b = document.createElement('button'); b.type = 'button'; b.className = 'ghost btn-refresh'; b.dataset.label = '↻ 데이터 갱신'; b.textContent = b.dataset.label; b.onclick = startRefresh; $('#tab-dash .filters').appendChild(b); }
async function renderData(){
  refreshStatus();
  renderMap();
  const f = $('#facts');
  if (!DATA) { f.innerHTML = '<dt>상태</dt><dd>아직 갱신 전</dd>'; $('#unmatched').innerHTML = ''; return; }
  const S = DATA.stores, cnt = (t, st) => S.filter(s => s.type === t && s.status === st).length;
  f.innerHTML = `<dt>마지막 갱신</dt><dd>${esc(DATA.generated)}</dd><dt>매장 기준표</dt><dd>${esc(DATA.excel)}</dd><dt>기간</dt><dd>${DATA.months[0]} ~ ${DATA.cur} (1~${DATA.curDay}일)</dd>
    <dt>직영</dt><dd>${cnt('직영', '운영')}곳</dd><dt>가맹</dt><dd>운영 ${cnt('가맹', '운영')}곳 · 장기휴무 ${cnt('가맹', '장기휴무')}곳</dd>
    <dt>OKPOS 연결</dt><dd>${S.filter(s => Object.keys(s.sales).length).length}곳</dd><dt>동원 연결</dt><dd>${S.filter(s => s.fgCode).length}곳</dd>`;
  const U = DATA.unmatched, mrows = await selAll('portal_mapping', 'kind, store_id, value').catch(() => []);
  const map = Object.fromEntries(mrows.filter(r => r.kind === 'fg').map(r => [r.store_id, r.value]));
  const okmap = Object.fromEntries(mrows.filter(r => r.kind === 'okpos').map(r => [r.store_id, r.value]));
  const setMap = async (kind, sid, value) => {
    const {error} = value ? await SBC.from('portal_mapping').upsert({kind, store_id: sid, value}) : await SBC.from('portal_mapping').delete().eq('kind', kind).eq('store_id', sid);
    if (error) throw new Error(error.message);
  };
  const okOnly = (U.okposOnly || []).map(x => typeof x === 'string' ? {code: x, name: '', last: '', sil: 0} : x);
  const okOpts = '<option value="">— OKPOS 매장 선택 —</option>' + okOnly.map(u => `<option value="${esc(u.code)}">${esc(u.name || '(이름 없음)')} · ${esc(u.code)}${u.last ? ' · ' + esc(u.last) : ''}</option>`).join('');
  const byName = S.filter(s => (s.okMatch || '').includes('매장명'));
  const manualOk = S.filter(s => s.okMatch === '직접 지정');
  const noOk = S.filter(s => s.status === '운영' && !Object.keys(s.sales).length);
  const fgOpts = '<option value="">— 푸드가이드 사업장 선택 —</option>' + U.fgOnly.map(u => `<option value="${esc(u.code)}">${esc(u.name)}</option>`).join('');
  const noFg = S.filter(s => s.status === '운영' && !s.fgCode);
  $('#unmatched').innerHTML = `<div class="um">
    <div><h4>동원(푸드가이드) 연결 없음 · ${noFg.length}곳</h4>${noFg.map(s => `<div class="row"><span>${esc(s.name)} <span class="tag ${s.type === '직영' ? 'd' : 'f'}">${s.type}</span></span><select data-id="${esc(s.id)}">${fgOpts}</select></div>`).join('') || '<span class="hint">없음</span>'}</div>
    <div><h4>OKPOS 매출 없음 · ${noOk.length}곳</h4>${noOk.map(s => `<div class="row"><span>${esc(s.name)} <span class="tag ${s.type === '직영' ? 'd' : 'f'}">${s.type}</span><br><span class="hint">${s.code ? '엑셀 코드 ' + esc(s.code) + ' 매출 없음' : 'OKPOS 코드 없음'}</span></span><select data-ok="${esc(s.id)}">${okOpts}</select></div>`).join('') || '<span class="hint">없음</span>'}</div>
    <div><h4>매출조회 매장명으로 연결 · ${byName.length}곳</h4><p class="desc">엑셀에 코드가 없거나 양도양수로 코드가 바뀐 매장을 OKPOS 매출조회의 매장명으로 찾아 붙였습니다. 코드가 둘이면 달마다 합칩니다.</p>${byName.map(s => `<div class="row"><span>${esc(s.name)}</span><span class="hint">${s.okCodes.map((c, i) => esc(c) + (s.okNames[i] ? ' ' + esc(s.okNames[i]) : '')).join(' + ')}</span></div>`).join('') || '<span class="hint">없음</span>'}
      ${manualOk.length ? `<h4 style="margin-top:12px">직접 지정 · ${manualOk.length}곳</h4>` + manualOk.map(s => `<div class="row"><span>${esc(s.name)}</span><span class="hint">${s.okCodes.map(esc).join(' + ')} <button type="button" class="ghost" data-unok="${esc(s.id)}" style="min-height:26px;padding:0 8px">해제</button></span></div>`).join('') : ''}</div>
    <div><h4>엑셀 매장과 연결 안 된 OKPOS 매장 · ${okOnly.length}개</h4><p class="desc">폐점했거나 엑셀에 없는 매장입니다. 최근 매출이 있는 순.</p>${okOnly.map(u => `<div class="row"><span>${esc(u.name || '(이름 없음)')}</span><span class="hint">${esc(u.code)} · ${esc(u.last)}</span></div>`).join('') || '<span class="hint">없음</span>'}</div>
  </div>`;
  $('#unmatched').querySelectorAll('select[data-ok]').forEach(s => s.onchange = async () => {
    if (!s.value) return;
    try { await setMap('okpos', s.dataset.ok, [s.value]); toast('연결했습니다. 지금 갱신을 누르면 반영됩니다'); } catch (e) { toast(e.message); }
  });
  $('#unmatched').querySelectorAll('button[data-unok]').forEach(b => b.onclick = async () => {
    try { await setMap('okpos', b.dataset.unok, null); toast('해제했습니다. 지금 갱신을 누르면 반영됩니다'); } catch (e) { toast(e.message); }
  });
  $('#unmatched').querySelectorAll('select[data-id]').forEach(s => { s.value = map[s.dataset.id] || ''; s.onchange = async () => { try { await setMap('fg', s.dataset.id, s.value || null); toast('저장했습니다. 다음 갱신 때 반영됩니다'); } catch (e) { toast(e.message); } }; });
}

/* ================= 평가 (팀 성적표·한눈판) ================= */
const GR = () => (ORG.grades && ORG.grades.length ? ORG.grades : [[95, 'S', '최우수'], [90, 'A', '우수'], [80, 'B', '양호'], [70, 'C', '개선 필요'], [0, 'D', '집중 관리']]);
const grade = s => GR().find(g => s >= g[0]) || GR()[GR().length - 1];
const gcol = g => css('--g' + g);
let orgView = 'home', evMonth = null, evTeam = null;
document.querySelectorAll('#orgView button').forEach(b => b.onclick = () => { setOrgView(b.dataset.v); navHash('org/' + b.dataset.v); });
function setOrgView(v){ orgView = v; document.querySelectorAll('#orgView button').forEach(x => x.classList.toggle('on', x.dataset.v === v)); document.querySelectorAll('#tab-org .ov').forEach(x => x.classList.toggle('hidden', x.dataset.ov !== v)); renderOrgTab(); }
function renderOrgTab(){
  const em = $('#evMonth');
  if (DATA && em.options.length !== DATA.months.length) { em.innerHTML = DATA.months.slice().reverse().map(m => `<option value="${m}">${m}${m === DATA.cur ? ' (진행 중)' : ''}</option>`).join(''); em.value = evMonth || DATA.cur; }
  evMonth = em.value || (DATA && DATA.cur);
  $('#evMonth').parentElement.classList.toggle('hidden', orgView === 'edit' || orgView === 'tasks');
  if (orgView === 'edit') return renderOrg();
  if (orgView === 'tasks') return renderTasks();
  if (!DATA && booting) return;
  if (!DATA) { $('#evDonuts').innerHTML = '<div class="empty">평가 자동 점수는 데이터를 한 번 갱신해야 계산됩니다(데이터 연결 탭).</div>'; return; }
  if (orgView === 'home') renderEvHome(); else renderEvTeam();
}
$('#evMonth').onchange = () => { evMonth = $('#evMonth').value; renderOrgTab(); };
$('#goTasks').onclick = () => setOrgView('tasks');

// 조직 매장 지표 (평가월 기준, 전월과 비교)
function teamStats(dept, month, storeIds){
  const ms = DATA.months, i = ms.indexOf(month), prev = ms[i - 1];
  const pids = ORG.people.filter(p => p.dept === dept.id).map(p => p.id);
  const st = DATA.stores.filter(s => s.status === '운영' && (storeIds ? storeIds.includes(s.id) : pids.includes(ORG.assign[s.id])));
  const g = (s, m, k) => ((m && s.sales[m]) || [0, 0, 0, 0])[k];
  const sum = f => st.reduce((a, s) => a + f(s), 0);
  const both = s => g(s, month, 3) && g(s, prev, 3);
  const days = sum(s => both(s) ? g(s, month, 3) : 0), pdays = sum(s => both(s) ? g(s, prev, 3) : 0);
  const avg = days ? sum(s => both(s) ? g(s, month, 1) : 0) / days : null, pavg = pdays ? sum(s => both(s) ? g(s, prev, 1) : 0) / pdays : null;
  const ga = sum(s => g(s, month, 2)), fg = sum(s => (s.fg || {})[month] || 0);
  const span = month === DATA.cur ? DATA.curDay : new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  const active = st.filter(s => g(s, month, 1));
  const openRate = active.length ? active.reduce((a, s) => a + Math.min(1, g(s, month, 3) / span), 0) / active.length : null;
  const risky = st.filter(s => s.risk || (both(s) && (g(s, month, 1) / g(s, month, 3)) / (g(s, prev, 1) / g(s, prev, 3)) - 1 <= -0.15)).length;
  return {n: st.length, ids: st.map(s => s.id), sales: sum(s => g(s, month, 1)), growth: avg && pavg ? avg / pavg - 1 : null, food: ga ? fg / ga : null, fg, ga, openRate, riskShare: st.length ? risky / st.length : null, risky};
}
// 입력·업로드 탭에 들어온 값으로 계산하는 KPI (팀 담당 매장 기준)
function inputAgg(ds, month, ids){
  const rows = ids.map(id => ((INPUTS[ds] || {})[month] || {})[id]).filter(Boolean);
  const sum = k => rows.reduce((a, r) => a + (+r[k] || 0), 0);
  return {n: rows.length, sum, rows};
}
function calcRule(k, dept, S, month){
  if (!S || !S.n) return null;
  const t = k.area + ' ' + k.item, ids = S.ids, band = (v, cuts) => { for (const [lim, f] of cuts) if (v <= lim) return f; return 0.4; };
  const none = ds => ({f: null, ev: `입력·업로드 탭의 ‘${(DATASETS.find(d => d.id === ds) || {}).name}’ 값이 아직 없습니다`, ds});
  let A;
  if (/인건비/.test(t)) { A = inputAgg('labor', month, ids); if (!A.n) return none('labor');
    const ga = DATA.stores.filter(s => ids.includes(s.id) && ((INPUTS.labor || {})[month] || {})[s.id]).reduce((a, s) => a + ((s.sales[month] || [])[2] || 0), 0);
    const r = ga ? A.sum('labor') / ga : null; return r == null ? none('labor') : {f: band(r, [[0.22, 1], [0.25, 0.8], [0.28, 0.6]]), ev: `인건비율 ${pct(r)} (입력 ${A.n}곳)`, ds: 'labor'}; }
  if (/매니저 입|퇴사율|안정화/.test(t)) { A = inputAgg('hr', month, ids); if (!A.n) return none('hr');
    const r = A.sum('staff') ? (A.sum('left') + A.sum('mgrLeft')) / A.sum('staff') : 0; return {f: band(r, [[0, 1], [0.05, 0.8], [0.1, 0.6]]), ev: `퇴사율 ${pct(r)} (입력 ${A.n}곳)`, ds: 'hr'}; }
  if (/채용|결원/.test(t)) { A = inputAgg('hr', month, ids); if (!A.n) return none('hr');
    const r = A.sum('quota') ? Math.max(0, A.sum('quota') - A.sum('staff')) / A.sum('quota') : 0; return {f: band(r, [[0, 1], [0.05, 0.8], [0.1, 0.6]]), ev: `결원율 ${pct(r)} (입력 ${A.n}곳)`, ds: 'hr'}; }
  if (/근태|지각|결근/.test(t)) { A = inputAgg('attend', month, ids); if (!A.n) return none('attend');
    const r = (A.sum('late') + A.sum('absent') + A.sum('schedule')) / A.n; return {f: band(r, [[1, 1], [3, 0.8], [5, 0.6]]), ev: `매장당 근태 이상 ${r.toFixed(1)}건 (입력 ${A.n}곳)`, ds: 'attend'}; }
  if (/QSC/.test(t)) { A = inputAgg('audit', month, ids); const q = A.rows.filter(r => r.qsc != null); if (!q.length) return none('audit');
    const mu = x => x.qscMult != null ? +x.qscMult : qGrade(+x.qsc)[2], avg = q.reduce((a, x) => a + +x.qsc, 0) / q.length;
    const f = q.reduce((a, x) => a + Math.min(1, +x.qsc / 100 * mu(x)), 0) / q.length, miss = S.n - q.length;
    return {f: Math.max(0, Math.min(1, f)), ev: `QSC 평균 ${avg.toFixed(1)}점 × 등급 배수 → ${(f * 100).toFixed(1)}% (${q.length}곳${miss > 0 ? ` · 미점검 ${miss}곳` : ''})`, ds: 'audit'}; }
  if (/감찰/.test(t)) { A = inputAgg('audit', month, ids); const q = A.rows.filter(r => r.audit != null); if (!q.length) return none('audit');
    const r = q.reduce((a, x) => a + +x.audit, 0) / q.length / 100; return {f: Math.max(0, Math.min(1, r)), ev: `감찰 평균 ${(r * 100).toFixed(1)}점 (${q.length}곳)`, ds: 'audit'}; }
  if (/VOC|고객 불만/.test(t)) { A = inputAgg('voc', month, ids); if (!A.n) return none('voc');
    const r = A.sum('voc') / A.n; return {f: band(r, [[0.5, 1], [1, 0.8], [2, 0.6]]), ev: `매장당 불만 ${r.toFixed(1)}건 · 처리 ${A.sum('vocDone')}/${A.sum('voc')}`, ds: 'voc'}; }
  if (/시설|A\/S/.test(t)) { A = inputAgg('facility', month, ids); if (!A.n) return none('facility');
    const r = A.sum('asReq') ? A.sum('asDone') / A.sum('asReq') : 1; return {f: r >= 0.95 ? 1 : r >= 0.85 ? 0.8 : r >= 0.7 ? 0.6 : 0.4, ev: `A/S 기한 내 처리 ${pct(r)} (${A.sum('asDone')}/${A.sum('asReq')})`, ds: 'facility'}; }
  if (/미수금/.test(t)) { A = inputAgg('ar', month, ids); if (!A.n) return none('ar');
    const tot = A.sum('arBal') + A.sum('arCol'), r = tot ? A.sum('arCol') / tot : 1; return {f: r >= 0.9 ? 1 : r >= 0.7 ? 0.8 : r >= 0.5 ? 0.6 : 0.4, ev: `회수율 ${pct(r)} · 잔액 ${eok(A.sum('arBal'))}원`, ds: 'ar'}; }
  if (/프로모션/.test(t)) { A = inputAgg('promo', month, ids); if (!A.n) return none('promo');
    const r = A.rows.filter(x => +x.promo > 0).length / S.n; return {f: Math.min(1, r), ev: `프로모션 참여 ${pct(r)} (${S.n}곳 중)`, ds: 'promo'}; }
  if (/LSM/.test(t)) { A = inputAgg('promo', month, ids); if (!A.n) return none('promo');
    const r = A.rows.filter(x => +x.lsm > 0).length / S.n; return {f: Math.min(1, r * 2), ev: `LSM 실행 매장 ${pct(r)} (${S.n}곳 중)`, ds: 'promo'}; }
  return null;
}
const frMedian = month => median(DATA.stores.filter(s => s.type === '가맹' && s.sales[month] && s.fg && s.fg[month]).map(s => s.fg[month] / s.sales[month][2]));
// KPI 항목 → 데이터 출처 (연동 지도와 같은 표)
const LINKS = [
  [/매출 목표|매출 및 성장|가맹점 매출/, 'auto', 'OKPOS 월별종합', '성장률(점포당 일평균 전월 대비)은 자동. 목표 달성률은 매장별 월 목표를 넣으면 자동 계산'],
  [/인건비/, 'calc', '입력·업로드: 인건비', '매장별 월 인건비를 넣거나 엑셀로 올리면 ÷ OKPOS 가액으로 비율·점수 자동'],
  [/식재료율/, 'auto', '동원 푸드가이드 ÷ OKPOS 가액', '식재료율 자동. 로스는 입력(폐기 기록)'],
  [/프로모션/, 'calc', '입력·업로드: 프로모션·LSM (OKPOS 상품별 판매로 연동 가능)', '참여 여부를 넣으면 참여율 자동. 프로모션 상품코드를 정하면 OKPOS에서 판매량까지 자동으로 받을 수 있음'],
  [/매니저 입|채용|결원/, 'calc', '입력·업로드: 인사', '정원·현원·입사·퇴사를 넣으면 퇴사율·결원율 점수 자동'],
  [/근태|지각/, 'calc', '입력·업로드: 근태', '지각·결근·근무표 미준수 건수를 넣으면 점수 자동'],
  [/영업일|영업시간/, 'auto', 'OKPOS 영업일수', '영업일 준수는 자동. 영업시간은 OKPOS 시간대별 매출(첫·마지막 영수증)로 연동 가능'],
  [/QSC/, 'calc', 'QSC 점검 탭 (SV 매장 점검)', 'SV가 매장에서 점검표를 제출하면 점수·등급·배수가 매장별로 쌓이고 팀 QSC 점수 자동 (점수 ÷ 100 × 배수)'],
  [/감찰|평가 결과/, 'calc', '입력·업로드: QSC·감찰 (운영감찰교육팀)', '감찰팀이 매장별 감찰 점수를 넣으면 해당 팀 점수 자동'],
  [/VOC|고객 불만/, 'calc', '입력·업로드: VOC', '불만·처리 건수를 넣으면 점수 자동. 배달앱 리뷰 자동 수집은 별도 개발 필요'],
  [/시설|A\/S/, 'calc', '입력·업로드: 시설 A/S', 'A/S 요청·기한 내 처리 건수를 넣으면 처리율 점수 자동'],
  [/사입/, 'auto', '동원 푸드가이드 배송 ÷ OKPOS 매출', '사입 비율 자동. 필수 품목별 준수율은 푸드가이드 상품별 실적으로 연동 가능'],
  [/핵심상품/, 'plan', 'OKPOS 매장상품별 판매', '핵심상품 코드 등록 → 매장별 판매량·목표 달성률 자동'],
  [/폐점/, 'auto', 'OKPOS 매출 추이 + 엑셀 폐점위기', '일평균 15% 이상 하락·폐점위기 매장 비율 자동'],
  [/LSM/, 'calc', '입력·업로드: 프로모션·LSM', 'LSM 실행 건수를 넣으면 실행 매장 비율 자동. 실행 전후 매출은 OKPOS로 비교 가능'],
  [/미수금/, 'calc', '입력·업로드: 미수금 (회계 엑셀)', '매장별 미수 잔액·회수액을 올리면 회수율 점수 자동'],
  [/행정업무|문서/, 'input', '업무 지시 보드', '지시 업무 처리 기한 준수율로 판단'],
  [/POS|테이블오더|인터넷|통신/, 'input', '장애 접수 (업무 지시 보드)', '장애 건을 업무로 등록하면 처리 시간 확인'],
  [/배달 플랫폼|렌탈|방역|경비|보안/, 'input', '계약·일정 대장', '계약 만료·일정 누락 건수'],
  [/정보공개서|계약|가맹사업법|법적/, 'input', '계약·법무 대장', '등록·변경 기한 준수 여부'],
  [/택시비|업무경비/, 'input', '법인카드·경비 엑셀', '매장별 경비 ÷ 매출'],
];
// 지금 데이터로 자동 점수를 낼 수 있는 항목 (프로모션·핵심상품·LSM은 상품코드 등록 전까지 입력)
const isAutoKpi = k => { const t = k.area + ' ' + k.item; return !/프로모션|핵심상품|LSM/.test(t) && /매출|식재료|사입|영업일|영업시간|폐점/.test(t); };
const linkOf = k => LINKS.find(([re]) => re.test(k.area + ' ' + k.item)) || [null, 'input', '포털 입력', ''];
function autoRule(k, dept, S, month){
  const t = k.area + ' ' + k.item, none = {f: null, ev: '배정 매장 없음 — 매장 배정 후 계산'};
  if (dept.kind === '지원' || !isAutoKpi(k)) return null;
  if (/매출/.test(t)) return S.growth == null ? none : {f: S.growth >= 0.05 ? 1 : S.growth >= 0 ? 0.85 : S.growth >= -0.05 ? 0.7 : S.growth >= -0.1 ? 0.5 : 0.3, ev: `일평균 전월 대비 ${S.growth >= 0 ? '+' : ''}${pct(S.growth)}`};
  if (/식재료/.test(t)) return S.food == null ? none : {f: S.food <= 0.27 ? 1 : S.food <= 0.30 ? 0.8 : S.food <= 0.33 ? 0.6 : 0.4, ev: `식재료율 ${pct(S.food)} (동원 ÷ 가액)`};
  if (/사입/.test(t)) { const m = frMedian(month); return S.food == null ? none : {f: S.food >= m ? 1 : S.food >= m * 0.8 ? 0.8 : S.food >= m * 0.6 ? 0.6 : 0.4, ev: `사입 비율 ${pct(S.food)} · 가맹 중앙값 ${pct(m)}`}; }
  if (/영업일|영업시간/.test(t)) return S.openRate == null ? none : {f: S.openRate >= 0.97 ? 1 : S.openRate >= 0.93 ? 0.8 : S.openRate >= 0.9 ? 0.6 : 0.4, ev: `영업일 준수 ${pct(S.openRate)} (OKPOS)`};
  if (/폐점/.test(t)) return S.riskShare == null ? none : {f: S.riskShare <= 0.05 ? 1 : S.riskShare <= 0.1 ? 0.8 : S.riskShare <= 0.2 ? 0.6 : 0.4, ev: `위험 매장 ${S.risky}곳 / ${S.n}곳`};
  return null;
}
const SRC = {auto: ['s-auto', '자동'], calc: ['s-calc', '입력값 자동'], plan: ['s-input', '입력'], input: ['s-input', '입력'], audit: ['s-audit', '감찰']};
const scoreBox = (m, did) => ((ORG.scores[m] = ORG.scores[m] || {})[did] = ORG.scores[m][did] || {v: {}, note: '', locked: false});
const peekBox = (m, did) => (ORG.scores[m] || {})[did] || {v: {}, note: '', locked: false};
function scoreTeam(d, month){
  const S = d.kind === '지원' ? null : teamStats(d, month), box = peekBox(month, d.id);
  const items = d.kpi.map(k => {
    const ar = S ? (autoRule(k, d, S, month) || calcRule(k, d, S, month)) : null, L = linkOf(k);
    const src = ar ? (ar.ds ? 'calc' : 'auto') : L[1];
    const auto = ar && ar.f != null ? Math.round(ar.f * k.pts * 2) / 2 : null;
    const saved = box.v[k.id];
    const fin = saved != null ? saved : (src === 'auto' || src === 'calc' ? auto : null);
    return {...k, src, auto, fin, saved: saved != null, ev: ar ? ar.ev : `${L[2]}${saved == null ? ' · 미입력' : ''}`};
  });
  const unscored = d.kind !== '지원' && !S.n;
  const got = items.filter(x => x.fin != null), max = got.reduce((a, x) => a + x.pts, 0);
  const raw = !unscored && max ? got.reduce((a, x) => a + x.fin, 0) / max * 100 : null;
  const pen = LAB ? taskPenalty(d, month) : null;
  const total = raw != null && pen && pen.pts ? Math.max(0, raw - pen.pts) : raw;
  return {S, items, total, raw, pen, unscored, missing: items.length - got.length, box};
}
function ring(score, size = 96){
  const r = size / 2 - 8, C = 2 * Math.PI * r, on = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  const g = score == null ? null : grade(score)[1], col = g ? gcol(g) : css('--ink3');
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${score == null ? '미산정' : `${score.toFixed(1)}점 ${g}등급`}">
    <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${css('--track')}" stroke-width="10"/>
    <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C * on} ${C}" transform="rotate(-90 ${size/2} ${size/2})"/>
    <text x="50%" y="${size/2 - 2}" text-anchor="middle" font-size="${size/4.2}" font-weight="700" fill="${css('--ink')}">${score == null ? '–' : Math.round(score)}</text>
    <text x="50%" y="${size/2 + size/7}" text-anchor="middle" font-size="${size/9}" fill="${css('--ink3')}">${score == null ? '미산정' : '/100점'}</text></svg>`;
}
const gradeChip = (T, d) => T.total != null ? `<span class="gr g-${grade(T.total)[1]}" title="${T.missing ? '입력된 항목만으로 계산한 잠정 등급' : ''}">${T.missing ? '잠정 ' : ''}${grade(T.total)[1]} · ${esc(grade(T.total)[2])}</span>` :
  `<span class="gr g-N">${!d.kpi.length ? 'KPI 항목 없음' : T.unscored ? '매장 배정 후 계산' : '점수 입력 전'}</span>`;
const groupOf = k => k.cat;
// 전체를 볼 수 없는 팀장은 자기 조직만
const evDepts = () => can('view.all') ? ORG.depts : ORG.depts.filter(d => d.id === ME.dept);
const scoreEditable = x => can('score.edit') || (can('score.audit') && /QSC|감찰/.test(x.area + ' ' + x.item));
function renderEvHome(){
  const m = evMonth;
  $('#evDonuts').innerHTML = evDepts().map(d => { const T = scoreTeam(d, m);
    return `<div class="dn" tabindex="0" role="button" data-id="${esc(d.id)}" aria-label="${esc(d.name)} 성적표 열기">${ring(T.total)}<div><h4>${esc(d.name)}</h4>
      <div class="s">${d.kind === '지원' ? '지원 조직' : `매장 ${T.S.n}곳 · ${eok(T.S.sales)}원`}</div>${gradeChip(T, d)}
      ${T.total != null && T.missing ? `<div class="s" style="margin-top:2px">${T.missing}개 항목 미입력</div>` : ''}${T.box.locked ? '<div class="s" style="margin-top:2px">✔ 확정됨</div>' : ''}</div></div>`; }).join('');
  document.querySelectorAll('#evDonuts .dn').forEach(e => { const go = () => { evTeam = e.dataset.id; setOrgView('score'); navHash('org/score'); }; e.onclick = go; e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } }; });
  const cols = ORG.cats.map(c => c[0]).filter(c => evDepts().some(d => d.kpi.some(k => k.cat === c)));
  $('#evMatrix').innerHTML = `<thead><tr><th class="l">조직</th>${cols.map(c => `<th><span class="catdot cat-${esc(c)}"></span>${esc(catName(c))}</th>`).join('')}<th>합계</th></tr></thead><tbody>` + evDepts().map(d => { const T = scoreTeam(d, m);
    if (T.unscored || !d.kpi.length) return `<tr><td class="l"><b>${esc(d.name)}</b></td><td colspan="${cols.length + 1}" class="hint" style="text-align:left">${d.kpi.length ? '배정 매장이 없어 점수 산정 전 — 매장 배정 탭에서 담당 매장을 정하면 계산됩니다' : 'KPI 항목이 없습니다 — 조직·R&R 편집에서 항목을 넣어 주세요'}</td></tr>`;
    return `<tr><td class="l"><b>${esc(d.name)}</b></td>${cols.map(c => { const it = T.items.filter(x => groupOf(x) === c); if (!it.length) return '<td class="hint">–</td>';
      const mx = it.reduce((a, x) => a + x.pts, 0), gt = it.filter(x => x.fin != null), gv = gt.reduce((a, x) => a + x.fin, 0), gm = gt.reduce((a, x) => a + x.pts, 0), f = gm ? gv / gm : null, g = f == null ? null : grade(f * 100)[1];
      return `<td><span class="cell"><span class="v">${f == null ? '–' : +gv.toFixed(1)}<small class="hint">/${mx}</small></span><span class="mini"><i style="width:${(f || 0) * 100}%;background:${g ? gcol(g) : 'transparent'}"></i></span></span></td>`; }).join('')}
      <td>${T.total == null ? '<span class="hint">입력 전</span>' : `<span class="gr g-${grade(T.total)[1]}">${Math.round(T.total)} ${grade(T.total)[1]}</span>`}</td></tr>`; }).join('') + '</tbody>';
  renderTaskSummary();
}
function renderEvTeam(){
  const m = evMonth, sel = $('#evTeam');
  sel.innerHTML = evDepts().map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  evTeam = evDepts().some(d => d.id === evTeam) ? evTeam : (evDepts()[0] || {}).id; sel.value = evTeam;
  const d = ORG.depts.find(x => x.id === evTeam); if (!d) return;
  const T = scoreTeam(d, m), locked = T.box.locked;
  $('#evRing').innerHTML = ring(T.total, 132);
  $('#evName').innerHTML = `${esc(d.name)} ${gradeChip(T, d)}`;
  $('#evMeta').textContent = `${ORG.people.filter(p => p.dept === d.id).map(p => p.name).join(' · ') || '담당자 없음'} · 평가월 ${m}${m === DATA.cur ? ` (1~${DATA.curDay}일, 진행 중)` : ''}${T.missing ? ` · ${T.missing}개 항목 미입력` : ''}`;
  const f = (lab, v) => `<div class="kpi" style="padding:10px 12px"><div class="lab">${lab}</div><div class="val" style="font-size:20px">${v}</div></div>`;
  $('#evFacts').innerHTML = d.kind === '지원' ? f('KPI 항목', d.kpi.length + '개') + f('입력 완료', (d.kpi.length - T.missing) + '개') + f('관련 지시 업무', ORG.tasks.filter(t => t.dept === d.id).length + '건') :
    f('배정 매장', T.S.n + '곳') + f('매출', eok(T.S.sales) + '원') + f('일평균 전월 대비', T.S.growth == null ? '–' : delta(T.S.growth)) + f(d.kind === '가맹' ? '사입 비율' : '식재료율', pct(T.S.food));
  $('#evItems').innerHTML = `<div class="it" style="font-size:11.5px;color:var(--ink3);border-bottom:2px solid var(--line)"><span>평가 항목 · 근거</span><span>확정 점수 / 배점</span><span style="text-align:right">자동 제안</span><span style="text-align:right">확정 점수</span></div>` +
    T.items.map(x => { const fr = x.fin == null ? 0 : x.fin / x.pts, g = x.fin == null ? null : grade(fr * 100)[1];
      return `<div class="it"><div class="t"><b>${esc(x.item)}</b> <span class="src ${SRC[x.src][0]}">${SRC[x.src][1]}</span><div class="m">${esc(x.area)} · ${esc(x.ev)}</div></div>
        <div class="bullet" title="${x.fin ?? '-'} / ${x.pts}점"><i style="width:${fr * 100}%;background:${g ? gcol(g) : 'transparent'}"></i>${x.auto != null ? `<span class="ev" style="left:calc(${x.auto / x.pts * 100}% - 1px)" title="자동 제안 ${x.auto}점"></span>` : ''}</div>
        <div class="pts">${x.auto == null ? '<small>–</small>' : x.auto} <small>/ ${x.pts}</small></div>
        <input type="number" min="0" max="${x.pts}" step="0.5" value="${x.saved ? x.fin : ''}" placeholder="${x.auto ?? '–'}" class="${x.saved ? 'edited' : ''}" aria-label="${esc(x.item)} 확정 점수 (배점 ${x.pts})" data-k="${esc(x.id)}" ${locked && !can('score.edit') || locked || !scoreEditable(x) ? 'disabled' : ''}></div>`; }).join('') +
    (d.kpi.length ? '' : '<p class="hint" style="padding:10px">KPI 항목이 없습니다. ‘조직·R&R 편집’에서 항목을 넣으면 여기서 점수를 매길 수 있습니다.</p>');
  if (LAB && T.pen && T.pen.list.length) $('#evItems').insertAdjacentHTML('beforeend', penRow(T));
  $('#evItems').querySelectorAll('input').forEach(i => i.onchange = () => {
    const v = i.value === '' ? null : Math.max(0, Math.min(+i.max, Math.round(+i.value * 2) / 2));
    mutate(() => { const b = scoreBox(m, d.id); if (v == null) delete b.v[i.dataset.k]; else b.v[i.dataset.k] = v; });
  });
  const note = $('#evNote'); if (document.activeElement !== note) note.value = T.box.note || ''; note.disabled = locked || !can('score.edit');
  $('#evLock').classList.toggle('hidden', !can('score.edit')); $('#evAccept').classList.toggle('hidden', !can('score.edit'));
  note.onchange = () => mutate(() => { scoreBox(m, d.id).note = note.value.trim(); }, false);
  $('#evLock').textContent = locked ? '확정 풀기' : '이 달 평가 확정';
  $('#evAccept').disabled = locked;
  $('#evSaved').textContent = locked ? `확정됨 · 점수를 고치려면 ‘확정 풀기’` : '';
}
$('#evTeam').onchange = () => { evTeam = $('#evTeam').value; renderEvTeam(); };
$('#evAccept').onclick = () => { const d = ORG.depts.find(x => x.id === evTeam); const T = scoreTeam(d, evMonth); let n = 0;
  mutate(() => { const b = scoreBox(evMonth, d.id); T.items.forEach(x => { if (x.auto != null && b.v[x.id] == null) { b.v[x.id] = x.auto; n++; } }); }); toast(`자동 제안 점수 ${n}개를 채웠습니다`); };
$('#evLock').onclick = () => { const b = scoreBox(evMonth, evTeam); const T = scoreTeam(ORG.depts.find(x => x.id === evTeam), evMonth);
  if (!b.locked && T.missing && !confirm(`${T.missing}개 항목이 아직 비어 있습니다. 그래도 확정할까요?`)) return;
  mutate(() => { b.locked = !b.locked; b.lockedAt = b.locked ? new Date().toLocaleString('sv') : ''; }); toast(b.locked ? '이 달 평가를 확정했습니다' : '확정을 풀었습니다'); };

/* ================= 업무 지시 보드 ================= */
const LANES = [['지시', '총괄 지시', '--ink3'], ['진행', '진행 중', '--c1'], ['보고', '완료 보고', '--gC'], ['확인', '총괄 확인', '--gS']];
const METRIC = {none: '사람이 확인 (보고서·현장)', growth: '일평균 매출 전월 대비 (%)', food: '식재료율 (%) 이하', purchase: '사입 비율 (%) 이상'};
const today = () => new Date().toLocaleDateString('sv');
const isLate = t => t.due && t.due < today() && t.lane !== '확인';
function metricNow(t){
  if (!DATA || !t.metric || t.metric === 'none') return null;
  const d = ORG.depts.find(x => x.id === t.dept); if (!d) return null;
  const S = teamStats(d, DATA.cur, t.stores && t.stores.length ? t.stores : null);
  return t.metric === 'growth' ? S.growth : S.food;
}
function progress(t){
  if (t.lane === '확인') return 1;
  const v = metricNow(t); if (v == null || t.target == null) return null;
  const tg = t.target / 100, b = t.base;
  if (b == null) return null;
  const up = t.metric !== 'food';
  const p = up ? (v - b) / (tg - b) : (b - v) / (b - tg);
  return isFinite(p) ? Math.max(0, Math.min(1, p)) : (up ? (v >= tg ? 1 : 0) : (v <= tg ? 1 : 0));
}
function renderTaskSummary(){
  const parts = LANES.map(([k, n, c]) => ({k, n, c: css(c), cnt: ORG.tasks.filter(t => t.lane === k).length}));
  const tot = parts.reduce((a, p) => a + p.cnt, 0), size = 140, r = size / 2 - 12, C = 2 * Math.PI * r; let off = 0;
  $('#tkDonut').innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${parts.map(p => p.n + ' ' + p.cnt + '건').join(', ')}">
    <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${css('--track')}" stroke-width="18"/>
    ${tot ? parts.map(p => { const L = C * p.cnt / tot; const s = p.cnt ? `<circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${p.c}" stroke-width="18" stroke-dasharray="${Math.max(0, L - 2)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size/2} ${size/2})"/>` : ''; off += L; return s; }).join('') : ''}
    <text x="50%" y="${size/2 + 2}" text-anchor="middle" font-size="24" font-weight="700" fill="${css('--ink')}">${tot}</text>
    <text x="50%" y="${size/2 + 20}" text-anchor="middle" font-size="11" fill="${css('--ink3')}">지시 업무</text></svg>`;
  $('#tkLegend').innerHTML = parts.map(p => `<div><span><i style="background:${p.c}"></i>${p.n}</span><b>${p.cnt}건</b></div>`).join('');
  const late = ORG.tasks.filter(isLate);
  $('#tkLate').innerHTML = !tot ? '<span class="hint">아직 지시한 업무가 없습니다. ‘업무 보드 열기’에서 첫 업무를 지시해 보세요.</span>' :
    late.length ? `<div class="desc" style="margin:0 0 6px">기한 지난 업무 ${late.length}건</div>` + late.slice(0, 4).map(t => `<div class="risk" style="border-left:4px solid var(--gD);margin-bottom:6px"><b>${esc(t.title)}</b><div class="who">${esc(deptName(t.dept))} · ${esc(personName(t.who) || '담당 미정')} · 기한 ${esc(t.due)}</div></div>`).join('') : '<span class="hint">기한 지난 업무가 없습니다.</span>';
}
let dragTask = null;
function renderTasks(){
  const sel = $('#tkDept'), v = sel.value;
  sel.innerHTML = '<option value="">전체</option>' + ORG.depts.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join(''); sel.value = v;
  const list = ORG.tasks.filter(t => (!sel.value || t.dept === sel.value) && (!$('#tkLateOnly').checked || isLate(t)));
  $('#tkCount').textContent = `${list.length}건 · 기한 지남 ${list.filter(isLate).length}건`;
  $('#tkBoard').innerHTML = LANES.map(([k, n]) => { const ts = list.filter(t => t.lane === k).sort((a, b) => (isLate(b) - isLate(a)) || String(a.due).localeCompare(String(b.due)));
    return `<div class="lane" data-lane="${k}"><h4>${n}<span class="hint">${ts.length}</span></h4>${ts.map(t => { const p = progress(t), now = metricNow(t), kp = (ORG.depts.find(d => d.id === t.dept) || {kpi: []}).kpi.find(x => x.id === t.kpi);
      return `<div class="task ${isLate(t) ? 'late' : ''} ${t.lane === '확인' ? 'done' : ''}" draggable="true" data-id="${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(t.title)} 열기">
        <b>${esc(t.title)}</b><div class="meta"><span class="pri ${t.pri}">${{h: '긴급', m: '보통', l: '낮음'}[t.pri] || '보통'}</span> ${esc(deptName(t.dept))}${kp ? ' · KPI ' + esc(kp.area) : ''}</div>
        ${p != null ? `<div class="kpi-link"><span class="bar2"><i style="width:${p * 100}%"></i></span><span>${Math.round(p * 100)}%</span></div>` : ''}
        ${t.metric && t.metric !== 'none' ? `<div class="meta" style="margin-top:3px">현재 ${now == null ? '–' : (t.metric === 'growth' && now >= 0 ? '+' : '') + pct(now)} → 목표 ${t.metric === 'growth' && t.target >= 0 ? '+' : ''}${t.target}%${t.stores && t.stores.length ? ` · ${t.stores.length}개 매장` : ''}</div>` : t.note ? `<div class="meta" style="margin-top:3px">${esc(t.note.slice(0, 60))}</div>` : ''}
        <div class="who"><span>${esc(personName(t.who) || '담당 미정')}</span><span ${isLate(t) ? 'style="color:var(--gD);font-weight:700"' : ''}>${t.due ? (isLate(t) ? '기한 지남 ' : '기한 ') + esc(t.due.slice(5)) : '기한 없음'}</span></div></div>`; }).join('') || '<div class="hint" style="padding:6px">여기로 끌어 놓기</div>'}</div>`; }).join('');
  document.querySelectorAll('#tkBoard .task').forEach(e => {
    e.ondragstart = ev => { dragTask = e.dataset.id; ev.dataTransfer.setData('text/plain', dragTask); e.classList.add('dragging'); };
    e.ondragend = () => e.classList.remove('dragging');
    e.onclick = () => editTask(ORG.tasks.find(t => t.id === e.dataset.id));
    e.onkeydown = k => { if (k.key === 'Enter') e.click(); };
  });
  document.querySelectorAll('#tkBoard .lane').forEach(l => {
    l.ondragover = ev => { if (dragTask) { ev.preventDefault(); l.classList.add('drop'); } };
    l.ondragleave = ev => { if (!l.contains(ev.relatedTarget)) l.classList.remove('drop'); };
    l.ondrop = ev => { ev.preventDefault(); l.classList.remove('drop'); const t = ORG.tasks.find(x => x.id === dragTask); dragTask = null;
      if (t && t.lane !== l.dataset.lane && [t.lane, l.dataset.lane].includes('확인') && !can('task.confirm')) { toast('총괄 확인 단계는 본부장만 옮길 수 있습니다'); return; }
      if (t && t.lane !== l.dataset.lane) mutate(() => { t.lane = l.dataset.lane; (t.log = t.log || []).push([new Date().toLocaleString('sv'), `→ ${LANES.find(x => x[0] === t.lane)[1]}`]); }); };
  });
}
$('#tkDept').onchange = renderTasks; $('#tkLateOnly').onchange = renderTasks;
$('#tkNew').onclick = () => { if (can('task.create')) editTask(null); };
// 업무 지시 알림: 담당자가 '수신 확인'을 누르면 기록(log)에 남는다 (팀원도 자기 업무의 기록은 저장 가능)
const TASK_ACK = '수신 확인';
const taskBoss = () => !!ME && ['admin', 'head', 'ceo'].includes(ME.role);
const taskAck = t => ((t.log || []).find(l => l[1] === TASK_ACK) || [])[0] || '';
function editTask(t, preset){
  const isNew = !t;
  const wk = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('sv'); })();   // 기한이 있어야 캘린더에 들어가므로 새 업무는 1주 뒤로 미리 채움
  t = t || {id: '', title: '', dept: (preset && preset.dept) || $('#tkDept').value || (ORG.depts[0] || {}).id, who: '', kpi: '', metric: 'none', target: null, stores: [], due: (preset && preset.due) || wk, pri: 'm', lane: '지시', note: ''};
  if (isNew && preset) ['title', 'stores', 'note', 'pri'].forEach(x => { if (preset[x]) t[x] = preset[x]; });
  const f = $('#dlgForm');
  const deptOpts = (can('org.edit') || taskBoss() ? ORG.depts : ORG.depts.filter(d => d.id === ME.dept)).map(d => `<option value="${esc(d.id)}"${d.id === t.dept ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
  f.innerHTML = `<h3>${isNew ? '업무 지시' : '업무 보기·수정'}</h3>
    <label for="tt">업무 제목</label><input id="tt" type="text" value="${esc(t.title)}" required placeholder="예: 11월 대비 매출 하락 매장 원인 보고">
    <div class="grid2" style="gap:10px"><div><label for="td">담당 조직</label><select id="td">${deptOpts}</select></div><div><label for="tw">담당자</label><select id="tw"></select></div></div>
    <label for="tk">연결 KPI 항목</label><select id="tk"></select>
    <div class="grid2" style="gap:10px"><div><label for="tm">완료 기준</label><select id="tm">${Object.entries(METRIC).map(([k, n]) => `<option value="${k}"${k === (t.metric || 'none') ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label for="tg">목표 값 (%)</label><input id="tg" type="number" step="0.1" value="${t.target ?? ''}" placeholder="예: 0 · 28 · 20"></div></div>
    <label for="ts">대상 매장 <span class="hint">(비우면 조직 담당 매장 전체 · Ctrl 누르고 여러 개 선택)</span></label><select id="ts" multiple size="5" style="height:auto"></select>
    <div class="grid2" style="gap:10px"><div><label for="tdu">기한 <span class="hint">(캘린더에 이 날로 들어감)</span></label><input id="tdu" type="date" value="${esc(t.due)}" required></div>
      <div><label for="tp">중요도</label><select id="tp"><option value="h"${t.pri === 'h' ? ' selected' : ''}>긴급</option><option value="m"${t.pri === 'm' ? ' selected' : ''}>보통</option><option value="l"${t.pri === 'l' ? ' selected' : ''}>낮음</option></select></div></div>
    <label for="tn">지시 내용·보고 메모</label><textarea id="tn" rows="3" style="width:100%">${esc(t.note)}</textarea>
    ${LAB && !isNew ? (() => { const st = taskState(t); return `<div class="desc tk-state s-${st.k}" style="margin-top:8px">상태: <b>${TASK_ST[st.k]}</b>${st.done ? ` · 완료 보고 ${esc(st.done)}` : ''}${t.noPen ? ' · 감점 제외' : (st.k === 'late' || st.k === 'lateDone') && t.due ? ` · ${esc(t.due.slice(0, 7))} 팀 평가 −${TASK_PEN[t.pri] || 2}점` : ''}</div>`; })() : ''}
    ${LAB && can('task.confirm') ? `<label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-weight:500"><input type="checkbox" id="tnp"${t.noPen ? ' checked' : ''} style="width:auto;min-height:0"> 기한을 넘겨도 KPI 감점에서 빼기 (본부장 판단)</label>` : ''}
    ${!isNew ? `<div class="desc tk-from" style="margin-top:8px">${t.from ? `지시: <b>${esc(t.from)}</b>${t.created ? ' · ' + esc(String(t.created).slice(5, 16)) : ''} · ` : ''}${t.who ? `${esc(personName(t.who))} ${taskAck(t) ? `<b class="up">수신 확인 ${esc(taskAck(t).slice(5, 16))}</b>` : '<b class="down">아직 수신 확인 안 함</b>'}` : '담당자 미정'}</div>` : ''}
    ${!isNew && t.log && t.log.length ? `<div class="desc" style="margin-top:8px">기록: ${t.log.slice(-4).map(l => esc(l[0].slice(5, 16) + ' ' + l[1])).join(' · ')}</div>` : ''}
    <div class="btns">${isNew ? '<span></span>' : '<button type="button" class="danger" id="tdel">삭제</button>'}<div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok">${isNew ? '지시하기' : '저장'}</button></div></div>`;
  const fill = () => {
    const d = ORG.depts.find(x => x.id === $('#td').value) || {kpi: [], kind: ''};
    $('#tw').innerHTML = '<option value="">담당 미정</option>' + ORG.people.filter(p => p.dept === d.id).map(p => `<option value="${esc(p.id)}"${p.id === t.who ? ' selected' : ''}>${esc(p.name)} · ${esc(p.role)}</option>`).join('');
    $('#tk').innerHTML = '<option value="">연결 안 함</option>' + d.kpi.map(k => `<option value="${esc(k.id)}"${k.id === t.kpi ? ' selected' : ''}>${esc(k.area)} · ${esc(k.item)} (${k.pts}점)</option>`).join('');
    const pids = ORG.people.filter(p => p.dept === d.id).map(p => p.id);
    const sts = DATA ? DATA.stores.filter(s => s.status === '운영' && (d.kind === '지원' || s.type === d.kind || pids.includes(ORG.assign[s.id]))) : [];
    $('#ts').innerHTML = sts.sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(s => `<option value="${esc(s.id)}"${(t.stores || []).includes(s.id) ? ' selected' : ''}>${esc(s.name)}${ORG.assign[s.id] ? ' · ' + esc(personName(ORG.assign[s.id])) : ''}</option>`).join('');
  };
  fill(); $('#td').onchange = fill;
  const dlg = $('#dlg');
  f.onsubmit = e => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    const title = $('#tt').value.trim(); if (!title) { e.preventDefault(); $('#tt').focus(); return; }
    if (!$('#tdu').value) { e.preventDefault(); $('#tdu').focus(); toast('기한을 정해 주세요 — 기한 날짜로 캘린더에 들어갑니다'); return; }
    const v = {title, dept: $('#td').value, who: $('#tw').value, kpi: $('#tk').value, metric: $('#tm').value, target: $('#tg').value === '' ? null : +$('#tg').value,
      stores: [...$('#ts').selectedOptions].map(o => o.value), due: $('#tdu').value, pri: $('#tp').value, note: $('#tn').value.trim()};
    if ($('#tnp')) v.noPen = $('#tnp').checked;
    mutate(() => {
      if (isNew) { const n = {id: uid('t'), lane: '지시', created: new Date().toLocaleString('sv'), from: `${ME.name} ${ROLE_NAME[ME.role] || ''}`.trim(), fromId: ME.user_id, log: [[new Date().toLocaleString('sv'), '지시']], ...v}; n.base = metricNow(n); ORG.tasks.push(n); }
      else { const o = ORG.tasks.find(x => x.id === t.id); const rebase = o.metric !== v.metric || String(o.stores) !== String(v.stores); Object.assign(o, v); if (rebase) o.base = metricNow(o); }
    });
    toast(isNew ? (v.who ? `업무를 지시했습니다 — ${personName(v.who)}님 화면에 알림이 뜹니다` : '업무를 지시했습니다 — 담당자를 정하면 그 사람에게 알림이 갑니다') : '저장했습니다');
  };
  // 팀원은 메모·보고만, 팀장은 자기 조직 업무만 고칠 수 있다 (서버도 같은 규칙으로 막음)
  const full = can('org.edit') || taskBoss() || (ME.role === 'lead' && t.dept === ME.dept) || isNew;
  if (!full) ['#tt', '#td', '#tw', '#tk', '#tm', '#tg', '#ts', '#tdu', '#tp'].forEach(s => { const e = $(s); if (e) e.disabled = true; });
  const del = $('#tdel');
  if (del && !(can('org.edit') || (ME.role === 'ceo' && t.fromId === ME.user_id) || (ME.role === 'lead' && t.dept === ME.dept))) del.classList.add('hidden');
  if (del) del.onclick = () => { if (confirm('이 업무를 삭제할까요?')) { dlg.close(); mutate(() => { ORG.tasks = ORG.tasks.filter(x => x.id !== t.id); }); } };
  dlg.showModal(); $('#tt').focus();
}

/* ================= 연동 지도 (데이터 연결 탭) ================= */
function renderMap(){
  const rows = [];
  ORG.depts.forEach(d => d.kpi.forEach(k => rows.push({d, k, L: d.kind !== '지원' && isAutoKpi(k) ? ['', 'auto', ...linkOf(k).slice(2)] : linkOf(k)})));
  ORG.depts.filter(d => !d.kpi.length).forEach(d => rows.push({d, k: {item: '(KPI 항목 없음)', pts: '–'}, L: [null, 'plan', '포털 감찰 입력', '감찰 결과를 포털에 입력하면 감찰 수행률(실시 ÷ 계획) 자동 — 항목 확정 필요']}));
  const N = {auto: ['s-auto', '연동됨'], calc: ['s-calc', '입력값 자동'], plan: ['s-plan', '연동 가능'], input: ['s-input', '입력'], audit: ['s-audit', '감찰']};
  const c = k => rows.filter(r => r.L[1] === k).length;
  $('#mapSum').textContent = `KPI ${rows.length}개 · 연동됨 ${c('auto')} · 입력값 자동 ${c('calc')} · 연동 가능 ${c('plan')} · 감찰 ${c('audit')} · 점수 직접 입력 ${c('input')}`;
  $('#mapTbl').innerHTML = `<thead><tr><th class="l">조직</th><th class="l">평가 항목</th><th>배점</th><th class="l">상태</th><th class="l">데이터 출처</th><th class="l">방식</th></tr></thead><tbody>` +
    rows.map(({d, k, L}) => `<tr><td class="l">${esc(d.name)}</td><td class="l">${esc(k.item)}</td><td>${esc(k.pts)}</td><td class="l"><span class="src ${N[L[1]][0]}">${N[L[1]][1]}</span></td><td class="l">${esc(L[2])}</td><td class="l wrap">${esc(L[3])}</td></tr>`).join('') + '</tbody>';
}

/* ================= 갱신 진행 창 ================= */
function drawRefresh(st){
  const steps = st.steps || [], cur = st.state === 'done' ? steps.length : (st.step || 0);
  $('#rfSteps').innerHTML = steps.map(([n, sec], k) => { const c = st.state === 'error' && k === cur ? 'err' : k < cur ? 'ok' : k === cur ? 'run' : 'wait';
    return `<li class="${c}"><span class="ic" aria-hidden="true">${c === 'ok' ? '✓' : c === 'err' ? '!' : ''}</span><span>${esc(n)}</span><span class="t2">${c === 'ok' ? '완료' : c === 'run' ? '받는 중' : c === 'err' ? '실패' : `약 ${sec}초`}</span></li>`; }).join('') || `<li class="run"><span class="ic"></span><span>${esc(st.msg || '준비 중')}</span><span></span></li>`;
  const total = steps.reduce((a, s) => a + s[1], 0) || 1, done = steps.slice(0, cur).reduce((a, s) => a + s[1], 0);
  const el = st.started ? (Date.now() - new Date(st.started.replace(' ', 'T')).getTime()) / 1000 : 0;
  const inStep = Math.max(0, el - done), stepSec = (steps[cur] || [0, 0])[1];
  const doneSec = done + Math.min(inStep, stepSec * 0.95);
  $('#rfFill').style.width = (st.state === 'done' ? 100 : Math.min(99, doneSec / total * 100)) + '%';
  $('#rfEta').textContent = st.state === 'done' ? '완료 — 새 숫자로 바꿉니다' : st.state === 'error' ? (st.msg || '실패') + ' · 자세한 내용은 수집 PC 창의 기록을 확인하세요' :
    `지난 시간 ${Math.floor(el / 60)}분 ${Math.round(el % 60)}초 · 남은 시간 약 ${Math.max(1, Math.ceil((total - doneSec) / 60))}분`;
}
$('#rfClose').onclick = () => $('#dlgRefresh').close();
function skeleton(el, n){ el.innerHTML = Array.from({length: n}, () => `<div class="skcard" aria-hidden="true"><div class="sk" style="width:96px;height:96px;border-radius:50%"></div><div style="display:grid;gap:8px"><div class="sk" style="height:14px;width:70%"></div><div class="sk" style="height:11px;width:90%"></div><div class="sk" style="height:18px;width:40%;border-radius:999px"></div></div></div>`).join(''); }

/* ================= 입력·업로드 ================= */
const DATASETS = [
  {id: 'labor', name: '인건비', who: '데스크오퍼레이션 · 담당 팀', desc: '매장별 월 인건비(급여·4대보험·퇴직충당 포함). 인건비율 = 인건비 ÷ OKPOS 매출 가액(VAT 제외)으로 KPI 점수가 자동 계산됩니다.', cols: [['labor', '인건비(원)']], calc: v => v.ga && v.labor != null ? ['인건비율', pct(v.labor / v.ga)] : null},
  {id: 'hr', name: '인사', who: '데스크오퍼레이션 · 담당 팀', desc: '월말 기준 정원·현원과 이달 입사·퇴사 인원. 퇴사율·결원율로 인력 KPI가 자동 계산됩니다.', cols: [['quota', '정원'], ['staff', '현원'], ['hired', '입사'], ['left', '직원 퇴사'], ['mgrLeft', '매니저 퇴사']], calc: v => v.quota ? ['결원율', pct(Math.max(0, v.quota - (v.staff || 0)) / v.quota)] : null},
  {id: 'attend', name: '근태', who: '데스크오퍼레이션 · 담당 팀', desc: '이달 지각·결근·근무표 미준수 건수(근태표 취합 결과).', cols: [['late', '지각'], ['absent', '결근'], ['schedule', '근무표 미준수']]},
  {id: 'voc', name: 'VOC', who: '담당 팀', desc: '이달 고객 불만 접수 건수와 처리 완료 건수(배달앱 리뷰·고객센터 포함).', cols: [['voc', '불만 건수'], ['vocDone', '처리 건수']], calc: v => v.voc ? ['처리율', pct((v.vocDone || 0) / v.voc)] : null},
  {id: 'facility', name: '시설 A/S', who: '담당 팀 · 데스크오퍼레이션', desc: '이달 A/S 요청 건수와 기한 안에 처리한 건수.', cols: [['asReq', 'A/S 요청'], ['asDone', '기한 내 처리']], calc: v => v.asReq ? ['처리율', pct((v.asDone || 0) / v.asReq)] : null},
  {id: 'loss', name: '로스·폐기', who: '담당 팀', desc: '이달 폐기·로스 금액(원가 기준).', cols: [['loss', '폐기 금액(원)']], calc: v => v.ga && v.loss != null ? ['매출 대비', pct(v.loss / v.ga)] : null},
  {id: 'promo', name: '프로모션·LSM', who: '담당 팀', desc: '이달 본사 프로모션 참여 여부(참여 1, 미참여 0)와 LSM(지역 마케팅) 실행 건수.', cols: [['promo', '프로모션 참여(1/0)'], ['lsm', 'LSM 실행 건수']]},
  {id: 'audit', name: 'QSC·감찰', who: '운영감찰교육팀', desc: '이달 매장별 QSC 점수·감찰 점수(각 100점)와 감찰 횟수. QSC 점수·점검 횟수는 ‘QSC 점검’ 탭에서 제출하면 자동으로 채워집니다(포털 밖에서 한 점검만 직접 넣으세요). 해당 매장 담당 팀의 QSC·감찰 KPI가 자동 계산됩니다.', cols: [['qsc', 'QSC 점수'], ['qscN', 'QSC 점검 횟수'], ['audit', '감찰 점수'], ['visits', '감찰 횟수']], calc: v => v.qsc != null ? ['등급·배수', (g => `${g[1]} ×${v.qscMult != null ? +(+v.qscMult).toFixed(2) : g[2]}`)(qGrade(+v.qsc))] : null},
  {id: 'ar', name: '미수금', type: '가맹', who: '데스크오퍼레이션 · 가맹운영팀', desc: '가맹점별 월말 미수 잔액과 이달 회수액(회계 프로그램 엑셀을 그대로 올려도 됩니다).', cols: [['arBal', '미수 잔액(원)'], ['arCol', '이달 회수액(원)']], calc: v => (v.arBal || v.arCol) ? ['회수율', pct((v.arCol || 0) / ((v.arBal || 0) + (v.arCol || 0)))] : null},
];
const TEAM_DS = ['labor', 'hr', 'attend', 'voc', 'facility', 'loss', 'promo', 'ar'], DESK_DS = ['labor', 'hr', 'attend', 'facility', 'ar'];
function inTeam(s){   // 서버 portal_store_team 과 같은 규칙 (직영 조직은 직영 매장만, 가맹 조직은 가맹 매장만)
  const a = ORG.assign[s.id], md = ORG.depts.find(x => x.id === ME.dept);
  if (!['lead', 'staff'].includes(ME.role) || !md) return false;
  if (['직영', '가맹'].includes(md.kind) && s.type !== md.kind) return false;
  if (ME.role === 'lead') { const mine = ORG.people.filter(p => p.dept === ME.dept).map(p => p.id), d = ORG.depts.find(x => x.id === ME.dept);
    return a ? mine.includes(a) : !!d && s.type === d.kind; }
  if (ME.role === 'staff') return a === ME.person;
  return false;
}
const canInput = (ds, s) => can('org.edit') || (ME.special === 'desk' && DESK_DS.includes(ds)) || (ME.special === 'audit' && ds === 'audit') || (TEAM_DS.includes(ds) && ['lead', 'staff'].includes(ME.role) && inTeam(s));
let inDs = null, inMonth = null;
const inDsList = () => DATASETS.filter(d => DATA && DATA.stores.some(s => (!d.type || s.type === d.type) && canInput(d.id, s)));
function renderInputs(){
  if (!DATA) { $('#inTbl').innerHTML = '<tr><td class="hint">매장 데이터를 불러오는 중입니다.</td></tr>'; return; }
  const list = inDsList();
  if (!list.length) { $('#inTbl').innerHTML = '<tr><td class="hint l">입력할 수 있는 항목이 없습니다. 계정에 조직 담당자가 연결돼 있는지 관리자에게 확인하세요.</td></tr>'; return; }
  if (!list.some(d => d.id === inDs)) inDs = list[0].id;
  $('#inDs').innerHTML = list.map(d => `<button type="button" data-v="${d.id}" class="${d.id === inDs ? 'on' : ''}">${esc(d.name)}</button>`).join('');
  $('#inDs').querySelectorAll('button').forEach(b => b.onclick = () => { inDs = b.dataset.v; renderInputs(); });
  const mm = $('#inMonth');
  if (mm.options.length !== DATA.months.length) { mm.innerHTML = DATA.months.slice().reverse().map(m => `<option>${m}</option>`).join(''); mm.value = inMonth || DATA.cur; }
  inMonth = mm.value;
  const D = DATASETS.find(d => d.id === inDs), q = $('#inQ').value.trim();
  const rows = DATA.stores.filter(s => s.status === '운영' && (!D.type || s.type === D.type) && (!q || s.name.includes(q))).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'ko'));
  const vals = ((INPUTS[inDs] || {})[inMonth]) || {};
  const done = rows.filter(s => vals[s.id]).length;
  $('#inTitle').textContent = `${D.name} · ${inMonth}`;
  $('#inDesc').textContent = `${D.desc} 입력 담당: ${D.who}.`;
  $('#inHint').textContent = `${rows.length}곳 중 ${done}곳 입력됨`;
  const ed = s => canInput(inDs, s);
  $('#inTbl').innerHTML = `<thead><tr><th class="l">매장</th><th class="l">담당</th>${D.cols.map(c => `<th>${esc(c[1])}</th>`).join('')}${D.calc ? '<th>계산</th>' : ''}</tr></thead><tbody>` +
    rows.map(s => { const v = vals[s.id] || {}, ga = (s.sales[inMonth] || [])[2] || 0, c = D.calc ? D.calc({...v, ga}) : null;
      return `<tr data-id="${esc(s.id)}"><td class="l">${esc(s.name)} <span class="tag ${s.type === '직영' ? 'd' : 'f'}">${s.type === '직영' ? '직' : '가'}</span></td><td class="l">${esc(personName(ORG.assign[s.id])) || '<span class="hint">미배정</span>'}</td>` +
        D.cols.map(([k, n]) => `<td><input type="number" inputmode="decimal" data-k="${k}" value="${v[k] ?? ''}" aria-label="${esc(s.name)} ${esc(n)}" ${ed(s) ? '' : 'disabled'}></td>`).join('') +
        (D.calc ? `<td class="hint">${c ? esc(c[0]) + ' ' + esc(c[1]) : '–'}</td>` : '') + '</tr>'; }).join('') + '</tbody>';
  $('#inTbl').querySelectorAll('input').forEach(i => i.onchange = () => queueInput(i.closest('tr').dataset.id, i.dataset.k, i.value));
}
$('#inMonth').onchange = () => { inMonth = $('#inMonth').value; renderInputs(); };
$('#inQ').oninput = () => renderInputs();
let inQueue = {}, inTimer = null;
function queueInput(sid, k, raw){
  const ds = inDs, m = inMonth, cur = {...(((INPUTS[ds] || {})[m] || {})[sid] || {})};
  if (raw === '' || raw == null) delete cur[k]; else cur[k] = +raw;
  ((INPUTS[ds] = INPUTS[ds] || {})[m] = INPUTS[ds][m] || {})[sid] = cur;
  ((inQueue[ds + '|' + m] = inQueue[ds + '|' + m] || {})[sid] = cur);
  $('#inSaved').textContent = '저장 대기…';
  clearTimeout(inTimer); inTimer = setTimeout(flushInputs, 600);
}
async function flushInputs(){
  const q = inQueue; inQueue = {};
  try {
    for (const [key, rows] of Object.entries(q)) { const [ds, m] = key.split('|'); const r = await rpc('portal_save_inputs', {p_ds: ds, p_month: m, p_rows: rows}); if (r.denied) toast(`권한이 없는 매장 ${r.denied}곳은 저장하지 않았습니다`); }
    $('#inSaved').textContent = '저장됨 ' + new Date().toTimeString().slice(0, 5);
    if (tab === 'input') renderInputs();
  } catch (e) { $('#inSaved').textContent = '저장 실패 — ' + e.message; }
}
// 엑셀 양식: 내가 넣을 수 있는 매장만, 지금 값을 채워서
$('#inTpl').onclick = () => {
  const D = DATASETS.find(d => d.id === inDs); if (!D) return;
  const vals = ((INPUTS[inDs] || {})[inMonth]) || {};
  const rows = DATA.stores.filter(s => s.status === '운영' && (!D.type || s.type === D.type) && canInput(inDs, s));
  const aoa = [['매장ID', '구분', '매장명', ...D.cols.map(c => c[1])], ...rows.map(s => [s.id, s.type, s.name, ...D.cols.map(([k]) => (vals[s.id] || {})[k] ?? '')])];
  const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{wch: 14}, {wch: 6}, {wch: 22}, ...D.cols.map(() => ({wch: 16}))];
  XLSX.utils.book_append_sheet(wb, ws, D.name.replace(/[\\/?*[\]:]/g, ''));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['작성 방법'], [D.desc], ['매장ID·매장명은 고치지 말고 숫자 칸만 채워 주세요. 빈 칸은 저장하지 않습니다(이미 있는 값은 그대로).'], [`대상 월: ${inMonth}`]]), '설명');
  XLSX.writeFile(wb, `운영본부_${D.name.replace(/[\\/?*[\]:·]/g, '')}_${inMonth}.xlsx`);
};
const nameKey = n => String(n || '').replace(/\(직\)|생활맥주|[()\s]/g, '').replace(/점$/, '').toLowerCase();
$('#inFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const D = DATASETS.find(d => d.id === inDs);
  let aoa;
  try { const wb = XLSX.read(await f.arrayBuffer()); aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header: 1, defval: ''}); }
  catch (err) { toast('엑셀을 읽지 못했습니다: ' + err.message); return; }
  const hi = aoa.findIndex(r => r.some(c => /매장ID|매장명|매장/.test(String(c))));
  if (hi < 0) { toast('첫 줄에 매장ID 또는 매장명 칸이 있어야 합니다'); return; }
  const head = aoa[hi].map(c => String(c).trim());
  const idC = head.findIndex(h => h === '매장ID'), nmC = head.findIndex(h => /매장명|^매장$/.test(h));
  const colIdx = D.cols.map(([k, n]) => [k, head.findIndex(h => h === n || h === k || h.replace(/\(.*\)/, '') === n.replace(/\(.*\)/, ''))]).filter(([, i]) => i >= 0);
  if (!colIdx.length) { toast(`‘${D.name}’ 항목 칸(${D.cols.map(c => c[1]).join(', ')})을 찾지 못했습니다`); return; }
  const byId = Object.fromEntries(DATA.stores.map(s => [s.id, s])), byName = Object.fromEntries(DATA.stores.map(s => [nameKey(s.name), s]));
  const ok = {}, unknown = [], denied = [];
  for (const r of aoa.slice(hi + 1)) {
    const s = (idC >= 0 && byId[String(r[idC]).trim()]) || (nmC >= 0 && byName[nameKey(r[nmC])]);
    const label = String((nmC >= 0 ? r[nmC] : r[idC]) || '').trim();
    if (!label && !s) continue;
    if (!s) { unknown.push(label); continue; }
    if (!canInput(inDs, s)) { denied.push(s.name); continue; }
    const cur = {...(((INPUTS[inDs] || {})[inMonth] || {})[s.id] || {})};
    let any = false;
    colIdx.forEach(([k, i]) => { const v = String(r[i]).replace(/[,\s원]/g, ''); if (v !== '' && isFinite(+v)) { cur[k] = +v; any = true; } });
    if (any) ok[s.id] = cur;
  }
  const n = Object.keys(ok).length;
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>엑셀 올리기 확인</h3><p>${esc(D.name)} · ${esc(inMonth)} · <b>${n}곳</b> 값을 저장합니다.</p>
    ${unknown.length ? `<p class="desc">매장을 찾지 못한 줄 ${unknown.length}개: ${esc(unknown.slice(0, 8).join(', '))}${unknown.length > 8 ? ' …' : ''}</p>` : ''}
    ${denied.length ? `<p class="desc">권한이 없어 건너뛰는 매장 ${denied.length}곳: ${esc(denied.slice(0, 8).join(', '))}${denied.length > 8 ? ' …' : ''}</p>` : ''}
    <div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok" ${n ? '' : 'disabled'}>${n}곳 저장</button></div></div>`;
  fm.onsubmit = ev => { if (ev.submitter && ev.submitter.value === 'cancel') return;
    Object.entries(ok).forEach(([sid, v]) => { ((INPUTS[inDs] = INPUTS[inDs] || {})[inMonth] = INPUTS[inDs][inMonth] || {})[sid] = v; ((inQueue[inDs + '|' + inMonth] = inQueue[inDs + '|' + inMonth] || {})[sid] = v); });
    flushInputs(); toast(`${n}곳을 저장합니다`); };
  $('#dlg').showModal();
};

/* ================= 보고서 ================= */
let repSel = null;
const kst = s => new Date(s).toLocaleString('sv').slice(0, 16);   // 서버 시각(UTC) → 이 PC 시각
function md(src){   // 보고서 마크다운 → HTML (제목·목록·표·인용·굵게만)
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const L = String(src || '').split('\n'), out = []; let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (/^\s*\|/.test(l)) { const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) rows.push(L[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const body = rows.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
      out.push(`<table class="tbl"><thead><tr>${cells(body[0]).map(c => `<th class="l">${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map(r => `<tr>${cells(r).map(c => `<td class="l">${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue; }
    if (/^\s*[-*] /.test(l)) { const items = []; while (i < L.length && /^\s*[-*] /.test(L[i])) { const ind = L[i].match(/^\s*/)[0].length; items.push(`<li${ind ? ' class="sub"' : ''}>${inline(L[i].replace(/^\s*[-*] /, ''))}</li>`); i++; } out.push(`<ul>${items.join('')}</ul>`); continue; }
    const h = l.match(/^(#{1,3}) (.*)/);
    if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
    else if (/^> /.test(l)) out.push(`<blockquote>${inline(l.slice(2))}</blockquote>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
    i++;
  }
  return out.join('');
}
async function renderReports(){
  $('#repMake').classList.toggle('hidden', !can('report.make'));
  if (!$('#repDate').value) $('#repDate').value = today();
  if (can('report.make') && !$('#repAi').dataset.done) {
    $('#repAi').dataset.done = 1;
    callFn('portal-report', {action: 'status'}).then(s => { $('#repAi').textContent = s.ai ? `AI 작성 사용 중 (${s.model}) — 대시보드 숫자만 근거로 씁니다.` : 'AI 키가 아직 등록되지 않아 정해진 틀로 작성됩니다. 슈퍼베이스 Edge Functions 비밀값에 ANTHROPIC_API_KEY를 넣으면 AI가 문장을 씁니다.'; })
      .catch(() => { $('#repAi').textContent = ''; });
  }
  let list = [];
  try { list = await selAll('portal_reports', 'date, model, auto, created_at', b => b.order('date', {ascending: false})); } catch (e) { $('#repList').innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
  $('#repList').innerHTML = list.map(r => `<button type="button" class="rep-item ${r.date === repSel ? 'on' : ''}" data-d="${esc(r.date)}"><b>${esc(r.date)}</b><span class="hint">${r.auto ? '자동 · ' : ''}${esc(r.model || '')} · ${esc(kst(r.created_at).slice(11, 16))}</span></button>`).join('') || '<p class="hint">아직 만든 보고서가 없습니다.</p>';
  $('#repList').querySelectorAll('.rep-item').forEach(b => b.onclick = () => showReport(b.dataset.d));
  if (!repSel && list[0]) showReport(list[0].date);
}
async function showReport(d){
  repSel = d;
  document.querySelectorAll('.rep-item').forEach(b => b.classList.toggle('on', b.dataset.d === d));
  $('#repBody').innerHTML = '<div class="sk" style="height:18px;width:60%;margin:8px 0"></div><div class="sk" style="height:12px;width:90%;margin:8px 0"></div><div class="sk" style="height:12px;width:80%;margin:8px 0"></div>';
  const {data, error} = await SBC.from('portal_reports').select('*').eq('date', d).maybeSingle();
  if (error || !data) { $('#repBody').innerHTML = `<p class="hint">${esc(error ? error.message : '보고서가 없습니다')}</p>`; return; }
  $('#repTitle').textContent = `${d} 일일 보고`;
  $('#repBody').innerHTML = md(data.body) + `<p class="hint rep-meta">작성 ${esc(kst(data.created_at))} · ${esc(data.model || '')}${data.auto ? ' · 매일 자동' : ''}</p>`;
  $('#repBody').dataset.raw = data.body;
  if (window.VISITS) window.VISITS.reportMd(d).then(m => { if (repSel !== d) return; $('#repBody').querySelector('.rep-meta').insertAdjacentHTML('beforebegin', `<div class="rep-visit">${md(m)}</div>`); $('#repBody').dataset.raw = data.body + '\n\n' + m; }).catch(() => {});
}
$('#repGo').onclick = async () => {
  const d = $('#repDate').value || today();
  const teams = DATA ? ORG.depts.map(x => { const T = scoreTeam(x, DATA.cur); return {id: x.id, total: T.total, grade: T.total != null ? grade(T.total)[1] : null, missing: T.missing}; }) : [];
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>보고서 만드는 중</h3><div role="status" aria-live="polite"><ul class="steps"><li class="ok"><span class="ic">✓</span><span>대시보드 숫자 모으기</span><span class="t2">완료</span></li><li class="run"><span class="ic"></span><span>보고서 쓰기 (AI는 30초~1분)</span><span class="t2">쓰는 중</span></li></ul></div><p class="desc" style="margin-top:12px">창을 닫아도 계속 만들어집니다.</p><div class="btns"><span></span><button value="x" class="ghost">닫기</button></div>`;
  fm.onsubmit = null; $('#dlg').showModal();
  try { const r = await callFn('portal-report', {date: d, teams}); $('#dlg').close(); toast(r.note ? `보고서를 만들었습니다 (${r.note} — 정해진 틀로 작성)` : '보고서를 만들었습니다'); repSel = d; renderReports(); showReport(d); }
  catch (e) { $('#dlg').close(); toast('보고서를 만들지 못했습니다: ' + e.message); }
};
$('#repCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#repBody').dataset.raw || $('#repBody').innerText); toast('복사했습니다 (메신저·메일에 붙여넣기)'); } catch (e) { toast('복사하지 못했습니다'); } };
$('#repPrint').onclick = () => { document.body.classList.add('print-report'); window.print(); setTimeout(() => document.body.classList.remove('print-report'), 500); };

/* ================= QSC 점검 (매장 현장, DBO 점검표) ================= */
let QCL = null, QRULE = {grades: [[95, 'S', 1.2], [90, 'A', 1.1], [80, 'B', 1.0], [70, 'C', 0.9], [0, 'D', 0.8]], criticalCap: false, criticalGrade: 'D'};
let QROWS = [], qMonthSel = null, QCUR = null, qTimer = null, qBusy = Promise.resolve();
const PHOTO_URL = {};
const kstMonth = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
const qItems = () => QCL ? QCL.parts.flatMap(p => p.subs.flatMap(s => s.items.map(it => ({...it, part: p.name, critical: !!p.critical})))) : [];
const qMax = it => Math.max(...it.o.map(o => o[1]));
const qGrade = p100 => QRULE.grades.find(g => p100 >= g[0]) || QRULE.grades[QRULE.grades.length - 1];
const qCanStore = s => can('qsc.do') && (['admin', 'head'].includes(ME.role) || ME.special === 'audit' || inTeam(s));
const qStore = id => (DATA && DATA.stores.find(s => s.id === id)) || {id, name: id, type: ''};
const typeTag = s => s.type ? `<span class="tag ${s.type === '직영' ? 'd' : 'f'}">${s.type === '직영' ? '직' : '가'}</span>` : '';
function qScore(ans){   // 서버 portal_qsc_score 와 같은 계산 (화면 즉시 표시용, 저장은 서버가 다시 계산)
  let tot = 0, mx = 0, done = 0, n = 0, crit = false; const parts = {};
  for (const it of qItems()) {
    if (!it.o) continue;
    const m = qMax(it), P = parts[it.part] = parts[it.part] || {s: 0, m: 0}; n++; mx += m; P.m += m;
    const a = ans[it.id];
    if (a && typeof a.v === 'number' && it.o[a.v]) { const p = it.o[a.v][1]; tot += p; P.s += p; done++; if (it.critical && p < m) crit = true; }
  }
  const sc = Math.max(0, tot), pc = mx ? sc * 100 / mx : 0;
  let g = qGrade(pc);
  if (crit && QRULE.criticalCap) g = QRULE.grades.find(x => x[1] === QRULE.criticalGrade) || g;
  return {score: sc, max: mx, pct: pc, done, n, crit, parts, grade: g[1], mult: g[2]};
}
async function renderQsc(){
  if (QCUR) return;
  if (!DATA || !QCL) { $('#qTbl').innerHTML = '<tr><td class="hint l">불러오는 중…</td></tr>'; return; }
  const mm = $('#qMonth'), months = [...new Set([...DATA.months, kstMonth()])].sort();
  if (mm.options.length !== months.length) { mm.innerHTML = months.slice().reverse().map(m => `<option>${m}</option>`).join(''); mm.value = qMonthSel || kstMonth(); }
  qMonthSel = mm.value;
  $('#qNew').classList.toggle('hidden', !can('qsc.do'));
  $('#qRuleEdit').classList.toggle('hidden', !can('qsc.rule'));
  try { QROWS = await selAll('portal_qsc', 'id, store_id, month, status, score, max_score, grade, mult, critical_fail, inspector, inspector_name, answered, total, updated_at, submitted_at',
    b => b.eq('month', qMonthSel).neq('status', 'cancelled').order('updated_at', {ascending: false})); }
  catch (e) { $('#qTbl').innerHTML = `<tr><td class="hint l">${esc(e.message)}</td></tr>`; return; }
  const type = $('#qType').value, q = $('#qQ').value.trim();
  const okS = s => (!type || s.type === type) && (!q || s.name.includes(q));
  const rows = QROWS.filter(r => okS(qStore(r.store_id)));
  const sub = rows.filter(r => r.status === 'submitted'), done = new Set(sub.map(r => r.store_id));
  const scope = DATA.stores.filter(s => s.status === '운영' && okS(s) && (can('view.all') || inTeam(s)));
  const todo = scope.filter(s => !done.has(s.id));
  const avg = sub.length ? sub.reduce((a, r) => a + r.score * 100 / r.max_score, 0) / sub.length : null;
  const conv = sub.length ? sub.reduce((a, r) => a + Math.min(1, r.score / r.max_score * r.mult), 0) / sub.length : null;
  const card = (lab, val, s2) => `<div class="kpi"><div class="lab">${lab}</div><div class="val">${val}</div><div class="sub">${s2}</div></div>`;
  $('#qKpis').innerHTML = card('제출한 점검', `${sub.length}건`, `매장 ${done.size}곳 · 작성 중 ${rows.length - sub.length}건`) +
    card('평균 점수', avg == null ? '–' : avg.toFixed(1), avg == null ? '제출된 점검 없음' : `<span class="gr g-${qGrade(avg)[1]}">${qGrade(avg)[1]} 등급 수준</span>`) +
    card('KPI 환산 (점수×배수)', conv == null ? '–' : pct(conv), '팀 평가 QSC 항목에 들어가는 값') +
    card('중대사항 미준수', `${sub.filter(r => r.critical_fail).length}곳`, '보건증·유통기한·원산지·보관온도') +
    card('미점검 매장', `${todo.length}곳`, `대상 ${scope.length}곳 중`);
  $('#qHint').textContent = `${qMonthSel} · ${QCL.name} (${qItems().filter(i => i.o).length}문항·100점)`;
  $('#qTbl').innerHTML = `<thead><tr><th class="l">일시</th><th class="l">매장</th><th class="l">점검자</th><th>점수</th><th>등급·배수</th><th>중대사항</th><th>진행</th><th class="l">상태</th></tr></thead><tbody>` +
    (rows.map(r => { const s = qStore(r.store_id);
      return `<tr class="click" data-id="${esc(r.id)}" tabindex="0"><td class="l">${esc(kst(r.submitted_at || r.updated_at).slice(5))}</td><td class="l">${esc(s.name)} ${typeTag(s)}</td><td class="l">${esc(r.inspector_name || '')}</td>
        <td><b>${r.score == null ? '–' : +r.score}</b><span class="hint">/${+r.max_score || 100}</span></td><td>${r.grade ? `<span class="gr g-${esc(r.grade)}">${esc(r.grade)} ×${+r.mult}</span>` : '–'}</td>
        <td>${r.critical_fail ? '<span class="tag crit">미준수</span>' : '<span class="hint">–</span>'}</td><td>${r.answered || 0}/${r.total || 32}</td>
        <td class="l">${r.status === 'submitted' ? '<span class="tag">제출</span>' : '<span class="tag warn">작성 중</span>'}</td></tr>`; }).join('') ||
      `<tr><td colspan="8" class="hint l">${qMonthSel} 점검 기록이 없습니다.${can('qsc.do') ? ' 오른쪽 미점검 매장을 누르거나 ‘+ 점검 시작’으로 시작하세요.' : ''}</td></tr>`) + '</tbody>';
  $('#qTbl').querySelectorAll('tr[data-id]').forEach(tr => { tr.onclick = () => openQsc(tr.dataset.id); tr.onkeydown = e => { if (e.key === 'Enter') openQsc(tr.dataset.id); }; });
  $('#qTodoN').textContent = `${todo.length}곳`;
  $('#qTodo').innerHTML = todo.slice(0, 200).map(s => `<button type="button" class="q-chip" data-id="${esc(s.id)}" ${qCanStore(s) && qMonthSel === kstMonth() ? '' : 'disabled'}><span>${esc(s.name)}${typeTag(s)}</span><small>${esc(personName(ORG.assign[s.id]) || '미배정')}</small></button>`).join('') || '<p class="hint">모든 매장을 점검했습니다.</p>';
  $('#qTodo').querySelectorAll('.q-chip').forEach(b => b.onclick = () => startQsc(b.dataset.id));
  const G = QRULE.grades;
  $('#qRule').innerHTML = `<thead><tr><th class="l">등급</th><th>점수 구간</th><th>배수</th></tr></thead><tbody>` +
    G.map((g, i) => `<tr><td class="l"><span class="gr g-${esc(g[1])}">${esc(g[1])}</span></td><td>${g[0]}점 이상${i ? ` ~ ${G[i - 1][0]}점 미만` : ''}</td><td><b>×${g[2]}</b></td></tr>`).join('') +
    `<tr><td class="l" colspan="3" style="white-space:normal"><span class="hint">중대사항(법적사항) 미준수 시: ${QRULE.criticalCap ? `<b>${esc(QRULE.criticalGrade)}등급으로 고정</b>` : '점수대로 (등급 고정 안 함)'} · 기준을 바꾸면 이후 제출부터 적용됩니다.</span></td></tr></tbody>`;
}
$('#qMonth').onchange = () => { qMonthSel = $('#qMonth').value; renderQsc(); };
$('#qType').onchange = () => renderQsc();
$('#qQ').oninput = () => { clearTimeout($('#qQ')._t); $('#qQ')._t = setTimeout(renderQsc, 250); };
$('#qNew').onclick = () => {
  const list = DATA.stores.filter(s => s.status === '운영' && qCanStore(s)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>점검할 매장</h3><input type="search" id="qPickQ" placeholder="매장명 검색" aria-label="매장명 검색"><div class="q-pick" id="qPick"></div><div class="btns"><span></span><button value="x" class="ghost">닫기</button></div>`;
  const draw = () => { const q = $('#qPickQ').value.trim(), last = Object.fromEntries(QROWS.filter(r => r.status === 'submitted').map(r => [r.store_id, r]));
    $('#qPick').innerHTML = list.filter(s => !q || s.name.includes(q)).map(s => `<button type="button" class="q-chip" data-id="${esc(s.id)}"><span>${esc(s.name)}${typeTag(s)}</span><small>${last[s.id] ? `이달 ${+last[s.id].score}점` : '이달 미점검'}</small></button>`).join('') || '<p class="hint">점검할 수 있는 매장이 없습니다.</p>';
    $('#qPick').querySelectorAll('.q-chip').forEach(b => b.onclick = () => { $('#dlg').close(); startQsc(b.dataset.id); }); };
  $('#qPickQ').oninput = draw; fm.onsubmit = null; draw(); $('#dlg').showModal(); $('#qPickQ').focus();
};
async function startQsc(sid){
  const mine = QROWS.find(r => r.store_id === sid && r.status === 'draft' && r.inspector === ME.user_id);
  if (mine) return openQsc(mine.id);
  // 매장만 눌렀을 때는 저장하지 않고, 첫 답을 고르면 그때 점검 기록을 만든다 (빈 기록 방지)
  QCUR = {id: null, store_id: sid, status: 'draft', answers: {}, comment: '', ed: true, inspector: ME.user_id, inspector_name: ME.name, updated_at: new Date().toISOString()};
  $('#qList').classList.add('hidden'); $('#qForm').classList.remove('hidden');
  renderQForm(); window.scrollTo(0, 0);
}
async function openQsc(id){
  const {data, error} = await SBC.from('portal_qsc').select('*').eq('id', id).maybeSingle();
  if (error || !data) { toast('점검을 불러오지 못했습니다'); return; }
  const head = can('qsc.rule');
  QCUR = {...data, answers: data.answers || {}, ed: data.status !== 'cancelled' && ((data.status === 'draft' && data.inspector === ME.user_id) || head)};
  $('#qList').classList.add('hidden'); $('#qForm').classList.remove('hidden');
  renderQForm(); window.scrollTo(0, 0);
}
function closeQsc(){ clearTimeout(qTimer); QCUR = null; $('#qForm').classList.add('hidden'); $('#qForm').innerHTML = ''; $('#qList').classList.remove('hidden'); renderQsc(); }
function qItemHtml(it, a, ed){
  const m = qMax(it);
  return `<div class="q-it ${a.v == null ? 'todo' : ''}" data-id="${it.id}">
    <div class="q-q"><b>${esc(it.t)}</b>${it.h ? `<div class="hint">${esc(it.h)}</div>` : ''}</div>
    <div class="q-opts" role="radiogroup" aria-label="${esc(it.t)}">${it.o.map((o, i) => `<button type="button" role="radio" aria-checked="${a.v === i}" data-i="${i}" class="${a.v === i ? 'on' + (o[1] < m ? ' bad' : '') : ''}" ${ed ? '' : 'disabled'}>${esc(o[0])}<small>${o[1] > 0 ? '+' : ''}${o[1]}</small></button>`).join('')}</div>
    <div class="q-extra"><input type="text" class="q-memo" placeholder="메모 (선택)" value="${esc(a.m || '')}" aria-label="${esc(it.t)} 메모" ${ed ? '' : 'disabled'}>
      ${ed ? `<label class="btn-like ghost-like q-cam">사진 추가<input type="file" accept="image/*" multiple class="hidden"></label>` : ''}</div>
    <div class="q-photos">${(a.ph || []).map(p => `<figure data-p="${esc(p)}"><img alt="${esc(it.t)} 사진" data-src="${esc(p)}">${ed ? '<button type="button" class="q-x" aria-label="사진 지우기">×</button>' : ''}</figure>`).join('')}</div></div>`;
}
function renderQForm(){
  const Q = QCUR, s = qStore(Q.store_id), ed = Q.ed;
  const H = [`<div class="card q-head"><button type="button" class="ghost" id="qBack">← 목록</button>
    <div class="q-title"><h3>${esc(s.name)} ${typeTag(s)}</h3><div class="hint">${esc(QCL.name)} · 점검자 ${esc(Q.inspector_name || '')} · ${Q.status === 'submitted' ? '제출 ' + esc(kst(Q.submitted_at)) : '작성 중 (자동 저장)'}${Q.status === 'submitted' && ed ? ' · <b>본부장 수정 모드</b>' : ''}</div></div>
    <div class="q-score" id="qScoreBox"></div></div>`];
  for (const p of QCL.parts) {
    const items = p.subs.flatMap(sb => sb.items).filter(it => it.o);
    if (!items.length) continue;
    H.push(`<div class="card q-part"><div class="card-h"><h3>${esc(p.name)}${p.critical ? ' <span class="tag crit">중대사항</span>' : ''}</h3><span class="q-pp" data-part="${esc(p.name)}"></span></div>`);
    for (const sb of p.subs) { const its = sb.items.filter(it => it.o); if (!its.length) continue;
      H.push(`<div class="q-sub">${esc(sb.name)}</div>` + its.map(it => qItemHtml(it, Q.answers[it.id] || {}, ed)).join('')); }
    H.push('</div>');
  }
  H.push(`<div class="card"><h3>의견</h3><p class="desc">특이사항 발생, 점주 미팅, 지도 내용</p><textarea id="qComment" rows="4" ${ed ? '' : 'disabled'} aria-label="의견">${esc(Q.comment || '')}</textarea></div>`);
  H.push(`<div class="q-bar"><span id="qBarScore"></span><span class="hint" id="qSaved">${Q.status === 'draft' ? '변경하면 자동 저장됩니다' : ''}</span><span class="q-bar-btns">
    ${Q.status === 'draft' && ed ? '<button type="button" class="ghost" id="qDel">점검 지우기</button><button type="button" id="qSubmit">제출</button>' : ''}
    ${Q.status === 'submitted' && can('qsc.rule') ? '<button type="button" class="ghost" id="qCancel">점검 취소</button>' : ''}
    <button type="button" class="ghost" id="qPrint">인쇄</button></span></div>`);
  $('#qForm').innerHTML = H.join('');
  $('#qBack').onclick = async () => { await qFlushNow(); closeQsc(); };
  $('#qPrint').onclick = () => { document.body.classList.add('print-qsc'); window.print(); setTimeout(() => document.body.classList.remove('print-qsc'), 500); };
  if ($('#qSubmit')) $('#qSubmit').onclick = qSubmit;
  if ($('#qDel')) $('#qDel').onclick = qDelete;
  if ($('#qCancel')) $('#qCancel').onclick = qCancelSubmitted;
  $('#qComment').oninput = () => { Q.comment = $('#qComment').value; qQueue(); };
  $('#qForm').querySelectorAll('.q-it').forEach(bindQItem);
  qScoreUI(); qLoadPhotos();
}
function bindQItem(box){
  const Q = QCUR, id = box.dataset.id, it = qItems().find(x => x.id === id);
  box.querySelectorAll('.q-opts button').forEach(b => b.onclick = () => {
    const a = Q.answers[id] = {...(Q.answers[id] || {}), v: +b.dataset.i};
    box.querySelectorAll('.q-opts button').forEach(x => { const on = +x.dataset.i === a.v; x.classList.toggle('on', on); x.classList.toggle('bad', on && it.o[a.v][1] < qMax(it)); x.setAttribute('aria-checked', on); });
    box.classList.remove('todo'); qScoreUI(); qQueue();
  });
  const memo = box.querySelector('.q-memo');
  if (memo) memo.oninput = () => { Q.answers[id] = {...(Q.answers[id] || {}), m: memo.value}; qQueue(); };
  const file = box.querySelector('input[type=file]');
  if (file) file.onchange = async () => {
    const files = [...file.files]; file.value = '';
    if (!Q.id) { await qFlushNow(); if (!Q.id) { Q.answers[id] = {...(Q.answers[id] || {})}; await qFlushNow(); } }
    if (!Q.id) { toast('점검 기록을 먼저 저장하지 못했습니다'); return; }
    for (const f of files) {
      const path = `${Q.id}/${id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
      $('#qSaved').textContent = '사진 올리는 중…';
      try {
        const blob = await shrink(f);
        const {error} = await SBC.storage.from('portal-qsc').upload(path, blob, {contentType: 'image/jpeg', upsert: false});
        if (error) throw new Error(error.message);
        const a = Q.answers[id] = {...(Q.answers[id] || {})}; a.ph = [...(a.ph || []), path];
        box.querySelector('.q-photos').insertAdjacentHTML('beforeend', `<figure data-p="${esc(path)}"><img alt="${esc(it.t)} 사진" data-src="${esc(path)}"><button type="button" class="q-x" aria-label="사진 지우기">×</button></figure>`);
        bindPhotoX(box); await qFlushNow(); qLoadPhotos();
      } catch (e) { toast('사진을 올리지 못했습니다: ' + e.message); $('#qSaved').textContent = ''; }
    }
  };
  bindPhotoX(box);
}
function bindPhotoX(box){
  const Q = QCUR, id = box.dataset.id;
  box.querySelectorAll('.q-x').forEach(x => x.onclick = async () => {
    const fig = x.closest('figure'), p = fig.dataset.p;
    const a = Q.answers[id] = {...(Q.answers[id] || {})}; a.ph = (a.ph || []).filter(z => z !== p);
    fig.remove(); await qFlushNow();
    SBC.storage.from('portal-qsc').remove([p]).catch(() => {});
  });
}
async function shrink(file){   // 사진을 긴 변 1600px JPEG로 줄여 올린다 (데이터 절약)
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.82));
  } catch (e) { return file; }
}
async function qLoadPhotos(){
  const imgs = [...$('#qForm').querySelectorAll('img[data-src]')], need = [...new Set(imgs.map(i => i.dataset.src).filter(p => !PHOTO_URL[p]))];
  if (need.length) { const {data} = await SBC.storage.from('portal-qsc').createSignedUrls(need, 3600); (data || []).forEach(d => { if (d.signedUrl) PHOTO_URL[d.path] = d.signedUrl; }); }
  imgs.forEach(i => { const u = PHOTO_URL[i.dataset.src]; if (u && i.src !== u) { i.src = u; i.onclick = () => window.open(u, '_blank', 'noopener'); } });
}
function qScoreUI(){
  const R = qScore(QCUR.answers);
  $('#qScoreBox').innerHTML = `${ring(R.pct, 84)}<div><span class="gr g-${esc(R.grade)}">${esc(R.grade)} 등급 · 배수 ×${R.mult}</span><div class="hint" style="margin-top:4px">답 ${R.done}/${R.n}${R.crit ? ' · <span class="tag crit">중대사항 미준수</span>' : ''}</div></div>`;
  $('#qBarScore').innerHTML = `<b>${R.score}</b>/${R.max}점 · <span class="gr g-${esc(R.grade)}">${esc(R.grade)} ×${R.mult}</span> · 답 ${R.done}/${R.n}`;
  document.querySelectorAll('.q-pp').forEach(e => { const P = R.parts[e.dataset.part]; e.innerHTML = P ? `<b>${P.s}</b><span class="hint">/${P.m}점</span>` : ''; });
}
function qQueue(){ if (!QCUR || !QCUR.ed) return; $('#qSaved').textContent = '저장 대기…'; clearTimeout(qTimer); qTimer = setTimeout(() => qFlushNow(), 1200); }
function qFlushNow(submit = false){
  clearTimeout(qTimer);
  const Q = QCUR; if (!Q || !Q.ed) return Promise.resolve();
  if (!Q.id && !submit && !Object.keys(Q.answers).length && !(Q.comment || '').trim()) return Promise.resolve();
  qBusy = qBusy.then(async () => {
    try {
      const r = await rpc('portal_qsc_save', {p: {id: Q.id || undefined, store_id: Q.store_id, answers: Q.answers, comment: Q.comment || '', submit}});
      Object.assign(Q, {id: r.id, status: r.status, score: r.score, grade: r.grade, mult: r.mult, submitted_at: r.submitted_at, updated_at: r.updated_at});
      if ($('#qSaved')) $('#qSaved').textContent = '저장됨 ' + new Date().toTimeString().slice(0, 5);
    } catch (e) { if ($('#qSaved')) $('#qSaved').textContent = '저장 실패 — ' + e.message; throw e; }
  });
  return qBusy.catch(e => { qBusy = Promise.resolve(); if (submit) throw e; });
}
function qSubmit(){
  const R = qScore(QCUR.answers);
  if (R.done < R.n) { const t = $('#qForm .q-it.todo'); if (t) { t.scrollIntoView({behavior: 'smooth', block: 'center'}); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1600); } toast(`답하지 않은 문항이 ${R.n - R.done}개 있습니다`); return; }
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>점검 제출</h3><p class="desc">${esc(qStore(QCUR.store_id).name)} · <b>${R.score}/${R.max}점 · ${esc(R.grade)} 등급 · 배수 ×${R.mult}</b>${R.crit ? ' · 중대사항 미준수' : ''}<br>제출하면 이 매장 담당 팀의 KPI(QSC 항목)에 바로 반영됩니다. 제출 후에는 본부장·관리자만 고칠 수 있습니다.</p>
    <div class="btns"><span></span><div><button value="cancel" class="ghost">더 볼게요</button><button value="ok">제출</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value !== 'ok') return; ev.preventDefault(); $('#dlg').close();
    try { await qFlushNow(true); toast('제출했습니다. KPI에 반영됐습니다'); await loadData(); closeQsc(); } catch (e) { toast('제출하지 못했습니다: ' + e.message); } };
  $('#dlg').showModal();
}
function qDelete(){
  if (!QCUR.id) { closeQsc(); return; }
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>작성 중인 점검 지우기</h3><p class="desc">${esc(qStore(QCUR.store_id).name)} 점검과 올린 사진을 모두 지웁니다. 되돌릴 수 없습니다.</p><div class="btns"><span></span><div><button value="cancel" class="ghost">취소</button><button value="ok" class="danger">지우기</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value !== 'ok') return; ev.preventDefault(); $('#dlg').close();
    try { const paths = Object.values(QCUR.answers).flatMap(a => a.ph || []); if (paths.length) await SBC.storage.from('portal-qsc').remove(paths);
      await rpc('portal_qsc_cancel', {p_id: QCUR.id}); toast('지웠습니다'); closeQsc(); } catch (e) { toast('지우지 못했습니다: ' + e.message); } };
  $('#dlg').showModal();
}
function qCancelSubmitted(){
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>제출한 점검 취소</h3><p class="desc">${esc(qStore(QCUR.store_id).name)} 점검을 무효로 하고 이달 QSC 점수·KPI를 다시 계산합니다. 기록과 사진은 남습니다.</p><div class="btns"><span></span><div><button value="cancel" class="ghost">닫기</button><button value="ok" class="danger">점검 취소</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value !== 'ok') return; ev.preventDefault(); $('#dlg').close();
    try { await rpc('portal_qsc_cancel', {p_id: QCUR.id}); toast('취소했습니다'); await loadData(); closeQsc(); } catch (e) { toast('취소하지 못했습니다: ' + e.message); } };
  $('#dlg').showModal();
}
$('#qRuleEdit').onclick = () => {
  const G = QRULE.grades, fm = $('#dlgForm');
  fm.innerHTML = `<h3>QSC 등급·배수 기준</h3><p class="desc">점수(100점 기준)가 구간 이상이면 그 등급·배수가 붙습니다. 위에서부터 높은 순서로 적어 주세요. 바꾼 기준은 이후 제출하는 점검부터 적용됩니다.</p>
    <table class="tbl"><thead><tr><th class="l">등급</th><th>점수 이상</th><th>배수</th></tr></thead><tbody>${G.map((g, i) => `<tr><td class="l"><input type="text" value="${esc(g[1])}" data-k="g${i}" style="width:60px" aria-label="등급 이름"></td><td><input type="number" value="${g[0]}" data-k="m${i}" style="width:90px" aria-label="점수 이상"></td><td><input type="number" step="0.05" value="${g[2]}" data-k="x${i}" style="width:90px" aria-label="배수"></td></tr>`).join('')}</tbody></table>
    <label style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" id="qCap" style="width:auto" ${QRULE.criticalCap ? 'checked' : ''}> 중대사항(법적사항) 미준수 시 등급을 <input type="text" id="qCapG" value="${esc(QRULE.criticalGrade || 'D')}" style="width:50px"> 로 고정</label>
    <div class="btns"><span></span><div><button value="cancel" class="ghost">취소</button><button value="ok">저장</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value !== 'ok') return; ev.preventDefault();
    const v = k => fm.querySelector(`[data-k="${k}"]`).value;
    const grades = G.map((g, i) => [+v('m' + i), v('g' + i).trim() || g[1], +v('x' + i)]).sort((a, b) => b[0] - a[0]);
    if (grades.some(g => !isFinite(g[0]) || !isFinite(g[2]) || g[2] <= 0)) { toast('숫자를 확인하세요'); return; }
    grades[grades.length - 1][0] = 0;
    const doc = {...QRULE, grades, criticalCap: $('#qCap').checked, criticalGrade: $('#qCapG').value.trim() || 'D'};
    try { await rpc('portal_qsc_set_rule', {p_doc: doc}); QRULE = doc; $('#dlg').close(); toast('기준을 저장했습니다'); renderQsc(); } catch (e) { toast(e.message); } };
  $('#dlg').showModal();
};

/* ================= 점주 소통 (포털 직접 작성 + 자체 정리 엔진, 노션은 선택) ================= */
let CM = {st: null, rows: [], repSel: null, edit: null};
const NOTION_INT = 'https://www.notion.so/profile/integrations', SB_SECRETS = 'https://supabase.com/dashboard/project/jebngmxxdqzqgpynojbk/functions/secrets';
const cmOpen = r => (r.followup || r.due) && !/완료/.test(r.status || '');
const KINDS = ['전화', '방문', '카톡·문자', '회의', '기타'];
/* ---- 자체 정리 엔진: 외부 AI 없이 이 화면 안에서 규칙으로 정리 ---- */
const CMX = (() => {
  const TOPICS = [
    ['음악·영상', /음악|음원|쥬스샵|영상|빔|프로젝터|스피커|볼륨|음량/],
    ['위생·청결', /위생|청결|청소|해충|방역|바퀴|벌레|유통기한|소비기한|보건증|냄새/],
    ['인력·근무', /직원|알바|아르바이트|인력|채용|구인|퇴사|그만두|근무|스케줄|매니저|급여|월급|인건비|근태/],
    ['매출·영업', /매출|손님|고객\s*수|영업|장사|객단가|비수기|성수기|매상|회전/],
    ['배달·리뷰', /배달|배민|쿠팡이츠|쿠팡|요기요|땡겨요|리뷰|별점|평점/],
    ['시설·A/S', /고장|수리|A\/?S|에이에스|에어컨|냉장고|냉동고|누수|물\s*샘|전기|설비|시설|기계|튀김기|케그|디스펜서|제빙기|정수기|간판|조명/],
    ['발주·식자재', /발주|식자재|식재료|물류|배송|입고|품절|재고|동원|사입|단가|원가/],
    ['메뉴·품질', /메뉴|레시피|맛|품질|소스|치킨|신메뉴|조리|양\s*이|정량/],
    ['프로모션·마케팅', /프로모션|이벤트|행사|할인|쿠폰|마케팅|홍보|LSM|포스터|전단|SNS|인스타/i],
    ['정산·비용', /정산|미수|입금|청구|비용|수수료|로열티|가맹비|세금|카드\s*수수료|대금|결제/],
    ['계약·운영 위기', /계약|양도|양수|폐점|폐업|휴업|매각|명의|갱신|재계약|임대|월세|건물주/],
    ['POS·시스템', /POS|포스|키오스크|테이블\s*오더|와이파이|인터넷|프린터|단말기|앱\s*오류/i],
    ['불만·갈등', /불만|항의|컴플레인|화가|화나|불편|서운|섭섭|불신|억울/],
  ];
  const KIND_RE = [['전화', /전화|통화|콜\b|연락\s*옴|연락\s*드림/], ['방문', /방문|매장에서|현장|들러|들렀|찾아/], ['카톡·문자', /카톡|카카오|문자|메시지|톡으로/], ['회의', /회의|미팅|간담회|면담|만나|만남/]];
  const FOLLOW = /하기로|할\s*예정|예정이|예정임|까지\s*(?:전달|처리|확인|회신|보내|안내|해결|방문|교체|수리|발송|정리)|드리기로|전달하|처리하|확인하겠|확인\s*후|조치|해\s*드리|해드리|보내기로|진행하기로|검토하|회신|안내하기로|방문하기로|요청하기로|접수하|공유하기로|하겠다고|하겠음|해야\s*함|해야\s*한다|필요\s*조치|할\s*것$|겠습니다|겠어요|드릴게요|드릴께요|할게요|할께요|볼게요|해\s*볼게요|드리겠|보내드리|챙기겠|알아보겠|알아볼게요/;
  const REQ = /요청|부탁|해\s*달라|해달라|해\s*주(?:세요|면|길|었으면)|원하|원함|문의|불만|건의|필요(?:하다|함|해|하심)|안\s*된다|안\s*됨|안\s*돼|고장|문제|어렵다|어려움|힘들|걱정|바람|희망|궁금|질문|부족|모자라|떨어졌|떨어져|줄었|줄어|감소|늦어|늦게|지연|안\s*와|안\s*옴|못\s*받|그만둬|그만뒀|그만둔|불편|아프|다쳤|안\s*나와|안\s*나옴|안\s*나온|안\s*나가|안\s*켜|꺼져|멈춰|멈췄|드립니다/;
  const DONE = /완료|해결(?:됨|했|완료)|처리(?:됨|했|완료)|마무리/;
  const WD = '일월화수목금토';
  const nk = n => String(n || '').replace(/\(직\)|생활맥주|[()\s]/g, '').replace(/점$/, '').toLowerCase();
  const ymd = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  function splitSent(t){
    // 줄바꿈·마침표로 나누고, 마침표 없이 이어 말한 경우 '~하심/~했고/~다고 함' 뒤에서 한 번 더 나눈다
    return String(t || '').replace(/\r/g, '').split(/\n+|(?<=[.!?。])\s*/)
      .flatMap(x => x.split(/(?<=(?:하심|하셨음|하셨고|하셔서|했고|했음|했는데|다고\s*함|다고\s*하심|다고\s*하셨음|라고\s*함|라고\s*하심|요청함|요청하심|문의함|문의하심|이라고\s*함|이라\s*함|는데))\s+/))
      .map(s => s.replace(/^[-•*·\s]+/, '').replace(/[.。]+$/, '').trim()).filter(s => s.length > 1);
  }
  function parseDue(s, base){
    const b = new Date(base + 'T00:00:00'), d = new Date(b);
    let m;
    if ((m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/))) return ymd(new Date(+m[1], +m[2] - 1, +m[3]));
    if ((m = s.match(/(\d{1,2})\s*(?:월|\/|\.)\s*(\d{1,2})\s*일?/))) { const x = new Date(b.getFullYear(), +m[1] - 1, +m[2]); if (x < b && b - x > 60 * 864e5) x.setFullYear(x.getFullYear() + 1); return ymd(x); }
    if ((m = s.match(/(\d{1,2})\s*일\s*(?:까지|에|중|전|오전|오후|저녁)/))) { const x = new Date(b.getFullYear(), b.getMonth(), +m[1]); if (x < b) x.setMonth(x.getMonth() + 1); return ymd(x); }
    if (/모레/.test(s)) { d.setDate(d.getDate() + 2); return ymd(d); }
    if (/내일/.test(s)) { d.setDate(d.getDate() + 1); return ymd(d); }
    if (/오늘/.test(s)) return ymd(d);
    if ((m = s.match(/(다음\s*주|담주|차주|이번\s*주|금주)?\s*([일월화수목금토])요일/))) {
      const t = WD.indexOf(m[2]), cur = d.getDay(); let add;
      if (m[1] && /다음|담|차/.test(m[1])) add = (((8 - cur) % 7) || 7) + ((t + 6) % 7);   // 다음 주(월요일 시작) 그 요일
      else if (m[1]) add = Math.max(0, ((t + 6) % 7) - ((cur + 6) % 7));                  // 이번 주 그 요일
      else add = ((t - cur + 7) % 7) || 7;                                                // 돌아오는 그 요일
      d.setDate(d.getDate() + add); return ymd(d);
    }
    if (/다음\s*주|담주|차주/.test(s)) { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + 4); return ymd(d); }
    if (/이번\s*주|금주/.test(s)) { d.setDate(d.getDate() + Math.max(0, 5 - d.getDay())); return ymd(d); }
    if (/월말|이번\s*달\s*(?:안|중|말|까지)|이달\s*(?:안|중|말)/.test(s)) return ymd(new Date(b.getFullYear(), b.getMonth() + 1, 0));
    if (/다음\s*달|내달/.test(s)) return ymd(new Date(b.getFullYear(), b.getMonth() + 1, 15));
    return null;
  }
  function findStore(text, stores){
    const blob = String(text || '').replace(/\s/g, '').toLowerCase();
    let best = null;
    for (const s of stores) { const k = nk(s.name); if (k.length >= 2 && blob.includes(k) && (!best || k.length > nk(best.name).length)) best = s; }
    return best;
  }
  function organize(text, o = {}){
    const base = o.date || today();
    const sents = splitSent(text), req = [], fol = [], etc = [];
    let due = null;
    const SMALL = /^(?:안녕하세요|안녕하십니까|감사합니다|고맙습니다|수고하세요|수고하셨습니다|네|예|아|음|그렇군요|그러셨군요|알겠습니다|여보세요)[\s,.!?~]*(?:점주님|사장님)?[\s,.!?~]*$/;
    for (const s of sents) {
      if (SMALL.test(s.replace(/^(?:(?:네|예|아|음|어|그럼)[,\s]+)+/, '')) || /^(?:안녕하세요|여보세요)[,\s]+(?:점주님|사장님)?[,\s]*(?:본사|생활맥주)/.test(s)) continue;
      if (FOLLOW.test(s)) { fol.push(s); const dd = parseDue(s, base); if (dd && (!due || dd < due)) due = dd; }
      else if (REQ.test(s)) req.push(s);
      else etc.push(s);
    }
    if (!due) for (const s of req) { const dd = parseDue(s, base); if (dd) { due = dd; break; } }
    const all = String(text || '');
    const topics = TOPICS.filter(([, re]) => re.test(all)).map(([n]) => n);
    const kind = o.kind || (KIND_RE.find(([, re]) => re.test(all)) || ['기타'])[0];
    const store = o.store || findStore(all, o.stores || []);
    const status = fol.length ? (DONE.test(fol.join(' ')) && !/예정|하기로|까지/.test(fol.join(' ')) ? '완료' : '진행중') : DONE.test(all) ? '완료' : req.length ? '확인 필요' : '완료';
    const head = (req[0] || fol[0] || etc[0] || '').replace(/(하셨|하심|했음|했다|함|요청함|요청하심)[.]?$/, '');
    const title = `${store ? store.name.replace(/생활맥주|\(직\)|[()]/g, '').trim() + ' ' : ''}${kind} — ${topics[0] ? topics[0] + ' · ' : ''}${head.length > 28 ? head.slice(0, 28).trim() + '…' : head}`;
    return {store, kind, topics, requests: req, followups: fol, etc, due, status, title};
  }
  function minutes(r){
    const wd = r.date ? WD[new Date(r.date + 'T00:00:00').getDay()] : '';
    const L = [`■ 일시: ${r.date || ''}${wd ? ` (${wd})` : ''} · ${r.kind || ''}`, `■ 매장: ${r.storeName || '미지정'} · 담당: ${r.owner || ''}`];
    if (r.topics && r.topics.length) L.push(`■ 주제: ${r.topics.join(', ')}`);
    L.push('■ 점주 요청·이슈'); (r.requests.length ? r.requests : ['(없음)']).forEach(s => L.push(` - ${s}`));
    L.push(`■ 본부 후속조치${r.due ? ` (기한 ${r.due})` : ''}`); (r.followups.length ? r.followups : ['(없음)']).forEach(s => L.push(` - ${s}`));
    if (r.etc && r.etc.length) { L.push('■ 기타 내용'); r.etc.forEach(s => L.push(` - ${s}`)); }
    L.push(`■ 상태: ${r.status || ''}`);
    return L.join('\n');
  }
  function report(rows, from, to){   // 기간 소통 보고서 (마크다운)
    const by = (f) => { const m = {}; rows.forEach(r => (f(r) || []).forEach(k => { (m[k] = m[k] || []).push(r); })); return Object.entries(m).sort((a, b) => b[1].length - a[1].length); };
    const topicOf = r => (r.topics && r.topics.length ? r.topics : TOPICS.filter(([, re]) => re.test([r.title, r.requests, r.followup, r.body].join(' '))).map(([n]) => n));
    const kinds = by(r => [r.kind || '기타']), tps = by(topicOf), stores = by(r => [r.store_name || '매장 미지정']), owners = by(r => [r.owner || '미기재']);
    const open = rows.filter(cmOpen).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
    const late = open.filter(r => r.due && r.due < today());
    const cut = (s, n = 60) => { s = String(s || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
    const L = [`# ${from} ~ ${to} 점주 소통 보고`, '', '## 한눈에 보기',
      `- 기록 ${rows.length}건, 매장 ${stores.filter(([k]) => k !== '매장 미지정').length}곳입니다 (${kinds.map(([k, v]) => `${k} ${v.length}`).join(', ') || '–'}).`,
      `- 가장 많이 나온 주제는 ${tps.slice(0, 3).map(([k, v]) => `${k}(${v.length}건)`).join(', ') || '없음'}입니다.`,
      `- 후속조치 미완료 ${open.length}건${late.length ? `, 이 중 **기한 지남 ${late.length}건**` : ''}입니다.`, '', '## 반복 이슈'];
    const rep = tps.filter(([, v]) => new Set(v.map(r => r.store_id || r.store_name)).size >= 2);
    (rep.length ? rep : tps.slice(0, 3)).slice(0, 6).forEach(([k, v]) => L.push(`- **${k}** ${v.length}건 — ${[...new Set(v.map(r => (r.store_name || '').replace(/생활맥주|\(직\)|[()]/g, '')).filter(Boolean))].slice(0, 6).join(', ')}`));
    if (!tps.length) L.push('- 해당 없음');
    L.push('', '## 매장별 주요 내용');
    stores.slice(0, 25).forEach(([k, v]) => { const last = v.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
      L.push(`- ${k} (${v.length}건): ${cut(last.requests || last.title)}${last.followup ? ` → ${cut(last.followup, 40)}` : ''}`); });
    if (!rows.length) L.push('- 해당 기간 기록 없음');
    L.push('', '## 미완료 후속조치', '| 매장 | 내용 | 담당 | 기한·상태 |', '|---|---|---|---|');
    open.slice(0, 30).forEach(r => L.push(`| ${cut(r.store_name, 20) || '–'} | ${cut(r.followup || r.requests || r.title)} | ${r.owner || '–'} | ${r.due ? r.due + (r.due < today() ? ' (기한 지남)' : '') : '기한 없음'} · ${r.status || '–'} |`));
    if (!open.length) L.push('| – | 없음 | – | – |');
    L.push('', '## 담당자별 기록', owners.map(([k, v]) => `${k} ${v.length}건`).join(' · ') || '–');
    L.push('', `> 자료 기준: 포털 점주 소통 기록 ${rows.length}건 · ${new Date().toLocaleString('sv').slice(0, 16)} 자체 정리 (외부 AI 미사용)`);
    return {md: L.join('\n'), facts: {count: rows.length, stores: stores.length, open: open.length, late: late.length, topics: tps.map(([k, v]) => [k, v.length])}};
  }
  return {organize, minutes, report, parseDue, TOPICS};
})();

async function renderComms(force){
  if (force || !CM.st) {   // 노션 상태는 선택 기능이라 기다리지 않고 목록부터 보여 준다
    const p = callFn('portal-notion', {action: 'status'}).then(s => s, e => ({error: e.message}));
    if (force && CM.st) CM.st = await p;
    else { CM.st = {loading: true}; p.then(s => { CM.st = s; if (tab === 'comms' && !CM.edit) renderComms(); }); }
  }
  if (CM.edit) return;
  const S = CM.st;
  $('#cmMain').classList.remove('hidden');
  // 노션은 선택: 본부장·관리자에게만, 연결 전에는 접힌 안내로
  $('#cmSetup').classList.toggle('hidden', !!S.connected || !can('comms.setup'));
  if (!S.connected && can('comms.setup')) {
    $('#cmSetup').innerHTML = `<details><summary><b>노션 연동 (선택)</b> <span class="hint">— 노션을 쓰는 팀만. 포털에서 바로 쓰면 필요 없습니다 ${S.token ? '· 노션 키 등록됨' : ''}</span></summary>
      <ol class="notes" style="margin-top:10px"><li><a href="${NOTION_INT}" target="_blank" rel="noopener">노션 통합</a>에서 내부 통합을 만들고(콘텐츠 읽기·업데이트·삽입) 페이지 ··· → 연결에 추가.</li>
      <li>내부 통합 시크릿을 <a href="${SB_SECRETS}" target="_blank" rel="noopener">슈퍼베이스 비밀값</a> <code>NOTION_TOKEN</code>에 저장.</li><li>아래에 페이지 링크를 넣고 연결.</li></ol>
      <div class="filters"><input type="text" id="cmPage" placeholder="https://www.notion.so/..." style="flex:1;min-width:260px" aria-label="노션 페이지 링크"><button type="button" class="ghost" id="cmConnect" ${S.token ? '' : 'disabled'}>노션 연결하기</button></div></details>`;
    $('#cmConnect').onclick = async () => { const b = $('#cmConnect'); b.disabled = true; b.textContent = '연결 중…';
      try { await callFn('portal-notion', {action: 'setup', page: $('#cmPage').value.trim()}); toast('노션을 연결했습니다'); renderComms(true); } catch (e) { toast('연결하지 못했습니다: ' + e.message); b.disabled = false; b.textContent = '노션 연결하기'; } };
  }
  if (!$('#cmFrom').value) { $('#cmFrom').value = today().slice(0, 8) + '01'; $('#cmTo').value = today(); }
  $('#cmOpen').classList.toggle('hidden', !S.connected); if (S.connected) $('#cmOpen').href = S.url || '#';
  $('#cmPull').classList.toggle('hidden', !S.connected || !can('comms.sync'));
  $('#cmNew').classList.toggle('hidden', !can('comms.sync'));
  $('#cmSync').textContent = S.connected ? (S.lastSync ? `노션 가져오기 ${kst(S.lastSync)}` : '노션 아직 안 가져옴') : '';
  $('#cmRep').classList.toggle('hidden', !can('comms.reportview'));
  $('#cmRepMake').classList.toggle('hidden', !can('comms.report'));
  try { CM.rows = await selAll('portal_comms', 'id, source, store_id, store_name, date, kind, owner, title, requests, followup, status, due, topics, url, created_by', b => b.gte('date', $('#cmFrom').value).lte('date', $('#cmTo').value).order('date', {ascending: false}).order('created_at', {ascending: false})); }
  catch (e) { $('#cmTbl').innerHTML = `<tr><td class="hint l">${esc(e.message)}</td></tr>`; return; }
  const q = $('#cmQ').value.trim(), st = $('#cmState').value;
  const rows = CM.rows.filter(r => (!st || cmOpen(r)) && (!q || [r.store_name, r.title, r.requests, r.followup, r.owner, (r.topics || []).join(' ')].join(' ').includes(q)));
  const kinds = {}; rows.forEach(r => { kinds[r.kind || '기타'] = (kinds[r.kind || '기타'] || 0) + 1; });
  const tp = {}; rows.forEach(r => (r.topics || []).forEach(t => { tp[t] = (tp[t] || 0) + 1; }));
  const topT = Object.entries(tp).sort((a, b) => b[1] - a[1]);
  const late = rows.filter(r => cmOpen(r) && r.due && r.due < today()).length;
  const card = (lab, val, s2) => `<div class="kpi"><div class="lab">${lab}</div><div class="val">${val}</div><div class="sub">${s2}</div></div>`;
  $('#cmKpis').innerHTML = card('소통 기록', `${rows.length}건`, Object.entries(kinds).map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || '–') +
    card('매장', `${new Set(rows.filter(r => r.store_id).map(r => r.store_id)).size}곳`, `매장 미지정 ${rows.filter(r => !r.store_id).length}건`) +
    card('후속조치 미완료', `${rows.filter(cmOpen).length}건`, late ? `<span class="down">기한 지남 ${late}건</span>` : '기한 지난 것 없음') +
    card('많이 나온 주제', topT[0] ? esc(topT[0][0]) : '–', topT.slice(1, 3).map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || '자동 분류');
  $('#cmTbl').innerHTML = `<thead><tr><th class="l">날짜</th><th class="l">매장</th><th class="l">유형</th><th class="l">담당</th><th class="l">제목·주제</th><th class="l">요청사항</th><th class="l">후속조치</th><th class="l">기한·상태</th></tr></thead><tbody>` +
    (rows.map(r => { const s = r.store_id ? qStore(r.store_id) : null, lt = cmOpen(r) && r.due && r.due < today();
      return `<tr class="click" data-id="${esc(r.id)}" tabindex="0"><td class="l">${esc(r.date || '')}</td><td class="l">${s ? esc(s.name) + typeTag(s) : `<span class="tag warn">${esc(r.store_name || '미지정')}</span>`}</td><td class="l">${esc(r.kind || '')}</td><td class="l">${esc(r.owner || '')}</td>
        <td class="l cm-cell"><b>${esc(r.title || '')}</b>${(r.topics || []).length ? `<div>${r.topics.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}</td><td class="l cm-cell">${esc(r.requests || '')}</td><td class="l cm-cell">${esc(r.followup || '')}</td>
        <td class="l">${r.due ? `<div class="${lt ? 'down' : ''}">${esc(r.due.slice(5))}${lt ? ' 지남' : ''}</div>` : ''}${r.status ? `<span class="tag ${/완료/.test(r.status) ? '' : /확인/.test(r.status) ? 'crit' : 'warn'}">${esc(r.status)}</span>` : ''}</td></tr>`; }).join('') ||
      `<tr><td colspan="8" class="hint l">이 기간 기록이 없습니다.${can('comms.sync') ? ' ‘+ 소통 기록’으로 통화·방문 내용을 남기세요. 말로 입력하고 ‘자동 정리’를 누르면 회의록이 됩니다.' : ''}</td></tr>`) + '</tbody>';
  $('#cmTbl').querySelectorAll('tr[data-id]').forEach(tr => { tr.onclick = () => showComm(tr.dataset.id); tr.onkeydown = e => { if (e.key === 'Enter') showComm(tr.dataset.id); }; });
  if (can('comms.reportview')) renderCmReports();
  renderRecordings();
}
async function showComm(id){
  const {data: r} = await SBC.from('portal_comms').select('*').eq('id', id).maybeSingle();
  if (!r) return;
  const mine = r.source === 'portal' && (r.created_by === ME.user_id || can('comms.setup'));
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>${esc(r.title || '')}</h3><dl class="facts"><dt>매장</dt><dd>${esc(r.store_name || '미지정')}</dd><dt>날짜</dt><dd>${esc(r.date || '')} · ${esc(r.kind || '')}</dd><dt>담당</dt><dd>${esc(r.owner || '')}</dd>
    <dt>요청사항</dt><dd>${esc(r.requests || '–')}</dd><dt>후속조치</dt><dd>${esc(r.followup || '–')}${r.due ? ` (기한 ${esc(r.due)})` : ''}</dd><dt>상태</dt><dd>${esc(r.status || '–')}</dd></dl>
    <div class="cm-body">${esc(r.body || r.raw || '(본문 없음)')}</div>
    <div class="btns">${r.url ? `<a class="btn-like ghost-like" href="${esc(r.url)}" target="_blank" rel="noopener">노션에서 열기 ↗</a>` : mine ? '<button type="button" class="ghost" id="cmEditBtn">고치기</button>' : '<span></span>'}<div><button type="button" class="ghost" id="cmCopyMin">회의록 복사</button><button value="x" class="ghost">닫기</button></div></div>`;
  fm.onsubmit = null; $('#dlg').showModal();
  $('#cmCopyMin').onclick = async () => { try { await navigator.clipboard.writeText(r.body || r.raw || ''); toast('회의록을 복사했습니다'); } catch (e) { toast('복사하지 못했습니다'); } };
  if ($('#cmEditBtn')) $('#cmEditBtn').onclick = () => { $('#dlg').close(); openCommEditor(r); };
}
/* ---- 작성 화면 ---- */
let REC = null;
function openCommEditor(r, pre){
  const stores = DATA ? DATA.stores.filter(s => s.status === '운영' && (can('view.all') || inTeam(s))).sort((a, b) => a.name.localeCompare(b.name, 'ko')) : [];
  CM.edit = {id: r ? r.id : null, store_id: r ? r.store_id : (stores.length === 1 ? stores[0].id : ''), date: r ? r.date : today(), kind: r ? r.kind || '' : '', raw: r ? (r.raw || '') : '',
    requests: r ? r.requests || '' : '', followup: r ? r.followup || '' : '', due: r ? r.due || '' : '', status: r ? r.status || '진행중' : '진행중', title: r ? r.title || '' : '', topics: r ? r.topics || [] : [], etc: []};
  const E = CM.edit;
  if (pre && pre.rec) Object.assign(E, {store_id: pre.rec.store_id, date: pre.rec.date || today(), kind: pre.rec.kind || '', raw: pre.rec.transcript || '', recId: pre.rec.id});
  $('#cmMain').classList.add('hidden'); $('#cmSetup').classList.add('hidden'); $('#cmForm').classList.remove('hidden');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('#cmForm').innerHTML = `<div class="card q-head" style="grid-template-columns:auto 1fr"><button type="button" class="ghost" id="cmBack">← 목록</button><div class="q-title"><h3>${r ? '소통 기록 고치기' : '새 소통 기록'}</h3><div class="hint">통화·방문·카톡 내용을 편하게 적거나 말로 넣고 <b>자동 정리</b>를 누르면 회의록 형식으로 정리됩니다. 외부 AI 없이 이 화면에서 정리합니다.</div></div></div>
    <div class="grid2">
      <div class="card">
        <div class="filters" style="margin-bottom:10px">
          <label>매장 <input type="text" id="ceStore" list="ceStores" placeholder="매장명" value="${esc(E.store_id ? qStore(E.store_id).name : '')}" style="width:190px"></label>
          <datalist id="ceStores">${stores.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist>
          <label>날짜 <input type="date" id="ceDate" value="${esc(E.date)}"></label>
        </div>
        <div class="seg" id="ceKind" role="radiogroup" aria-label="유형">${KINDS.map(k => `<button type="button" role="radio" data-k="${k}" class="${E.kind === k ? 'on' : ''}" aria-checked="${E.kind === k}">${k}</button>`).join('')}</div>
        <label class="ce-lab" for="ceRaw">대화 내용</label>
        <textarea id="ceRaw" rows="9" placeholder="예) 검단아라역점 점주님 전화. 음악 송출이 안 된다고 하심. 리뷰 별점 떨어져서 걱정이 많으심. 다음 주 화요일까지 음원 계정 재발급해서 전달하기로 함.">${esc(E.raw)}</textarea>
        <div class="filters" style="margin:10px 0 0">
          ${SR ? '<button type="button" class="ghost" id="ceMic" aria-pressed="false">말로 입력</button>' : ''}
          <button type="button" id="ceOrg">자동 정리</button>
          <span class="hint" id="ceMicHint">${SR ? '말로 입력은 휴대폰·브라우저의 음성 인식을 씁니다. 키보드의 마이크 버튼도 됩니다.' : '휴대폰 키보드의 마이크 버튼으로 말해서 넣을 수 있습니다.'}</span>
        </div>
        ${r || (pre && pre.rec) ? '' : `<div class="ce-rec">
          <div class="card-h"><b>녹음으로 남기기</b><span class="hint">녹음하면 수집 PC가 텍스트로 바꿔 ‘녹음 → 회의록’에 올려 줍니다</span></div>
          <div class="filters" style="margin:8px 0 0">
            <button type="button" id="recBtn">● 녹음 시작</button><span class="rec-time hidden" id="recTime" aria-live="polite">00:00</span>
            <label class="btn-like ghost-like">녹음 파일 올리기<input type="file" id="recFile" accept="audio/*,.m4a,.mp3,.wav,.amr,.3gp,.aac,.ogg,.webm" class="hidden"></label>
          </div>
          <p class="hint" id="recHint" style="margin:6px 0 0">녹음 중에는 화면을 켜 두세요. 점주님께 “기록을 위해 녹음하겠습니다”라고 먼저 알려 주세요. 휴대폰 통화 녹음 파일도 올릴 수 있습니다.</p>
        </div>`}
      </div>
      <div class="card">
        <div class="card-h"><h3>정리 결과</h3><span class="hint">고쳐서 저장할 수 있습니다</span></div>
        <label class="ce-lab" for="ceTitle">제목</label><input type="text" id="ceTitle" value="${esc(E.title)}">
        <div id="ceTopics" class="ce-topics"></div>
        <label class="ce-lab" for="ceReq">점주 요청·이슈</label><textarea id="ceReq" rows="3">${esc(E.requests)}</textarea>
        <label class="ce-lab" for="ceFol">본부 후속조치</label><textarea id="ceFol" rows="3">${esc(E.followup)}</textarea>
        <div class="filters" style="margin:8px 0 0"><label>기한 <input type="date" id="ceDue" value="${esc(E.due)}"></label>
          <label>상태 <select id="ceStatus">${['예정', '진행중', '확인 필요', '완료'].filter(s => s !== '예정' || E.status === '예정').map(s => `<option ${E.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
        <label class="ce-lab">회의록 미리보기</label><pre class="cm-body" id="cePrev"></pre>
      </div>
    </div>
    <div class="q-bar"><span class="hint" id="ceMsg"></span><span class="q-bar-btns">${r ? '<button type="button" class="ghost" id="ceDel">지우기</button>' : ''}<button type="button" class="ghost" id="ceCancel">취소</button><button type="button" id="ceSave">저장</button></span></div>`;
  const val = () => {
    const sn = $('#ceStore').value.trim(), st = stores.find(s => s.name === sn) || (sn ? CMX.organize(sn, {stores}).store : null);
    Object.assign(E, {store_id: st ? st.id : '', date: $('#ceDate').value || today(), raw: $('#ceRaw').value, title: $('#ceTitle').value.trim(), requests: $('#ceReq').value.trim(), followup: $('#ceFol').value.trim(), due: $('#ceDue').value, status: $('#ceStatus').value});
    return st;
  };
  const lines = s => String(s || '').split(/\n| \/ /).map(x => x.replace(/^[-•\s]+/, '').trim()).filter(Boolean);
  const prev = () => { const st = val();
    $('#cePrev').textContent = CMX.minutes({date: E.date, kind: E.kind || '기타', storeName: st ? st.name : $('#ceStore').value, owner: ME.name, topics: E.topics, requests: lines(E.requests), followups: lines(E.followup), etc: E.etc, due: E.due, status: E.status});
    $('#ceTopics').innerHTML = E.topics.map(t => `<span class="tag">${esc(t)}</span>`).join('') || '<span class="hint">주제는 자동 정리 때 붙습니다</span>'; };
  $('#ceKind').querySelectorAll('button').forEach(b => b.onclick = () => { E.kind = b.dataset.k; $('#ceKind').querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); prev(); });
  ['#ceStore', '#ceDate', '#ceTitle', '#ceReq', '#ceFol', '#ceDue', '#ceStatus'].forEach(s => $(s).addEventListener('input', prev));
  $('#ceOrg').onclick = () => {
    val(); if (!E.raw.trim()) { toast('대화 내용을 먼저 적어 주세요'); $('#ceRaw').focus(); return; }
    const cur = E.store_id ? qStore(E.store_id) : null;
    const o = CMX.organize(E.raw, {date: E.date, kind: E.kind, store: cur, stores});
    if (o.store && !cur) $('#ceStore').value = o.store.name;
    if (!E.kind) { E.kind = o.kind; $('#ceKind').querySelectorAll('button').forEach(x => { x.classList.toggle('on', x.dataset.k === E.kind); x.setAttribute('aria-checked', x.dataset.k === E.kind); }); }
    $('#ceTitle').value = o.title; $('#ceReq').value = o.requests.join('\n'); $('#ceFol').value = o.followups.join('\n');
    if (o.due) $('#ceDue').value = o.due; $('#ceStatus').value = o.status;
    E.topics = o.topics; E.etc = o.etc; prev();
    $('#ceMsg').textContent = `정리했습니다 · 요청 ${o.requests.length} · 후속조치 ${o.followups.length}${o.due ? ' · 기한 ' + o.due : ''}${o.store ? '' : ' · 매장을 골라 주세요'}`;
  };
  if ($('#ceMic')) $('#ceMic').onclick = () => {
    const b = $('#ceMic');
    if (REC) { REC.stop(); return; }
    REC = new SR(); REC.lang = 'ko-KR'; REC.continuous = true; REC.interimResults = true;
    const start = $('#ceRaw').value; let fin = '';
    REC.onresult = ev => { let tmp = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const t = ev.results[i][0].transcript; if (ev.results[i].isFinal) fin += t.trim() + '. '; else tmp += t; }
      $('#ceRaw').value = (start ? start.replace(/\s*$/, ' ') : '') + fin + tmp; };
    REC.onerror = ev => { toast(ev.error === 'not-allowed' ? '마이크 사용을 허용해 주세요' : '음성 인식이 멈췄습니다'); };
    REC.onend = () => { REC = null; b.textContent = '말로 입력'; b.setAttribute('aria-pressed', 'false'); b.classList.remove('rec'); $('#ceMicHint').textContent = '끝났습니다. ‘자동 정리’를 누르세요.'; };
    REC.start(); b.textContent = '● 멈추기'; b.setAttribute('aria-pressed', 'true'); b.classList.add('rec'); $('#ceMicHint').textContent = '듣는 중… 말을 마치면 멈추기를 누르세요.';
  };
  const close = () => { if (REC) REC.stop(); CM.edit = null; $('#cmForm').classList.add('hidden'); $('#cmForm').innerHTML = ''; renderComms(); };
  $('#cmBack').onclick = close; $('#ceCancel').onclick = close;
  $('#ceSave').onclick = async () => {
    const st = val(); if (!st) { toast('매장을 목록에서 골라 주세요'); $('#ceStore').focus(); return; }
    if (!E.raw.trim() && !E.requests && !E.followup) { toast('내용을 적어 주세요'); return; }
    if (!E.title) E.title = CMX.organize(E.raw || E.requests, {date: E.date, kind: E.kind, store: st}).title;
    const body = CMX.minutes({date: E.date, kind: E.kind || '기타', storeName: st.name, owner: ME.name, topics: E.topics, requests: lines(E.requests), followups: lines(E.followup), etc: E.etc, due: E.due, status: E.status}) + (E.raw.trim() ? `\n\n— 원문 —\n${E.raw.trim()}` : '');
    if (!E.topics.length) E.topics = CMX.organize([E.raw, E.requests, E.followup].join('\n'), {stores: []}).topics;
    $('#ceSave').disabled = true;
    try { const sv = await rpc('portal_comm_save', {p: {id: E.id, store_id: st.id, date: E.date, kind: E.kind || '기타', title: E.title, requests: lines(E.requests).join(' / '), followup: lines(E.followup).join(' / '), due: E.due || null, status: E.status, body, raw: E.raw, topics: E.topics}});
      if (E.recId) await rpc('portal_rec_mark', {p_id: E.recId, p_status: 'saved', p_comm: sv.id}).catch(() => {});
      toast('저장했습니다'); close(); }
    catch (e) { toast('저장하지 못했습니다: ' + e.message); $('#ceSave').disabled = false; }
  };
  if ($('#ceDel')) $('#ceDel').onclick = async () => { if (!confirm('이 기록을 지울까요? 되돌릴 수 없습니다.')) return; try { await rpc('portal_comm_delete', {p_id: E.id}); toast('지웠습니다'); close(); } catch (e) { toast(e.message); } };
  if ($('#recBtn')) bindRecorder(() => { const st = val(); return st ? {store_id: st.id, store_name: st.name, kind: E.kind, date: E.date} : null; });
  prev(); window.scrollTo(0, 0);
  if (pre && pre.rec) { $('#ceOrg').click(); $('#ceMsg').textContent = '녹음에서 바꾼 글을 자동 정리했습니다. 확인하고 저장하세요 · ' + $('#ceMsg').textContent; }
}
$('#cmNew').onclick = () => openCommEditor(null);

/* ---- 녹음: 휴대폰에서 녹음 → 비공개 저장소 → 수집 PC가 텍스트로 (외부 API 없음) ---- */
let MR = null;
function recExt(t){ t = t || ''; return /mp4|m4a|aac/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : /mpeg|mp3/.test(t) ? 'mp3' : /wav/.test(t) ? 'wav' : /amr/.test(t) ? 'amr' : /3gp/.test(t) ? '3gp' : 'webm'; }
async function recUpload(blob, meta, dur, fname){
  const hint = $('#recHint');
  if (blob.size > 50 * 1024 * 1024) { toast('50MB가 넘는 파일은 올릴 수 없습니다 (약 3시간 넘는 녹음)'); return false; }
  const ext = fname && /\.([a-z0-9]{2,4})$/i.test(fname) ? fname.match(/\.([a-z0-9]{2,4})$/i)[1].toLowerCase() : recExt(blob.type);
  const path = `${ME.user_id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  if (hint) hint.textContent = `올리는 중… (${(blob.size / 1e6).toFixed(1)}MB)`;
  const {error} = await SBC.storage.from('portal-audio').upload(path, blob, {contentType: blob.type || 'application/octet-stream', upsert: false});
  if (error) {
    if (hint) { hint.innerHTML = `올리지 못했습니다(${esc(error.message)}). 신호가 좋은 곳에서 <button type="button" class="ghost" id="recRetry">다시 올리기</button> 또는 <a id="recSave" download="녹음.${ext}">휴대폰에 저장</a>`;
      $('#recSave').href = URL.createObjectURL(blob); $('#recRetry').onclick = () => recUpload(blob, meta, dur, fname); }
    return false;
  }
  try { await rpc('portal_rec_create', {p: {...meta, path, mime: blob.type, size: blob.size, duration: dur ? Math.round(dur) : null}}); }
  catch (e) { SBC.storage.from('portal-audio').remove([path]).catch(() => {}); toast('녹음을 등록하지 못했습니다: ' + e.message); return false; }
  if (hint) hint.textContent = '올렸습니다. 수집 PC가 텍스트로 바꾸면(보통 녹음 길이의 절반 정도) 점주 소통 탭의 ‘녹음 → 회의록’에 뜹니다. 이 화면은 닫아도 됩니다.';
  toast('녹음을 올렸습니다'); return true;
}
function bindRecorder(getMeta){
  const btn = $('#recBtn'), tm = $('#recTime');
  $('#recFile').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; const m = getMeta(); if (!m) { toast('매장을 먼저 고르세요'); return; } await recUpload(f, {...m, kind: m.kind || '전화'}, null, f.name); };   // 파일은 보통 통화 녹음
  btn.onclick = async () => {
    if (MR) { MR.stop(); return; }
    const meta = getMeta(); if (!meta) { toast('매장을 먼저 고르세요'); $('#ceStore').focus(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast('이 브라우저는 녹음을 지원하지 않습니다. 휴대폰 녹음 앱으로 녹음한 뒤 ‘녹음 파일 올리기’를 쓰세요.'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}}); }
    catch (e) { toast('마이크 사용을 허용해 주세요'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, mime ? {mimeType: mime, audioBitsPerSecond: 32000} : {audioBitsPerSecond: 32000});
    const chunks = [], t0 = Date.now();
    let wake = null; const lockOn = async () => { try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } };
    const vis = () => { if (document.visibilityState === 'visible' && MR) lockOn(); };
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); tm.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }, 1000);
    rec.onstop = async () => {
      clearInterval(tick); stream.getTracks().forEach(t => t.stop()); if (wake) wake.release().catch(() => {}); document.removeEventListener('visibilitychange', vis);
      window.onbeforeunload = null; MR = null; btn.textContent = '● 녹음 시작'; btn.classList.remove('rec'); tm.classList.add('hidden');
      const blob = new Blob(chunks, {type: rec.mimeType || mime || 'audio/webm'});
      if (blob.size < 2000) { toast('녹음된 소리가 없습니다'); return; }
      btn.disabled = true; await recUpload(blob, {...meta, kind: meta.kind || '방문'}, (Date.now() - t0) / 1000); btn.disabled = false;   // 매장에서 녹음 = 방문
    };
    rec.start(10000); MR = rec; lockOn(); document.addEventListener('visibilitychange', vis);
    window.onbeforeunload = () => '녹음 중입니다';
    btn.textContent = '■ 녹음 끝내고 올리기'; btn.classList.add('rec'); tm.classList.remove('hidden'); tm.textContent = '00:00';
    $('#recHint').textContent = '녹음 중… 화면을 켜 둔 채로 두세요. 끝나면 위 버튼을 누르면 바로 올라갑니다.';
  };
}
/* ---- 녹음 → 회의록 대기 목록 (점주 소통 탭 위) ---- */
let recPoll = null;
async function renderRecordings(){
  const box = $('#cmRecs'); if (!box) return;
  let rows = [], agent = null;
  try {
    rows = await selAll('portal_recordings', 'id, store_id, store_name, kind, date, status, size, duration, transcript, error, owner, created_by, audio_deleted, created_at, updated_at', b => b.neq('status', 'saved').order('created_at', {ascending: false}).limit(50));
    const {data} = await SBC.from('portal_meta').select('doc').eq('key', 'rec_agent').maybeSingle(); agent = data && data.doc;
  } catch (e) { box.classList.add('hidden'); return; }
  box.classList.toggle('hidden', !rows.length);
  clearTimeout(recPoll);
  if (!rows.length) return;
  const off = !agent || ago(agent.heartbeat) > 180, noW = !off && agent.whisper && agent.whisper.ready === false;
  const S = {queued: ['warn', '변환 대기'], transcribing: ['', '텍스트로 바꾸는 중…'], done: ['ok', '변환 완료'], error: ['crit', '실패']};
  const mm = s => s ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : '';
  box.innerHTML = `<div class="card-h"><h3>녹음 → 회의록</h3><span class="hint">${off ? '<span class="down">수집 PC의 녹음 변환 프로그램이 꺼져 있어 변환이 멈춰 있습니다</span>' : noW ? `<span class="down">수집 PC에서 음성 인식을 준비하지 못했습니다${agent.whisper.error ? ' — ' + esc(agent.whisper.error) : ''}</span>` : '수집 PC가 차례로 텍스트로 바꿉니다 (외부 전송 없음)'}</span></div>
    <div class="rec-items">${rows.map(r => `<div class="rec-item" data-id="${esc(r.id)}"><div><b>${esc(r.store_name || '')}</b> <span class="hint">${esc(r.owner || '')} · ${esc(kst(r.created_at).slice(5))}${r.duration ? ' · ' + mm(+r.duration) : r.size ? ` · ${(r.size / 1e6).toFixed(1)}MB` : ''}</span></div>
      <span class="tag ${S[r.status][0]}">${S[r.status][1]}</span>
      ${r.status === 'done' ? `<span class="hint rec-snip">${esc((r.transcript || '').slice(0, 60))}…</span><button type="button" data-a="make">회의록 만들기</button>` : r.status === 'error' ? `<span class="hint rec-snip">${esc(r.error || '')}</span>${r.audio_deleted ? '' : '<button type="button" class="ghost" data-a="retry">다시 시도</button>'}` : '<span class="rec-snip"></span>'}
      ${r.created_by === ME.user_id || can('comms.setup') ? '<button type="button" class="ghost" data-a="del" aria-label="녹음 지우기">지우기</button>' : ''}</div>`).join('')}</div>`;
  box.querySelectorAll('.rec-item button').forEach(b => b.onclick = async () => {
    const id = b.closest('.rec-item').dataset.id, r = rows.find(x => x.id === id);
    if (b.dataset.a === 'make') return openCommEditor(null, {rec: r});
    try {
      if (b.dataset.a === 'retry') { await rpc('portal_rec_mark', {p_id: id, p_status: 'retry', p_comm: null}); toast('다시 변환합니다'); }
      if (b.dataset.a === 'del') { if (!confirm('이 녹음(과 변환된 글)을 지울까요?')) return; const x = await rpc('portal_rec_mark', {p_id: id, p_status: 'delete', p_comm: null}); if (x.path) SBC.storage.from('portal-audio').remove([x.path]).catch(() => {}); toast('지웠습니다'); }
    } catch (e) { toast(e.message); }
    renderRecordings();
  });
  if (rows.some(r => ['queued', 'transcribing'].includes(r.status))) recPoll = setTimeout(() => { if (tab === 'comms' && !CM.edit) renderRecordings(); }, 20000);
}
['#cmFrom', '#cmTo', '#cmState'].forEach(s => $(s).onchange = () => renderComms());
$('#cmQ').oninput = () => { clearTimeout($('#cmQ')._t); $('#cmQ')._t = setTimeout(() => renderComms(), 250); };
$('#cmPull').onclick = async () => {
  const b = $('#cmPull'); b.disabled = true; b.textContent = '가져오는 중…'; let n = 0;
  try { for (let i = 0; i < 10; i++) { const r = await callFn('portal-notion', {action: 'sync'}); n += r.synced; if (!r.more) break; } toast(`노션 기록 ${n}건을 가져왔습니다`); await renderComms(true); }
  catch (e) { toast('가져오지 못했습니다: ' + e.message); }
  finally { b.disabled = false; b.textContent = '노션에서 가져오기'; }
};
async function renderCmReports(){
  $('#cmAi').textContent = '기간 안 기록을 주제·매장·후속조치별로 자동 정리합니다 (외부 AI 없이 포털 안에서).';
  let list = [];
  try { list = await selAll('portal_comms_reports', 'id, d_from, d_to, model, created_at', b => b.order('created_at', {ascending: false})); } catch (e) { $('#cmRepList').innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
  $('#cmRepList').innerHTML = list.map(r => `<button type="button" class="rep-item ${r.id === CM.repSel ? 'on' : ''}" data-id="${r.id}"><b>${esc(r.d_from)} ~ ${esc(r.d_to.slice(5))}</b><span class="hint">${esc(r.model || '')} · ${esc(kst(r.created_at))}</span></button>`).join('') || '<p class="hint">아직 만든 보고서가 없습니다.</p>';
  $('#cmRepList').querySelectorAll('.rep-item').forEach(b => b.onclick = () => showCmReport(+b.dataset.id));
  if (!CM.repSel && list[0]) showCmReport(list[0].id);
}
async function showCmReport(id){
  CM.repSel = id;
  document.querySelectorAll('#cmRepList .rep-item').forEach(b => b.classList.toggle('on', +b.dataset.id === id));
  const {data} = await SBC.from('portal_comms_reports').select('*').eq('id', id).maybeSingle();
  if (!data) return;
  $('#cmRepTitle').textContent = `${data.d_from} ~ ${data.d_to} 점주 소통 보고`;
  $('#cmRepBody').innerHTML = md(data.body) + `<p class="hint rep-meta">작성 ${esc(kst(data.created_at))} · ${esc(data.model || '')}</p>`;
  $('#cmRepBody').dataset.raw = data.body;
}
$('#cmRepGo').onclick = async () => {
  const from = $('#cmFrom').value, to = $('#cmTo').value;
  try {
    const rows = await selAll('portal_comms', '*', b => b.gte('date', from).lte('date', to).order('date'));
    const R = CMX.report(rows, from, to);
    const r = await rpc('portal_comms_report_save', {p_from: from, p_to: to, p_body: R.md, p_facts: R.facts});
    toast('보고서를 만들었습니다'); CM.repSel = r.id; renderCmReports(); showCmReport(r.id);
  } catch (e) { toast('보고서를 만들지 못했습니다: ' + e.message); }
};
$('#cmRepCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#cmRepBody').dataset.raw || $('#cmRepBody').innerText); toast('복사했습니다'); } catch (e) { toast('복사하지 못했습니다'); } };

/* ================= 설정 (계정·권한) ================= */
const PERM_GUIDE = [
  ['대시보드 보기', '전체', '전체', '전체', '자기 조직 매장', '자기 담당 매장'],
  ['조직도·R&R·KPI 보기', '○', '○', '○', '○', '○'],
  ['조직·담당자·R&R·KPI 편집', '○', '○', '–', '–', '–'],
  ['팀 평가 점수 보기', '○', '○', '○', '자기 조직', '–'],
  ['팀 평가 점수 매기기·확정', '○', '○', '–', '–', '–'],
  ['업무 지시하기', '○', '○', '–', '자기 조직', '–'],
  ['업무 진행·완료 보고', '○', '○', '–', '자기 조직', '자기에게 온 업무'],
  ['업무 총괄 확인(완료 처리)', '○', '○', '–', '–', '–'],
  ['매장 담당 배정', '○', '○', '–', '자기 조직 안에서', '–'],
  ['수기 입력·엑셀 업로드', '○', '○', '–', '자기 조직 매장', '자기 매장'],
  ['데이터 갱신·연결 관리', '○', '○', '–', '–', '–'],
  ['일일 보고서 보기', '○', '○', '○', '–', '–'],
  ['일일 보고서 만들기', '○', '○', '–', '–', '–'],
  ['QSC 점검 보기', '전체', '전체', '전체', '자기 조직 매장', '자기 매장'],
  ['QSC 점검하기(매장 현장)', '○', '○', '–', '자기 조직 매장', '자기 매장'],
  ['QSC 제출 후 수정·취소, 등급·배수 기준', '○', '○', '–', '–', '–'],
  ['점주 소통 기록 보기(노션)', '전체', '전체', '전체', '자기 조직 매장', '자기 매장'],
  ['점주 소통 기록 쓰기·노션 가져오기', '○', '○', '–', '자기 조직 매장', '자기 매장'],
  ['노션 연결·소통 보고서 만들기', '○', '○', '보고서 보기', '–', '–'],
  ['계정 만들기·권한 바꾸기', '○', '○ (관리자 계정 제외)', '–', '–', '–'],
  ['메뉴 보기 권한 정하기(직급별·사람별)', '○', '○', '–', '–', '–'],
];
let USERS = [];
async function renderSettings(){
  $('#permTbl').innerHTML = `<thead><tr><th class="l">기능</th><th>관리자</th><th>본부장</th><th>대표</th><th>팀장</th><th>팀원</th></tr></thead><tbody>${PERM_GUIDE.map(r => `<tr><td class="l">${esc(r[0])}</td>${r.slice(1).map(c => `<td>${c === '○' ? '<b class="up">○</b>' : c === '–' ? '<span class="hint">–</span>' : esc(c)}</td>`).join('')}</tr>`).join('')}
    <tr><td class="l" colspan="6" style="white-space:normal"><span class="hint">특수 조직: 데스크오퍼레이션 소속(팀장·팀원)은 모든 매장을 보고 인건비·인사·근태·A/S·미수금을 입력합니다. 운영감찰교육팀 소속은 모든 매장을 보고 QSC·감찰 점수를 입력하며, 각 팀 평가의 QSC·감찰 항목 점수를 넣을 수 있습니다. ‘수집 PC’ 직급은 데이터 갱신 전용 계정입니다(화면 로그인 불가).</span></td></tr></tbody>`;
  renderMenuRoles();
  const alive = AGENT && ago(AGENT.heartbeat) < 180;
  $('#sysFacts').innerHTML = `<dt>수집 PC</dt><dd>${AGENT ? `${alive ? '<b class="up">켜짐</b>' : '<b class="down">꺼짐</b>'} · ${esc(AGENT.host || '')} · 마지막 신호 ${esc(AGENT.heartbeat || '')}` : '아직 연결된 적 없음 — 수집 PC에서 수집PC_계정등록.bat → 수집PC_실행.bat'}</dd>
    <dt>매일 자동 갱신</dt><dd>${esc((AGENT && AGENT.dailyTime) || '–')}${AGENT && AGENT.lastDaily ? ' · 마지막 ' + esc(AGENT.lastDaily) : ''}</dd>
    <dt>데이터</dt><dd>${DATA ? esc(DATA.generated) + ' 갱신' : '–'}</dd><dt>저장소</dt><dd>슈퍼베이스 (${esc(CFG.supabaseUrl.replace('https://', ''))})</dd>`;
  try { USERS = (await callFn('portal-admin', {action: 'list'})).users || []; } catch (e) { $('#usTbl').innerHTML = `<tr><td class="hint">${esc(e.message)}</td></tr>`; return; }
  const pOpts = sel => '<option value="">— 연결 안 함 —</option>' + ORG.people.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)} · ${esc(deptName(p.dept))}</option>`).join('');
  const rOpts = sel => Object.entries(ROLE_NAME).filter(([k]) => k !== 'admin' || ME.role === 'admin' || sel === 'admin').map(([k, n]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${n}</option>`).join('');
  $('#usTbl').innerHTML = `<thead><tr><th class="l">이름</th><th class="l">아이디</th><th class="l">직급</th><th class="l">연결 담당자 (소속 조직)</th><th class="l">메뉴</th><th>사용</th><th class="l">최근 로그인</th><th></th></tr></thead><tbody>` +
    USERS.map(u => `<tr data-u="${esc(u.user_id)}"><td class="l"><input type="text" value="${esc(u.name)}" data-f="name" aria-label="이름"></td><td class="l">${esc(u.login)}</td>
      <td class="l"><select data-f="role" aria-label="직급">${rOpts(u.role)}</select></td><td class="l"><select data-f="person" aria-label="연결 담당자">${pOpts(u.person)}</select></td>
      <td class="l mn-td">${menuCell(u)}</td>
      <td><input type="checkbox" data-f="active" ${u.active ? 'checked' : ''} aria-label="사용"></td><td class="l hint">${u.last_login ? esc(kst(u.last_login)) : '–'}</td>
      <td><button type="button" class="ghost" data-reset>비밀번호 초기화</button></td></tr>`).join('') + '</tbody>';
  $('#usTbl').querySelectorAll('[data-f]').forEach(el => el.onchange = async () => {
    const uidv = el.closest('tr').dataset.u, f = el.dataset.f, v = f === 'active' ? el.checked : el.value;
    try { await callFn('portal-admin', {action: 'update', user_id: uidv, [f]: v}); const u = USERS.find(x => x.user_id === uidv); if (u) u[f] = v; if (f === 'role') refreshMenuCells(); toast('저장했습니다'); } catch (e) { toast(e.message); renderSettings(); }
  });
  $('#usTbl').querySelectorAll('[data-reset]').forEach(b => b.onclick = () => resetPw(b.closest('tr').dataset.u));
  $('#usTbl').querySelectorAll('[data-menu]').forEach(b => b.onclick = () => editUserMenu(b.closest('tr').dataset.u));
}
/* 메뉴 보기 권한 — 직급 기본값 표 · 사람별 지정 */
const MENU_ROLES = ['ceo', 'lead', 'staff'];
function saveMenus(fn){ mutate(fn, false); applyMenus(); renderMenuRoles(); refreshMenuCells(); }
function renderMenuRoles(){
  const el = $('#menuRoles'); if (!el) return;
  const T = menuTabs();
  el.innerHTML = `<thead><tr><th class="l">메뉴</th><th>관리자·본부장</th>${MENU_ROLES.map(r => `<th>${ROLE_NAME[r]}</th>`).join('')}</tr></thead><tbody>${T.map(t => `<tr><td class="l">${esc(t.name)}</td><td><b class="up" title="늘 보임">○</b></td>${MENU_ROLES.map(r => {
    if (!roleHas(r, t.perm)) return `<td><span class="hint" title="이 직급은 이 화면의 자료 권한이 없습니다">–</span></td>`;
    const on = !(ORG.menus.roles[r] || []).includes(t.id);
    return `<td><label class="mn-ck"><input type="checkbox" data-r="${r}" data-t="${esc(t.id)}" ${on ? 'checked' : ''} aria-label="${esc(ROLE_NAME[r])} · ${esc(t.name)} 보기"></label></td>`; }).join('')}</tr>`).join('')}
    <tr><td class="l" colspan="${MENU_ROLES.length + 2}" style="white-space:normal"><span class="hint">‘–’는 직급 권한상 자료를 볼 수 없어 메뉴를 켤 수 없는 칸입니다. 메뉴를 끄면 왼쪽 목록에서만 사라지고, 자료 접근은 직급 권한이 그대로 정합니다.</span></td></tr></tbody>`;
  const edit = can('users');
  el.querySelectorAll('input[data-r]').forEach(c => { c.disabled = !edit; c.onchange = () => {
    const r = c.dataset.r, id = c.dataset.t, left = menuTabs().filter(t => roleHas(r, t.perm) && t.id !== id && !(ORG.menus.roles[r] || []).includes(t.id));
    if (!c.checked && !left.length) { c.checked = true; return toast('메뉴를 하나는 남겨야 합니다'); }
    saveMenus(() => { const off = new Set(ORG.menus.roles[r] || []); c.checked ? off.delete(id) : off.add(id); ORG.menus.roles[r] = [...off]; });
    toast(`${ROLE_NAME[r]} 기본 메뉴를 바꿨습니다`); }; });
}
function menuCell(u){
  if (MENU_ALL(u.role)) return '<span class="hint">전체</span>';
  if (u.role === 'system') return '<span class="hint">–</span>';
  const own = Array.isArray(ORG.menus.users[u.user_id]), n = menuTabs().filter(t => roleHas(u.role, t.perm) && !menuOff(u.role, u.user_id).includes(t.id)).length;
  return `<button type="button" class="ghost mn-btn${own ? ' own' : ''}" data-menu title="이 사람이 볼 메뉴 정하기">${own ? '직접 지정' : '직급 기본'} · ${n}개</button>`;
}
function refreshMenuCells(){
  document.querySelectorAll('#usTbl tr[data-u]').forEach(tr => { const u = USERS.find(x => x.user_id === tr.dataset.u), td = tr.querySelector('.mn-td'); if (!u || !td) return;
    td.innerHTML = menuCell(u); const b = td.querySelector('[data-menu]'); if (b) b.onclick = () => editUserMenu(u.user_id); });
}
function editUserMenu(user_id){
  const u = USERS.find(x => x.user_id === user_id); if (!u) return;
  const T = menuTabs().filter(t => roleHas(u.role, t.perm)), fm = $('#dlgForm');
  const own = Array.isArray(ORG.menus.users[user_id]), off = new Set(menuOff(u.role, user_id));
  fm.innerHTML = `<h3>${esc(u.name)} · 볼 메뉴</h3>
    <p class="desc">${esc(ROLE_NAME[u.role])} 직급입니다. ${own ? '지금은 <b>직접 지정</b>한 메뉴를 봅니다.' : '지금은 <b>직급 기본</b> 메뉴를 봅니다. 바꾸면 이 사람만 따로 정해집니다.'}</p>
    <div class="mn-list">${T.map(t => `<label class="chip mn-chip"><input type="checkbox" value="${esc(t.id)}" ${off.has(t.id) ? '' : 'checked'}> ${esc(t.name)}</label>`).join('')}</div>
    <p class="hint" style="margin-top:8px">직급 권한상 볼 수 없는 화면은 목록에 없습니다.</p>
    <div class="btns">${own ? '<button type="button" class="ghost" id="mnReset">직급 기본으로 되돌리기</button>' : '<span></span>'}<div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok">저장</button></div></div>`;
  const rs = $('#mnReset'); if (rs) rs.onclick = () => { saveMenus(() => { delete ORG.menus.users[user_id]; }); $('#dlg').close(); toast(`${u.name}: 직급 기본 메뉴로 되돌렸습니다`); };
  fm.onsubmit = ev => { if (ev.submitter && ev.submitter.value === 'cancel') return; ev.preventDefault();
    const hide = [...fm.querySelectorAll('.mn-list input')].filter(c => !c.checked).map(c => c.value);
    if (hide.length === T.length) return toast('메뉴를 하나는 남겨야 합니다');
    saveMenus(() => { ORG.menus.users[user_id] = hide; }); $('#dlg').close(); toast(`${u.name}의 메뉴를 저장했습니다`); };
  $('#dlg').showModal();
}
const genPw = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
function resetPw(user_id){
  const u = USERS.find(x => x.user_id === user_id), pw = genPw(), fm = $('#dlgForm');
  fm.innerHTML = `<h3>${esc(u.name)} 비밀번호 초기화</h3><label for="rpw">새 비밀번호 (8자 이상)</label><input id="rpw" type="text" value="${pw}" autocomplete="off">
    <p class="desc">이 비밀번호를 본인에게 직접 전달하고, 로그인 후 오른쪽 위 이름을 눌러 바꾸게 하세요.</p><div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok">바꾸기</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value === 'cancel') return; ev.preventDefault();
    try { await callFn('portal-admin', {action: 'reset', user_id, password: $('#rpw').value}); $('#dlg').close(); toast('비밀번호를 바꿨습니다'); } catch (e) { toast(e.message); } };
  $('#dlg').showModal();
}
$('#usNew').onclick = () => {
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>계정 만들기</h3>
    <label for="nuName">이름</label><input id="nuName" type="text" required>
    <label for="nuLogin">아이디 (영문·숫자 3~30자)</label><input id="nuLogin" type="text" required minlength="3" maxlength="30" autocomplete="off">
    <label for="nuRole">직급</label><select id="nuRole">${Object.entries(ROLE_NAME).filter(([k]) => k !== 'admin' || ME.role === 'admin').map(([k, n]) => `<option value="${k}"${k === 'staff' ? ' selected' : ''}>${n}</option>`).join('')}</select>
    <label for="nuPerson">연결 담당자 (팀장·팀원은 꼭 연결 — 소속 조직과 담당 매장이 정해집니다)</label><select id="nuPerson"><option value="">— 연결 안 함 —</option>${ORG.people.map(p => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(deptName(p.dept))}</option>`).join('')}</select>
    <label for="nuPw">처음 비밀번호</label><input id="nuPw" type="text" value="${genPw()}" autocomplete="off">
    <div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok">만들기</button></div></div>`;
  $('#nuPerson').onchange = () => { const p = ORG.people.find(x => x.id === $('#nuPerson').value); if (p && !$('#nuName').value) $('#nuName').value = p.name; };
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value === 'cancel') return; ev.preventDefault();
    try { await callFn('portal-admin', {action: 'create', name: $('#nuName').value.trim(), login: $('#nuLogin').value.trim(), role: $('#nuRole').value, person: $('#nuPerson').value, password: $('#nuPw').value});
      $('#dlg').close(); toast('계정을 만들었습니다. 아이디·비밀번호를 본인에게 전달하세요'); renderSettings(); } catch (e) { toast(e.message); } };
  $('#dlg').showModal();
};

/* ================= 로그인 · 시작 ================= */
let booting = true;   // 첫 데이터를 받기 전에는 '데이터 없음' 대신 스켈레톤을 보여 준다
async function loadOrg(){
  const [o, a, s, m, tk] = await Promise.all([
    SBC.from('portal_org').select('doc').eq('id', 1).maybeSingle(),
    selAll('portal_assign', 'store_id, person_id'), selAll('portal_scores', 'month, dept_id, kpi_id, value'),
    selAll('portal_score_meta', 'month, dept_id, note, locked, locked_at'), selAll('portal_tasks', 'doc')]);
  if (o.error) throw new Error(o.error.message);
  const doc = JSON.parse(JSON.stringify((o.data && o.data.doc) || {}));
  doc.assign = Object.fromEntries(a.map(r => [r.store_id, r.person_id]));
  doc.scores = {};
  const box = (mo, d) => ((doc.scores[mo] = doc.scores[mo] || {})[d] = doc.scores[mo][d] || {v: {}, note: '', locked: false});
  s.forEach(r => { box(r.month, r.dept_id).v[r.kpi_id] = +r.value; });
  m.forEach(r => { const b = box(r.month, r.dept_id); b.note = r.note || ''; b.locked = !!r.locked; b.lockedAt = r.locked_at || ''; });
  doc.tasks = tk.map(r => r.doc);
  ORG = normalize(doc);
  BASE = JSON.stringify(ORG);
}
async function loadData(){
  const [meta, rows, inp, qm] = await Promise.all([SBC.from('portal_meta').select('doc').eq('key', 'dashboard').maybeSingle(), selAll('portal_stores', 'doc'), selAll('portal_inputs', 'ds, month, store_id, vals'),
    SBC.from('portal_meta').select('key, doc').in('key', ['qsc_rule', 'qsc_checklist'])]);
  (qm.data || []).forEach(r => { if (r.key === 'qsc_rule') QRULE = r.doc; else QCL = r.doc; });
  DATA = meta.data ? {...meta.data.doc, stores: rows.map(r => r.doc)} : null;
  INPUTS = {};
  inp.forEach(r => { ((INPUTS[r.ds] = INPUTS[r.ds] || {})[r.month] = INPUTS[r.ds][r.month] || {})[r.store_id] = r.vals; });
  booting = false;
  if (DATA && can('org.edit')) applyDraft();
  renderAll();
}
/* ---- 메뉴 보기 권한 ----
   관리자·본부장은 늘 전체. 그 밖의 직급은 ① 사람별 지정 → ② 직급 기본 → ③ 전부 보임 순으로 정해진다.
   숨길 메뉴만 적어 두므로 나중에 새 메뉴가 생기면 처음엔 모두에게 보인다.
   메뉴를 숨겨도 자료 자체를 막는 것은 아니다 — 자료는 여전히 직급 권한과 슈퍼베이스가 막는다. */
const MENU_ALL = r => ['admin', 'head'].includes(r);
const menuTabs = () => [...document.querySelectorAll('#tabs [data-tab]')].filter(b => !['settings', 'help', 'ai'].includes(b.dataset.tab))
  .map(b => ({id: b.dataset.tab, name: b.textContent.trim(), perm: b.dataset.perm || ''}));
const roleHas = (role, perm) => !perm || (PERMS[role] || []).includes(perm) || (perm === 'task.view' && role !== 'staff');
const menuOff = (role, user_id) => { const M = (ORG && ORG.menus) || {roles: {}, users: {}}, u = M.users[user_id]; return Array.isArray(u) ? u : Array.isArray(M.roles[role]) ? M.roles[role] : []; };
const menuOk = id => !ME || MENU_ALL(ME.role) || !menuOff(ME.role, ME.user_id).includes(id);
function applyMenus(){
  const btns = [...document.querySelectorAll('#tabs [data-tab]')];
  btns.forEach(b => b.classList.toggle('hidden', (!!b.dataset.perm && !can(b.dataset.perm)) || !menuOk(b.dataset.tab)));
  const cur = btns.find(b => b.dataset.tab === tab);
  if (!cur || !cur.classList.contains('hidden')) return false;
  const first = btns.find(b => !b.classList.contains('hidden'));
  if (!first) return false;
  first.click(); return true;
}
function applyPerms(){
  applyMenus();
  $('#tab-org').classList.toggle('ro', !can('org.edit'));
  document.querySelectorAll('.btn-refresh').forEach(b => b.classList.toggle('hidden', !can('data.refresh')));
  $('#tkNew').classList.toggle('hidden', !can('task.create'));
  $('#undo').classList.toggle('hidden', ME.role === 'ceo');
  // 평가 화면: 팀원은 업무 지시만
  document.querySelectorAll('#orgView [data-v="home"], #orgView [data-v="score"]').forEach(b => b.classList.toggle('hidden', !can('score.view')));
  if (!can('score.view') && ['home', 'score'].includes(orgView)) setOrgView('tasks');
  $('#whoAmI').innerHTML = `<button type="button" class="ghost who-btn" title="비밀번호 바꾸기"><b>${esc(ME.name)}</b> · ${esc(ROLE_NAME[ME.role])}${ME.dept ? ' · ' + esc(deptName(ME.dept)) : ''}</button>`;
  $('#whoAmI').querySelector('button').onclick = changeMyPw;
  $('#logout').classList.remove('hidden');
}
function changeMyPw(){
  const fm = $('#dlgForm');
  fm.innerHTML = `<h3>내 비밀번호 바꾸기</h3><label for="mp1">새 비밀번호 (8자 이상)</label><input id="mp1" type="password" autocomplete="new-password" minlength="8" required>
    <label for="mp2">한 번 더</label><input id="mp2" type="password" autocomplete="new-password" required><div class="btns"><span></span><div><button value="cancel" class="ghost" formnovalidate>취소</button><button value="ok">바꾸기</button></div></div>`;
  fm.onsubmit = async ev => { if (ev.submitter && ev.submitter.value === 'cancel') return; ev.preventDefault();
    if ($('#mp1').value !== $('#mp2').value) { toast('두 비밀번호가 다릅니다'); return; }
    const {error} = await SBC.auth.updateUser({password: $('#mp1').value}); if (error) { toast(error.message); return; } $('#dlg').close(); toast('비밀번호를 바꿨습니다'); };
  $('#dlg').showModal();
}
$('#logout').onclick = async () => { await SBC.auth.signOut(); location.reload(); };
let setupMode = false;
async function showLogin(msg){
  $('#login').classList.remove('hidden');
  $('#loginErr').textContent = msg || '';
  $('#loginDesc').textContent = '확인 중…'; $('#lgBtn').disabled = true;
  try { setupMode = !!(await callFn('portal-admin', {action: 'status'})).needsSetup; } catch (e) { setupMode = false; }
  ['#lgName', '#lgNameL', '#lgPw2', '#lgPw2L'].forEach(s => $(s).classList.toggle('hidden', !setupMode));
  $('#loginDesc').textContent = setupMode ? '처음 사용입니다. 관리자 계정을 만드세요(이 계정으로 다른 사람 계정을 만듭니다).' : '발급받은 아이디와 비밀번호로 로그인하세요.';
  $('#lgBtn').textContent = setupMode ? '관리자 계정 만들기' : '로그인'; $('#lgBtn').disabled = false;
  $('#lgId').focus();
}
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  const id = $('#lgId').value.trim(), pw = $('#lgPw').value;
  $('#lgBtn').disabled = true; $('#loginErr').textContent = '';
  try {
    if (setupMode) {
      if (pw.length < 8) throw new Error('비밀번호는 8자 이상');
      if (pw !== $('#lgPw2').value) throw new Error('두 비밀번호가 다릅니다');
      await callFn('portal-admin', {action: 'bootstrap', login: id, name: $('#lgName').value.trim() || id, password: pw});
    }
    const {error} = await SBC.auth.signInWithPassword({email: `${id.toLowerCase()}@${CFG.loginDomain}`, password: pw});
    if (error) throw new Error(/Invalid login/i.test(error.message) ? '아이디 또는 비밀번호가 맞지 않습니다' : error.message);
    $('#login').classList.add('hidden');
    await enter();
  } catch (err) { $('#loginErr').textContent = err.message; }
  finally { $('#lgBtn').disabled = false; }
};
/* ================= AI 비서: 매장 분석 · 묻지 않은 질문 찾기 =================
   화면이 이미 가진 숫자(내 권한 안)만 모아 서버 함수 portal-ai 로 보냅니다. 점주 소통은 요청·후속조치만 보내고 원문은 보내지 않습니다. */
const AI = {status: null, scan: null, scanKey: '', probe: {}, ff: {}, sid: null, view: 'home'};
const aiMonth = () => ($('#fMonth') && $('#fMonth').value) || DATA.cur;
const r4 = v => v == null || !isFinite(v) ? null : +v.toFixed(4);
function aiEnsure(){
  if ($('#aiPanel')) return;
  document.body.insertAdjacentHTML('beforeend', `<button type="button" id="aiFab" class="ai-fab hidden" aria-controls="aiPanel" aria-expanded="false"><span class="ai-dot" aria-hidden="true"></span>AI 비서</button>
<aside id="aiPanel" class="ai-panel" aria-label="AI 비서" aria-hidden="true">
  <div class="ai-h"><button type="button" class="ghost ai-back hidden" id="aiBack" aria-label="처음으로">←</button><div><b>AI 비서</b><div class="hint" id="aiSub">매장이 왜 잘되는지, 왜 나빠지는지 숫자로 따져 봅니다</div></div><button type="button" class="ghost ai-x" id="aiClose" aria-label="닫기">✕</button></div>
  <div class="ai-pick"><input type="search" id="aiFind" list="aiStores" placeholder="매장 이름으로 찾기" autocomplete="off"><datalist id="aiStores"></datalist></div>
  <div class="ai-body" id="aiBody" aria-live="polite"></div>
</aside>`);
  $('#aiFab').onclick = () => aiOpen();
  $('#aiClose').onclick = aiClose;
  $('#aiBack').onclick = () => { AI.sid = null; aiHome(); };
  $('#aiFind').onchange = () => { const v = $('#aiFind').value.trim(), s = DATA && DATA.stores.find(x => x.name === v); if (s) { $('#aiFind').value = ''; aiStore(s.id); } };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#aiPanel').classList.contains('open') && !document.querySelector('dialog[open]')) aiClose(); });
}
function aiInit(){
  aiEnsure();
  if (!DATA) return;
  $('#aiFab').classList.remove('hidden');
  $('#aiStores').innerHTML = DATA.stores.filter(s => s.status !== '폐점').map(s => `<option value="${esc(s.name)}">`).join('');
}
function aiShow(){
  const p = $('#aiPanel'); if (p.classList.contains('open')) return;
  p.classList.add('open'); p.setAttribute('aria-hidden', 'false'); $('#aiFab').setAttribute('aria-expanded', 'true');
  setTimeout(() => $('#aiClose').focus(), 50);
}
function aiOpen(){ aiShow(); if (AI.sid) aiStore(AI.sid); else aiHome(); }
function aiClose(){ const p = $('#aiPanel'); p.classList.remove('open'); p.setAttribute('aria-hidden', 'true'); $('#aiFab').setAttribute('aria-expanded', 'false'); $('#aiFab').focus(); }
async function aiStatus(){
  if (AI.status) return AI.status;
  try { AI.status = await callFn('portal-ai', {action: 'status'}); } catch (e) { AI.status = {ai: false, err: e.message}; }
  return AI.status;
}
const aiWait = t => `<div class="ai-wait" role="status"><span class="ai-spin" aria-hidden="true"></span><div><b>${esc(t)}</b><div class="hint">보통 20~40초 걸립니다. 창을 닫아도 계속됩니다.</div></div></div>`;
const aiErr = (m, retry) => `<div class="ai-err"><b>분석하지 못했습니다</b><div>${esc(m)}</div>${retry ? `<button type="button" class="ghost" data-retry>다시 시도</button>` : ''}</div>`;
/* ---- 무료 방식: 자료와 질문을 복사해 claude.ai 에 붙여넣기 ----
   서버에 AI 키가 없으면 이 방식으로 동작합니다. 각자 쓰는 클로드 구독으로 답을 받으므로 사이트 비용이 들지 않습니다. */
const AI_SYS = `너는 생활맥주(수제맥주 프랜차이즈) 직영·가맹운영본부의 매장 분석 비서다. 읽는 사람은 본부장·팀장·담당자다.

자료
- 매출은 OKPOS 실매출(VAT 포함). 일평균 = 매출 ÷ 영업일수(매출이 있는 날). 진행 중인 달(partial 표시)은 그날까지라 합계가 작다 — 진행 중인 달은 합계가 아니라 일평균으로만 비교한다.
- 동원 배송 = 본사 지정 식자재(동원홈푸드) 배송액, VAT 별도. 비율 = 동원 배송 ÷ 매출 가액. 직영은 식재료율, 가맹은 본사 사입 비율이다. 가맹의 비율이 낮거나 0이면 사입 이탈(사입 외 구매) 의심 신호다.
- peer = 같은 구분(직영/가맹) 운영 매장 비교값. QSC = 본부 위생·서비스 점검(100점). comms = 점주 소통 기록(요청·후속조치). 비율 값은 0~1 소수다.

원칙
- 받은 숫자만 근거로 쓴다. 숫자를 지어내지 않는다. 계산한 값은 어떻게 계산했는지 짧게 밝힌다.
- 자료로 확인되는 사실과 추정(가설)을 구분한다. 추정에는 "가능성", "확인 필요"를 붙이고, 무엇을 보면 확인되는지 적는다.
- 자료에 없는 원인(상권 변화, 인력, 경쟁점, 날씨 등)은 단정하지 말고 확인할 질문으로 바꾼다.
- 짧고 구체적으로. 한국어 존댓말, 보고서 문체. 금액은 만원·억원 단위로 읽기 쉽게.`;
const AI_REP = `보고서 형식:
## 한 줄 결론
### 근거 (자료로 확인되는 것)
### 가능한 원인 (추정 — 확인 방법과 함께)
### 지금 할 일 (담당자가 이번 주에 할 수 있는 것 3개 이내)
### 더 필요한 자료`;
function aiPrompt(kind, facts, q){
  const ask = kind === 'scan'
    ? `아래는 ${facts.month} 기준 내가 볼 수 있는 운영 매장 전체 숫자다. 내가 묻지 않았더라도 지금 문제가 있거나 곧 문제가 될 매장, 그리고 눈에 띄게 잘되는 매장을 골라라.

답 형식:
- 먼저 전체 상황을 한두 문장으로.
- 살펴볼 매장 5~8곳 (나빠지는 곳 위주, 눈에 띄게 잘되는 곳 1~2곳 포함). 매장마다: 매장명 · 나빠짐/지켜볼 곳/잘됨 · 숫자 근거 한 문장 · 내가 확인해야 할 질문 한 문장.
- 질문에는 1번부터 번호를 붙이고, 마지막 줄에 "번호를 고르시면 보고서를 써 드립니다."라고 써라.
내가 번호를 고르면 그 질문에 답하는 짧은 보고서를 아래 형식으로 써라. 자료가 모자라면 무엇이 더 필요한지 말해라.

${AI_REP}`
    : kind === 'probe'
    ? `아래는 한 매장의 자료다. 이 매장이 잘되고 있는지 나빠지고 있는지 진단하고, 내가 묻지 않았더라도 확인해야 할 문제를 스스로 찾아 질문 선택지로 만들어라. 잘되는 매장이면 "왜 잘되는가, 다른 매장에 옮길 수 있는가" 쪽 질문도 넣어라.

답 형식:
- 판정(좋음/보통/주의/위험 중 하나)과 한 줄 진단
- 요약 2~3문장 (숫자 근거 포함)
- 눈에 띄는 신호 3~6개 (좋은 신호·나쁜 신호 표시)
- "물어보지 않으셨지만 확인해 볼 질문" 3~5개: 중요한 순으로 1번부터 번호, 질문마다 숫자 근거 한 문장
- 마지막 줄: "번호를 고르시면 보고서를 써 드립니다."
내가 번호를 고르거나 직접 질문하면 그 질문에 답하는 짧은 보고서를 아래 형식으로 써라.

${AI_REP}`
    : `아래 매장 자료로 이 질문에 답하는 짧은 보고서를 써라.

질문: ${q}

${AI_REP}`;
  return `${AI_SYS}\n\n---\n\n${ask}\n\n<자료>\n${JSON.stringify(facts)}\n</자료>`;
}
const AI_URL = 'https://claude.ai/new';
function aiClaude(text, box){
  const show = ok => {
    box.innerHTML = (ok
      ? `<div class="ai-ok"><b>✓ 복사했습니다</b><div>클로드 창의 입력칸에 <b>붙여넣기</b>(PC는 Ctrl+V, 휴대폰은 길게 눌러 붙여넣기)하고 보내세요.</div><a class="ai-open" href="${AI_URL}" target="_blank" rel="noopener">클로드 창이 안 열렸다면 여기를 누르세요 ↗</a></div>`
      : `<div class="ai-err"><b>자동 복사가 되지 않았습니다</b><div>아래 글을 전부 선택해 복사한 뒤 클로드에 붙여넣으세요.</div><a class="ai-open" href="${AI_URL}" target="_blank" rel="noopener">클로드 열기 ↗</a></div>`)
      + `<details class="ai-raw"${ok ? '' : ' open'}><summary>보낼 내용 보기 (${text.length.toLocaleString()}자)</summary><textarea readonly aria-label="클로드에 붙여넣을 내용"></textarea></details>`;
    const ta = box.querySelector('textarea'); ta.value = text;
    if (!ok) { ta.focus(); ta.select(); }
    box.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  };
  const cb = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
  cb.then(() => { const w = window.open(AI_URL, '_blank'); if (w) w.opener = null; show(true); }, () => show(false));
}
const aiFreeNote = `<p class="hint">자료와 질문을 복사하고 claude.ai 를 엽니다. 각자 쓰는 클로드 계정으로 답을 받으므로 사이트 비용은 들지 않습니다. 점주 소통은 요청·후속조치만 들어갑니다.</p>`;
function aiFreeHome(intro){
  const b = $('#aiBody');
  b.innerHTML = intro + `<div class="ai-free"><b>클로드에게 맡기기 (무료)</b>${aiFreeNote}
    <button type="button" id="aiScanGo" class="ai-go">오늘 살펴볼 매장 찾기 — 복사하고 클로드 열기</button>
    <p class="hint">클로드가 살펴볼 매장과 질문 선택지를 번호로 줍니다. 번호를 고르면 보고서를 써 줍니다.</p><div id="aiClMsg"></div></div>`;
  $('#aiScanGo').onclick = () => aiClaude(aiPrompt('scan', aiScanFacts()), $('#aiClMsg'));
}
function aiFreeStore(id, s, r, box){
  const key = id + '|' + aiMonth();
  const qs = [r.chg != null && r.chg < 0 ? '일평균 매출이 지난달보다 왜 줄었나?' : '이 매장은 왜 잘되고 있나? 다른 매장에 옮길 수 있는 점은?',
    s.type === '가맹' ? '동원 배송 비율로 보면 사입 이탈 가능성이 있나?' : '식재료율(동원 배송 비율)은 적정한가?',
    '같은 구분 매장들과 비교하면 무엇이 다른가?',
    ...(can('comms.view') ? ['점주 소통 기록에서 아직 해결되지 않은 일은 무엇인가?'] : []),
    '다음 달에 담당자가 가장 먼저 할 일은?'];
  box.innerHTML = `<div class="ai-free"><b>클로드에게 맡기기 (무료)</b>${aiFreeNote}
    <button type="button" class="ai-go" id="aiProbeGo" disabled>이 매장 진단 — 복사하고 클로드 열기</button>
    <p class="hint">클로드가 진단과 "물어보지 않았지만 확인할 질문"을 번호로 줍니다. 번호를 고르면 보고서를 써 줍니다.</p>
    <h4 class="ai-qh">바로 물어보기</h4>
    <div class="ai-qs">${qs.map((q, i) => `<button type="button" class="ai-q" data-i="${i}" disabled><span>${esc(q)}</span><small>이 질문으로 보고서 받기 — 복사하고 클로드 열기</small></button>`).join('')}</div>
    <form class="ai-own" id="aiOwn"><input type="text" id="aiAsk" placeholder="직접 묻기: 예) 9월부터 왜 떨어졌나?" maxlength="300"><button type="submit" disabled>복사</button></form>
    <div id="aiClMsg"></div></div>`;
  const go = (kind, q) => { const f = AI.ff[key]; if (!f) return toast('자료를 모으는 중입니다'); aiClaude(aiPrompt(kind, f, q), $('#aiClMsg')); };
  $('#aiProbeGo').onclick = () => go('probe');
  box.querySelectorAll('.ai-qs .ai-q').forEach(x => x.onclick = () => go('answer', qs[+x.dataset.i]));
  $('#aiOwn').onsubmit = e => { e.preventDefault(); const q = $('#aiAsk').value.trim(); if (q) go('answer', q); };
  const ready = () => box.querySelectorAll('button').forEach(x => x.disabled = false);
  if (AI.ff[key]) return ready();
  aiStoreFacts(id).then(f => { AI.ff[key] = f; if (AI.view === 'store:' + id) ready(); },
    e => { if (AI.view === 'store:' + id) $('#aiClMsg').innerHTML = aiErr('자료를 모으지 못했습니다 — ' + e.message); });
}
/* ---- 자료 모으기 ---- */
function aiScanFacts(){
  const month = aiMonth(), isCur = month === DATA.cur, all = storeRows(month), i = DATA.months.indexOf(month), m3 = DATA.months[i - 3];
  const medF = median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio));
  const rows = filtered(all).filter(r => r.status === '운영');
  return {month, partial: isCur ? `1~${DATA.curDay}일 진행 중` : null,
    filter: {type: $('#fType').value || '전체', team: $('#fDept').selectedOptions[0] ? $('#fDept').selectedOptions[0].textContent : '전체', person: $('#fPerson').selectedOptions[0] ? $('#fPerson').selectedOptions[0].textContent : '전체'},
    medianFranchiseRatio: r4(medF),
    stores: rows.map(r => { const b = m3 && r.s.sales[m3]; const a3 = b && b[3] ? b[1] / b[3] : null;
      return {id: r.id, name: r.name, type: r.type, team: r.dept || '미배정', person: r.person || '', sales: r.sil, perDay: r.avg ? Math.round(r.avg) : null,
        chgVsPrevMonth: r4(r.chg), chgVs3MonthsAgo: r.avg && a3 ? r4(r.avg / a3 - 1) : null, dongwonRatio: r4(r.ratio), flags: risks(r, medF, isCur).map(k => k[1])}; })};
}
async function aiStoreFacts(id){
  const s = DATA.stores.find(x => x.id === id), month = aiMonth(), isCur = month === DATA.cur, all = storeRows(month), r = all.find(x => x.id === id);
  const peers = all.filter(x => x.type === s.type && x.status === '운영' && x.avg);
  const medF = median(all.filter(x => x.type === '가맹' && x.sil && x.fg).map(x => x.ratio));
  const [q, c] = await Promise.all([
    SBC.from('portal_qsc').select('month, status, score, grade, critical_fail').eq('store_id', id).order('month', {ascending: false}).limit(6).then(x => x.data || [], () => []),
    can('comms.view') ? SBC.from('portal_comms').select('date, kind, title, requests, followup, status, due').eq('store_id', id).order('date', {ascending: false}).limit(15).then(x => x.data || [], () => []) : Promise.resolve([])]);
  return {store: {id, name: s.name, type: s.type, region: s.region, gu: s.gu, status: s.status, person: r.person || '미배정', team: r.dept || '미배정', excelFlag: s.risk || null},
    month, cur: DATA.cur, curDay: DATA.curDay,
    monthly: DATA.months.map(m => { const a = s.sales[m] || [0, 0, 0, 0], fg = s.fg[m] || 0;
      return {month: m, partial: m === DATA.cur ? `1~${DATA.curDay}일` : undefined, sales: a[1], days: a[3], perDay: a[3] ? Math.round(a[1] / a[3]) : null, dongwon: fg, dongwonRatio: a[2] ? r4(fg / a[2]) : null}; }),
    peer: {type: s.type, stores: peers.length, medianPerDay: Math.round(median(peers.map(x => x.avg)) || 0), rankByPerDay: r.avg ? peers.filter(x => x.avg > r.avg).length + 1 : null,
      medianDongwonRatio: r4(median(peers.filter(x => x.fg && x.ratio != null).map(x => x.ratio)))},
    flags: risks(r, medF, isCur).map(k => k[1]),
    qsc: q.filter(x => x.status !== 'draft'),
    comms: c.map(x => ({date: x.date, kind: x.kind, title: x.title, requests: x.requests, followup: x.followup, status: x.status, due: x.due}))};
}
/* ---- 첫 화면: 오늘 살펴볼 매장 ---- */
async function aiHome(){
  AI.view = 'home'; $('#aiBack').classList.add('hidden');
  const b = $('#aiBody'), key = [aiMonth(), $('#fType').value, $('#fDept').value, $('#fPerson').value].join('|');
  const intro = `<p class="desc">내가 묻지 않았더라도 지금 봐야 할 매장과 질문을 AI가 먼저 찾아 줍니다. 대시보드 위 필터(월·구분·조직·담당자) 범위 안에서 봅니다. 매장별 상세 표의 행을 누르거나 위에서 매장을 찾아도 됩니다.</p>`;
  if (AI.scan && AI.scanKey === key) return aiScanView();
  b.innerHTML = intro;
  const st = await aiStatus(); if (AI.view !== 'home') return;
  if (!st.ai) return aiFreeHome(intro);
  b.innerHTML = intro + `<button type="button" id="aiScanGo" class="ai-go">오늘 살펴볼 매장 찾기</button>`;
  $('#aiScanGo').onclick = async () => {
    b.innerHTML = aiWait('전체 매장 숫자를 살펴보는 중');
    try { AI.scan = await callFn('portal-ai', {action: 'scan', facts: aiScanFacts()}); AI.scanKey = key; if (AI.view === 'home') aiScanView(); }
    catch (e) { if (AI.view !== 'home') return; b.innerHTML = aiErr(e.message, true); b.querySelector('[data-retry]').onclick = aiHome; }
  };
}
function aiScanView(){
  const S = AI.scan, T = {bad: ['crit', '나빠짐'], watch: ['warn', '지켜볼 곳'], good: ['ok', '잘됨']};
  $('#aiBody').innerHTML = `<div class="ai-head"><p>${esc(S.headline)}</p><span class="hint">${esc(aiMonth())} · ${esc(S.model || '')}</span></div>
    <div class="ai-picks">${(S.picks || []).map((p, i) => { const s = DATA.stores.find(x => x.id === p.store_id) || DATA.stores.find(x => x.name === p.store_name); const t = T[p.tone] || T.watch;
      return `<div class="ai-pickc"><div class="ai-pt"><b>${esc(s ? s.name : p.store_name)}</b><span class="tag ${t[0]}">${t[1]}</span></div><div class="ai-why">${esc(p.reason)}</div>
        ${s ? `<button type="button" class="ai-q" data-i="${i}" data-sid="${esc(s.id)}"><span>${esc(p.question)}</span><small>이 질문으로 보고서 받기</small></button><button type="button" class="ghost ai-more" data-sid="${esc(s.id)}">이 매장 진단 보기</button>` : ''}</div>`; }).join('')}</div>
    <button type="button" class="ghost" id="aiRescan" style="margin-top:12px">다시 찾기</button>`;
  $('#aiBody').querySelectorAll('.ai-q').forEach(x => x.onclick = () => aiStore(x.dataset.sid, S.picks[+x.dataset.i].question));
  $('#aiBody').querySelectorAll('.ai-more').forEach(x => x.onclick = () => aiStore(x.dataset.sid));
  $('#aiRescan').onclick = () => { AI.scan = null; aiHome(); $('#aiScanGo') && $('#aiScanGo').click(); };
}
/* ---- 매장 한 곳 ---- */
function aiSpark(s){
  const ms = DATA.months, v = ms.map(m => { const a = s.sales[m] || [0, 0, 0, 0]; return a[3] ? a[1] / a[3] : null; }), mx = Math.max(1, ...v.filter(x => x != null));
  return `<div class="ai-spark" aria-label="월별 일평균 매출">${ms.map((m, i) => `<div><i style="height:${v[i] ? Math.max(4, v[i] / mx * 100) : 0}%" class="${m === aiMonth() ? 'on' : ''}" title="${m} 일평균 ${v[i] ? won(v[i]) + '원' : '없음'}"></i><span>${m.slice(5)}</span></div>`).join('')}</div>`;
}
async function aiStore(id, question){
  aiShow();
  AI.sid = id; AI.view = 'store:' + id; $('#aiBack').classList.remove('hidden');
  const s = DATA.stores.find(x => x.id === id); if (!s) return;
  const r = storeRows(aiMonth()).find(x => x.id === id), b = $('#aiBody');
  b.innerHTML = `<div class="ai-store"><div class="ai-pt"><b>${esc(s.name)}</b><span class="tag ${s.type === '직영' ? 'd' : 'f'}">${esc(s.type)}</span></div>
    <div class="hint">${esc(r.person || '미배정')}${r.dept ? ' · ' + esc(r.dept) : ''} · ${esc(s.region || '')} · ${esc(aiMonth())}</div>
    <div class="ai-nums"><div><span class="hint">매출</span><b>${r.sil ? eok(r.sil) + '원' : '–'}</b></div><div><span class="hint">일평균</span><b>${r.avg ? eok(r.avg) + '원' : '–'}</b><span>${delta(r.chg)}</span></div><div><span class="hint">동원 비율</span><b>${pct(r.ratio)}</b></div></div>
    ${aiSpark(s)}</div><div id="aiStoreBody"></div>`;
  const box = $('#aiStoreBody'), st = await aiStatus();
  if (AI.view !== 'store:' + id) return;
  if (!st.ai) return aiFreeStore(id, s, r, box);
  const key = id + '|' + aiMonth();
  if (!AI.probe[key]) {
    box.innerHTML = aiWait('이 매장을 진단하는 중');
    try { const facts = await aiStoreFacts(id); AI.probe[key] = {facts, res: await callFn('portal-ai', {action: 'probe', facts})}; }
    catch (e) { if (AI.view !== 'store:' + id) return; box.innerHTML = aiErr(e.message, true); box.querySelector('[data-retry]').onclick = () => aiStore(id, question); return; }
    if (AI.view !== 'store:' + id) return;
  }
  const P = AI.probe[key].res, V = {'좋음': 'ok', '보통': '', '주의': 'warn', '위험': 'crit'}, tone = {good: 'up', bad: 'down', neutral: 'hint'};
  box.innerHTML = `<div class="ai-verdict"><span class="tag ${V[P.verdict] || ''}">${esc(P.verdict)}</span><b>${esc(P.headline)}</b></div><p class="ai-sum">${esc(P.summary)}</p>
    <ul class="ai-sig">${(P.signals || []).map(x => `<li class="${tone[x.tone] || ''}-s"><b>${esc(x.title)}</b><span>${esc(x.detail)}</span></li>`).join('')}</ul>
    <h4 class="ai-qh">물어보지 않으셨지만 확인해 볼 질문</h4>
    <div class="ai-qs">${(P.questions || []).map((x, i) => `<button type="button" class="ai-q" data-i="${i}"><span>${esc(x.q)}</span><small>${esc(x.why)}</small></button>`).join('')}</div>
    <form class="ai-own" id="aiOwn"><input type="text" id="aiAsk" placeholder="직접 묻기: 예) 9월부터 왜 떨어졌나?" maxlength="300"><button type="submit">묻기</button></form>
    <div id="aiAns"></div>`;
  box.querySelectorAll('.ai-qs .ai-q').forEach(x => x.onclick = () => aiAnswer(id, P.questions[+x.dataset.i].q));
  $('#aiOwn').onsubmit = e => { e.preventDefault(); const q = $('#aiAsk').value.trim(); if (q) aiAnswer(id, q); };
  if (question) aiAnswer(id, question);
}
async function aiAnswer(id, q){
  const key = id + '|' + aiMonth(), box = $('#aiAns'); if (!box || !AI.probe[key]) return;
  box.innerHTML = `<div class="ai-asked"><span class="hint">질문</span><b>${esc(q)}</b></div>` + aiWait('보고서를 쓰는 중');
  box.scrollIntoView({behavior: 'smooth', block: 'start'});
  try {
    const r = await callFn('portal-ai', {action: 'answer', facts: AI.probe[key].facts, question: q});
    if (AI.view !== 'store:' + id) return;
    const s = DATA.stores.find(x => x.id === id), head = `# ${s.name} — ${q}\n\n`;
    box.innerHTML = `<div class="ai-asked"><span class="hint">질문</span><b>${esc(q)}</b></div><article class="report ai-rep">${md(r.body)}</article>
      <p class="hint">${esc(r.model || '')} · ${esc(aiMonth())} 숫자 기준 · AI가 쓴 글이라 틀릴 수 있으니 숫자를 확인하세요${r.truncated ? ' · 글이 길어 끝이 잘렸습니다' : ''}</p>
      <div class="ai-act"><button type="button" class="ghost" id="aiCopy">복사</button></div>`;
    $('#aiCopy').onclick = () => navigator.clipboard.writeText(head + r.body).then(() => toast('복사했습니다'), () => toast('복사하지 못했습니다'));
  } catch (e) { if (AI.view !== 'store:' + id) return; box.innerHTML = aiErr(e.message, true); box.querySelector('[data-retry]').onclick = () => aiAnswer(id, q); }
}

/* ================= 업무 기한 · 캘린더 · 수치 근거 =================
   업무 지시(ORG.tasks)를 그대로 씁니다. 새 표는 없습니다.
   완료 = ‘완료 보고’(또는 ‘총괄 확인’)로 옮긴 날 (업무 기록 log 에서 읽음). */
const TASK_PEN = {h: 3, m: 2, l: 1}, TASK_PEN_MAX = 10;
const TASK_ST = {open: '진행 중', done: '기한 내 완료', lateDone: '늦게 완료', late: '기한 지남'};
function taskDoneAt(t){
  if (!['보고', '확인'].includes(t.lane)) return null;
  let at = null;
  (t.log || []).forEach(([w, x]) => { if (/완료 보고|총괄 확인/.test(x)) { if (!at) at = String(w).slice(0, 10); } else if (/진행 중|총괄 지시/.test(x)) at = null; });
  return at || t.doneAt || t.due || today();   // 기록이 없는 옛 업무는 기한 내 완료로 봄
}
function taskState(t){
  const done = taskDoneAt(t);
  if (done) return {k: t.due && done > t.due ? 'lateDone' : 'done', done};
  return {k: t.due && t.due < today() ? 'late' : 'open'};
}
// 그 달에 마감인 업무 중 늦은 것 → 팀 평가 감점 (긴급 3 · 보통 2 · 낮음 1, 팀당 최대 10점)
function taskPenalty(d, month){
  const mine = ORG.tasks.filter(t => t.dept === d.id && t.due && t.due.slice(0, 7) === month);
  const list = mine.filter(t => !t.noPen).map(t => ({t, s: taskState(t)})).filter(x => x.s.k === 'late' || x.s.k === 'lateDone');
  const raw = list.reduce((a, x) => a + (TASK_PEN[x.t.pri] || 2), 0);
  return {list, raw, pts: Math.min(TASK_PEN_MAX, raw), n: mine.length};
}
function penRow(T){
  const P = T.pen;
  return `<div class="it pen-row"><div class="t"><b>업무 지시 기한 감점</b> <span class="src s-input">자동</span>
    <div class="m">${P.list.map(x => `${esc(x.t.title)} (${x.t.due.slice(5)} 마감 · ${TASK_ST[x.s.k]}${x.s.done ? ' ' + x.s.done.slice(5) : ''} · −${TASK_PEN[x.t.pri] || 2})`).join(' / ')}${P.raw > P.pts ? ` · 최대 ${TASK_PEN_MAX}점까지만` : ''}</div></div>
    <div class="m" style="font-size:12px;color:var(--ink3)">평가 점수 ${T.raw == null ? '–' : T.raw.toFixed(1)} → ${T.total == null ? '–' : T.total.toFixed(1)}</div>
    <div class="pts" style="color:var(--crit);font-weight:700">−${P.pts}</div><span></span></div>`;
}

/* ---- 업무 캘린더 (대시보드 맨 위) ---- */
const CAL = {ym: null, team: null, who: ''};   // who: 담당자 한 명만 보기
const TEAM_COL = ['#2f5bff', '#e5484d', '#f5a700', '#16a34a', '#a855f7', '#0ea5e9', '#f97316', '#64748b'];
const teamCol = did => { const i = ORG.depts.findIndex(d => d.id === did); return i < 0 ? '#8a8a86' : TEAM_COL[i % TEAM_COL.length]; };
function calEnsure(){
  if ($('#calCard')) return;
  $('#kpis').insertAdjacentHTML('afterend', `<div class="card cal-card" id="calCard">
    <div class="card-h"><h3>업무 캘린더</h3><div class="cal-nav"><button type="button" class="ghost" id="calPrev" aria-label="이전 달">‹</button><b id="calTitle" aria-live="polite"></b><button type="button" class="ghost" id="calNext" aria-label="다음 달">›</button><button type="button" class="ghost" id="calToday">오늘</button><button type="button" id="calNew" class="hidden">+ 업무 지시</button>${window.VISITS ? '<button type="button" id="calVisit" class="ghost" data-vplan="">+ 방문 일정</button>' : ''}</div></div>
    <p class="desc">${window.VISITS ? '업무 마감일과 SV 매장 방문 일정(누가 → 어디)을 함께 봅니다. 방문은 ‘+ 방문 일정’으로 잡고, 현장 모드에서 기록하면 ‘방문함’으로 바뀝니다. ' : ''}본부장이 지시한 업무의 마감일입니다. 팀을 고르면 그 팀 일정만 보입니다. 마감일까지 ‘완료 보고’로 옮기지 못하면 그 달 팀 평가에서 감점됩니다.</p>
    <div class="cal-teams" id="calTeams"></div>
    <div class="cal-wrap"><div class="cal-grid" id="calGrid"></div><aside class="cal-side" id="calSide"></aside></div></div>`);
  const shift = n => { const [y, m] = CAL.ym.split('-').map(Number), d = new Date(y, m - 1 + n, 1); CAL.ym = d.toLocaleDateString('sv').slice(0, 7); renderCal(n < 0 ? 'r' : 'l'); };
  $('#calPrev').onclick = () => shift(-1); $('#calNext').onclick = () => shift(1);
  $('#calToday').onclick = () => { const was = CAL.ym; CAL.ym = today().slice(0, 7); renderCal(CAL.ym < was ? 'r' : CAL.ym > was ? 'l' : ''); };
  $('#calNew').onclick = () => editTask(null, {dept: CAL.team, due: CAL.ym === today().slice(0, 7) ? today() : CAL.ym + '-01'});
}
function renderCal(dir){
  const card = $('#calCard'); if (!card || !ORG) return;
  if (!CAL.ym) CAL.ym = today().slice(0, 7);
  if (CAL.team == null) CAL.team = !can('view.all') && ME.dept ? ME.dept : '';
  $('#calNew').classList.toggle('hidden', !can('task.create'));
  const [y, m] = CAL.ym.split('-').map(Number), lead = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate(), td = today();
  const depts = ORG.depts.filter(d => d.kind !== '지원' || ORG.tasks.some(t => t.dept === d.id));
  const VS = window.VISITS, vmode = VS ? VS.mode : 'task', vrows = VS && vmode !== 'task' ? (VS.forMonth(CAL.ym) || []).filter(c => !CAL.team || VS.teamOf(c) === CAL.team) : [];
  const vDay = {}; vrows.forEach(c => (vDay[c.date] = vDay[c.date] || []).push(c));
  const teamTasks = ORG.tasks.filter(t => t.due && (!CAL.team || t.dept === CAL.team) && vmode !== 'visit');
  const whoIds = [...new Set(teamTasks.map(t => t.who).filter(Boolean))].filter(id => ORG.people.some(p => p.id === id));
  if (CAL.who && !whoIds.includes(CAL.who)) CAL.who = '';
  const list = teamTasks.filter(t => !CAL.who || t.who === CAL.who);
  const unread = t => t.who && t.lane === '지시' && !taskAck(t);
  const byDay = {}; list.forEach(t => { if (t.due.slice(0, 7) === CAL.ym) (byDay[t.due] = byDay[t.due] || []).push(t); });
  const PR = {h: 0, m: 1, l: 2};
  $('#calTitle').textContent = `${y}년 ${m}월`;
  $('#calTeams').innerHTML = (VS ? VS.modeBar() : '') + `<button type="button" class="chip${!CAL.team ? ' on' : ''}" data-t="">전체</button>` + depts.map(d => `<button type="button" class="chip${CAL.team === d.id ? ' on' : ''}" data-t="${esc(d.id)}"><i style="background:${teamCol(d.id)}"></i>${esc(d.name)}</button>`).join('')
    + (whoIds.length > 1 || CAL.who ? `<span class="cal-who" role="group" aria-label="담당자별 보기"><small>담당자</small><button type="button" class="chip${!CAL.who ? ' on' : ''}" data-w="">모두</button>${whoIds.map(id => [id, personName(id)]).sort((a, b) => a[1].localeCompare(b[1], 'ko')).map(([id, n]) => { const k = teamTasks.filter(t => t.who === id && taskState(t).k !== 'done'), u = k.filter(unread).length; return `<button type="button" class="chip${CAL.who === id ? ' on' : ''}" data-w="${esc(id)}">${esc(n)} <em>${k.length}</em>${u ? `<b class="cw-new" title="수신 확인 안 한 업무 ${u}건">${u}</b>` : ''}</button>`; }).join('')}</span>` : '');
  const chip = t => { const st = taskState(t), n = personName(t.who), un = unread(t); return `<button type="button" class="ct s-${st.k}${un ? ' unread' : ''}" data-id="${esc(t.id)}" style="--tc:${teamCol(t.dept)}" title="${esc(deptName(t.dept))} · ${esc(n || '담당 미정')} · ${esc(t.title)} · ${TASK_ST[st.k]}${un ? ' · 아직 수신 확인 안 함' : ''}">${st.k === 'late' ? '<b>!</b>' : st.k === 'open' ? '' : '<b>✓</b>'}<span>${n && !CAL.who ? `<em class="ct-who">${esc(n)}</em>` : ''}${esc(t.title)}</span></button>`; };
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cd out" aria-hidden="true"></div>');
  for (let dd = 1; dd <= days; dd++) {
    const ds = `${CAL.ym}-${String(dd).padStart(2, '0')}`, ts = (byDay[ds] || []).sort((a, b) => (PR[a.pri] ?? 1) - (PR[b.pri] ?? 1)), wd = (lead + dd - 1) % 7;
    const EX = window.CAL_EXTRA, items = [...(EX ? EX.chips(ds) : []), ...ts.map(chip), ...(vDay[ds] || []).sort((a, b) => VS.timeOf(a).localeCompare(VS.timeOf(b))).map(VS ? VS.chip : () => '')], lim = VS ? 4 : 3;
    cells.push(`<div class="cd${ds === td ? ' today' : ''}${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}${ds < td ? ' past' : ''}${items.length ? ' has' : ''}" data-d="${ds}" style="--i:${dd}"><span class="cdn">${dd}</span>
      ${items.slice(0, lim).join('')}${items.length > lim ? `<button type="button" class="ct more" data-more="${ds}">+${items.length - lim}건 더</button>` : ''}</div>`);
  }
  while (cells.length % 7) cells.push('<div class="cd out" aria-hidden="true"></div>');
  const g = $('#calGrid');
  g.innerHTML = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) => `<div class="wd${i === 0 ? ' sun' : i === 6 ? ' sat' : ''}">${w}</div>`).join('') + cells.join('');
  if (dir) { g.classList.remove('slide-l', 'slide-r'); void g.offsetWidth; g.classList.add('slide-' + dir); }
  // 옆: 요약 · 기한 지남 · 7일 안 마감
  const inM = list.filter(t => t.due.slice(0, 7) === CAL.ym), cnt = k => inM.filter(t => taskState(t).k === k).length;
  const late = list.filter(t => taskState(t).k === 'late').sort((a, b) => a.due.localeCompare(b.due));
  const wk = new Date(); wk.setDate(wk.getDate() + 7); const wks = wk.toLocaleDateString('sv');
  const soon = list.filter(t => taskState(t).k === 'open' && t.due >= td && t.due <= wks).sort((a, b) => a.due.localeCompare(b.due));
  const pen = (CAL.team ? ORG.depts.filter(d => d.id === CAL.team) : depts).reduce((a, d) => a + taskPenalty(d, CAL.ym).pts, 0);
  const row = t => { const st = taskState(t); return `<button type="button" class="cl s-${st.k}" data-id="${esc(t.id)}" style="--tc:${teamCol(t.dept)}"><i aria-hidden="true"></i><span><b>${esc(t.title)}</b><small>${esc(deptName(t.dept))} · ${esc(personName(t.who) || '담당 미정')}</small></span><em>${esc(t.due.slice(5).replace('-', '/'))}</em></button>`; };
  $('#calSide').innerHTML = `<div class="cal-sum"><div><small>이 달 마감</small><b>${inM.length}</b></div><div><small>기한 내 완료</small><b>${cnt('done')}</b></div><div><small>늦음·지남</small><b class="bad">${cnt('late') + cnt('lateDone')}</b></div><div><small>KPI 감점</small><b class="bad">${pen ? '−' + pen : '0'}</b></div></div>
    ${(() => { const un = list.filter(t => unread(t) && taskState(t).k !== 'done').sort((a, b) => a.due.localeCompare(b.due)); return taskBoss() || ME.role === 'lead' ? `<h4>수신 확인 대기 <span class="hint">${un.length}건 · 담당자가 아직 안 열어 봄</span></h4><div class="cl-list">${un.slice(0, 6).map(row).join('') || '<p class="hint">모두 확인했습니다</p>'}</div>` : ''; })()}
    <h4>기한 지남 <span class="hint">${late.length}건</span></h4><div class="cl-list">${late.slice(0, 6).map(row).join('') || '<p class="hint">없습니다</p>'}</div>
    <h4>7일 안 마감 <span class="hint">${soon.length}건</span></h4><div class="cl-list">${soon.slice(0, 6).map(row).join('') || '<p class="hint">없습니다</p>'}</div>
    ${VS && vmode !== 'task' ? VS.side(CAL.ym, CAL.team) : ''}
    <p class="hint cal-rule">감점: 긴급 ${TASK_PEN.h}점 · 보통 ${TASK_PEN.m}점 · 낮음 ${TASK_PEN.l}점, 팀당 한 달 최대 ${TASK_PEN_MAX}점. 마감일이 있는 달의 팀 평가에서 빠집니다. 본부장은 업무 창에서 ‘감점에서 빼기’를 켤 수 있습니다.</p>`;
  card.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { CAL.team = b.dataset.t; CAL.who = ''; renderCal(); });
  card.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { CAL.who = b.dataset.w; renderCal(); });
  card.querySelectorAll('[data-id]').forEach(b => b.onclick = e => { e.stopPropagation(); editTask(ORG.tasks.find(t => t.id === b.dataset.id)); });
  card.querySelectorAll('[data-more]').forEach(b => b.onclick = e => { e.stopPropagation(); calDay(b.dataset.more); });
  if (VS) VS.bind(card);
  if (window.CAL_EXTRA) window.CAL_EXTRA.bind(card);   // 대표이사 일정 (ai-inbox.js)
  // 날짜를 누르면 그날 일정부터 보여 줌 (업무 지시·방문 일정 추가는 그 창 안의 버튼으로)
  g.querySelectorAll('.cd[data-d]').forEach(c => c.onclick = () => calDay(c.dataset.d));
}
function calDay(ds){
  const VS = window.VISITS, td = today(), f = $('#dlgForm'), PR = {h: 0, m: 1, l: 2};
  const d0 = new Date(ds + 'T00:00:00'), wd = '일월화수목금토'[d0.getDay()];
  const rel = ds === td ? '오늘' : (() => { const n = Math.round((d0 - new Date(td + 'T00:00:00')) / 864e5); return n > 0 ? `${n}일 뒤` : `${-n}일 전`; })();
  const scope = t => (!CAL.team || t.dept === CAL.team) && (!CAL.who || t.who === CAL.who);
  const due = ORG.tasks.filter(t => t.due === ds && scope(t)).sort((a, b) => (PR[a.pri] ?? 1) - (PR[b.pri] ?? 1));
  const made = ORG.tasks.filter(t => String(t.created || '').slice(0, 10) === ds && t.due !== ds && scope(t));
  const open = ORG.tasks.filter(t => t.due && t.due > ds && String(t.created || '').slice(0, 10) < ds && !['보고', '확인'].includes(t.lane) && ds >= td && scope(t));
  const row = (t, tail) => { const st = taskState(t), un = t.who && t.lane === '지시' && !taskAck(t);
    return `<button type="button" class="cl s-${st.k}" data-id="${esc(t.id)}" style="--tc:${teamCol(t.dept)}"><i aria-hidden="true"></i><span><b>${t.pri === 'h' ? '<em class="cd-urg">긴급</em>' : ''}${esc(t.title)}</b><small>${esc(personName(t.who) || '담당 미정')} · ${esc(deptName(t.dept))} · ${TASK_ST[st.k]}${t.who ? (un ? ' · <span class="cd-un">수신 확인 전</span>' : taskAck(t) ? ' · 수신 확인' : '') : ''}</small></span>${tail ? `<em>${tail}</em>` : ''}</button>`; };
  const vis = VS ? VS.dayList(ds) : '';
  const EX = window.CAL_EXTRA, exList = EX ? EX.dayList(ds) : '', nEx = EX ? EX.count(ds) : 0;
  const nVis = VS ? (vis.match(/data-vid=/g) || []).length : 0;
  const who = CAL.who ? personName(CAL.who) : CAL.team ? deptName(CAL.team) : '';
  const sec = (title, n, body, hint) => `<section class="cd-sec"><h4>${title} <span class="hint">${n}건${hint ? ' · ' + hint : ''}</span></h4>${body}</section>`;
  f.innerHTML = `<div class="cd-head"><div class="cd-date"><b>${+ds.slice(8)}</b><span>${ds.slice(0, 4)}년 ${+ds.slice(5, 7)}월 · ${wd}요일</span><small>${rel}${who ? ' · ' + esc(who) + '만 보는 중' : ''}</small></div>
      <div class="cd-count"><span><b>${due.length}</b>마감</span>${VS ? `<span><b>${nVis}</b>방문</span>` : ''}<span><b>${made.length}</b>지시</span>${EX ? `<span><b>${nEx}</b>내 일정</span>` : ''}</div></div>
    <div class="cd-body">
      ${due.length || nVis || made.length || nEx ? '' : '<p class="cd-empty">이날 잡힌 일정이 없습니다.</p>'}
      ${exList}
      ${due.length ? sec('이날 마감 업무', due.length, `<div class="cl-list">${due.map(t => row(t)).join('')}</div>`) : ''}
      ${vis ? `<section class="cd-sec">${vis}</section>` : ''}
      ${made.length ? sec('이날 지시된 업무', made.length, `<div class="cl-list">${made.map(t => row(t, '기한 ' + esc(t.due.slice(5).replace('-', '/')))).join('')}</div>`, '마감은 다른 날') : ''}
      ${open.length ? `<details class="cd-more"><summary>이날 진행 중인 업무 ${open.length}건 <span class="hint">(마감 전)</span></summary><div class="cl-list">${open.sort((a, b) => a.due.localeCompare(b.due)).slice(0, 30).map(t => row(t, '기한 ' + esc(t.due.slice(5).replace('-', '/')))).join('')}</div></details>` : ''}
    </div>
    <div class="btns"><span class="cd-add">${can('task.create') ? `<button type="button" id="cdTask">+ 이날 마감으로 업무 지시</button>` : ''}${VS && ds >= td ? `<button type="button" class="ghost" data-vplan="${esc(ds)}">+ 방문 일정</button>` : ''}</span><div><button value="cancel" class="ghost" formnovalidate>닫기</button></div></div>`;
  f.onsubmit = null;
  if (VS) VS.bind(f);
  if (EX) EX.bind(f);
  f.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { $('#dlg').close(); editTask(ORG.tasks.find(t => t.id === b.dataset.id)); });
  const nt = $('#cdTask'); if (nt) nt.onclick = () => { $('#dlg').close(); editTask(null, {dept: CAL.team, due: ds}); };
  $('#dlg').showModal();
}

/* ---- 수치 근거 화면: 대시보드 숫자판을 누르면 ---- */
let WHY = 'sales';
const WHY_NAME = {sales: '매출', avg: '점포당 일평균 매출', fg: '동원 배송', food: '직영 식재료율', purchase: '가맹 사입 비율', risk: '주의 매장'};
function openWhy(k){
  if (!$('#tab-why')) $('main').insertAdjacentHTML('beforeend', '<section id="tab-why" class="tab" aria-label="수치 근거"></section>');
  WHY = k; tab = 'why';
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-why'));
  navHash('why/' + k);
  renderAll(); window.scrollTo(0, 0);
  const pt = $('#pageTitle'); pt.textContent = '수치 근거 · ' + WHY_NAME[k]; pt.dataset.t = ''; document.title = `수치 근거 · ${WHY_NAME[k]} · 운영본부 포털`;
}
function renderWhy(){
  const el = $('#tab-why'); if (!el || !DATA) return;
  const k = WHY, month = $('#fMonth').value || DATA.cur, isCur = month === DATA.cur, all = storeRows(month), rows = filtered(all), op = rows.filter(r => r.sil);
  const D = op.filter(r => r.type === '직영'), F = op.filter(r => r.type === '가맹'), per = isCur ? `${month} 1~${DATA.curDay}일` : month;
  const pm = DATA.months[DATA.months.indexOf(month) - 1];
  const medF = median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio));
  const avgOf = rs => { const d = sum(rs, 'days'); return d ? sum(rs, 'sil') / d : null; };
  const chgOf = rs => { const c = rs.filter(r => r.pavg), a = avgOf(c), pd = c.reduce((x, r) => x + ((pm && r.s.sales[pm]) || [0, 0, 0, 0])[3], 0), b = pd ? sum(c, 'psil') / pd : null; return {a, b, n: c.length, chg: a && b ? a / b - 1 : null}; };
  const ratioOf = rs => { const ga = sum(rs, 'ga'); return ga ? sum(rs, 'fg') / ga : null; };
  const Tm = (lab, v, c = '') => `<div class="term ${c}"><small>${lab}</small><b>${v}</b></div>`, O = x => `<span class="op" aria-hidden="true">${x}</span>`;
  const byTeam = rs => { const g = {}; rs.forEach(r => (g[r.did || '-'] = g[r.did || '-'] || []).push(r)); return Object.entries(g).map(([id, x]) => ({id, name: id === '-' ? '미배정' : deptName(id), rs: x})); };
  const tag = r => `<span class="tag ${r.type === '직영' ? 'd' : 'f'}">${r.type === '직영' ? '직' : '가'}</span>`;
  // 팀 표: cols = [[제목, 값 함수, 막대용 수치 함수?]]
  const teamTable = (rs, cols, sortBy) => { const gs = byTeam(rs).sort((a, b) => sortBy(b.rs) - sortBy(a.rs)), mx = Math.max(1e-9, ...gs.map(x => Math.abs(sortBy(x.rs)) || 0));
    return `<table class="tbl"><thead><tr><th class="l">조직</th><th>매장</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${gs.map(x => `<tr><td class="l"><i class="tdot" style="background:${x.id === '-' ? '#8a8a86' : teamCol(x.id)}"></i>${esc(x.name)}</td><td>${x.rs.length}</td>${cols.map((c, i) => `<td>${c[1](x.rs)}${i === 0 ? `<span class="bar" style="width:${Math.round(Math.abs(sortBy(x.rs) || 0) / mx * 70)}px"></span>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`; };
  const storeTable = (list, cols) => `<table class="tbl"><thead><tr><th class="l">매장</th><th class="l">담당</th>${cols.map(c => `<th${c[2] ? ' class="l"' : ''}>${c[0]}</th>`).join('')}</tr></thead><tbody>${list.map(r => `<tr class="click" data-sid="${esc(r.id)}" tabindex="0" title="누르면 AI 비서가 이 매장을 분석합니다"><td class="l">${esc(r.name)} ${tag(r)}</td><td class="l">${esc(r.person) || '<span class="hint">미배정</span>'}</td>${cols.map(c => `<td${c[2] ? ' class="l"' : ''}>${c[1](r)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 2}" class="hint">해당 매장이 없습니다</td></tr>`}</tbody></table>`;
  let val, sub, f, f2 = '', teams, stores, stTitle, note, use = '';
  if (k === 'sales') {
    val = eok(sum(op, 'sil')) + '원'; sub = `${per} · 매출이 있는 매장 ${op.length}곳`;
    f = Tm('직영 매출', eok(sum(D, 'sil'))) + O('+') + Tm('가맹 매출', eok(sum(F, 'sil'))) + O('=') + Tm('실매출 합계', eok(sum(op, 'sil')) + '원', 'res');
    const tot = sum(op, 'sil') || 1;
    teams = teamTable(op, [['매출', rs => eok(sum(rs, 'sil'))], ['비중', rs => pct(sum(rs, 'sil') / tot)]], rs => sum(rs, 'sil'));
    stTitle = '매출이 큰 매장 15곳'; stores = storeTable(op.slice().sort((a, b) => b.sil - a.sil).slice(0, 15), [['매출', r => eok(r.sil)], ['영업일', r => r.days], ['비중', r => pct(r.sil / tot)]]);
    note = 'OKPOS 월별종합의 실매출(VAT 포함)을 매장마다 더했습니다. 매출이 0인 매장은 빠집니다. 진행 중인 달은 그날까지의 합계라 다른 달보다 작습니다.';
  } else if (k === 'avg') {
    const c = chgOf(op);
    val = eok(avgOf(op)) + '원'; sub = `${per} · 전월 대비 ${delta(c.chg)}`;
    f = Tm('매출 합계', eok(sum(op, 'sil'))) + O('÷') + Tm('영업일 합계', sum(op, 'days').toLocaleString('ko-KR') + '일') + O('=') + Tm('점포당 하루 매출', eok(avgOf(op)) + '원', 'res');
    f2 = Tm(`이번 달 (전월에도 영업한 ${c.n}곳)`, c.a ? eok(c.a) : '–') + O('÷') + Tm('같은 매장 전월', c.b ? eok(c.b) : '–') + O('− 1 =') + Tm('전월 대비', delta(c.chg), 'res');
    teams = teamTable(op, [['일평균', rs => avgOf(rs) ? eok(avgOf(rs)) : '–'], ['전월 대비', rs => delta(chgOf(rs).chg)]], rs => avgOf(rs) || 0);
    const ch = op.filter(r => r.chg != null).sort((a, b) => a.chg - b.chg);
    stTitle = '많이 줄어든 매장 · 많이 늘어난 매장';
    const cols = [['일평균', r => eok(r.avg)], ['전월 일평균', r => eok(r.pavg)], ['전월 대비', r => delta(r.chg)]];
    stores = `<div class="why-two"><div><h4>많이 줄어든 8곳</h4>${storeTable(ch.slice(0, 8), cols)}</div><div><h4>많이 늘어난 8곳</h4>${storeTable(ch.slice(-8).reverse(), cols)}</div></div>`;
    note = '영업일 = 매출이 있는 날. 전월 대비는 두 달 모두 영업한 매장만 비교합니다. 새로 연 매장이나 쉰 매장 때문에 숫자가 흔들리지 않게 하려는 것입니다.';
    use = '팀 평가의 매출 성장 KPI에 그대로 쓰입니다: +5% 이상 만점 · 0% 이상 85% · −5% 이상 70% · −10% 이상 50% · 그 아래 30%.';
  } else if (k === 'fg') {
    val = eok(sum(op, 'fg')) + '원'; sub = `${per} · VAT 별도`;
    f = Tm('직영 배송', eok(sum(D, 'fg'))) + O('+') + Tm('가맹 배송', eok(sum(F, 'fg'))) + O('=') + Tm('동원 배송 합계', eok(sum(op, 'fg')) + '원', 'res');
    const tot = sum(op, 'fg') || 1;
    teams = teamTable(op, [['배송', rs => eok(sum(rs, 'fg'))], ['비중', rs => pct(sum(rs, 'fg') / tot)]], rs => sum(rs, 'fg'));
    stTitle = '배송이 많은 매장 15곳'; stores = storeTable(op.slice().sort((a, b) => b.fg - a.fg).slice(0, 15), [['동원 배송', r => eok(r.fg)], ['매출 가액', r => eok(r.ga)], ['비율', r => pct(r.ratio)]]);
    note = '동원홈푸드 푸드가이드의 배송 금액(VAT 별도)을 매장마다 더했습니다. 매출이 있는 매장만 넣었습니다.';
  } else if (k === 'food') {
    const r = ratioOf(D);
    val = pct(r); sub = `${per} · 직영 ${D.length}곳`;
    f = Tm('직영 동원 배송', eok(sum(D, 'fg'))) + O('÷') + Tm('직영 매출 가액 (VAT 제외)', eok(sum(D, 'ga'))) + O('=') + Tm('식재료율', pct(r), 'res');
    teams = teamTable(D, [['식재료율', rs => pct(ratioOf(rs))], ['배송', rs => eok(sum(rs, 'fg'))]], rs => ratioOf(rs) || 0);
    stTitle = '식재료율이 높은 직영점'; stores = storeTable(D.slice().sort((a, b) => (b.ratio || 0) - (a.ratio || 0)).slice(0, 15), [['동원 배송', x => eok(x.fg)], ['매출 가액', x => eok(x.ga)], ['식재료율', x => `<b class="${x.ratio > 0.33 ? 'neg' : ''}">${pct(x.ratio)}</b>`]]);
    note = '매출 가액 = OKPOS 매출에서 VAT를 뺀 금액. 동원에서 받은 식재료만 넣은 값이라, 다른 곳에서 산 식재료는 빠져 있습니다.';
    use = '팀 평가의 식재료율 KPI: 27% 이하 만점 · 30% 이하 80% · 33% 이하 60% · 그 위 40%.';
  } else if (k === 'purchase') {
    const r = ratioOf(F);
    val = pct(r); sub = `${per} · 가맹 ${F.length}곳 · 중앙값 ${pct(medF)}`;
    f = Tm('가맹 동원 배송', eok(sum(F, 'fg'))) + O('÷') + Tm('가맹 매출 가액 (VAT 제외)', eok(sum(F, 'ga'))) + O('=') + Tm('사입 비율', pct(r), 'res');
    f2 = Tm('매장별 비율의 가운데 값 (중앙값)', pct(medF)) + O('× ½ =') + Tm('이보다 낮으면 구매 이탈 의심', pct(medF == null ? null : medF / 2), 'res');
    teams = teamTable(F, [['사입 비율', rs => pct(ratioOf(rs))], ['배송', rs => eok(sum(rs, 'fg'))]], rs => ratioOf(rs) || 0);
    stTitle = '사입 비율이 낮은 가맹점 (구매 이탈 의심 먼저)'; stores = storeTable(F.slice().sort((a, b) => (a.ratio || 0) - (b.ratio || 0)).slice(0, 15), [['동원 배송', x => eok(x.fg)], ['매출 가액', x => eok(x.ga)], ['사입 비율', x => `<b class="${!x.fg || (medF && x.ratio < medF / 2) ? 'neg' : ''}">${x.fg ? pct(x.ratio) : '배송 없음'}</b>`]]);
    note = '중앙값은 동원 배송이 있는 가맹점들의 비율을 줄 세웠을 때 가운데 값입니다. 평균보다 극단값에 덜 흔들립니다.';
    use = '팀 평가의 사입 KPI: 중앙값 이상 만점 · 중앙값의 80% 이상 0.8 · 60% 이상 0.6 · 그 아래 0.4.';
  } else {
    const rr = rows.map(r => ({r, k: risks(r, medF, isCur)})).filter(x => x.k.length), has = re => rr.filter(x => x.k.some(y => re.test(y[1]))).length;
    const rules = [['일평균 15% 이상 하락', /일평균/], ['매출 없음', /매출 없음/], ['동원 배송 없음', /동원 배송 없음/], ['사입 비율 낮음', /사입 비율/], ['장기휴무', /장기휴무/]];
    const excel = rr.filter(x => x.r.s.risk).length;
    val = rr.length + '곳'; sub = `${per} · 조건 중 하나라도 걸린 매장`;
    f = rules.map(([n, re]) => Tm(n, has(re) + '곳')).join(O('·')) + O('·') + Tm('엑셀 표시 (폐점위기 등)', excel + '곳') + O('→') + Tm('주의 매장 (겹치면 한 번)', rr.length + '곳', 'res');
    teams = teamTable(rr.map(x => x.r), [['주의 매장', rs => rs.length + '곳']], rs => rs.length);
    stTitle = '주의 매장 전체'; stores = storeTable(rr.map(x => Object.assign(x.r, {_k: x.k})), [['일평균', r => r.avg ? eok(r.avg) : '–'], ['전월 대비', r => delta(r.chg)], ['걸린 조건', r => r._k.map(y => `<span class="tag ${y[0]}">${esc(y[1])}</span>`).join(' '), 1]]);
    note = `조건: 일평균이 전월보다 15% 이상 줄었음 · 운영 중인데 매출 없음 · 가맹점 동원 배송 없음 · 사입 비율이 가맹 중앙값(${pct(medF)})의 절반 미만 · 엑셀에 폐점위기·장기휴무 표시. 진행 중인 달은 매출 없음은 4일째부터, 동원 조건은 7일째부터 봅니다.`;
  }
  const fType = $('#fType').value || '전체', fDept = $('#fDept').selectedOptions[0] ? $('#fDept').selectedOptions[0].textContent : '전체', fP = $('#fPerson').selectedOptions[0] ? $('#fPerson').selectedOptions[0].textContent : '전체';
  el.innerHTML = `<div class="why">
    <div class="why-top"><button type="button" class="ghost" id="whyBack">← 뒤로</button>
      <div class="why-tabs" role="tablist">${Object.entries(WHY_NAME).filter(([x]) => !(($('#fType').value === '가맹' && x === 'food') || ($('#fType').value === '직영' && x === 'purchase'))).map(([x, n]) => `<button type="button" role="tab" aria-selected="${x === k}" class="chip${x === k ? ' on' : ''}" data-w="${x}">${n}</button>`).join('')}</div></div>
    <div class="why-hero"><div class="kpi"><div class="lab">${WHY_NAME[k]}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>
      <div class="why-scope"><span>범위</span><b>${esc(per)}</b><b>${esc(fType)}</b><b>${esc(fDept)}</b><b>${esc(fP)}</b><small>대시보드 위 필터 그대로 · 바꾸려면 대시보드에서</small></div></div>
    <div class="card"><div class="card-h"><h3>어떻게 계산했나</h3></div><div class="why-f">${f}</div>${f2 ? `<div class="why-f">${f2}</div>` : ''}<p class="desc" style="margin-top:12px">${note}</p>${use ? `<p class="why-use">${use}</p>` : ''}</div>
    <div class="card"><div class="card-h"><h3>조직별로 나누면</h3></div><div class="scroll">${teams}</div></div>
    <div class="card"><div class="card-h"><h3>${stTitle}</h3><span class="hint">줄을 누르면 AI 비서가 그 매장을 분석합니다</span></div><div class="scroll">${stores}</div></div></div>`;
  $('#whyBack').onclick = navBack;
  el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => openWhy(b.dataset.w));
  const ids = [...el.querySelectorAll('tr[data-sid]')].map(x => x.dataset.sid), go = id => k === 'risk' ? openRisk(id, ids) : aiStore(id);
  el.querySelectorAll('tr[data-sid]').forEach(tr => { tr.onclick = () => go(tr.dataset.sid); tr.onkeydown = e => { if (e.key === 'Enter') go(tr.dataset.sid); }; });
}

/* ---- 주의 매장 보고서: 주의 매장을 누를 때만 열림 (메뉴 없음) ----
   왜 주의 매장인지(걸린 조건마다 숫자 근거), 본부장이 확인할 것, 최근 점검·소통·지시 업무를 한 장에. AI 없이 숫자로만 씁니다. */
const RISK = {id: null, list: [], extra: {}};
function openRisk(id, list){
  if (!$('#tab-risk')) $('main').insertAdjacentHTML('beforeend', '<section id="tab-risk" class="tab" aria-label="주의 매장 보고서"></section>');
  RISK.id = id; if (list && list.length) RISK.list = list; tab = 'risk';
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-risk'));
  navHash('risk/' + encodeURIComponent(id));
  renderAll(); window.scrollTo(0, 0);
}
async function riskExtra(id){
  if (RISK.extra[id]) return RISK.extra[id];
  const [q, c] = await Promise.all([
    can('qsc.view') ? SBC.from('portal_qsc').select('month, status, score, grade, critical_fail').eq('store_id', id).order('month', {ascending: false}).limit(4).then(x => x.data || [], () => []) : Promise.resolve([]),
    can('comms.view') ? SBC.from('portal_comms').select('date, kind, title, requests, followup, status, due').eq('store_id', id).order('date', {ascending: false}).limit(6).then(x => x.data || [], () => []) : Promise.resolve(null)]);
  return (RISK.extra[id] = {qsc: q.filter(x => x.status !== 'draft'), comms: c});
}
function renderRisk(){
  const el = $('#tab-risk'); if (!el || !DATA) return;
  const id = RISK.id, month = $('#fMonth').value || DATA.cur, isCur = month === DATA.cur, ms = DATA.months, mi = ms.indexOf(month), pm = ms[mi - 1];
  const all = storeRows(month), r = all.find(x => x.id === id);
  if (!r) { el.innerHTML = '<p class="hint">매장을 찾지 못했습니다.</p>'; return; }
  const s = r.s, medF = median(all.filter(x => x.type === '가맹' && x.sil && x.fg).map(x => x.ratio)), K = risks(r, medF, isCur);
  const perDay = m => { const a = m && s.sales[m]; return a && a[3] ? a[1] / a[3] : null; }, ratioM = m => { const a = m && s.sales[m]; return a && a[2] ? ((s.fg || {})[m] || 0) / a[2] : null; };
  const peers = all.filter(x => x.type === r.type && x.status === '운영' && x.avg), peerMed = median(peers.map(x => x.avg)), rank = r.avg ? peers.filter(x => x.avg > r.avg).length + 1 : null;
  let streak = 0; for (let i = mi; i > 0; i--) { const a = perDay(ms[i]), b = perDay(ms[i - 1]); if (a != null && b != null && a < b) streak++; else break; }
  const m3 = ms[mi - 3], chg3 = r.avg && perDay(m3) ? r.avg / perDay(m3) - 1 : null;
  const lastSale = ms.slice(0, mi + 1).reverse().find(m => (s.sales[m] || [])[1]);
  const fg3 = ms.slice(Math.max(0, mi - 2), mi + 1).map(m => `${m.slice(5)}월 ${eok((s.fg || {})[m] || 0)}`).join(' · ');
  // 걸린 조건마다: 왜 · 확인할 것
  const why = K.map(([tone, lab]) => {
    if (/일평균/.test(lab)) return {tone, title: `일평균 매출 ${pct(r.chg, 0)}`, facts: `이번 달 하루 ${eok(r.avg)}원, 전월 ${eok(r.pavg)}원.${streak >= 2 ? ` <b>${streak}개월 연속 하락</b>.` : ''}${chg3 != null ? ` 3개월 전보다 ${pct(chg3)}.` : ''} 같은 ${r.type} ${peers.length}곳 중 ${rank}위 (중앙값 ${eok(peerMed)}원).${isCur ? ` 진행 중인 달(1~${DATA.curDay}일) 기준입니다.` : ''}`,
      check: ['담당자에게 하락 원인 확인: 영업시간·인력 공백·주변 경쟁점·메뉴/가격 변경', streak >= 2 ? '연속 하락이라 일시적 요인보다 구조적 원인 가능성 — 현장 방문 권장' : '일시적 요인(휴무·행사·날씨)인지 먼저 확인']};
    if (/매출 없음/.test(lab)) return {tone, title: '운영 중인데 이 달 매출 없음', facts: `OKPOS에 ${month} 매출이 없습니다. 마지막 매출: ${lastSale || '기록 없음'}.`, check: ['영업 여부 현장 확인', 'POS 코드 변경·연결 문제인지 ‘데이터 연결’ 탭 확인']};
    if (/동원 배송 없음/.test(lab)) return {tone, title: '매출은 있는데 동원 배송 없음', facts: `이 달 매출 ${eok(r.sil)}원, 동원 배송 0원. 최근 3개월 배송: ${fg3}.`, check: ['사입 외 구매(구매 이탈) 여부 점주 면담', '푸드가이드 사업장 연결이 빠진 것은 아닌지 ‘데이터 연결’ 탭 확인']};
    if (/사입 비율/.test(lab)) return {tone, title: `사입 비율 ${pct(r.ratio)} — 가맹 중앙값의 절반 미만`, facts: `동원 배송 ${eok(r.fg)}원 ÷ 매출 가액 ${eok(r.ga)}원 = ${pct(r.ratio)}. 가맹 중앙값 ${pct(medF)}. 전월 ${pct(ratioM(pm))}.`, check: ['필수 품목 외부 구매 여부 확인', '전월보다 떨어졌다면 언제부터인지 점주 소통 기록 확인']};
    if (/장기휴무/.test(lab)) return {tone, title: '장기휴무', facts: '매장 기준표(엑셀) 상태가 장기휴무입니다.', check: ['재개 예정일·폐점 여부 확인']};
    return {tone, title: `매장 기준표 표시: ${esc(lab)}`, facts: `매장 기준표(엑셀)에 ‘${esc(lab)}’로 표시되어 있습니다.`, check: ['폐점·양도양수 진행 상황과 미수금 확인']};
  });
  const crit = K.filter(x => x[0] === 'crit').length, verdict = crit ? '위험' : '주의';
  const tasks = ORG.tasks.filter(t => (t.stores || []).includes(id));
  const openT = tasks.filter(t => !['보고', '확인'].includes(t.lane));
  // 월별 하루 매출 막대
  const series = ms.map(m => ({m, v: perDay(m)})), mx = Math.max(1, ...series.map(x => x.v || 0));
  const bars = `<div class="rk-bars" role="img" aria-label="월별 하루 매출">${series.map((x, i) => `<div class="${x.m === month ? 'on' : ''}"><em>${x.v ? eok(x.v) : '–'}</em><i style="height:${x.v ? Math.max(4, x.v / mx * 100) : 0}%;--d:${i * 50}ms"></i><span>${x.m.slice(5)}월</span></div>`).join('')}</div>`;
  const idx = RISK.list.indexOf(id), prev = RISK.list[idx - 1], next = RISK.list[idx + 1], nm = x => (DATA.stores.find(y => y.id === x) || {}).name || '';
  const due7 = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('sv'); })();
  el.innerHTML = `<div class="rk">
    <div class="why-top"><button type="button" class="ghost" id="rkBack">← 뒤로</button>
      <div class="rk-nav">${RISK.list.length > 1 ? `<button type="button" class="ghost" id="rkPrev" ${prev ? '' : 'disabled'}>‹ ${esc(nm(prev) || '처음')}</button><span class="hint">${idx + 1} / ${RISK.list.length}</span><button type="button" class="ghost" id="rkNext" ${next ? '' : 'disabled'}>${esc(nm(next) || '마지막')} ›</button>` : ''}</div></div>
    <div class="rk-head v-${verdict === '위험' ? 'crit' : 'warn'}">
      <div><span class="rk-v">${verdict}</span><h2>${esc(r.name)} ${`<span class="tag ${r.type === '직영' ? 'd' : 'f'}">${r.type}</span>`}</h2>
        <p class="rk-line">${why.map(w => esc(w.title.replace(/<[^>]+>/g, ''))).join(' · ')}</p>
        <div class="hint">${esc(r.person || '담당 미배정')}${r.dept ? ' · ' + esc(r.dept) : ''} · ${esc([s.region, s.gu].filter(Boolean).join(' '))} · ${esc(isCur ? `${month} 1~${DATA.curDay}일` : month)} 기준</div></div>
      <div class="rk-act"><button type="button" id="rkTask">업무 지시하기</button><button type="button" class="ghost" id="rkAi">AI에게 더 묻기</button><button type="button" class="ghost" id="rkPrint">인쇄</button></div></div>
    <div class="kpis rk-kpis">
      <div class="kpi"><div class="lab">이 달 매출</div><div class="val">${r.sil ? eok(r.sil) + '원' : '0원'}</div><div class="sub">영업 ${r.days || 0}일</div></div>
      <div class="kpi"><div class="lab">하루 매출</div><div class="val">${r.avg ? eok(r.avg) + '원' : '–'}</div><div class="sub">전월 대비 ${delta(r.chg)}</div></div>
      <div class="kpi"><div class="lab">같은 ${r.type} 중 순위</div><div class="val">${rank ? rank + '위' : '–'}</div><div class="sub">${peers.length}곳 중 · 중앙값 ${eok(peerMed)}</div></div>
      <div class="kpi"><div class="lab">${r.type === '가맹' ? '사입 비율' : '식재료율'}</div><div class="val">${pct(r.ratio)}</div><div class="sub">${r.type === '가맹' ? `가맹 중앙값 ${pct(medF)}` : '동원 배송 ÷ 매출 가액'}</div></div></div>
    <div class="rk-grid">
      <div class="card"><div class="card-h"><h3>왜 주의 매장인가</h3><span class="pill">${K.length}가지 조건</span></div>
        <div class="rk-why">${why.map((w, i) => `<div class="rk-w t-${w.tone}" style="--d:${i * 90}ms"><b>${w.title}</b><p>${w.facts}</p><ul>${w.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>`).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>본부장 확인할 것</h3></div><ol class="rk-todo" id="rkTodo"></ol></div>
    </div>
    <div class="card"><div class="card-h"><h3>월별 하루 매출</h3><span class="hint">고른 달 진하게 · 같은 ${r.type} 중앙값 ${eok(peerMed)}원</span></div>${bars}</div>
    <div class="rk-grid">
      <div class="card"><div class="card-h"><h3>점주 소통</h3></div><div id="rkComms"><p class="hint">불러오는 중…</p></div></div>
      <div class="card"><div class="card-h"><h3>QSC 점검 · 지시 업무</h3></div><div id="rkQsc"><p class="hint">불러오는 중…</p></div>
        <h4 class="rk-h4">이 매장 지시 업무 <span class="hint">${tasks.length}건</span></h4>
        <div class="cl-list">${tasks.map(t => { const st = taskState(t); return `<button type="button" class="cl s-${st.k}" data-id="${esc(t.id)}" style="--tc:${teamCol(t.dept)}"><i aria-hidden="true"></i><span><b>${esc(t.title)}</b><small>${esc(deptName(t.dept))} · ${TASK_ST[st.k]}</small></span><em>${t.due ? esc(t.due.slice(5).replace('-', '/')) : ''}</em></button>`; }).join('') || '<p class="hint">이 매장을 대상으로 한 업무가 없습니다.</p>'}</div></div>
    </div></div>`;
  const todo = () => {
    const X = RISK.extra[id] || {}, out = [];
    why.forEach(w => out.push(w.check[0]));
    if (X.comms && !X.comms.some(c => c.date && (Date.now() - new Date(c.date).getTime()) / 864e5 <= 30)) out.push('최근 30일 점주 소통 기록이 없습니다 — 담당자 면담·통화 일정 잡기');
    if (X.comms) { const op = X.comms.filter(c => c.followup && c.status !== '완료'); if (op.length) out.push(`끝나지 않은 후속조치 ${op.length}건 — 처리 기한 확인`); }
    if (X.qsc && X.qsc[0] && X.qsc[0].score != null && X.qsc[0].score < 80) out.push(`최근 QSC ${X.qsc[0].score}점 — 재점검 일정 잡기`);
    if (!openT.length) out.push('진행 중인 지시 업무가 없습니다 — 원인 보고를 업무로 지시하기');
    $('#rkTodo').innerHTML = [...new Set(out)].map((x, i) => `<li style="--d:${i * 70}ms">${esc(x)}</li>`).join('');
  };
  todo();
  $('#rkBack').onclick = navBack;
  if ($('#rkPrev')) { $('#rkPrev').onclick = () => prev && openRisk(prev); $('#rkNext').onclick = () => next && openRisk(next); }
  $('#rkAi').onclick = () => aiStore(id);
  $('#rkPrint').onclick = () => window.print();
  $('#rkTask').onclick = () => { if (!can('task.create')) return toast('업무 지시 권한이 없습니다');
    editTask(null, {dept: r.did || '', due: due7, stores: [id], pri: crit ? 'h' : 'm', title: `${r.name} 주의 원인 보고 (${why.map(w => w.title.replace(/<[^>]+>/g, '')).join(', ')})`.slice(0, 120), note: why.map(w => '· ' + w.check[0]).join('\n')}); };
  $('#rkTask').classList.toggle('hidden', !can('task.create'));
  el.querySelectorAll('.cl[data-id]').forEach(b => b.onclick = () => editTask(ORG.tasks.find(t => t.id === b.dataset.id)));
  riskExtra(id).then(X => {
    if (RISK.id !== id || tab !== 'risk') return;
    $('#rkComms').innerHTML = X.comms == null ? '<p class="hint">점주 소통을 볼 권한이 없습니다.</p>' : X.comms.length ? `<div class="rk-comms">${X.comms.map(c => `<div class="rk-c"><div><b>${esc(c.title || c.kind || '소통')}</b><span class="hint">${esc(c.date || '')}${c.status ? ' · ' + esc(c.status) : ''}${c.due ? ' · 기한 ' + esc(c.due) : ''}</span></div>${c.requests ? `<p><small>요청</small>${esc(c.requests)}</p>` : ''}${c.followup ? `<p><small>후속조치</small>${esc(c.followup)}</p>` : ''}</div>`).join('')}</div>` : '<p class="hint">소통 기록이 없습니다.</p>';
    $('#rkQsc').innerHTML = X.qsc.length ? `<div class="rk-qsc">${X.qsc.map(q => `<div><small>${esc(q.month)}</small><b>${q.score == null ? '–' : q.score}</b><span>${esc(q.grade || '')}${q.critical_fail ? ' · 치명 항목' : ''}</span></div>`).join('')}</div>` : '<p class="hint">QSC 점검 기록이 없습니다.</p>';
    todo();
  });
}

async function enter(){
  const {data: {user}} = await SBC.auth.getUser();
  const {data: prof} = await SBC.from('portal_profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (!prof || !prof.active) { await SBC.auth.signOut(); return showLogin('포털 사용 권한이 없는 계정입니다. 관리자에게 문의하세요.'); }
  if (prof.role === 'system') { await SBC.auth.signOut(); return showLogin('수집 PC 계정은 화면 로그인에 쓰지 않습니다.'); }
  skeleton($('#kpis'), 5); skeleton($('#evDonuts'), 5);
  $('#kpis').setAttribute('aria-busy', 'true');
  setSave('불러오는 중…');
  try { ORG = normalize({}); computeMe(prof); await loadOrg(); computeMe(prof); }
  catch (e) { setSave('불러오지 못했습니다 — ' + e.message, 'err'); return; }
  applyPerms();
  rpc('portal_touch', {}).catch(() => {});
  setSave('저장됨');
  window.addEventListener('hashchange', goHash); goHash();
  await loadData().catch(e => { booting = false; toast('데이터를 불러오지 못했습니다: ' + e.message); renderAll(); });
  goHash();   // 수치 근거·주의 매장 주소로 바로 열었으면 데이터를 받은 뒤 그 화면으로
  aiInit();
  $('#kpis').removeAttribute('aria-busy');
  refreshStatus();
  // 다른 사람이 바꾼 내용을 1분마다 받아 온다 (입력 중이거나 저장 대기 중이면 건너뜀)
  setInterval(async () => {
    if (saving || $('#saveState').classList.contains('dirty') || document.querySelector('dialog[open]') || (document.activeElement && document.activeElement.closest('[contenteditable="true"],input,textarea,select'))) return;
    const before = BASE; await loadOrg().catch(() => {}); if (BASE !== before) renderAll();
  }, 60000);
}
(async () => {
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  try {
    CFG = await fetch('config.json', {cache: 'no-store'}).then(r => r.json());
    SBC = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {auth: {persistSession: true, autoRefreshToken: true}});
  } catch (e) { setSave('설정 파일(config.json)을 읽지 못했습니다', 'err'); return; }
  const {data: {session}} = await SBC.auth.getSession();
  if (session) await enter(); else showLogin();
})();
/* drafts/*.js(아침 브리핑·매장 건강 점수·현장 모드·목표·예측)가 화면을 붙일 때 쓰는 연결 */
window.APP = {
  get DATA(){ return DATA; }, get ORG(){ return ORG; }, get INPUTS(){ return INPUTS; }, get ME(){ return ME; }, get SBC(){ return SBC; },
  get tab(){ return tab; }, set tab(v){ tab = v; }, get evTeam(){ return evTeam; }, set evTeam(v){ evTeam = v; },
  $, CMX, GR, LANES, TASK_PEN, TASK_ST, aiStore, autoRule, can, delta, deptName, deptOf, editTask, eok, grade, linkOf, median, mutate, openRisk,
  pct, personName, renderAll, risks, rpc, scoreTeam, setOrgView, storeRows, sum, taskState, teamCol, toast, today, esc, renderCal, md, taskAck, taskBoss, TASK_ACK, LANES, ROLE_NAME, callFn, PERM_GUIDE,
};
// 내 컴퓨터(localhost)에서 가짜 자료로 화면 점검할 때만
if (window.APP && location.hostname === 'localhost') window.APP._boot = o => { SBC = o.SBC; ORG = normalize(o.ORG); BASE = JSON.stringify(ORG); DATA = o.DATA; INPUTS = {}; computeMe(o.prof); booting = false; applyPerms(); renderAll(); addEventListener('hashchange', goHash); goHash(); };
}
