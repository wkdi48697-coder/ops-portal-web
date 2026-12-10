/* 업무 지시 알림 — app.js 의 window.APP 을 씀
   - 오른쪽 위 종: 나에게 온 새 업무 지시·마감 임박·기한 지남, (총괄은) 완료 보고 확인 대기
   - 로그인하면 새 업무 지시를 창으로 띄우고 '확인했어요'를 받음 → 업무 기록에 '수신 확인'이 남아 지시한 사람이 봄
   - 기기 알림을 켜 두면, 포털이 열려 있는 동안(다른 창을 보고 있어도) 새 지시가 오면 휴대폰·PC 알림으로 알림
   - 앱처럼 설치(홈 화면에 추가)할 수 있게 sw.js 를 등록 */
window.NOTIFY = (() => {
  const A = window.APP; if (!A) return null;
  const H = s => A.esc(s), $ = s => document.querySelector(s);
  const now = () => new Date().toLocaleString('sv');
  const addDays = (ds, n) => { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
  const PRI = {h: '긴급', m: '보통', l: '낮음'};
  let popped = false, swReg = null, pushState = '';   // pushState: '' 모름 · on 이 기기 등록됨 · nosrv 서버 준비 전 · fail

  /* ---------- 나에게 해당하는 알림 ---------- */
  function items(){
    const ME = A.ME, ORG = A.ORG; if (!ME || !ORG) return [];
    const td = A.today(), soon = addDays(td, 2), out = [];
    ORG.tasks.forEach(t => {
      if (t.lane === '확인') return;
      const st = A.taskState(t);
      const mine = !!t.who && t.who === ME.person;
      const leadOpen = ME.role === 'lead' && !t.who && t.dept === ME.dept;   // 담당자 없이 팀으로 온 지시는 팀장에게
      if (mine || leadOpen) {
        if (t.lane === '지시' && !A.taskAck(t)) out.push({k: 'new', t, txt: leadOpen ? '팀으로 온 업무 지시 (담당자 미정)' : '새 업무 지시'});
        else if (st.k === 'late' && t.lane !== '보고') out.push({k: 'late', t, txt: '기한 지남'});
        else if (st.k === 'open' && t.due && t.due <= soon && ['지시', '진행'].includes(t.lane)) out.push({k: 'soon', t, txt: t.due === td ? '오늘 마감' : `마감 D-${Math.round((new Date(t.due) - new Date(td)) / 864e5)}`});
      }
      if (t.lane === '보고' && A.can('task.confirm')) out.push({k: 'report', t, txt: '완료 보고 — 확인 대기'});
    });
    const O = {new: 0, report: 1, late: 2, soon: 3};
    return out.sort((a, b) => O[a.k] - O[b.k] || String(a.t.due || '9').localeCompare(String(b.t.due || '9')));
  }
  const line = t => `${H(A.deptName(t.dept))}${t.who ? ' · ' + H(A.personName(t.who)) : ''}${t.due ? ' · 기한 ' + H(t.due.slice(5).replace('-', '/')) : ''}${t.pri === 'h' ? ' · <b class="nt-urg">긴급</b>' : ''}`;

  /* ---------- 수신 확인 ---------- */
  function ack(ids, start){
    A.mutate(() => ids.forEach(id => {
      const t = A.ORG.tasks.find(x => x.id === id); if (!t || A.taskAck(t)) return;
      (t.log = t.log || []).push([now(), A.TASK_ACK]);
      if (start && t.lane === '지시') { t.lane = '진행'; t.log.push([now(), '→ 진행 중']); }
    }));
  }

  /* ---------- 종 ---------- */
  function bell(){
    let b = $('#ntBell');
    if (!b) {
      const bar = $('.savebar'), who = $('#whoAmI'); if (!bar || !who) return null;
      who.insertAdjacentHTML('beforebegin', `<div class="nt-wrap"><button type="button" id="ntBell" class="ghost nt-bell" aria-haspopup="true" aria-expanded="false" aria-label="알림">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg><em class="nt-n hidden" aria-hidden="true"></em></button>
        <div id="ntPanel" class="nt-panel hidden" role="dialog" aria-label="알림"></div></div>`);
      b = $('#ntBell');
      b.onclick = e => { e.stopPropagation(); const p = $('#ntPanel'), open = p.classList.contains('hidden'); p.classList.toggle('hidden', !open); b.setAttribute('aria-expanded', open); if (open) panel(); };
      document.addEventListener('click', e => { if (!e.target.closest('.nt-wrap')) { $('#ntPanel').classList.add('hidden'); b.setAttribute('aria-expanded', 'false'); } });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#ntPanel').classList.add('hidden'); });
    }
    return b;
  }
  function panel(){
    const p = $('#ntPanel'); if (!p) return;
    const L = items(), N = L.filter(x => x.k === 'new');
    const canSys = 'Notification' in window && Notification.permission !== 'granted' && Notification.permission !== 'denied';
    p.innerHTML = `<div class="nt-h"><b>알림</b>${N.length ? `<button type="button" class="ghost" data-ackall>새 지시 모두 확인</button>` : ''}</div>
      ${canSys ? `<button type="button" class="nt-sys" data-sys>🔔 이 기기에서도 알림 받기 <small>새 업무 지시가 오면 휴대폰·PC 알림으로 알려 줍니다</small></button>` : ''}
      ${'Notification' in window && Notification.permission === 'granted' ? `<div class="nt-on"><span>${pushState === 'on' ? '🔔 이 기기 알림 켜짐 · 앱을 닫아도 옵니다' : pushState === 'nosrv' ? '🔔 이 기기 알림 켜짐 · 포털이 열려 있을 때만 (서버 알림 준비 중)' : '🔔 이 기기 알림 켜짐'}</span>${pushState === 'on' ? '<button type="button" class="ghost" data-test>시험</button>' : ''}</div>` : ''}
      ${'Notification' in window && Notification.permission === 'denied' ? '<p class="hint nt-off">이 브라우저에서 알림이 꺼져 있습니다. 주소창 왼쪽 자물쇠 → 알림 → 허용으로 바꾸면 받을 수 있습니다.</p>' : ''}
      <div class="nt-list">${L.map(x => `<div class="nt-it k-${x.k}" data-id="${H(x.t.id)}" tabindex="0" role="button"><span class="nt-k">${H(x.txt)}</span><b>${H(x.t.title)}</b><small>${line(x.t)}${x.t.from ? ' · 지시 ' + H(x.t.from) : ''}</small>
        ${x.k === 'new' ? `<span class="nt-act"><button type="button" class="ghost" data-ack="${H(x.t.id)}">확인했어요</button><button type="button" data-start="${H(x.t.id)}">확인하고 시작</button></span>` : ''}</div>`).join('') || '<p class="hint nt-empty">새 알림이 없습니다.</p>'}</div>`;
    p.querySelectorAll('.nt-it').forEach(el => { const go = e => { if (e.target.closest('button')) return; p.classList.add('hidden'); A.editTask(A.ORG.tasks.find(t => t.id === el.dataset.id)); };
      el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(e); }; });
    p.querySelectorAll('[data-ack]').forEach(b => b.onclick = () => { ack([b.dataset.ack]); A.toast('수신 확인했습니다 — 지시한 분 화면에 표시됩니다'); panel(); });
    p.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { ack([b.dataset.start], true); A.toast('확인하고 진행 중으로 옮겼습니다'); panel(); });
    const all = p.querySelector('[data-ackall]'); if (all) all.onclick = () => { ack(N.map(x => x.t.id)); A.toast(`새 업무 지시 ${N.length}건을 확인했습니다`); panel(); };
    const sy = p.querySelector('[data-sys]'); if (sy) sy.onclick = askSys;
    const te = p.querySelector('[data-test]'); if (te) te.onclick = () => testPush();
  }

  /* ---------- 로그인 직후 안내 창 ---------- */
  function pop(N){
    let d = $('#ntDlg');
    if (!d) { document.body.insertAdjacentHTML('beforeend', '<dialog id="ntDlg" class="nt-dlg" aria-labelledby="ntDlgT"></dialog>'); d = $('#ntDlg'); }
    d.innerHTML = `<form method="dialog"><div class="nt-dlg-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg></div>
      <h3 id="ntDlgT">업무 지시가 ${N.length}건 내려왔습니다</h3><p class="desc">확인하고 기한 안에 이행해 주세요. ‘확인’을 누르면 지시한 분이 받았다는 걸 볼 수 있습니다.</p>
      <div class="nt-dlg-list">${N.slice(0, 6).map((x, i) => `<div class="nt-dlg-it" style="--i:${i}"><b>${H(x.t.title)}</b><small>${line(x.t)}${x.t.from ? ' · 지시 ' + H(x.t.from) : ''}</small>${x.t.note ? `<p>${H(x.t.note.slice(0, 120))}${x.t.note.length > 120 ? '…' : ''}</p>` : ''}</div>`).join('')}${N.length > 6 ? `<p class="hint">외 ${N.length - 6}건은 오른쪽 위 종에서 볼 수 있습니다.</p>` : ''}</div>
      <div class="btns"><button value="later" class="ghost">나중에</button><div><button value="ack" class="ghost">확인했어요</button><button value="start">확인하고 시작</button></div></div></form>`;
    d.onclose = () => { const v = d.returnValue; if (v === 'ack' || v === 'start') { ack(N.map(x => x.t.id), v === 'start'); A.toast(v === 'start' ? `${N.length}건을 확인하고 진행 중으로 옮겼습니다` : `${N.length}건을 수신 확인했습니다`); } };
    d.showModal();
  }

  /* ---------- 기기 알림 (포털이 열려 있는 동안) ---------- */
  const seenKey = () => 'nt:seen:' + (A.ME && A.ME.user_id);
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(seenKey()) || '[]')); } catch (e) { return new Set(); } };
  const keep = S => { try { localStorage.setItem(seenKey(), JSON.stringify([...S].slice(-300))); } catch (e) {} };
  async function sys(title, body, tag){
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const o = {body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: {url: location.href.split('#')[0] + '#org'}};
    try { if (swReg) await swReg.showNotification(title, o); else new Notification(title, o); } catch (e) {}
  }
  async function askSys(){
    try {
      const r = await Notification.requestPermission();
      if (r === 'granted') { await subscribe(); A.toast(pushState === 'on' ? '이 기기에서 알림을 받습니다 — 앱을 닫아도 옵니다' : '이 기기에서 알림을 받습니다 (포털이 열려 있을 때)'); if (pushState !== 'on') sys('알림이 켜졌습니다', '새 업무 지시가 오면 이렇게 알려 드립니다.', 'nt-test'); else testPush(true); }
      else A.toast('알림을 허용하지 않았습니다');
    } catch (e) { A.toast('이 브라우저는 알림을 지원하지 않습니다'); }
    panel();
  }

  /* ---------- 앱을 닫아도 오는 알림 (웹 푸시) — 서버 함수 portal-push ---------- */
  const u8 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const same = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);
  async function subscribe(){
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
      const reg = await navigator.serviceWorker.ready;
      const {key} = await A.callFn('portal-push', {action: 'key'});
      const ask = u8(key);
      let sub = await reg.pushManager.getSubscription();
      if (sub && !same(sub.options && sub.options.applicationServerKey, ask)) { await sub.unsubscribe(); sub = null; }   // 서버 키가 바뀌었으면 다시 등록
      if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: ask});
      const j = sub.toJSON();
      await A.rpc('portal_push_save', {p: {endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200)}});
      pushState = 'on';
    } catch (e) { pushState = /portal_push_save|function|schema cache|키가 아직|Failed to send|non-2xx/i.test(e.message || '') ? 'nosrv' : 'fail'; }
  }
  async function testPush(quiet){
    try { const r = await A.callFn('portal-push', {action: 'test'}); if (!quiet || !r.sent) A.toast(r.sent ? `시험 알림을 보냈습니다 (기기 ${r.sent}대)` : '등록된 기기가 없습니다 — 알림을 다시 켜 주세요'); }
    catch (e) { A.toast('시험 알림을 보내지 못했습니다: ' + e.message); }
  }

  /* ---------- 매번 화면을 그릴 때 ---------- */
  function update(){
    if (!A.ME || !A.ORG) return;
    const b = bell(); if (!b) return;
    const L = items(), N = L.filter(x => x.k === 'new'), urgent = L.filter(x => x.k !== 'soon').length;
    const n = b.querySelector('.nt-n'); n.textContent = urgent > 99 ? '99+' : urgent; n.classList.toggle('hidden', !urgent);
    b.classList.toggle('ring', N.length > 0);
    b.setAttribute('aria-label', `알림 ${L.length}건${N.length ? ` · 새 업무 지시 ${N.length}건` : ''}`);
    if (!$('#ntPanel').classList.contains('hidden')) panel();
    // 처음 들어 와서 새 지시가 있으면 창으로 안내 (한 번만)
    const S = seen(), fresh = L.filter(x => (x.k === 'new' || x.k === 'report') && !S.has(x.k + ':' + x.t.id));
    if (!popped) { popped = true; if (N.length && !document.querySelector('dialog[open]')) pop(N); if ('Notification' in window && Notification.permission === 'granted') subscribe(); }
    else if (fresh.length) {
      // 열어 둔 채로 새 지시가 들어오면: 화면에 안내 + (다른 창을 보고 있으면) 기기 알림
      const fn = fresh.filter(x => x.k === 'new'), fr = fresh.filter(x => x.k === 'report');
      if (fn.length) { A.toast(`새 업무 지시 ${fn.length}건 — 오른쪽 위 종을 눌러 확인하세요`); if (document.hidden) sys(`새 업무 지시 ${fn.length}건`, fn.map(x => x.t.title).slice(0, 3).join(' · '), 'nt-new'); }
      if (fr.length) { A.toast(`완료 보고 ${fr.length}건이 확인을 기다립니다`); if (document.hidden) sys(`완료 보고 ${fr.length}건`, fr.map(x => `${A.personName(x.t.who) || ''} ${x.t.title}`).slice(0, 3).join(' · '), 'nt-rep'); }
    }
    fresh.forEach(x => S.add(x.k + ':' + x.t.id)); keep(S);
    // 앱 아이콘 숫자 (설치한 경우, 지원 기기만)
    if (navigator.setAppBadge) { try { urgent ? navigator.setAppBadge(urgent) : navigator.clearAppBadge(); } catch (e) {} }
  }

  // 앱처럼 설치 + 알림을 위한 서비스 워커 (https 또는 내 컴퓨터에서만)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  }
  return {update, items, ack};
})();
