(() => {
  const $ = (id) => document.getElementById(id);
  const STATUSES = ["출석", "결석"];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  // ---------- 주차 (첫 주 월요일에서 계산) ----------
  const dayOf = (n, plus = 0) => { const [y, m, d] = start.split("-").map(Number); return new Date(y, m - 1, d + 7 * (n - 1) + plus); };
  const md = (d) => `${d.getMonth() + 1}.${d.getDate()}`;
  // 해마다 첫 월요일이 있는 주를 W1로 셉니다.
  const weekNo = (n) => { const d = dayOf(n); return Math.ceil(Math.round((d - new Date(d.getFullYear(), 0, 0)) / 86400000) / 7); };
  const sunday = (n) => { const d = dayOf(n, 6); return `${d.getMonth() + 1}월 ${d.getDate()}일 주일`; };
  const weekInfo = (n) => `${dayOf(n).getFullYear()}년 W${weekNo(n)}, ${md(dayOf(n))} ~ ${md(dayOf(n, 6))}`;
  // 가장 최근 주일이 있는 주. 토요일까지는 지난 주일이 열리고, 주일이 되면 넘어갑니다.
  const thisWeek = () => weeks.filter((n) => dayOf(n, 6) <= new Date()).pop() || weeks[0];

  // ---------- 통신 ----------
  const url = window.APP_CONFIG.API_URL.trim();
  const isDemo = !url;
  const KEY = isDemo ? "inteens-demo" : "inteens-code";
  const WEEK_KEY = "inteens-week"; // 새로고침해도 보던 주를 유지 (그날 하루만)
  const VIEW_KEY = "inteens-view"; // 열어 둔 창, 필터, 검색어, 스크롤 위치
  const DATA_KEY = "inteens-data"; // 새로고침 직후 바로 보여 줄 내용 (탭을 닫거나 나가면 지워짐)
  const api = isDemo ? window.createDemoApi() : async (action, code, data) => {
    let body;
    try {
      // text/plain 이어야 Apps Script가 CORS 사전 요청 없이 받습니다.
      const res = await fetch(url, {
        method: "POST", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, code, ...data }),
      });
      body = await res.json();
    } catch {
      throw new Error("시트에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.");
    }
    if (!body.ok) throw Object.assign(new Error(body.error), { auth: body.auth, server: true, sameName: body.sameName });
    return body;
  };

  // ---------- 상태 ----------
  let code = "", role = "", start = "", weeks = [], students = [], records = new Map();
  let week = 0, filter = "all", query = "";
  let current = null, draftStatus = "";
  const jobs = new Map(); // 아직 서버에 저장되지 않은 기록
  const savedAt = new Map(); // 기록별로 저장이 끝난 시각
  let studentsRev = 0; // 학생 설정을 쓸 때마다 늘어남
  const keyOf = (id, w) => id + "|" + w;
  const EMPTY = { status: "", prayer: "", note: "" };
  const rec = (id, w = week) => records.get(keyOf(id, w)) || EMPTY;
  const history = (id) => [...records.values()].filter((r) => r.studentId === id).sort((a, b) => b.week - a.week);
  const absentStreak = (id) => {
    let n = 0;
    for (const r of history(id)) {
      if (r.week > week || !r.status) continue;
      if (r.status !== "결석") break;
      n++;
    }
    return n;
  };

  let toastTimer;
  const toast = (msg, stay = false) => { $("toast").textContent = msg; clearTimeout(toastTimer); if (!stay) toastTimer = setTimeout(() => ($("toast").textContent = ""), 3500); };

  // ---------- 로그인 ----------
  async function load(c) {
    const since = performance.now(), rev = studentsRev, refreshing = !!role;
    const data = await api("load", c);
    if (refreshing && code !== c) return; // 불러오는 사이에 나간 경우
    // 불러오는 사이에 저장한 기록과 고치고 있는 학생 정보는 화면의 것이 더 새것입니다.
    const newer = [...savedAt].filter(([key, at]) => at >= since && records.has(key)).map(([key]) => [key, records.get(key)]);
    if (refreshing && ($("settings").open || rev !== studentsRev)) data.students = students;
    apply(c, data, newer);
  }
  const snapshot = () => JSON.stringify([role, start, weeks, students, [...records]]);
  function apply(c, data, newer = []) {
    const before = snapshot();
    code = c; role = data.role; start = data.start; weeks = data.weeks; students = data.students;
    records = new Map([...data.records.map((r) => [keyOf(r.studentId, r.week), r]), ...newer]);
    for (const [key, job] of jobs) {
      if (students.some((s) => s.id === job.id)) overlay(key, job);
      else { clearTimeout(job.timer); jobs.delete(key); showJobs(); }
    }
    if (!week) {
      const [day, saved] = (sessionStorage.getItem(WEEK_KEY) || "").split("|");
      if (day === new Date().toDateString()) week = Number(saved);
    }
    if (!weeks.includes(week)) week = thisWeek();
    $("login").hidden = true; $("app").hidden = false; $("demoBar").hidden = !isDemo;
    $("who").textContent = role;
    $("openSettings").hidden = role !== "교역자";
    if (snapshot() !== before) { render(); syncDialog(); }
  }
  function logout(msg = "") {
    localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); sessionStorage.removeItem(WEEK_KEY); sessionStorage.removeItem(VIEW_KEY); sessionStorage.removeItem(DATA_KEY);
    jobs.forEach((job) => clearTimeout(job.timer)); jobs.clear(); savedAt.clear(); toast("");
    code = ""; role = ""; week = 0; students = []; records.clear(); filter = "all"; query = "";
    ["dialog", "digest", "settings"].forEach((id) => { if ($(id).open) $(id).close(); });
    $("gList").replaceChildren(); $("sList").replaceChildren();
    $("dHistory").replaceChildren(); $("list").replaceChildren(); $("filters").replaceChildren(); $("overview").replaceChildren();
    $("app").hidden = true; $("login").hidden = false; $("loginForm").hidden = false;
    $("demoLogin").hidden = !isDemo;
    $("code").value = ""; $("loginError").textContent = msg;
  }
  $("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector("button");
    const c = $("code").value.trim();
    btn.disabled = true; btn.textContent = "확인하는 중…"; $("loginError").textContent = "";
    try {
      await load(c);
      ($("remember").checked ? localStorage : sessionStorage).setItem(KEY, c);
    } catch (err) { $("loginError").textContent = err.message; }
    btn.disabled = false; btn.textContent = "들어가기";
  };
  $("logout").onclick = () => { if ((!jobs.size && !dirty()) || confirm("아직 저장하지 못한 기록이 있습니다. 그래도 나갈까요?")) logout(); };
  async function refresh(done = "") {
    $("reload").disabled = true;
    try { await load(code); if (done && role) toast(done); } catch (err) { if (role) fail(err); }
    $("reload").disabled = false;
  }
  $("reload").onclick = () => refresh("최신 내용을 불러왔습니다.");
  const fail = (err) => (err.auth ? logout(err.message) : toast(err.message));

  // ---------- 저장: 바뀐 항목(patch)만 보냄 ----------
  // 화면에 먼저 반영하고 뒤에서 저장합니다. 실패하면 성공할 때까지 다시 시도합니다.
  const overlay = (key, job) => records.set(key, { ...EMPTY, ...records.get(key), studentId: job.id, week: job.week, ...job.sending, ...job.patch });
  function save(id, w, patch) {
    const key = keyOf(id, w), job = jobs.get(key) || { id, week: w, patch: {}, sending: null, error: "" };
    Object.assign(job.patch, patch);
    jobs.set(key, job); overlay(key, job);
    renderAll();
    send(key, job);
  }
  // 같은 기록은 순서가 뒤바뀌지 않게 하나씩, 다른 기록끼리는 동시에 보냅니다.
  async function send(key, job) {
    if (job.sending) return;
    clearTimeout(job.timer);
    while (Object.keys(job.patch).length) {
      job.sending = job.patch; job.patch = {};
      showJobs();
      try {
        const { record } = await api("save", code, { studentId: job.id, week: job.week, patch: job.sending });
        if (jobs.get(key) !== job) return;
        const shown = JSON.stringify({ ...EMPTY, ...rec(job.id, job.week), ...job.patch }), next = { ...record, ...job.patch };
        records.set(key, next); savedAt.set(key, performance.now());
        job.sending = null; job.error = "";
        if (["status", "prayer", "note"].some((k) => JSON.parse(shown)[k] !== next[k])) { renderAll(); syncDialog(); }
      } catch (err) {
        if (jobs.get(key) !== job) return;
        if (err.auth) return logout(err.message);
        const first = !job.error;
        job.patch = { ...job.sending, ...job.patch }; job.sending = null; job.error = err.message;
        job.timer = setTimeout(() => send(key, job), 8000);
        showJobs();
        if (err.server && first) refresh(); // 제거된 학생이면 목록에서 빠지면서 정리됩니다.
        return;
      }
    }
    jobs.delete(key);
    showJobs();
  }
  let failing = false;
  function showJobs() {
    const bad = [...jobs.values()].some((job) => job.error);
    if (bad) toast("저장하지 못한 기록이 있어요. 다시 시도하고 있어요.", true);
    else if (failing) toast("모두 저장했습니다.");
    failing = bad;
    showDialogState();
  }

  // ---------- 화면 ----------
  const segHtml = (value, attrs) => STATUSES.map((s) =>
    `<button type="button" ${attrs} data-status="${s}" aria-pressed="${s === value}" class="${s}">${s}</button>`).join("");
  const tag = (s) => `<span class="tag ${esc(s)}">${esc(s) || "미입력"}</span>`;
  const box = (title, text) => text ? `<div class="box"><em>${title}</em>${esc(text)}</div>` : "";
  // 교사 목록에는 입력 여부만 표시하고, 내용은 상세 화면에서 봅니다.
  const marks = (r) => (r.prayer ? '<span class="mark p">기도제목</span>' : "") + (r.note ? '<span class="mark n">특이사항</span>' : "");
  const bornThisWeek = (s) => Array.from({ length: 7 }, (_, i) => dayOf(week, i)).some((d) => `${d.getMonth() + 1}-${d.getDate()}` === s.birthday);
  const who = (s) => { const t = [s.grade, s.gender].filter(Boolean).join(" "); return `<b>${esc(s.name)}${t ? `<i>${esc(t)}</i>` : ""}${bornThisWeek(s) ? `<em class="birth">생일 ${esc(s.birthday.replace("-", "."))}</em>` : ""}</b>`; };
  const DIGEST = { prayer: "기도제목", note: "특이사항" };
  const written = (kind) => students.filter((s) => rec(s.id)[kind]);
  const isPastor = () => role === "교역자";
  const countOf = (st, w = week) => students.filter((s) => rec(s.id, w).status === st).length;
  const recentWeeks = () => weeks.filter((n) => n <= week).slice(-8);

  function render() {
    $("week").innerHTML = weeks.map((n) => `<option value="${n}" ${n === week ? "selected" : ""}>${sunday(n)}</option>`).join("");
    $("weekSub").textContent = weekInfo(week);
    sessionStorage.setItem(WEEK_KEY, `${new Date().toDateString()}|${week}`);
    $("prev").disabled = week === weeks[0]; $("next").disabled = week === weeks.at(-1);
    renderAll();
  }
  function renderAll() {
    renderOverview();
    if (isPastor()) renderFilters();
    const { id, status, open } = $("list").contains(document.activeElement) ? document.activeElement.dataset : {};
    renderList();
    if (id || open) [...$("list").querySelectorAll("button")].find((x) => x.dataset.id === id && x.dataset.status === status && x.dataset.open === open)?.focus({ preventScroll: true });
  }

  // 주별 출석 꺾은선. 세로축은 0명~전체 인원, 아무것도 입력하지 않은 주는 선을 끊습니다.
  function trendHtml(list, total) {
    const points = list.map((w, i) => ({
      w, x: ((i + 0.5) / list.length) * 100,
      n: students.some((s) => rec(s.id, w).status) ? countOf("출석", w) : null,
    }));
    const y = (n) => (1 - n / total) * 100;
    const path = points.map((p, i) => p.n === null ? "" : `${i && points[i - 1].n !== null ? "L" : "M"}${p.x} ${y(p.n)}`).join("");
    const text = points.map((p) => `${md(dayOf(p.w, 6))} ${p.n === null ? "미입력" : p.n + "명"}`).join(", ");
    return `<div class="trend" role="img" aria-label="주별 출석 인원: ${text}"><div class="plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>
      ${points.map((p) => p.n === null ? "" : `<span class="${p.w === week ? "now" : ""}" style="left:${p.x}%;top:${y(p.n)}%"><b>${p.n}</b></span>`).join("")}</div>
      <div class="dates">${points.map((p) => `<span class="${p.w === week ? "now" : ""}">${md(dayOf(p.w, 6))}</span>`).join("")}</div></div>`;
  }

  function renderOverview() {
    const digestButtons = (tag) => Object.entries(DIGEST).map(([k, t]) => `<${tag}><button data-digest="${k}">${t}<b>${written(k).length}건</b></button></${tag}>`).join("");
    const view = $("overview"), total = students.length;
    view.hidden = !total; view.className = isPastor() ? "pastor" : "";
    if (!total) return;
    const here = countOf("출석"), left = countOf("");
    if (!isPastor()) {
      const stats = [["결석", countOf("결석"), "명"], ["미입력", left, "명"]];
      view.innerHTML = `<section class="card hero slim"><h2><small>출석</small><b>${here}</b><span>/ ${total}명</span></h2>
        <ul>${stats.map(([k, n, unit]) => `<li>${k}<b>${n}${unit}</b></li>`).join("")}${digestButtons("li")}</ul></section>`;
      return;
    }
    const recent = recentWeeks();
    const care = students.map((s) => [s, absentStreak(s.id)]).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
    view.innerHTML = `<section class="card hero"><div class="top"><h2><small>출석</small><b>${here}</b><span>/ ${total}명</span></h2><div class="digests">${digestButtons("span")}</div></div>
      ${left === total ? "<p>아직 출석 체크 전이에요</p>" : ""}<dl>${[["결석", "결석"], ["미입력", ""]].map(([k, st]) => {
      const names = students.filter((s) => rec(s.id).status === st).map((s) => esc(s.name));
      return names.length && left < total ? `<div><dt class="${st}">${k}</dt><dd>${names.join(", ")}</dd></div>` : "";
    }).join("")}</dl></section>` +
      `<section class="card"><h3>주별 출석</h3>${trendHtml(recent, total)}</section>
      <section class="card"><h3>연속 결석</h3>${care.length ? `<div class="care">${care.map(([s, n]) =>
        `<button data-open="${esc(s.id)}">${esc(s.name)}<span>${n}주째</span></button>`).join("")}</div>` : '<p class="calm">2주 이상 빠진 학생이 없어요.</p>'}</section>`;
  }
  $("overview").onclick = (e) => {
    const b = e.target.closest("[data-open], [data-digest]");
    if (b) b.dataset.open ? openDialog(b.dataset.open) : openDigest(b.dataset.digest);
  };

  // ---------- 기도제목, 특이사항 모아보기 ----------
  function openDigest(kind) {
    const list = written(kind);
    $("gTitle").textContent = `${DIGEST[kind]} ${list.length}건`;
    $("gMeta").textContent = sunday(week);
    $("gTabs").innerHTML = Object.entries(DIGEST).map(([k, t]) => `<button type="button" data-digest="${k}" aria-pressed="${k === kind}">${t}</button>`).join("");
    $("gList").innerHTML = list.length ? list.map((s) => `<li><button class="who" data-open="${esc(s.id)}">${who(s)}</button><div class="box">${esc(rec(s.id)[kind])}</div></li>`).join("") : `<li class="calm">이번 주에 적힌 ${DIGEST[kind]}이 없어요.</li>`;
    if (!$("digest").open) $("digest").showModal();
    $("digest").scrollTop = 0;
  }
  $("gClose").onclick = () => $("digest").close();
  $("digest").onclick = (e) => {
    const b = e.target.closest("[data-open], [data-digest]");
    if (!b) return;
    if (b.dataset.digest) return openDigest(b.dataset.digest);
    $("digest").close();
    openDialog(b.dataset.open);
  };

  const FILTERS = {
    all: ["전체", () => true], absent: ["결석", (r) => r.status === "결석"], empty: ["미입력", (r) => !r.status],
    prayer: ["기도제목", (r) => r.prayer], note: ["특이사항", (r) => r.note],
  };
  function renderFilters() {
    const countIn = (k) => students.filter((s) => FILTERS[k][1](rec(s.id))).length;
    if ($("q")) { // 이름을 입력하는 중에도 끊기지 않게 숫자만 바꿉니다.
      $("filters").querySelectorAll("[data-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", b.dataset.filter === filter);
        b.querySelector("b").textContent = countIn(b.dataset.filter);
      });
      if ($("q").value.trim() !== query) $("q").value = query;
      return;
    }
    $("filters").innerHTML = Object.entries(FILTERS).map(([k, [t]]) =>
      `<button data-filter="${k}" aria-pressed="${k === filter}">${t}<b>${countIn(k)}</b></button>`).join("") +
      `<input id="q" type="search" placeholder="이름 찾기" aria-label="이름 찾기" value="${esc(query)}">`;
    $("q").oninput = (e) => { query = e.target.value.trim(); renderList(); };
  }
  $("filters").onclick = (e) => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    filter = b.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((x) => x.setAttribute("aria-pressed", x === b));
    renderList();
  };

  function renderList() {
    if (!students.length) {
      $("list").innerHTML = `<p class="empty">등록된 학생이 없어요. ${isPastor() ? "위쪽의 학생 설정에서 추가해 주세요." : "교역자에게 학생 추가를 요청해 주세요."}</p>`;
      return;
    }
    if (!isPastor()) {
      $("list").innerHTML = `<ul class="kids">${students.map((s) => {
        const r = rec(s.id), id = esc(s.id);
        return `<li><button class="kid" data-open="${id}"><span>${who(s)}
          <span class="memo">${marks(r) || "기록 쓰기"}</span></span></button>
          <div class="seg" role="group" aria-label="${esc(s.name)} 출석">${segHtml(r.status, `data-id="${id}"`)}</div></li>`;
      }).join("")}</ul>`;
      return;
    }
    const rows = students.filter((s) => FILTERS[filter][1](rec(s.id)) && s.name.includes(query));
    if (!rows.length) { $("list").innerHTML = `<p class="empty">해당하는 학생이 없어요.</p>`; return; }
    $("list").innerHTML = `<div class="sheet"><table><thead><tr><th>이름</th><th>출석 현황</th><th>기도제목</th><th>특이사항</th></tr></thead><tbody>${rows.map((s) => {
      const r = rec(s.id);
      return `<tr><td><button class="who" data-open="${esc(s.id)}"><span>${who(s)}</span></button></td>
        <td class="status">${tag(r.status)}</td>
        <td class="text">${box("기도제목", r.prayer)}</td><td class="text">${box("특이사항", r.note)}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }

  $("list").onclick = (e) => {
    const open = e.target.closest("[data-open]");
    if (open) return openDialog(open.dataset.open);
    const b = e.target.closest("[data-status]");
    if (!b) return;
    const { id, status } = b.dataset;
    save(id, week, { status: rec(id).status === status ? "" : status }); // 다시 누르면 취소
  };

  // ---------- 주차 이동 ----------
  const go = (n) => { week = n; render(); };
  $("prev").onclick = () => go(weeks[weeks.indexOf(week) - 1]);
  $("next").onclick = () => go(weeks[weeks.indexOf(week) + 1]);
  $("week").onchange = (e) => go(Number(e.target.value));

  // ---------- 자동 저장 ----------
  // pending(): 저장할 내용(없으면 null), send(내용): 저장, state: 상태를 보여 줄 요소
  function autosaver(state, pending, send) {
    let timer, running = null;
    const show = (text, bad = false) => { state.textContent = text; state.classList.toggle("bad", bad); };
    const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(flush, ms); };
    async function run() {
      try {
        // 저장하는 동안 더 고친 내용이 있으면 이어서 저장
        for (let data; (data = pending());) {
          show("저장하는 중…");
          await send(data);
          if (!role) return false;
          renderAll();
        }
        show("저장됨");
        return true;
      } catch (err) {
        if (err.auth) logout(err.message);
        else { show(err.message, true); schedule(8000); } // 잠시 뒤 다시 시도
        return false;
      }
    }
    function flush() {
      clearTimeout(timer);
      if (running) return running;
      if (!pending()) return Promise.resolve(true);
      running = run().finally(() => { running = null; });
      return running;
    }
    return { flush, schedule, reset: () => { clearTimeout(timer); show("고치면 자동으로 저장돼요"); }, stop: () => clearTimeout(timer) };
  }

  // ---------- 기록 창 ----------
  function openDialog(id) {
    const s = students.find((x) => x.id === id), r = rec(id);
    current = { id, week, before: { ...EMPTY, ...r }, touched: false };
    draftStatus = r.status;
    $("dName").textContent = s.name;
    $("dMeta").textContent = `${sunday(week)} 기록`;
    $("dInfo").textContent = [s.grade, s.gender, s.birthday && `생일 ${s.birthday.replace("-", "월 ")}일`].filter(Boolean).join(" · ");
    $("dPrayer").value = r.prayer; $("dNote").value = r.note; showDialogState();
    drawStatus();
    const past = history(id).filter((x) => x.week !== week && (x.status || x.prayer || x.note));
    $("dHistory").innerHTML = past.length ? past.map((x) => `<div class="hist"><div>${sunday(x.week)}${tag(x.status)}</div>
      ${box("기도제목", x.prayer)}${box("특이사항", x.note)}</div>`).join("") : `<p class="calm">아직 다른 주의 기록이 없어요.</p>`;
    $("dialog").showModal();
    $("dialog").scrollTop = 0;
  }
  const drawStatus = () => { $("dStatus").innerHTML = segHtml(draftStatus, ""); };
  $("dStatus").onclick = (e) => {
    const s = e.target.dataset.status;
    if (s) { draftStatus = draftStatus === s ? "" : s; drawStatus(); commit(); }
  };
  const changes = () => {
    const now = { status: draftStatus, prayer: $("dPrayer").value.trim(), note: $("dNote").value.trim() };
    return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== current.before[k]));
  };
  const dirty = () => !!current && Object.keys(changes()).length > 0;
  let typing;
  function commit() {
    clearTimeout(typing);
    if (!dirty()) return;
    const patch = changes();
    Object.assign(current.before, patch); current.touched = true;
    save(current.id, current.week, patch);
  }
  function showDialogState() {
    if (!current) return;
    const job = jobs.get(keyOf(current.id, current.week));
    $("dState").textContent = job ? job.error || "저장하는 중…" : current.touched ? "저장됨" : "고치면 자동으로 저장돼요";
    $("dState").classList.toggle("bad", !!job?.error);
  }
  // 창을 연 사이에 새 내용이 오면, 내가 고치지 않은 칸만 새 내용으로 바꿉니다.
  function syncDialog() {
    if (!current) return;
    if (!students.some((s) => s.id === current.id)) return $("dialog").close();
    const mine = changes(), now = { ...EMPTY, ...rec(current.id, current.week) };
    current.before = now;
    if (!("status" in mine)) { draftStatus = now.status; drawStatus(); }
    if (!("prayer" in mine) && $("dPrayer").value.trim() !== now.prayer) $("dPrayer").value = now.prayer;
    if (!("note" in mine) && $("dNote").value.trim() !== now.note) $("dNote").value = now.note;
  }
  ["dPrayer", "dNote"].forEach((id) => {
    $(id).oninput = () => { clearTimeout(typing); typing = setTimeout(commit, 1500); };
    $(id).onchange = commit; // 입력 칸을 벗어날 때
  });
  $("dialog").addEventListener("close", () => { clearTimeout(typing); current = null; });
  // 저장은 뒤에서 이어지므로 기다리지 않고 닫습니다.
  function closeDialog() { commit(); $("dialog").close(); }
  $("dClose").onclick = closeDialog;
  $("dialog").addEventListener("cancel", (e) => { e.preventDefault(); closeDialog(); });
  $("recordForm").onsubmit = (e) => e.preventDefault();
  // 다른 앱으로 넘어가면 바로 저장하고, 저장 전에 페이지를 닫으려 하면 물어봅니다.
  document.addEventListener("visibilitychange", () => { if (document.hidden) { commit(); settingsSaver.flush(); } });
  window.addEventListener("beforeunload", (e) => { if (dirty() || [...jobs.values()].some((job) => job.error) || readyProfiles()) e.preventDefault(); });

  // ---------- 학생 설정 (교역자) ----------
  const options = (values, now, empty, unit = "") => {
    const all = now && !values.includes(now) ? [...values, now] : values; // 시트에 적힌 다른 값(예: 초6)도 유지
    return `<option value="">${empty}</option>` + all.map((v) => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(v)}${unit}</option>`).join("");
  };
  const numbers = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
  $("openSettings").onclick = () => {
    settingsSaver.reset(); $("sName").value = "";
    $("sList").innerHTML = students.map(studentRow).join("");
    $("settings").showModal();
    $("sList").scrollTop = 0;
  };
  function studentRow(s) {
    const [m = "", d = ""] = (s.birthday || "").split("-");
    const field = (key, title, html) => `<select data-key="${key}" aria-label="${esc(s.name)} ${title}">${html}</select>`;
    return `<li data-id="${esc(s.id)}"><input data-key="name" value="${esc(s.name)}" maxlength="20" autocomplete="off" aria-label="${esc(s.name)} 이름">${field("grade", "학년", options(["중1", "중2", "중3", "고1", "고2", "고3"], s.grade, "학년"))}${field("gender", "성별", options(["남", "여"], s.gender, "성별"))}${field("month", "생일 월", options(numbers(12), m, "월", "월"))}${field("day", "생일 일", options(numbers(31), d, "일", "일"))}<button type="button" data-remove aria-label="${esc(s.name)} 제거">제거</button></li>`;
  }
  $("addForm").onsubmit = async (e) => {
    e.preventDefault();
    const name = $("sName").value.trim(), btn = $("sAdd"), state = $("sState");
    if (!name || btn.disabled) return;
    btn.disabled = true; state.textContent = "추가하는 중…"; state.classList.remove("bad");
    try {
      const add = (allowSameName) => api("addStudent", code, { name, allowSameName });
      let result;
      try { result = await add(false); } catch (err) {
        if (!err.sameName) throw err;
        if (confirm(`${name} 학생이 이미 있습니다. 같은 이름으로 한 명 더 추가할까요?`)) result = await add(true);
      }
      if (result) {
        students.push(result.student);
        $("sName").value = "";
        $("sList").insertAdjacentHTML("beforeend", studentRow(result.student));
        $("sList").lastElementChild.classList.add("new");
        $("sList").scrollTop = $("sList").scrollHeight;
        renderAll();
      }
      state.textContent = result ? `${name} 학생을 추가했어요` : "추가하지 않았어요";
    } catch (err) {
      if (err.auth) logout(err.message);
      else { state.textContent = err.message; state.classList.add("bad"); }
    }
    btn.disabled = false;
  };
  const changedProfiles = () => [...$("sList").querySelectorAll("[data-id]")].map((li) => {
    const v = (k) => li.querySelector(`[data-key="${k}"]`).value;
    return { studentId: li.dataset.id, name: v("name").trim(), grade: v("grade"), gender: v("gender"), birthday: [v("month"), v("day")].filter(Boolean).join("-") };
  }).filter((p) => { const s = students.find((x) => x.id === p.studentId); return ["name", "grade", "gender", "birthday"].some((k) => p[k] !== (s[k] || "")); });
  // 월만 고르는 중이거나 없는 날짜(2월 30일 등)는 아직 저장하지 않습니다.
  const isBirthday = (v) => { if (!v) return true; const [m, d] = v.split("-").map(Number); return !!d && new Date(2024, m - 1, d).getDate() === d; };
  const readyProfiles = () => { const items = changedProfiles().filter((p) => p.name && isBirthday(p.birthday)); return items.length ? items : null; };
  const settingsSaver = autosaver($("sState"), readyProfiles, async (items) => {
    await api("profiles", code, { items });
    items.forEach(({ studentId, ...p }) => Object.assign(students.find((s) => s.id === studentId), p));
  });
  $("sList").onchange = async () => {
    const ok = await settingsSaver.flush();
    const left = ok && changedProfiles()[0];
    if (left) {
      const { name } = students.find((s) => s.id === left.studentId);
      $("sState").textContent = left.name ? `${name} 학생의 생일 월과 일을 확인해 주세요` : `${name} 학생의 이름이 비어 있어요`;
      $("sState").classList.add("bad");
    }
  };
  $("sList").onclick = async (e) => {
    const btn = e.target.closest("[data-remove]");
    if (!btn) return;
    const li = btn.closest("li"), s = students.find((x) => x.id === li.dataset.id), state = $("sState");
    if (!confirm(`${s.name} 학생을 목록에서 제거할까요?\n지난 기록은 시트에 남습니다.`)) return;
    btn.disabled = true;
    await settingsSaver.flush();
    if (!role) return;
    state.textContent = "제거하는 중…"; state.classList.remove("bad");
    try {
      await api("removeStudent", code, { studentId: s.id });
      students = students.filter((x) => x !== s);
      li.remove(); renderAll();
      state.textContent = `${s.name} 학생을 제거했어요`;
    } catch (err) {
      btn.disabled = false;
      if (err.auth) logout(err.message);
      else { state.textContent = err.message; state.classList.add("bad"); }
    }
  };
  async function closeSettings() {
    await settingsSaver.flush();
    if (!$("settings").open) return;
    if ((!changedProfiles().length && !$("sName").value.trim()) || confirm("아직 저장하지 못한 내용이 있습니다. 그래도 닫을까요?")) $("settings").close();
  }
  $("settings").addEventListener("close", () => { studentsRev++; settingsSaver.stop(); $("sList").replaceChildren(); });
  $("sClose").onclick = closeSettings;
  $("settings").addEventListener("cancel", (e) => { e.preventDefault(); closeSettings(); });

  // ---------- 창 바깥을 누르면 닫기 ----------
  // 글자를 드래그하다 바깥에서 손을 뗀 경우는 닫지 않도록, 누르기 시작한 곳도 확인합니다.
  function closeOnOutside(dialog, close) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    let started = false;
    dialog.addEventListener("pointerdown", (e) => { started = outside(e); });
    dialog.addEventListener("click", (e) => { if (started && outside(e)) close(); started = false; });
  }
  closeOnOutside($("dialog"), closeDialog);
  closeOnOutside($("digest"), () => $("digest").close());
  closeOnOutside($("settings"), closeSettings);

  // ---------- 새로고침해도 보던 화면 유지 ----------
  window.history.scrollRestoration = "manual"; // 목록을 불러온 뒤 직접 되돌립니다.
  window.addEventListener("pagehide", () => {
    if (!role) return;
    commit();
    const unsaved = [...jobs.values()].map((job) => ({ id: job.id, week: job.week, patch: { ...job.sending, ...job.patch } }));
    try { sessionStorage.setItem(DATA_KEY, JSON.stringify({ code, role, start, weeks, students, records: [...records.values()], unsaved })); }
    catch { sessionStorage.removeItem(DATA_KEY); } // 저장 공간이 모자라면 다음에 서버에서 불러옵니다.
    const open = current ? ["dialog", current.id]
      : $("digest").open ? ["digest", $("gTabs").querySelector('[aria-pressed="true"]').dataset.digest]
      : $("settings").open ? ["settings"] : null;
    const top = open ? $(open[0]).scrollTop : 0;
    sessionStorage.setItem(VIEW_KEY, JSON.stringify({ role, week, filter, query, scroll: window.scrollY, open, top }));
  });
  function restoreView() {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || "null");
    if (!v || v.role !== role || v.week !== week) return; // 날이 바뀌어 다른 주가 열리면 처음 화면으로
    filter = v.filter; query = v.query;
    renderAll();
    window.scrollTo(0, v.scroll);
    if (!v.open) return;
    const [kind, value] = v.open;
    if (kind === "dialog" && students.some((s) => s.id === value)) openDialog(value);
    if (kind === "digest") openDigest(value);
    if (kind === "settings") $("openSettings").onclick();
    $(kind).scrollTop = v.top;
  }

  // ---------- 시작 ----------
  logoutScreenOrResume();
  async function logoutScreenOrResume() {
    const saved = localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
    if (!saved) return logout();
    const kept = JSON.parse(sessionStorage.getItem(DATA_KEY) || "null");
    if (kept && kept.code === saved) { // 보던 내용을 바로 보여 주고, 최신 내용은 뒤에서 받습니다.
      apply(saved, kept); restoreView();
      kept.unsaved.forEach((job) => save(job.id, job.week, job.patch));
      return refresh();
    }
    // 불러오는 동안에는 코드 입력 칸을 숨깁니다.
    $("login").hidden = false; $("loginForm").hidden = true; $("loginError").textContent = "불러오는 중…";
    try { await load(saved); restoreView(); } catch (err) {
      $("loginForm").hidden = false;
      if (err.auth) logout(err.message);
      else $("loginError").textContent = err.message; // 저장된 코드는 유지
    }
  }
})();
