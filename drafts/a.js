/* app.js 의 함수·자료는 window.APP 으로 받습니다 (app.js 가 블록 { } 안에 있어 바로 보이지 않음) */
with (APP) {
/* 가안 A — 아침 브리핑 (본부장 상황판)
   질문: "본부장이 아침 10분 안에 오늘 결정할 일을 다 볼 수 있나?"
   → 흩어진 신호(주의 매장·연속 하락·기한 지난 업무·면담 긴급·시설 고장·임대 만료)를 하나의 ‘결정 대기열’로 모으고,
     월말 예상·팀 현황·대표 보고 초안·자료 점검을 한 화면에. 대기열 항목은 ‘오늘 확인함’으로 지울 수 있음(이 기기에만). */
(() => {
  const H = DR.esc, KEY = 'dr-a:seen:' + today();
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { return new Set(); } };
  const markSeen = id => { const s = seen(); s.add(id); try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch (e) {} };
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  let showAll = false, health = null;

  function queue(){
    const month = DATA.cur, all = storeRows(month), isCur = true;
    const medF = median(all.filter(r => r.type === '가맹' && r.sil && r.fg).map(r => r.ratio));
    const vis = can('view.all') ? all : all.filter(r => r.did === ME.dept || r.pid === ME.person);
    const openTaskStores = new Set(ORG.tasks.filter(t => !['보고', '확인'].includes(t.lane)).flatMap(t => t.stores || []));
    const Q = [];
    const add = (o) => Q.push(o);
    // 1) 위험 매장 (조치 업무가 없는 것 먼저)
    vis.forEach(r => {
      const k = risks(r, medF, isCur), crit = k.filter(x => x[0] === 'crit');
      if (!crit.length) return;
      const has = openTaskStores.has(r.id);
      add({id: 'risk:' + r.id, sev: has ? 2 : 3, kind: '위험 매장', title: r.name, why: k.map(x => x[1]).join(' · ') + (has ? ' · 조치 업무 진행 중' : ' · 조치 업무 없음'),
        who: r.person || '담당 미배정', sid: r.id, acts: ['report', has ? null : 'task'].filter(Boolean)});
    });
    // 2) 3개월 이상 연속 하락 (아직 주의 매장이 아닌 곳 = 조기 경보)
    vis.forEach(r => {
      if (r.status !== '운영' || !r.avg) return;
      const n = DR.streak(r.s, month); if (n < 3) return;
      if (risks(r, medF, isCur).some(x => x[0] === 'crit')) return;
      const m0 = DATA.months[DATA.months.indexOf(month) - n], a0 = DR.perDay(r.s, m0);
      add({id: 'streak:' + r.id, sev: 2, kind: '조기 경보', title: r.name, why: `${n}개월 연속 하루 매출 하락 (${eok(a0)} → ${eok(r.avg)}, ${DR.sgn(a0 ? r.avg / a0 - 1 : null)})`, who: r.person || '담당 미배정', sid: r.id, acts: ['report', 'task']});
    });
    // 3) 업무: 기한 지남 / 3일 안 마감
    const in3 = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.toLocaleDateString('sv'); })();
    ORG.tasks.forEach(t => {
      const st = taskState(t);
      if (st.k === 'late') add({id: 'late:' + t.id, sev: 3, kind: '기한 지남', title: t.title, why: `${deptName(t.dept)} · ${t.due} 마감 · KPI −${TASK_PEN[t.pri] || 2}점 대상${t.noPen ? ' (감점 제외됨)' : ''}`, who: personName(t.who) || '담당 미정', tid: t.id, acts: ['open']});
      else if (st.k === 'open' && t.due && t.due <= in3) add({id: 'soon:' + t.id, sev: 1, kind: '곧 마감', title: t.title, why: `${deptName(t.dept)} · ${t.due === today() ? '오늘' : t.due.slice(5)} 마감 · ${LANES.find(l => l[0] === t.lane)[1]}`, who: personName(t.who) || '담당 미정', tid: t.id, acts: ['open']});
      else if (t.lane === '보고' && can('task.confirm')) add({id: 'confirm:' + t.id, sev: 1, kind: '확인 대기', title: t.title, why: `${deptName(t.dept)} · 완료 보고됨 — 총괄 확인을 기다립니다`, who: personName(t.who) || '', tid: t.id, acts: ['open', 'confirm']});
    });
    // 4) 추가 자료 (면담·시설·인력·임대)
    const X = DR.X;
    if (X && X.ok) {
      const ok = sid => vis.some(r => r.id === sid), nm = sid => (DATA.stores.find(s => s.id === sid) || {}).name || sid;
      const lastIv = {}; X.interviews.forEach(v => { if (!lastIv[v.sid] || String(v.date) > String(lastIv[v.sid].date)) lastIv[v.sid] = v; });
      Object.values(lastIv).forEach(v => { if (v.grade === '긴급' && ok(v.sid)) add({id: 'iv:' + v.sid + v.date, sev: 3, kind: '면담 긴급', title: nm(v.sid), why: (v.summary || '').slice(0, 90), who: v.by || '', sid: v.sid, acts: ['store', 'task']}); });
      X.facility.filter(v => DR.isOpen(v) && /높|긴급/.test(v.urgency || '') && ok(v.sid)).forEach(v => add({id: 'fac:' + v.id, sev: 2, kind: '시설 고장', title: `${nm(v.sid)} · ${v.cat || ''}`, why: (v.content || '').slice(0, 90), who: v.owner || '처리 담당 미정', sid: v.sid, fac: v, acts: ['task']}));
      vis.forEach(r => { const L = DR.leaseDate((X.stores[r.id] || {}).lease), d = DR.daysTo(L); if (d != null && d >= -30 && d <= 120) add({id: 'lease:' + r.id, sev: d <= 60 ? 2 : 1, kind: '임대 만료', title: r.name, why: `임대 만료 ${L}${d >= 0 ? ` (${d}일 남음)` : ' (지남)'} · 재계약·이전·폐점 의사 확인`, who: r.person || '', sid: r.id, acts: ['task']}); });
      X.staffreq.filter(v => DR.isOpen(v) && /높|긴급/.test(v.urgency || '') && ok(v.sid)).forEach(v => add({id: 'req:' + v.id, sev: 1, kind: '인력·운영 요청', title: `${nm(v.sid)} · ${v.item || v.kind || ''}`, why: (v.content || '').slice(0, 90), who: v.owner || '', sid: v.sid, acts: ['task']}));
    }
    const S = seen();
    return Q.filter(q => !S.has(q.id)).sort((a, b) => b.sev - a.sev);
  }

  function forecast(){
    const m = DATA.cur, ms = DATA.months, pm = ms[ms.indexOf(m) - 1], rows = storeRows(m).filter(r => r.status === '운영' && (can('view.all') || r.did === ME.dept));
    const agg = rs => { const now = sum(rs, 'sil'), fc = DR.forecast(now, m), prev = sum(rs, 'psil'); return {now, fc, prev, chg: prev ? fc / prev - 1 : null}; };
    const byType = ['직영', '가맹'].map(t => ({t, ...agg(rows.filter(r => r.type === t))}));
    const teams = ORG.depts.filter(d => d.kind !== '지원').map(d => ({d, ...agg(rows.filter(r => r.did === d.id))})).filter(x => x.prev || x.now);
    const tg = (ORG.targets || {})[m] || {}, tgt = rows.reduce((a, r) => a + (+tg[r.id] || 0), 0);
    return {m, pm, all: agg(rows), byType, teams, tgt};
  }

  function brief(Q, F){
    const d = new Date(), date = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
    const late = ORG.tasks.filter(t => taskState(t).k === 'late');
    const crit = Q.filter(q => q.kind === '위험 매장'), early = Q.filter(q => q.kind === '조기 경보');
    const lines = [
      `[운영본부 아침 보고] ${date} · 매출 자료 ${DATA.generated} 기준`,
      '',
      `1. 매출: ${F.m} 1~${DATA.curDay}일 ${eok(F.all.now)}원. 이 속도면 월말 ${eok(F.all.fc)}원으로 전월(${eok(F.all.prev)}원) 대비 ${DR.sgn(F.all.chg)}.${F.tgt ? ` 목표 ${eok(F.tgt)}원 대비 ${pct(F.all.fc / F.tgt)}.` : ''}`,
      ...F.byType.map(x => `   - ${x.t}: 예상 ${eok(x.fc)}원 (${DR.sgn(x.chg)})`),
      `2. 위험 매장 ${crit.length}곳${crit.length ? ': ' + crit.slice(0, 5).map(q => q.title).join(', ') + (crit.length > 5 ? ' 외' : '') : ''}.${early.length ? ` 조기 경보(3개월 연속 하락) ${early.length}곳: ${early.slice(0, 4).map(q => q.title).join(', ')}.` : ''}`,
      `3. 지시 업무: 진행 ${ORG.tasks.filter(t => !['보고', '확인'].includes(t.lane)).length}건 · 기한 지남 ${late.length}건${late.length ? ` (${late.slice(0, 3).map(t => deptName(t.dept) + ' ' + t.title).join(' / ')})` : ''}.`,
      `4. 오늘 조치: ${Q.slice(0, 3).map(q => `${q.title}(${q.kind})`).join(', ') || '특이사항 없음'}.`,
    ];
    return lines.join('\n');
  }

  async function render(){
    const el = $('#tab-brief'); if (!el || !DATA) return;
    if (!DR.X) { el.innerHTML = '<div class="dr-loading"><span></span>자료를 모으는 중…</div>'; await DR.ext(); if (tab !== 'brief') return; }
    const Q = queue(), F = forecast(), d = new Date();
    const dq = showAll ? Q : Q.slice(0, 10);
    const teams = ORG.depts.filter(x => x.kind !== '지원' && (can('view.all') || x.id === ME.dept)).map(x => ({x, T: scoreTeam(x, F.m), late: ORG.tasks.filter(t => t.dept === x.id && taskState(t).k === 'late').length}));
    const SEV = {3: ['crit', '지금'], 2: ['warn', '오늘'], 1: ['info', '이번 주']};
    const ACT = {report: '보고서', task: '업무 지시', open: '열기', confirm: '총괄 확인', store: '매장 보기'};
    const fmax = Math.max(1, ...F.byType.map(x => Math.max(x.fc, x.prev)));
    el.innerHTML = `<div class="dr dr-a">
      ${DR.head(`${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일 · 매출 자료 ${H(DATA.generated)} 기준`, `좋은 아침입니다, ${H(ME.name)}님`, `오늘 결정할 일 <b>${Q.length}건</b> — 위험도 순으로 모았습니다.`,
        `<button type="button" id="aCopy">대표 보고 복사</button><button type="button" class="ghost" id="aPrint">인쇄</button>`)}
      ${DR.extBanner()}
      <div class="dr-band">
        <div class="kpi dark"><div class="lab">${F.m} 월말 예상 매출</div><div class="val">${eok(F.all.fc)}원</div><div class="sub">지금까지 ${eok(F.all.now)} · 전월 ${eok(F.all.prev)} ${delta(F.all.chg)}</div></div>
        <div class="kpi"><div class="lab">위험 매장</div><div class="val">${Q.filter(q => q.kind === '위험 매장').length}곳</div><div class="sub">조치 업무 없는 곳 ${Q.filter(q => q.kind === '위험 매장' && q.sev === 3).length}곳</div></div>
        <div class="kpi"><div class="lab">조기 경보</div><div class="val">${Q.filter(q => q.kind === '조기 경보').length}곳</div><div class="sub">3개월 연속 하루 매출 하락</div></div>
        <div class="kpi"><div class="lab">기한 지난 업무</div><div class="val">${ORG.tasks.filter(t => taskState(t).k === 'late').length}건</div><div class="sub">곧 마감 ${Q.filter(q => q.kind === '곧 마감').length}건</div></div>
      </div>
      <div class="dr-grid2">
        <section class="card dr-queue"><div class="card-h"><h3>결정 대기열</h3><span class="hint">‘확인함’을 누르면 오늘은 다시 안 보입니다</span></div>
          ${dq.length ? `<ol class="dr-q">${dq.map((q, i) => `<li class="sev-${SEV[q.sev][0]}" style="--d:${i * 45}ms" data-id="${H(q.id)}">
            <span class="dr-q-sev">${SEV[q.sev][1]}</span>
            <div class="dr-q-body"><div><em>${H(q.kind)}</em><b>${H(q.title)}</b></div><p>${H(q.why)}</p><small>${H(q.who || '')}</small></div>
            <div class="dr-q-act">${q.acts.map(a => `<button type="button" class="${a === 'task' || a === 'confirm' ? '' : 'ghost'}" data-a="${a}">${ACT[a]}</button>`).join('')}<button type="button" class="ghost dr-x" data-a="seen" aria-label="확인함">✓</button></div></li>`).join('')}</ol>
            ${Q.length > 10 ? `<button type="button" class="ghost dr-more" id="aMore">${showAll ? '접기' : `${Q.length - 10}건 더 보기`}</button>` : ''}`
            : '<div class="dr-empty"><b>오늘 결정할 일이 없습니다</b><span>새 신호가 생기면 여기에 모입니다.</span></div>'}
        </section>
        <div class="dr-col">
          <section class="card"><div class="card-h"><h3>월말 예상</h3><span class="hint">지금까지 매출 ÷ ${DATA.curDay}일 × ${DR.dim(F.m)}일</span></div>
            <div class="dr-fc">${F.byType.map(x => `<div class="dr-fc-row"><span>${x.t}</span><div class="dr-fc-bar"><i class="now" style="width:${x.now / fmax * 100}%"></i><i class="fc" style="width:${x.fc / fmax * 100}%"></i><b style="left:${x.prev / fmax * 100}%" title="전월 ${eok(x.prev)}"></b></div><em>${eok(x.fc)} ${delta(x.chg)}</em></div>`).join('')}</div>
            <p class="desc">진한 막대 = 지금까지, 옅은 막대 = 월말 예상, 세로선 = 전월 실적. 요일·월말 효과는 빼고 단순 비례로 본 값입니다(일별 자료가 생기면 요일 보정).</p>
            <table class="tbl dr-tt"><thead><tr><th class="l">팀</th><th>예상</th><th>전월 대비</th></tr></thead><tbody>${F.teams.sort((a, b) => (a.chg ?? 0) - (b.chg ?? 0)).map(t => `<tr><td class="l"><i class="tdot" style="background:${DR.teamCol(t.d.id)}"></i>${H(t.d.name)}</td><td>${eok(t.fc)}</td><td>${delta(t.chg)}</td></tr>`).join('')}</tbody></table>
          </section>
          ${window.VISITS ? `<section class="card" id="aVisit"><div class="card-h"><h3>오늘 SV 방문</h3><span class="hint">업무 캘린더 일정</span></div><div class="sk" style="height:14px;width:70%;margin:10px 0"></div></section>` : ''}
          <section class="card"><div class="card-h"><h3>팀 현황 · ${F.m}</h3></div>
            <div class="dr-teams">${teams.map(({x, T, late}) => `<button type="button" class="dr-team" data-team="${H(x.id)}">${DR.ring((T.total || 0) / 100, {size: 54, stroke: 6, label: `${x.name} ${T.total == null ? '미산정' : Math.round(T.total) + '점'}`})}<span><b>${H(x.name)}</b><small>${T.total == null ? '점수 입력 전' : `${Math.round(T.total)}점 ${grade(T.total)[1]}`}${T.pen && T.pen.pts ? ` · 감점 −${T.pen.pts}` : ''}${late ? ` · 기한 지남 ${late}` : ''}</small></span></button>`).join('')}</div>
          </section>
        </div>
      </div>
      <section class="card"><div class="card-h"><h3>대표 보고 초안</h3><span class="hint">숫자로만 자동 작성 · 고쳐서 복사하세요</span></div>
        <textarea id="aBrief" class="dr-brief" rows="9" aria-label="대표 보고 초안">${H(brief(Q, F))}</textarea></section>
      <details class="card dr-hc" id="aHealth" ${health && health.some(h => h.lv === 'crit') ? 'open' : ''}><summary><h3>자료 점검</h3><span class="hint" id="aHealthN">부족한 자료·기능을 스스로 찾습니다</span></summary><div id="aHealthBody"><div class="dr-loading"><span></span>점검 중…</div></div></details>
    </div>`;
    // 동작
    if (window.VISITS) {
      const VS = window.VISITS, ta = $('#aBrief'), base = ta.value;
      VS.summary(today()).then(S => {
        const box = $('#aVisit'); if (!box) return;
        const row = c => `<button type="button" class="cl cvl v-${VS.st(c)}" data-vid="${H(c.id)}" style="--tc:${DR.teamCol(VS.teamOf(c))}"><i aria-hidden="true"></i><span><b>${H(c.owner || '?')} → ${H(VS.sName(c))}</b><small>${VS.ST_NAME[VS.st(c)]}${VS.timeOf(c) ? ' · ' + VS.timeOf(c) : ''} · ${H(VS.purposeOf(c) || '방문')}</small></span></button>`;
        const day = [...S.plannedDay, ...S.done];
        box.innerHTML = `<div class="card-h"><h3>오늘 SV 방문</h3><span class="hint">${day.length}건 · 이달 미실시 ${S.miss.length}건</span></div>
          <div class="cl-list">${day.slice(0, 6).map(row).join('') || '<p class="hint">오늘 잡힌 방문이 없습니다.</p>'}</div>
          ${S.next.length ? `<p class="hint" style="margin-top:8px">다음 7일 ${S.next.length}건 · ${S.next.slice(0, 3).map(c => `${c.date.slice(5).replace('-', '/')} ${H(c.owner || '')}→${H(VS.sName(c))}`).join(', ')}${S.next.length > 3 ? ' 외' : ''}</p>` : ''}
          <div class="dr-q-act" style="justify-content:flex-start;margin-top:10px"><button type="button" class="ghost" data-vplan="">+ 방문 일정</button></div>`;
        VS.bind(box);
      }).catch(() => {});
      VS.briefLine().then(line => { if (ta.value === base) ta.value = base + '\n' + line; }).catch(() => {});
    }
    $('#aCopy').onclick = () => navigator.clipboard.writeText($('#aBrief').value).then(() => toast('대표 보고를 복사했습니다'), () => toast('복사하지 못했습니다'));
    $('#aPrint').onclick = () => window.print();
    if ($('#aMore')) $('#aMore').onclick = () => { showAll = !showAll; render(); };
    el.querySelectorAll('.dr-team').forEach(b => b.onclick = () => { evTeam = b.dataset.team; DR.go('org'); setOrgView('score'); });
    el.querySelectorAll('.dr-q li').forEach(li => {
      const q = Q.find(x => x.id === li.dataset.id);
      li.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'seen') { li.classList.add('gone'); markSeen(q.id); setTimeout(render, 380); return; }
        if (a === 'report') return openRisk(q.sid, Q.filter(x => x.sid).map(x => x.sid));
        if (a === 'store') return typeof window.DR_B_open === 'function' ? window.DR_B_open(q.sid) : openRisk(q.sid);
        if (a === 'open' || a === 'confirm') { const t = ORG.tasks.find(x => x.id === q.tid); if (!t) return;
          if (a === 'confirm') { mutate(() => { t.lane = '확인'; (t.log = t.log || []).push([new Date().toLocaleString('sv'), '→ 총괄 확인']); }); toast('총괄 확인했습니다'); return; }
          return editTask(t); }
        if (a === 'task') {
          const r = q.sid && storeRows(DATA.cur).find(x => x.id === q.sid), due = (() => { const x = new Date(); x.setDate(x.getDate() + (q.sev === 3 ? 3 : 7)); return x.toLocaleDateString('sv'); })();
          editTask(null, {dept: r ? r.did : '', due, stores: q.sid ? [q.sid] : [], pri: q.sev === 3 ? 'h' : 'm', title: `${q.title} — ${q.kind} 조치`, note: q.why});
        }
      });
    });
    if (!health) DR.health().then(h => { health = h; if (tab === 'brief') fillHealth(); }); else fillHealth();
  }
  function fillHealth(){
    const b = $('#aHealthBody'); if (!b) return;
    b.innerHTML = DR.healthHtml(health); DR.bindGo(b);
    $('#aHealthN').textContent = `고칠 것 ${health.filter(h => h.lv !== 'info').length}건 · 참고 ${health.filter(h => h.lv === 'info').length}건`;
  }

  DR.tab({id: 'brief', label: '아침 브리핑', home: window.PORTAL_DRAFT === 'A', render,
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="4"/><path d="M12 3.5v2.5M4.5 13H3M21 13h-1.5M6.3 7.3 5.2 6.2M17.7 7.3l1.1-1.1M4 20h16"/></svg>'});
})();
}
