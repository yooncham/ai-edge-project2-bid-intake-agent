(function () {
  const $ = id => document.getElementById(id);
  const M = JSON.parse($("modelData").textContent);
  const DEMO_TREE = JSON.parse($("demoTree").textContent);
  // built-in copy of the Tokyo demo inbox (same 10 files the demo set-up puts in Google Drive)
  const INBOX = DEMO_TREE.files.filter(f => f.p.startsWith("INBOX/")).map(f => { const name = f.p.slice(6); return f.b ? { name, img: `data:${f.m};base64,${f.b}` } : { name, text: f.t }; });
  const PREPARED = JSON.parse($("preparedData").textContent);
  const T = JSON.parse($("typicalData").textContent);
  const IN = M.inputs;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = n => n == null ? "–" : Math.round(n).toLocaleString("en-US");
  const ACQ_SHORT = { "Bid": "Open bid", "Design-Build Bid": "D&B bid", "Design-Build Negotiated": "D&B negotiated", "Negotiated": "Negotiated" };
  const REGION_MAP = "Hokkaido; Tohoku (Aomori, Iwate, Miyagi, Akita, Yamagata, Fukushima); Kanto (Tokyo, Kanagawa, Saitama, Chiba, Ibaraki, Tochigi, Gunma); Hokuriku-Koshinetsu (Niigata, Toyama, Ishikawa, Fukui, Nagano, Yamanashi); Tokai (Aichi, Shizuoka, Gifu, Mie); Kinki (Osaka, Kyoto, Hyogo, Nara, Shiga, Wakayama); Chugoku (Hiroshima, Okayama, Yamaguchi, Tottori, Shimane); Shikoku (Kagawa, Ehime, Tokushima, Kochi); Kyushu-Okinawa (Fukuoka, Saga, Nagasaki, Kumamoto, Oita, Miyazaki, Kagoshima, Okinawa)";

  // ---------- inbox (Google Drive shared folder) ----------
  // The agent looks in a real Google Drive folder through the viewer's Google Drive connector.
  // A file's arrival date = the YYYY-MM-DD at the start of its name, else the day it was added to Drive.
  const GD = "Google Drive", DEMO_FOLDER = { id: "1r1lDMgAZawE_itwZd2ptf9rc0h8W7aqE", name: "Tokyo Branch Inbox (P2 demo)" };
  try { const dm = JSON.parse(localStorage.getItem("bia.demo") || "null"); if (dm && dm.inboxId) { DEMO_FOLDER.id = dm.inboxId; DEMO_FOLDER.name = dm.inboxName; } } catch (e) {}
  let FOLDER_ID = DEMO_FOLDER.id, FOLDER_NAME = DEMO_FOLDER.name, FOLDER_URL = "https://drive.google.com/drive/folders/" + FOLDER_ID, lastRange = "";

  // Fast mode (default on): a quicker Claude model and more calls in parallel, so a live demo fits in about 20 seconds.
  const TIER = () => ($("fastMode") && !$("fastMode").checked) ? "default" : "quick";
  try { const v = localStorage.getItem("bia.fast"); if (v === "0" && $("fastMode")) $("fastMode").checked = false; } catch (e) {}
  if ($("fastMode")) $("fastMode").addEventListener("change", () => { try { localStorage.setItem("bia.fast", $("fastMode").checked ? "1" : "0"); } catch (e) {} });
  let files = [], checked = false, running = false, pvIdx = -1, mcp = null, source = "drive";
  const mcpReady = (async () => { try { mcp = window.claude && await window.claude.use("mcp"); } catch (e) { mcp = null; } return mcp; })();
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const nice = s => { const d = new Date(s + "T00:00:00"); return isNaN(d) ? s : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
  const extOf = n => (n.split(".").pop() || "").toLowerCase();
  const kindOf = n => { const e = extOf(n); return e === "eml" ? "Email" : e === "pdf" ? "PDF" : ["jpg", "jpeg", "png"].includes(e) ? "Scan" : /transcript|文字起こし|録音/i.test(n) ? "Transcript" : "Memo"; };
  const DEMO = INBOX.map(f => Object.assign(f, { date: f.name.slice(0, 10), kind: kindOf(f.name), ext: extOf(f.name) }));
  const pay = r => { let p = r && r.payload; if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) {} } return p || {}; };
  const b64ToBytes = b => { const s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
  const bytesToB64 = a => { let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  function driveMsg(e) {
    const c = e && e.code;
    if (c === "server_not_connected") return "Google Drive is not connected for you. Add it in claude.ai Settings → Connectors, then try again.";
    if (c === "needs_reauth") return "Your Google Drive connection expired. Reconnect it in claude.ai Settings → Connectors.";
    if (c === "not_in_manifest" || c === "approval_required" || c === "consent_required") return "This page needs your OK to use Google Drive. Press “Check folder” again and choose Allow.";
    if (c === "selection_required") return "You have more than one Google Drive connection. Choose one when Claude asks, then try again.";
    if (c === "blocked_by_policy") return "Your organization blocks Google Drive here.";
    if (c === "tool_error") return "Google Drive answered with an error. You may not have access to the shared folder: ask Tomo to share it with you.";
    return `Could not reach Google Drive (${esc(c || "error")}). Try again in a moment.`;
  }
  async function call(tool, input) { return pay(await mcp.callTool(GD, tool, input)); }
  async function listFolder() {
    const out = []; let token = null;
    for (let k = 0; k < 20; k++) {
      const q = { query: `parentId = '${FOLDER_ID}' and trashed = false`, excludeContentSnippets: true, pageSize: 100 };
      if (token) q.pageToken = token;
      const p = await call("search_files", q);
      (p.files || []).forEach(f => { if (f.mimeType !== "application/vnd.google-apps.folder" && !out.some(o => o.driveId === f.id)) out.push({ driveId: f.id, name: f.title, mime: f.mimeType, url: f.viewUrl, created: f.createdTime }); });
      token = p.nextPageToken; if (!token || !(p.files || []).length) break;
    }
    return out.map(f => Object.assign(f, { kind: kindOf(f.name), ext: extOf(f.name), date: /^\d{4}-\d{2}-\d{2}/.test(f.name) ? f.name.slice(0, 10) : iso(new Date(f.created)) }));
  }
  async function readOne(f) {
    if (f.kind === "Scan") { const p = await call("download_file_content", { fileId: f.driveId }); f.img = `data:${p.mimeType || f.mime || "image/jpeg"};base64,${p.content}`; }
    else if (["pdf", "docx", "doc"].includes(f.ext)) { const p = await call("read_file_content", { fileId: f.driveId }); f.text = p.fileContent || ""; }
    else { const p = await call("download_file_content", { fileId: f.driveId }); f.text = new TextDecoder().decode(b64ToBytes(p.content || "")); }
    return f;
  }
  function renderFiles(ignored) {
    if (!checked) { $("files").innerHTML = `<p class="empty">The agent has not looked in the folder yet.<br>Press <b>Run agent</b>, or <b>Check folder</b> to see the files first.</p>`; return; }
    if (!files.length) { $("files").innerHTML = `<p class="empty">No files arrived in this date range.</p>`; return; }
    const ig = new Set(ignored || []);
    $("files").innerHTML = files.map((f, i) => `<button type="button" class="file${ig.has(f.name) ? " dim" : ""}${i === pvIdx ? " on" : ""}" data-i="${i}"><span class="k ${f.kind}">${f.kind.toUpperCase()}</span><span class="n" title="${esc(f.name)}"><span>${esc(f.name)}</span></span></button>`).join("");
  }
  function closePreview() { pvIdx = -1; $("preview").hidden = true; document.querySelectorAll(".file.on").forEach(x => x.classList.remove("on")); }
  $("pvClose").addEventListener("click", closePreview);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("preview").hidden) closePreview(); });
  $("files").addEventListener("click", e => {
    const b = e.target.closest(".file"); if (!b) return;
    const i = +b.dataset.i; if (i === pvIdx) { closePreview(); return; }
    document.querySelectorAll(".file.on").forEach(x => x.classList.remove("on")); b.classList.add("on"); pvIdx = i;
    const f = files[i]; $("preview").hidden = false; $("pvName").textContent = f.name;
    $("pvBody").innerHTML = f.img ? `<img src="${f.img}" alt="Scan of ${esc(f.name)}">` : esc(f.text || "(empty)");
    const a = $("pvOpen"); a.hidden = !f.url; if (f.url) a.href = f.url;
  });
  function setPreset() {
    const v = $("dPreset").value, t = new Date();
    if (v === "demo") { $("dFrom").value = "2026-11-22"; $("dTo").value = "2026-11-28"; }
    else if (v !== "custom") { const f = new Date(t); f.setDate(t.getDate() - (+v - 1)); $("dFrom").value = iso(f); $("dTo").value = iso(t); }
  }
  $("dPreset").addEventListener("change", setPreset);
  ["dFrom", "dTo"].forEach(id => $(id).addEventListener("input", () => { $("dPreset").value = "custom"; }));
  function range() { let a = $("dFrom").value, b = $("dTo").value; if (a > b) { [a, b] = [b, a]; $("dFrom").value = a; $("dTo").value = b; } return [a, b]; }
  function done(all, a, b, inRun) {
    files = all.filter(f => f.date >= a && f.date <= b).sort((x, y) => (x.date + x.name).localeCompare(y.date + y.name)); checked = true;
    const where = source === "drive" ? `in the <a href="${FOLDER_URL}" target="_blank" rel="noopener">Google Drive folder</a>` : "in the built-in demo copy";
    $("inboxSub").innerHTML = `<b>${files.length}</b> file${files.length === 1 ? "" : "s"} arrived ${esc(nice(a))} – ${esc(nice(b))} (${all.length} ${where}). Click one to preview it.`;
    renderFiles(); $("instr").value = `Make this week’s new-bid list from our branch inbox: files that arrived ${nice(a)} – ${nice(b)}.`; lastRange = a + "|" + b + "|" + FOLDER_ID;
    if (!inRun) { resetRun(); setBusy(false); }
  }
  $("checkFolder").addEventListener("click", () => { if (!running) checkFolder(false); });
  async function checkFolder(inRun) {
    let ok = false;
    const [a, b] = range(); if (!a || !b) { $("inboxSub").textContent = "Choose both dates first."; return false; }
    closePreview(); $("checkFolder").disabled = true; $("useDemo").hidden = true; $("files").classList.add("checking");
    $("files").innerHTML = `<p class="empty">Looking in the Google Drive folder…</p>`; $("inboxSub").textContent = "Connecting to Google Drive…";
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      const list = await listFolder(), pick = list.filter(f => f.date >= a && f.date <= b);
      let n = 0; $("inboxSub").textContent = `Found ${list.length} files. Opening the ${pick.length} in your date range…`;
      for (let i = 0; i < pick.length; i += 10) {
        await Promise.all(pick.slice(i, i + 10).map(f => readOne(f).catch(() => { f.text = "(could not open this file)"; }).then(() => { n++; $("inboxSub").textContent = `Opening files… ${n} / ${pick.length}`; })));
      }
      source = "drive"; done(list, a, b, inRun); ok = true;
    } catch (e) {
      const msg = e && e.code === "unavailable_here" ? "This view can’t use your Google Drive connection." : driveMsg(e);
      $("files").innerHTML = `<p class="empty">${msg}</p>`; $("inboxSub").textContent = "The folder could not be checked."; $("useDemo").hidden = false;
    }
    $("files").classList.remove("checking"); $("checkFolder").disabled = !!inRun; $("checkFolder").textContent = checked ? "Check folder again" : "Check folder";
    return ok;
  }
  // One click: if the inbox was not checked for this folder and date range yet, check it first.
  async function ensureChecked(allowDemo) {
    const [a, b] = range();
    if (checked && lastRange === a + "|" + b + "|" + FOLDER_ID) return true;
    log("read", "Looking in the shared folder…", true);
    if (await checkFolder(true)) { log("read", `Found <b>${files.length}</b> files that arrived ${esc(nice(a))} – ${esc(nice(b))} in “${esc(FOLDER_NAME)}”.`); return true; }
    if (allowDemo) { source = "demo"; $("useDemo").hidden = true; done(DEMO.map(f => Object.assign({}, f)), a, b, true); log("warn", "Could not open the Google Drive folder, so the built-in demo copy is used."); return true; }
    log("skip", "Could not open the Google Drive folder. See the message on the left."); return false;
  }
  // ---------- which folder to watch (saved per person; stays until changed) ----------
  const folderIdFrom = s => { s = (s || "").trim(); const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || s.match(/^([A-Za-z0-9_-]{10,})$/); return m ? m[1] : null; };
  function setFolder(id, name, keepChecked) {
    FOLDER_ID = id; FOLDER_NAME = name || "Google Drive folder"; FOLDER_URL = "https://drive.google.com/drive/folders/" + id;
    const isDemo = id === DEMO_FOLDER.id;
    $("fName").innerHTML = `<a href="${FOLDER_URL}" target="_blank" rel="noopener">${esc(FOLDER_NAME)}</a>${isDemo ? ' <span class="note">(demo folder)</span>' : ""}`;
    $("fReset").hidden = isDemo;
    if (!keepChecked && checked && !running) { closePreview(); files = []; checked = false; renderFiles(); $("checkFolder").textContent = "Check folder"; $("inboxSub").textContent = "Folder changed. Check it, or just press Run agent."; resetRun(); setBusy(false); }
  }
  const prefsKey = "bia.folder";
  async function prefsDoc() { try { const db2 = window.claude && await window.claude.use("db"), u = window.claude && await window.claude.use("user"), id = u && await u.id(); return db2 && id ? db2.doc(`data/users/${id}/prefs/folder`) : null; } catch (e) { return null; } }
  async function saveFolderPref(id, name) {
    try { localStorage.setItem(prefsKey, JSON.stringify({ id, name })); } catch (e) {}
    try { const d = await prefsDoc(); if (d) await d.set({ id, name, at: Date.now() }); } catch (e) {}
  }
  (async () => {
    try { const v = JSON.parse(localStorage.getItem(prefsKey) || "null"); if (v && v.id) setFolder(v.id, v.name, true); } catch (e) {}
    try { const d = await prefsDoc(); if (d) { const s = await d.get(); const v = s.exists ? s.data() : null; if (v && v.id && v.id !== FOLDER_ID) setFolder(v.id, v.name); } } catch (e) {}
  })();
  $("fChange").addEventListener("click", () => { const e = $("fEdit"); e.hidden = !e.hidden; $("fChange").textContent = e.hidden ? "Change" : "Cancel"; $("fNote").textContent = ""; if (!e.hidden) $("fInput").focus(); });
  $("fSave").addEventListener("click", async () => {
    const id = folderIdFrom($("fInput").value);
    if (!id) { $("fNote").textContent = "Paste a Google Drive folder link (drive.google.com/drive/folders/…) or its ID."; return; }
    $("fSave").disabled = true; $("fNote").textContent = "Checking the folder in Google Drive…";
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      const m = await call("get_file_metadata", { fileId: id, excludeContentSnippets: true });
      if (m.mimeType !== "application/vnd.google-apps.folder") { $("fNote").textContent = "That link is a file, not a folder. Paste the folder’s link."; }
      else { setFolder(id, m.title); await saveFolderPref(id, m.title); $("fEdit").hidden = true; $("fChange").textContent = "Change"; $("fInput").value = ""; $("fNote").textContent = ""; }
    } catch (e) { $("fNote").textContent = e && e.code === "unavailable_here" ? "This view can’t use your Google Drive connection." : (e && e.code === "tool_error" ? "Google Drive could not open that folder. Check the link and that it is shared with you." : driveMsg(e)); }
    $("fSave").disabled = false;
  });
  $("fReset").addEventListener("click", async () => { setFolder(DEMO_FOLDER.id, DEMO_FOLDER.name); await saveFolderPref(DEMO_FOLDER.id, DEMO_FOLDER.name); $("fEdit").hidden = true; $("fChange").textContent = "Change"; });
  $("useDemo").addEventListener("click", () => { const [a, b] = range(); source = "demo"; $("useDemo").hidden = true; done(DEMO.map(f => Object.assign({}, f)), a, b); });
  $("upload").addEventListener("change", async e => {
    const list = Array.from(e.target.files); e.target.value = ""; $("uploadName").textContent = list.length ? list.map(f => f.name).join(", ") : "No files chosen";
    if (!(await mcpReady)) { $("upNote").textContent = "This view can’t use Google Drive, so nothing was added."; return; }
    let ok = 0, bad = []; const today = iso(new Date());
    $("upNote").textContent = `Adding ${list.length} file${list.length > 1 ? "s" : ""} to the Google Drive folder…`;
    for (const file of list) {
      const title = /^\d{4}-\d{2}-\d{2}/.test(file.name) ? file.name : `${today}_${file.name}`, ext = extOf(file.name);
      const mime = file.type || (ext === "eml" ? "message/rfc822" : ext === "md" ? "text/markdown" : "text/plain");
      try { await call("create_file", { title, parentId: FOLDER_ID, contentMimeType: mime, disableConversionToGoogleType: true, base64Content: bytesToB64(new Uint8Array(await file.arrayBuffer())) }); ok++; }
      catch (err) { bad.push(file.name + (err && err.code ? ` (${err.code})` : "")); }
    }
    $("upNote").innerHTML = `${ok} file${ok === 1 ? "" : "s"} added to the <a href="${FOLDER_URL}" target="_blank" rel="noopener">Google Drive folder</a>, dated today.` + (bad.length ? ` Could not add: ${esc(bad.join(", "))}.` : "") + " Press “Check folder again” to include them.";
  });
  renderFiles();

  // =====================================================================
  // Analysis stage: a dark neon canvas that opens while the agent works.
  // Every dot is driven by the real run (files read, merges, ignored files,
  // grades, copies to head office, branches being read). Purely visual.
  // =====================================================================
  const STG = (() => {
    const W = 1000, H = 440;
    const RM = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    const N = { cyan: "#5ef2ff", violet: "#a77bff", pink: "#ff5fd2", gold: "#ffcc4d", text: "#d9e1ff", dim: "#8d96c4", grid: "rgba(90,120,255,.08)", bg: "#070b1f" };
    const GC = { A: "#ff5a6a", B: "#ff9f43", C: "#4cc3ff", D: "#3ee6a6", "?": "#9aa6d1", won: "#ffcc4d" };
    const kindCol = k => { k = String(k || "").toUpperCase(); return /SCAN|IMG|IMAGE|PHOTO|JPG|PNG/.test(k) ? "#ffcc4d" : /TRANS|CALL|MEET/.test(k) ? "#a77bff" : /MEMO|NOTE/.test(k) ? "#3ee6a6" : /PDF|NOTICE|DOC/.test(k) ? "#ff5a6a" : /CSV|SUMMARY/.test(k) ? "#ffcc4d" : "#4cc3ff"; };
    const kindTag = k => { k = String(k || "").toUpperCase(); return /SCAN|IMG|IMAGE|PHOTO|JPG|PNG/.test(k) ? "SCAN" : /TRANS|CALL|MEET/.test(k) ? "TRANSCRIPT" : /MEMO|NOTE/.test(k) ? "MEMO" : /PDF/.test(k) ? "PDF" : /CSV/.test(k) ? "LIST" : "EMAIL"; };
    // DOM (one stage, moved into whichever host is in use)
    const root = document.createElement("div"); root.className = "stage"; root.hidden = true;
    root.innerHTML = `<canvas width="${W * 2}" height="${H * 2}" aria-hidden="true"></canvas><div class="st-hud"><span class="st-ph"></span><span class="st-ctr"></span></div><div class="st-cap" role="status"></div><button class="st-x" type="button" aria-label="Hide the analysis stage" title="Hide">×</button>`;
    const cv = root.querySelector("canvas"), ctx = cv.getContext("2d"), elPh = root.querySelector(".st-ph"), elCtr = root.querySelector(".st-ctr"), elCap = root.querySelector(".st-cap");
    root.querySelector(".st-x").addEventListener("click", () => close(true));
    let S = null, raf = 0, foldT = 0, dismissed = false;
    const now = () => performance.now() / 1000;
    const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const lerp = (a, b, t) => a + (b - a) * t;
    const bez = (p0, p1, p2, t) => ({ x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y });
    const short = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
    // ---------- drawing helpers ----------
    function glow(x, y, r, col, a) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    function dot(x, y, r, col, a) { glow(x, y, r * 4, col, .5 * (a == null ? 1 : a)); ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    function text(s, x, y, col, size, align, weight) { ctx.font = `${weight || 600} ${size || 12}px "JetBrains Mono", ui-monospace, Menlo, monospace`; ctx.fillStyle = col || N.text; ctx.textAlign = align || "center"; ctx.fillText(s, x, y); }
    function grid() { ctx.strokeStyle = N.grid; ctx.lineWidth = 1; for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } }
    function folder(p, label, col, pulse) {
      glow(p.x, p.y, 70 + 12 * (pulse || 0), col, .22);
      ctx.save(); ctx.translate(p.x - 42, p.y - 30); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.fillStyle = "rgba(20,30,80,.8)";
      ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 60); ctx.lineTo(84, 60); ctx.lineTo(84, 12); ctx.lineTo(38, 12); ctx.lineTo(30, 2); ctx.lineTo(4, 2); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      String(label).split("\n").forEach((l, i) => text(short(l, 30), p.x, p.y + 50 + i * 15, i ? N.dim : N.text, 11));
    }
    function core(c, t, power) {
      glow(c.x, c.y, 140, "rgba(120,90,255,.9)", .3 + .3 * power);
      [N.cyan, N.violet, N.pink].forEach((col, k) => { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(t * (0.5 + k * .3 + power * .6) * (k % 2 ? -1 : 1)); ctx.scale(1, .38 + k * .12); ctx.strokeStyle = col; ctx.globalAlpha = .5; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, 86 + k * 24, 0, 7); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1; });
      const r = 40 + 4 * Math.sin(t * (2 + 3 * power));
      const g = ctx.createRadialGradient(c.x - 10, c.y - 12, 4, c.x, c.y, r); g.addColorStop(0, "#fff6c7"); g.addColorStop(.35, N.gold); g.addColorStop(1, "rgba(255,120,60,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fill(); text("AGENT", c.x, c.y + 4, "#2a1600", 12, "center", 700);
      ["READ", "MERGE", "GRADE"].forEach((l, i) => { const a = t * .9 + i * 2.094, x = c.x + Math.cos(a) * 140, y = c.y + Math.sin(a) * 56; const on = S.step === l; dot(x, y, on ? 6 : 4, [N.cyan, N.violet, N.pink][i], on ? 1 : .55); text(l, x, y - 12, on ? "#ffffff" : N.dim, 10); });
    }
    // ---------- state ----------
    const L = { folder: { x: 110, y: 205 }, core: { x: 450, y: 205 }, hq: { x: 880, y: 205 }, slotX: 790 };
    function reset(mode, opts) { S = { mode, opts: opts || {}, sp: (opts && opts.speed) || 1, t0: now(), cursor: now(), parts: [], tokens: [], links: [], slots: [], power: .2, step: "", folderPulse: 0, br: {}, fills: {}, hqPulse: 0, done: false }; }
    function at(delay) { const t = Math.max(now(), S.cursor) + (delay || 0); S.cursor = t; return t; }
    function fly(o) { S.parts.push(Object.assign({ t0: now(), dur: .9, r: 5.5, col: N.cyan }, o, RM ? { dur: 0.01 } : {})); }
    // ---------- public: open / close ----------
    function open(mode, host, opts) {
      clearTimeout(foldT); dismissed = false; reset(mode, opts); if (host && root.parentNode !== host) host.appendChild(root);
      root.hidden = false; root.classList.remove("fold"); root.dataset.mode = mode;
      phase(opts && opts.phase || ""); ctr(""); cap(opts && opts.cap || "");
      cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
      try { const r = root.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight - 120) root.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" }); } catch (e) {}
    }
    function close(user) { clearTimeout(foldT); if (user) dismissed = true; root.classList.add("fold"); setTimeout(() => { if (root.classList.contains("fold")) { root.hidden = true; cancelAnimationFrame(raf); } }, RM ? 0 : 450); }
    function done(msg, keepOpen) { if (!S) return; const t = Math.max(0, S.cursor - now()); setTimeout(() => { if (!S) return; S.done = true; S.power = .15; S.step = ""; phase("Done"); if (msg) cap(msg); if (!keepOpen) foldT = setTimeout(() => close(false), 6000); }, t * 1000); }
    function fail(msg) { if (!S) return; S.power = 0; S.step = ""; phase("Stopped"); cap(msg || "Stopped."); foldT = setTimeout(() => close(false), 5000); }
    const phase = s => { elPh.textContent = s || ""; };
    const ctr = h => { elCtr.innerHTML = h || ""; };
    const cap = s => { elCap.textContent = s || ""; };
    function later(t, fn) { setTimeout(fn, Math.max(0, (t - now()) * 1000)); }
    // ---------- intake (and prepared replay) ----------
    function files(list) { // folder → core
      const n = list.length, gap = RM ? 0 : Math.min(.28, 2.6 / Math.max(1, n)) * S.sp; let got = 0;
      S.step = "READ"; S.power = .6; phase("1 · Reading the folder"); ctr(`<b>0</b> / ${n} files`);
      list.forEach((f, i) => { const col = kindCol(f.kind), t0 = now() + i * gap;
        fly({ t0, dur: Math.max(.5, S.sp), from: L.folder, via: { x: 270, y: 60 + (i % 6) * 64 }, to: L.core, col, tag: kindTag(f.kind), onArrive: () => { S.tokens.push({ name: f.name, col, born: now(), seed: i }); got++; ctr(`<b>${got}</b> / ${n} files`); cap(`Read ${kindTag(f.kind).toLowerCase()}: ${f.name}`); } });
      });
      S.cursor = now() + n * gap + Math.max(.5, S.sp);
      later(S.cursor, () => { if (S && !S.done) cap(`All ${n} files are with the agent. Claude is reading them now…`); });
    }
    function think(msg, step) { if (!S) return; S.power = 1; if (step) { S.step = step; } if (msg) later(S.cursor, () => cap(msg)); }
    function tokPos(tk, t) { const i = S.tokens.indexOf(tk), n = Math.max(1, S.tokens.length), a = i / n * 6.283 + t * .45, r = 175 + 12 * Math.sin(t * 2 + tk.seed); return { x: L.core.x + Math.cos(a) * r, y: L.core.y + Math.sin(a) * r * .5 }; }
    const findTok = name => { const k = String(name || "").toLowerCase(); return S.tokens.find(t => !t.gone && !t.into && t.name.toLowerCase() === k) || S.tokens.find(t => !t.gone && !t.into && (t.name.toLowerCase().includes(k) || k.includes(t.name.toLowerCase()))); };
    function merge(groups, ignored) { // groups: [{name, files:[...]}] made from 2+ files; ignored: [{file, reason}]
      if (!S) return; let t = at(.2); later(t, () => { S.step = "MERGE"; phase("2 · Same project? Missing facts?"); cap("Comparing every file with every other file…"); ctr(`<b>0</b> merged · <b>0</b> ignored`); });
      let m = 0, ig = 0;
      groups.forEach(g => { const step = RM ? 0 : 1.1 * S.sp; t += step; const tt = t;
        later(tt, () => { const toks = g.files.map(findTok).filter(Boolean); m++;
          if (toks.length > 1) { const head = toks[0]; S.links.push({ toks, t0: now(), dur: 1.0 }); toks.slice(1).forEach(x => { x.into = head; x.intoAt = now() + .6; }); head.big = true; head.col = N.pink; }
          ctr(`<b>${m}</b> merged · <b>${ig}</b> ignored`); cap(`Same project in ${g.files.length} files → ${g.name}`); }); });
      (ignored || []).forEach(o => { t += RM ? 0 : .8 * S.sp; const tt = t;
        later(tt, () => { const tk = findTok(o.file); ig++; if (tk) { tk.out = now(); } ctr(`<b>${m}</b> merged · <b>${ig}</b> ignored`); cap(`Ignored ${o.file}: ${o.reason || "not a construction bid"}`); }); });
      S.cursor = t + (RM ? 0 : .9);
    }
    function grade(projects) { // [{grade, name}]
      if (!S) return; let t = at(.1); const n = projects.length, maxRows = 9;
      later(t, () => { S.step = "GRADE"; S.power = .9; phase("3 · Grading with the Project 1 model"); ctr(`<b>0</b> / ${n} projects graded`); });
      const rowH = Math.min(40, 360 / Math.min(n, maxRows)), y0 = L.core.y - (Math.min(n, maxRows) - 1) * rowH / 2;
      projects.forEach((p, i) => { t += RM ? 0 : Math.min(.45, 3 / Math.max(1, n)) * S.sp; const tt = t, row = Math.min(i, maxRows - 1), more = i >= maxRows - 1 && n > maxRows;
        later(tt, () => { const to = { x: L.slotX, y: y0 + row * rowH }, g = String(p.grade || "?");
          fly({ from: L.core, via: { x: 640, y: to.y - 70 }, to, col: GC[g] || GC["?"], r: 7, dur: .8, onArrive: () => {
            S.slots[row] = more ? { grade: "+", name: `+ ${n - maxRows + 1} more projects`, y: to.y, at: now() } : { grade: g, name: p.name, y: to.y, at: now() };
            const c = S.slots.filter(Boolean).length; ctr(`<b>${Math.min(n, i + 1)}</b> / ${n} projects graded`); cap(`${g === "?" ? "Too early to grade" : "Grade " + g}: ${p.name}`); } }); }); });
      S.cursor = t + (RM ? 0 : .9);
      S.tokens.forEach(tk => { if (!tk.into && !tk.out) tk.fade = t; });
    }
    // ---------- send to head office ----------
    function sendOpen(fromLabel, toLabel) { S.opts.from = fromLabel; S.opts.to = toLabel; S.power = 0; phase("Sending to head office"); cap("Finding the head-office folder…"); }
    function copy(name, kind, isList) { if (!S) return; S.sent = (S.sent || 0) + 1; const i = S.sent;
      fly({ from: L.folder, via: { x: 500, y: 40 + (i % 4) * 30 }, to: L.hq, col: isList ? N.gold : kindCol(kind), r: isList ? 8 : 5.5, dur: 1.2, tag: isList ? "GRADED LIST" : "", onArrive: () => { S.hqPulse = 1; } });
      cap(isList ? `Saving the graded list: ${name}` : `Copying ${name}`); }
    // ---------- branch pipeline ----------
    const JP = (() => { try { return JSON.parse(document.getElementById("japanData").textContent); } catch (e) { return null; } })();
    const MP = { sc: .68, ox: 50, oy: 4 };
    const mpt = k => { const m = JP && JP.markers[k]; return m ? { x: MP.ox + m[0] * MP.sc, y: MP.oy + m[1] * MP.sc } : { x: 200, y: 200 }; };
    let landPath = null;
    function pipeSet(branches) { S.branches = branches; branches.forEach(b => { S.br[b.key] = S.br[b.key] || { state: "", n: null, last: 0 }; }); }
    function pipeState(key, state, n) { if (!S || !S.br[key]) return; const b = S.br[key]; b.state = state; if (n != null) b.n = n; if (state === "done") { S.hqPulse = 1; } }
    function pipeFills(f) { if (!S) return; Object.assign(S.fills, f); }
    function drawPipe(t) {
      if (!JP) return;
      // dot-matrix Japan: dots light up around branches being read or done
      const hot = (S.branches || []).filter(b => S.br[b.key] && (S.br[b.key].state === "active" || S.br[b.key].state === "done")).map(b => ({ p: mpt(b.key), act: S.br[b.key].state === "active" }));
      (JP.dots || []).forEach(([dx, dy]) => { const x = MP.ox + dx * MP.sc, y = MP.oy + dy * MP.sc; let heat = 0, act = false;
        hot.forEach(h => { const d = Math.hypot(x - h.p.x, y - h.p.y), v = Math.max(0, 1 - d / (h.act ? 46 : 30)) * (h.act ? (0.75 + .25 * Math.sin(t * 5 - d / 6)) : .55); if (v > heat) { heat = v; act = h.act; } });
        ctx.fillStyle = heat > 0.05 ? (act ? `rgba(94,242,255,${.35 + .65 * heat})` : `rgba(255,204,77,${.3 + .6 * heat})`) : "rgba(98,118,230,.42)";
        ctx.beginPath(); ctx.arc(x, y, 1.6 + heat * 1.1, 0, 7); ctx.fill(); });
      const hq = mpt("tokyo"); glow(hq.x, hq.y, 60 + 20 * S.hqPulse, "rgba(255,204,77,.9)", .35 + .3 * S.hqPulse); S.hqPulse *= .96;
      const list = S.branches || [];
      list.forEach((b, i) => { const st = S.br[b.key] || {}, p = mpt(b.key);
        if (st.state === "active" && !RM && t - (st.last || 0) > .22) { st.last = t; fly({ from: p, via: { x: (p.x + hq.x) / 2, y: Math.min(p.y, hq.y) - 30 }, to: hq, col: N.cyan, r: 2.8, dur: .9 }); }
        dot(p.x, p.y, st.state === "active" ? 5 : 3.5, st.state === "done" ? N.gold : st.state === "active" ? N.cyan : st.state === "queued" ? "#7f8bd6" : "#3c4680");
        const f = S.fills[b.key]; if (f != null) { const shown = st.shown = lerp(st.shown || 0, Math.min(1, f), RM ? 1 : .06); ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, 7); ctx.stroke(); ctx.strokeStyle = f >= 1 ? GC.won : f > .5 ? GC.D : f > .3 ? GC.C : GC.B; ctx.beginPath(); ctx.arc(p.x, p.y, 11, -1.571, -1.571 + shown * 6.283); ctx.stroke(); }
      });
      text("HQ", hq.x + 16, hq.y - 10, N.gold, 11, "left", 700);
      // right: branch rows
      const x0 = 480, y0 = 64, rh = Math.min(31, 340 / Math.max(1, list.length));
      text("BRANCH", x0, y0 - 14, N.cyan, 10, "left"); text("NEW FILES", x0 + 170, y0 - 14, N.cyan, 10, "left"); text("SHARE OF TARGET WON", x0 + 270, y0 - 14, N.cyan, 10, "left");
      list.forEach((b, i) => { const st = S.br[b.key] || {}, y = y0 + i * rh + 8, f = S.fills[b.key];
        const col = st.state === "done" ? N.gold : st.state === "active" ? N.cyan : N.dim;
        if (st.state === "active") { ctx.fillStyle = "rgba(94,242,255,.07)"; ctx.fillRect(x0 - 8, y - 14, 510, rh - 4); }
        text(short(b.name.replace(" Branch", ""), 14), x0, y, col, 11.5, "left"); text(st.n != null ? String(st.n) : "–", x0 + 170, y, col, 11.5, "left");
        text(st.state === "active" ? "reading…" : st.state === "done" ? "done" : st.state === "queued" ? "waiting" : "", x0 + 205, y, col, 10, "left");
        if (f != null) { const w = 180, sh = st.shown || 0; ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(x0 + 270, y - 9, w, 9); ctx.fillStyle = f >= 1 ? GC.won : f > .5 ? GC.D : f > .3 ? GC.C : GC.B; ctx.fillRect(x0 + 270, y - 9, w * Math.min(1, sh), 9); text(Math.round(f * 100) + "%", x0 + 460, y, N.text, 10.5, "left"); }
      });
    }
    // ---------- frame ----------
    function frame() {
      const t = now(), tt = RM ? 1.2 : t;
      ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.fillStyle = N.bg; ctx.fillRect(0, 0, W, H); grid();
      if (S.mode === "intake") {
        folder(L.folder, S.opts.folder || "INBOX", N.cyan, S.step === "READ" ? (Math.sin(t * 4) * .5 + .5) : 0);
        core(L.core, tt, S.power);
        // links between files judged the same project
        S.links = S.links.filter(l => t - l.t0 < l.dur + .2);
        S.links.forEach(l => { const ps = l.toks.map(k => tokPos(k, tt)); ctx.strokeStyle = N.pink; ctx.lineWidth = 2; ctx.globalAlpha = Math.max(0, 1 - (t - l.t0) / (l.dur + .2)); ctx.beginPath(); ps.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); ctx.globalAlpha = 1; const m = ps[0]; text("SAME PROJECT", m.x, m.y - 14, N.pink, 10); });
        S.tokens.forEach(tk => { if (tk.gone) return; let p = tokPos(tk, tt), a = 1;
          if (tk.into && t > tk.intoAt) { const h = tokPos(tk.into, tt), s = Math.min(1, (t - tk.intoAt) / .6); p = { x: lerp(p.x, h.x, s), y: lerp(p.y, h.y, s) }; if (s >= 1) { tk.gone = true; return; } }
          if (tk.out) { const s = Math.min(1, (t - tk.out) / 1.4); p = { x: lerp(p.x, 30, ease(s)), y: lerp(p.y, H - 40, ease(s)) }; a = 1 - s * .7; if (s < 1) text("IGNORED", p.x, p.y - 12, N.dim, 9); else { tk.gone = true; return; } dot(p.x, p.y, 4.5, "#6c76a8", a); return; }
          if (tk.fade && t > tk.fade) { a = Math.max(0, 1 - (t - tk.fade) / 1.2); if (!a) { tk.gone = true; return; } }
          dot(p.x, p.y, tk.big ? 6.5 : 4.5, tk.col, a); });
        S.slots.forEach(s => { if (!s) return; const k = Math.min(1, (t - s.at) / .35); ctx.globalAlpha = k; ctx.fillStyle = "rgba(20,30,80,.85)"; ctx.fillRect(L.slotX - 22, s.y - 15, 220, 30); ctx.strokeStyle = "rgba(94,242,255,.3)"; ctx.strokeRect(L.slotX - 22, s.y - 15, 220, 30);
          text(s.grade, L.slotX - 6, s.y + 6, GC[s.grade] || N.text, 16, "center", 800); text(short(s.name, 24), L.slotX + 12, s.y + 4, "#cfd8ff", 11, "left"); ctx.globalAlpha = 1; });
      } else if (S.mode === "send") {
        folder(L.folder, S.opts.from || "BRANCH", N.cyan, 0); folder(L.hq, S.opts.to || "HEAD OFFICE", N.gold, S.hqPulse); S.hqPulse *= .94;
        ctx.setLineDash([4, 8]); ctx.strokeStyle = "rgba(94,242,255,.2)"; ctx.beginPath(); ctx.moveTo(L.folder.x + 60, L.folder.y); ctx.lineTo(L.hq.x - 60, L.hq.y); ctx.stroke(); ctx.setLineDash([]);
      } else if (S.mode === "pipe") drawPipe(t);
      // flying particles
      S.parts = S.parts.filter(p => { if (t < p.t0) return true; const s = Math.min(1, (t - p.t0) / p.dur);
        if (s >= 1) { if (p.onArrive && !p.arrived) { p.arrived = true; p.onArrive(); } return false; }
        const q = bez(p.from, p.via || { x: (p.from.x + p.to.x) / 2, y: Math.min(p.from.y, p.to.y) - 60 }, p.to, ease(s)); dot(q.x, q.y, p.r, p.col); if (p.tag && s < .6) text(p.tag, q.x, q.y - 12, p.col, 9.5); return true; });
      if (!root.hidden) raf = requestAnimationFrame(frame);
    }
    return { root, open, close, done, fail, phase, ctr, cap, files, think, merge, grade, sendOpen, copy, pipeSet, pipeState, pipeFills, get open_() { return !!S && !root.hidden; } };
  })();

  // ---------- log + steps ----------
  const ICON = { read: "R", merge: "M", fill: "+", warn: "!", skip: "×", grade: "G", route: "→" };
  function log(type, html, live) {
    document.querySelectorAll("#log li.live").forEach(li => li.classList.remove("live"));
    const li = document.createElement("li"); li.className = type + (live ? " live" : "");
    li.innerHTML = `<i>${ICON[type] || "•"}</i><span>${html}</span>`; $("log").appendChild(li); $("log").scrollTop = 1e9; return li;
  }
  function step(name, state) { const s = document.querySelector(`.step[data-s="${name}"]`); s.classList.remove("on", "done"); if (state) s.classList.add(state); }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function resetRun() { $("log").innerHTML = ""; ["read", "merge", "grade", "route"].forEach(s => step(s)); $("resultPanel").hidden = true; $("routePanel").hidden = true; $("mailBox").hidden = true; renderFiles(); }

  // ---------- scoring ----------
  const LABELS = { ACQ_TYPE: "Way of winning", SECTOR: "Client", GFA: "Floor area", SITE_AREA: "Site area", FL_ABV: "Floors", FL_BLW: "Basement", PLAN_DUR_MO: "Duration", USE_GROUP: "Use", STRUCT_MAIN: "Structure", REGION: "Region" };
  const valOf = (k, x) => k === "ACQ_TYPE" ? ACQ_SHORT[x[k]] : k === "GFA" || k === "SITE_AREA" ? fmt(x[k]) + " m²" : k === "PLAN_DUR_MO" ? x[k] + " months" : k === "FL_ABV" ? x[k] + " floors" : String(x[k]);
  function grade(p) {
    const f = Object.assign({}, p.fields), assumed = [];
    if (f.FL_BLW == null) { f.FL_BLW = 0; }
    if (f.SITE_AREA == null) { f.SITE_AREA = T.SITE_AREA; assumed.push("site area"); }
    const need = ["REGION", "SECTOR", "ACQ_TYPE", "USE_GROUP", "STRUCT_MAIN", "GFA", "FL_ABV", "PLAN_DUR_MO"];
    const lacking = need.filter(k => f[k] == null || f[k] === "" || (["GFA", "FL_ABV", "PLAN_DUR_MO"].includes(k) && !(+f[k] > 0)));
    if (lacking.length) return { grade: "?", lacking, assumed };
    ["GFA", "FL_ABV", "FL_BLW", "SITE_AREA", "PLAN_DUR_MO"].forEach(k => f[k] = +f[k]);
    const r = scoreBid(M, f);
    const drivers = Object.keys(LABELS).map(k => {
      if (f[k] === T[k]) return null;
      const r2 = scoreBid(M, Object.assign({}, f, { [k]: T[k] }));
      return { k, d: r.chances.below5 - r2.chances.below5 };
    }).filter(o => o && o.d > 0.02).sort((a, b) => b.d - a.d).slice(0, 2).map(o => `${LABELS[o.k]}: ${valOf(o.k, f)}`);
    return { grade: r.grade, chances: r.chances, score: r.score, large: r.largeProject, drivers, assumed, x: f };
  }

  // ---------- results ----------
  let result = null;
  const ORDER = { A: 0, B: 1, C: 2, D: 3, "?": 4 };
  function renderTrace(res) {
    const ps = res.projects, ig = res.ignored || [], grp = ps.filter(p => p.files.length > 1), one = ps.filter(p => p.files.length === 1);
    const nFiles = ps.reduce((s, p) => s + p.files.length, 0) + ig.length, nMerged = grp.reduce((s, p) => s + p.files.length - 1, 0);
    const fbtn = f => `<button type="button" data-file="${esc(f)}" title="Preview this file">${esc(f)}</button>`;
    $("trace").innerHTML = `<h3>How ${nFiles} files became ${ps.length} projects</h3>
      <div class="flow"><span class="fb">${nFiles} files read</span>→<span class="fb m">−${nMerged} same project (merged)</span>→<span class="fb x">−${ig.length} not a construction bid</span>→<span class="fb r">${ps.length} projects</span></div>
      <details open><summary>Judged as the same project: ${grp.length} group${grp.length === 1 ? "" : "s"} (${grp.reduce((s, p) => s + p.files.length, 0)} files → ${grp.length} projects)</summary>
        ${grp.map(p => `<div class="grp"><b>${esc(p.name)}</b> <span class="note">${p.files.length} files</span>${p.why_same ? `<p class="why">${esc(p.why_same)}</p>` : ""}<div class="fl">${p.files.map(fbtn).join("")}</div></div>`).join("") || `<p class="note">None.</p>`}</details>
      <details open><summary>Not used: not about a construction bid (${ig.length} file${ig.length === 1 ? "" : "s"})</summary>
        ${ig.map(o => `<div class="grp"><div class="fl">${fbtn(o.file)}</div><p class="why">${esc(o.reason || "")}</p></div>`).join("") || `<p class="note">None.</p>`}</details>
      <details><summary>One file each: ${one.length} project${one.length === 1 ? "" : "s"}</summary>
        ${one.map(p => `<div class="grp"><b>${esc(p.name)}</b><div class="fl">${p.files.map(fbtn).join("")}</div></div>`).join("")}</details>`;
  }
  $("trace").addEventListener("click", e => {
    const b = e.target.closest("[data-file]"); if (!b) return;
    const i = files.findIndex(f => f.name === b.dataset.file); if (i < 0) return;
    const el = document.querySelector(`.file[data-i="${i}"]`); if (!el) return;
    if (i === pvIdx) closePreview(); el.click(); el.scrollIntoView({ block: "nearest" }); $("preview").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  function showResult(res) {
    result = res;
    res.projects.forEach(p => p.g = grade(p));
    res.projects.sort((a, b) => ORDER[a.g.grade] - ORDER[b.g.grade] || (b.g.score || 0) - (a.g.score || 0));
    const merged = res.projects.filter(p => p.files.length > 1).reduce((s, p) => s + p.files.length, 0);
    const nFill = res.projects.reduce((s, p) => s + (p.filled || []).length, 0), nConf = res.projects.reduce((s, p) => s + (p.conflicts || []).length, 0), nMiss = res.projects.reduce((s, p) => s + (p.missing || []).length, 0);
    const cnt = g => res.projects.filter(p => p.g.grade === g).length;
    $("stats").innerHTML = [[res.projects.length, "projects"], [merged, "files merged"], [(res.ignored || []).length, "ignored"], [nFill, "gaps filled"], [nConf, "conflicts"], [nMiss, "still missing"]]
      .map(([n, l]) => `<span class="stat"><b>${n}</b>${l}</span>`).join("") + ["A", "B", "C", "D"].map(g => `<span class="stat" style="--g:var(--g${g})"><b style="color:var(--g${g})">${cnt(g)}</b>grade ${g}</span>`).join("");
    $("tbody").innerHTML = res.projects.map((p, i) => {
      const g = p.g, x = p.fields;
      const gcell = g.grade === "?" ? `<span class="g q" title="Not enough facts">?</span>` : `<span class="g" style="--g:var(--g${g.grade})">${g.grade}</span>`;
      const flags = (g.grade === "?" ? `<span class="tag miss">needs: ${esc(g.lacking.map(k => LABELS[k].toLowerCase()).join(", "))}</span>` : "")
        + (g.drivers || []).map(d => `<span class="tag drv">${esc(d)}</span>`).join("") + (g.large ? `<span class="tag large">large project</span>` : "")
        + (p.files.length > 1 ? `<span class="tag src">${p.files.length} files merged</span>` : "") + ((p.filled || []).length ? `<span class="tag fill">${p.filled.length} filled</span>` : "")
        + ((p.conflicts || []).length ? `<span class="tag conf">conflict</span>` : "") + ((p.missing || []).length ? `<span class="tag miss">missing info</span>` : "");
      return `<tr><td>${gcell}</td><td><b>${esc(p.name)}</b><br><span class="note">${esc(p.location || "")} · ${esc(x.SECTOR || "")}</span></td><td>${esc(ACQ_SHORT[x.ACQ_TYPE] || x.ACQ_TYPE || "–")}</td>
        <td class="mono">${fmt(x.GFA)} m²<br>${x.FL_ABV ?? "–"}F${x.FL_BLW ? "+B" + x.FL_BLW : ""}${p.amount != null || p.amount_bn != null ? `<br>¥${(+(p.amount ?? p.amount_bn)).toFixed(1)} bn` : ""}</td><td class="mono">${x.PLAN_DUR_MO ?? "–"} mo<br><span class="note">${esc(p.start || "")}</span></td><td>${flags}</td>
        <td><button class="linkish" type="button" data-d="${i}">Details</button></td></tr>
        <tr class="detail" id="det${i}" hidden><td></td><td colspan="6">${detail(p)}</td></tr>`;
    }).join("");
    renderTrace(res);
    updateHandoff();
    $("resultPanel").hidden = false;
    renderFiles((res.ignored || []).map(o => o.file));
  }
  function detail(p) {
    const L = [];
    L.push(`<b>Sources:</b> ${p.files.map(f => `<span class="tag src">${esc(f)}</span>`).join(" ")}`);
    (p.filled || []).forEach(o => L.push(`<b>Filled:</b> ${esc(o.field)} = ${esc(o.value)} <span class="note">(from ${esc(o.source)})</span>`));
    (p.conflicts || []).forEach(o => L.push(`<b>Conflict:</b> ${esc(o.field)}: ${esc(o.values)} → used ${esc(o.chosen)} <span class="note">(${esc(o.why)})</span>`));
    (p.missing || []).forEach(o => L.push(`<b>Missing:</b> ${esc(o)}`));
    if (p.g.assumed && p.g.assumed.length) L.push(`<b>Graded with a typical value for:</b> ${esc(p.g.assumed.join(", "))}`);
    if (p.g.chances) L.push(`<b>Chances:</b> loss ${(p.g.chances.loss * 100).toFixed(1)}% · below 5% ${(p.g.chances.below5 * 100).toFixed(1)}% · below target ${(p.g.chances.below_target * 100).toFixed(1)}%`);
    return L.join("<br>");
  }
  $("tbody").addEventListener("click", e => { const b = e.target.closest("[data-d]"); if (!b) return; const r = $("det" + b.dataset.d); r.hidden = !r.hidden; b.textContent = r.hidden ? "Details" : "Hide"; });

  // ---------- prepared replay ----------
  // Prepared replay: one Drive listing (to get file ids for the hand-off), content from the built-in copy, no Claude call.
  async function quickList() {
    const [a, b] = range();
    if (checked && lastRange === a + "|" + b + "|" + FOLDER_ID) return;
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      const li = log("read", "Looking in the shared folder…", true);
      const list = await listFolder(), byName = Object.fromEntries(DEMO.map(f => [f.name, f]));
      li.classList.remove("live");
      source = "drive"; done(list.map(f => byName[f.name] ? Object.assign({}, byName[f.name], { driveId: f.driveId, url: f.url, mime: f.mime, date: f.date }) : f), a, b, true);
    } catch (e) { source = "demo"; done(DEMO.map(f => Object.assign({}, f)), a, b, true); log("warn", "Could not open the Google Drive folder, so the built-in demo copy is used."); }
  }
  $("runPrepared").addEventListener("click", async () => {
    if (running) return; running = true; resetRun(); setBusy(true); step("read", "on");
    await quickList();
    const res = JSON.parse(JSON.stringify(PREPARED)), list = files.length ? files : DEMO;
    STG.open("intake", $("stageHostI"), { folder: FOLDER_NAME, speed: .55 }); STG.files(list);
    log("read", `<b>Prepared result</b> (replay, no Claude call). Reading ${list.length} files…`); await sleep(250);
    for (const f of list) { log("read", `Read ${esc((f.kind || "file").toLowerCase())}: ${esc(f.name)}`); await sleep(70); }
    { const have = new Set(DEMO.map(f => f.name)); if (!list.every(f => have.has(f.name))) log("warn", "The prepared answer covers the 10 Tokyo demo files only. Use “Run agent” for other files."); }
    step("read", "done"); step("merge", "on");
    for (const o of res.ignored) { log("skip", `Ignored ${esc(o.file)}: ${esc(o.reason)}`); await sleep(150); }
    for (const p of res.projects.filter(p => p.files.length > 1)) { log("merge", `Same project in ${p.files.length} files → merged <b>${esc(p.name)}</b>`); await sleep(150); }
    for (const p of res.projects) { for (const o of p.filled || []) { log("fill", `${esc(p.name)}: filled ${esc(o.field)} from ${esc(o.source)}`); await sleep(100); }
      for (const o of p.conflicts || []) { log("warn", `${esc(p.name)}: ${esc(o.field)} differs (${esc(o.values)}) → used ${esc(o.chosen)}`); await sleep(100); }
      for (const o of p.missing || []) { log("warn", `${esc(p.name)}: still missing ${esc(o)}`); await sleep(60); } }
    step("merge", "done"); step("grade", "on"); log("grade", `Running the Project 1 model on ${res.projects.length} projects…`, true); await sleep(300);
    STG.merge(res.projects.filter(p => p.files.length > 1), res.ignored);
    showResult(res); STG.grade(res.projects.map(p => ({ grade: p.g.grade, name: p.name })));
    STG.done(`${list.length} files → ${res.projects.length} projects. The list is below.`);
    step("grade", "done"); finish(); running = false; setBusy(false);
  });

  // ---------- live run with Claude ----------
  let sample = null, ctl = null;
  (async () => { try { sample = window.claude && await window.claude.use("sample"); } catch (e) { sample = null; }
    try { pBusy(pRunning); } catch (e) {}
    if (!sample) { $("runLive").disabled = true; $("runNote").textContent = "Note: live runs need Claude, which this view cannot reach. Use “Show prepared result” to see the demo."; } })();
  const SCHEMA = `{"files":[{"file": "exact file name", "date": "YYYY-MM-DD or null", "is_opportunity": true, "not_opportunity_reason": null, "project": "Client – building, city (English)", "client": null, "city": null, "prefecture": null, "region": null, "sector": null, "acq_type": null, "use_group": null, "structure": null, "gfa_m2": null, "floors_above": null, "basement_floors": null, "site_area_m2": null, "amount_bn": null, "start": "YYYY-MM or null", "end": "YYYY-MM or null", "duration_months": null, "evidence": "one short sentence"}]}`;
  const RULES = () => `You are step 1 (Read) of a bid-intake agent for a Japanese general contractor. Instruction from the marketing lead: "${$("instr").value.trim()}".
For EACH file, decide if it describes a construction bid opportunity and extract facts ONLY from that file. Never guess: use null when the file does not say it. Translate Japanese to English.
Allowed values: region = one of ${IN.REGION.join(", ")} (map from prefecture: ${REGION_MAP}); sector = Private or Public (government, city, prefecture = Public); acq_type = one of ${IN.ACQ_TYPE.join(", ")} (open/competitive/price-based tender or invited bid among several contractors = Bid; with design-build/設計施工 = Design-Build Bid; negotiated, no tender, 随意契約, 特命 = Negotiated; with design-build = Design-Build Negotiated); use_group = one of ${IN.USE_GROUP.join(", ")}; structure = S, RC, SRC, Mixed (steel+RC or several) or Other. basement_floors = 0 only if the file says there is no basement. amount_bn = client budget or contract amount in JPY billion (1 billion yen = 10億円). Numbers as plain numbers (m², months).
Return JSON only, exactly this shape: ${SCHEMA}`;
  const MERGE = (ex) => `You are step 2 (Merge) of a bid-intake agent. Below are per-file extractions from a sales inbox (JSON).
Group files that describe the same project (same client and building, even if written differently or in Japanese). Files with is_opportunity=false go to "ignored" with a reason.
For each project build merged fields. Rules: if a field is missing in one file and present in another, use it and record it in "filled" (field name in plain English, value, source file name). If files disagree, prefer an official notice, otherwise the newer file, and record it in "conflicts" (field, values as text, chosen, why). If no file gives a field, use null and list it in "missing" in plain English. Never invent. If duration is missing but start and end are known, compute the months. amount_bn = the newest budget or contract amount in JPY billion (null if none). FL_BLW: use 0 only if a file says no basement, else null and list it as missing.
For every project made from 2+ files, add "why_same": one short plain-English sentence on why these files are the same project. For every ignored file, "reason" is one short sentence on why it is not a construction bid.
Return JSON only: {"projects":[{"id":"P01","name":"Client – building","client":"","location":"City, Prefecture","files":["file names"],"why_same":null,"fields":{"REGION":null,"SECTOR":null,"ACQ_TYPE":null,"USE_GROUP":null,"STRUCT_MAIN":null,"GFA":null,"FL_ABV":null,"FL_BLW":null,"SITE_AREA":null,"PLAN_DUR_MO":null},"amount_bn":null,"start":"YYYY-MM","end":"YYYY-MM","filled":[{"field":"","value":"","source":""}],"conflicts":[{"field":"","values":"","chosen":"","why":""}],"missing":[""]}],"ignored":[{"file":"","reason":""}]}
Allowed values as before: REGION ${IN.REGION.join("/")}; SECTOR Private/Public; ACQ_TYPE ${IN.ACQ_TYPE.join("/")}; USE_GROUP ${IN.USE_GROUP.join("/")}; STRUCT_MAIN S/RC/SRC/Mixed/Other.
Extractions:
${JSON.stringify(ex)}`;
  function dataUrlToBlob(u) { const [h, d] = u.split(","); const mime = (h.match(/data:([^;]+)/) || [])[1] || "image/jpeg"; const bin = atob(d); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); }
  $("startOver").addEventListener("click", () => {
    const b = $("startOver"); if (running) return;
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Click again to clear everything"; setTimeout(() => { if (b.dataset.c === "1") { delete b.dataset.c; b.textContent = "↺ Start over"; } }, 4000); return; }
    closePreview(); files = []; checked = false; result = null; source = "drive";
    $("dPreset").value = "demo"; setPreset(); $("checkFolder").textContent = "Check folder"; $("useDemo").hidden = true;
    $("inboxSub").textContent = "Not checked yet. Choose the dates the files arrived, then check the folder.";
    $("instr").value = "Make this week’s new-bid list from our branch inbox."; $("trace").innerHTML = ""; $("stats").innerHTML = ""; $("tbody").innerHTML = "";
    resetRun(); setBusy(false); window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function setBusy(b) { $("runLive").disabled = b || !sample; $("runPrepared").disabled = b; $("stopBtn").hidden = !b || !ctl; $("checkFolder").disabled = b; $("fChange").disabled = b; try { updateHandoff(); } catch (e) {} $("startOver").hidden = b || !checked; if (!b) { $("startOver").textContent = "↺ Start over"; delete $("startOver").dataset.c; } }
  $("stopBtn").addEventListener("click", () => ctl && ctl.abort());
  $("runLive").addEventListener("click", async () => {
    if (running || !sample) return; running = true; resetRun(); ctl = new AbortController(); setBusy(true);
    try {
      step("read", "on");
      if (!(await ensureChecked(false))) { step("read"); running = false; ctl = null; setBusy(false); return; }
      if (!files.length) { log("skip", "No files arrived in this date range, so there is nothing to grade."); step("read"); running = false; ctl = null; setBusy(false); return; }
      STG.open("intake", $("stageHostI"), { folder: FOLDER_NAME }); STG.files(files); STG.think("Claude is reading the files…", "READ");
      const texts = files.filter(f => f.text), imgs = files.filter(f => f.img);
      let li = log("read", `Reading ${texts.length} text files and ${imgs.length} scan${imgs.length === 1 ? "" : "s"} in parallel…`, true);
      const lim = imgs.length ? await sample.limits().catch(() => null) : null, max = lim && lim.images ? lim.images.maxCount : 0;
      if (imgs.length && !max) log("warn", `This view cannot send images to Claude: ${imgs.length} scanned memos were skipped.`);
      const per = TIER() === "quick" ? 3 : 20, jobs = [];
      for (let i = 0; i < texts.length; i += per) {
        const part = texts.slice(i, i + per), body = part.map(f => `=== FILE: ${f.name} (${f.kind}) ===\n${f.text}`).join("\n\n");
        jobs.push(sample.json(RULES() + "\n\nFILES:\n" + body, { signal: ctl.signal, modelTier: TIER() }).then(r => (r && r.files) || []));
      }
      for (let i = 0; i < imgs.length && max; i += max) {
        const chunk = imgs.slice(i, i + max), blobs = chunk.map(f => dataUrlToBlob(f.img));
        jobs.push(sample.json(RULES() + `\n\nThe ${chunk.length} attached images are scanned handwritten memos, in this order: ${chunk.map((f, j) => `${j + 1}. ${f.name}`).join("; ")}. Use these exact file names.`, { signal: ctl.signal, images: blobs, modelTier: TIER() })
          .then(r => (r && r.files) || []).catch(ie => { if (ie && ie.code === "cancelled") throw ie; log("warn", `Could not read the scanned memos (${esc((ie && (ie.code || ie.name)) || "error")}). Continuing with the text files only.`); return []; }));
      }
      const ex = (await Promise.all(jobs)).flat();
      li.classList.remove("live"); log("read", `Read ${ex.length} files.`);
      ex.forEach(o => log("read", `${esc(o.file)} → ${o.is_opportunity ? esc(o.project || "opportunity") : "not a bid"}`));
      step("read", "done"); step("merge", "on");
      li = log("merge", "Matching files that describe the same project, filling gaps, checking conflicts…", true);
      STG.think("Claude is matching files about the same project and filling gaps…", "MERGE");
      const res = await sample.json(MERGE(ex), { signal: ctl.signal, modelTier: TIER() });
      li.classList.remove("live");
      if (!res || !Array.isArray(res.projects)) throw { code: "bad_json" };
      res.ignored = res.ignored || [];
      res.projects.forEach(p => { p.files = p.files || []; p.fields = p.fields || {}; const F = p.fields;
        if (!IN.REGION.includes(F.REGION)) F.REGION = null; if (!IN.SECTOR.includes(F.SECTOR)) F.SECTOR = null; if (!IN.ACQ_TYPE.includes(F.ACQ_TYPE)) F.ACQ_TYPE = null;
        if (!IN.USE_GROUP.includes(F.USE_GROUP)) F.USE_GROUP = null; if (!IN.STRUCT_MAIN.includes(F.STRUCT_MAIN)) F.STRUCT_MAIN = null; });
      res.ignored.forEach(o => log("skip", `Ignored ${esc(o.file)}: ${esc(o.reason)}`));
      res.projects.filter(p => p.files.length > 1).forEach(p => log("merge", `Same project in ${p.files.length} files → merged <b>${esc(p.name)}</b>`));
      res.projects.forEach(p => { (p.filled || []).forEach(o => log("fill", `${esc(p.name)}: filled ${esc(o.field)} from ${esc(o.source)}`));
        (p.conflicts || []).forEach(o => log("warn", `${esc(p.name)}: ${esc(o.field)} differs (${esc(o.values)}) → used ${esc(o.chosen)}`));
        (p.missing || []).forEach(o => log("warn", `${esc(p.name)}: still missing ${esc(o)}`)); });
      step("merge", "done"); step("grade", "on"); log("grade", `Running the Project 1 model on ${res.projects.length} projects…`);
      STG.merge(res.projects.filter(p => p.files.length > 1), res.ignored);
      showResult(res); STG.grade(res.projects.map(p => ({ grade: p.g.grade, name: p.name })));
      STG.done(`${files.length} files → ${res.projects.length} projects${res.ignored.length ? `, ${res.ignored.length} ignored` : ""}. The list is below.`);
      step("grade", "done"); finish();
    } catch (e) {
      document.querySelectorAll("#log li.live").forEach(li => li.classList.remove("live"));
      const msg = { cancelled: "Stopped.", not_granted: "Claude was not allowed for this page.", rate_limited: "Claude is busy or your usage limit is reached. Try again later.", bad_json: "Claude’s answer could not be read. Run again." }[e && e.code] || "The run failed. Try again, or use “Show prepared result”.";
      log("skip", esc(msg) + (e && (e.code || e.message) ? ` <span class="note">[${esc(e.code || e.name || "")}${e.message ? ": " + esc(e.message) : ""}]</span>` : ""));
      STG.fail(msg);
    }
    running = false; ctl = null; setBusy(false);
  });

  // ---------- route ----------
  let contacts = [], db = null, chosen = new Set();
  function finish() { step("route", "on"); log("route", "List ready. Who should receive it?"); $("routePanel").hidden = false; renderWho(); }
  function renderWho() {
    const role = r => r === "review" ? "Bid review" : "Estimating";
    $("who").innerHTML = contacts.length ? contacts.slice().sort((a, b) => (a.role + a.name).localeCompare(b.role + b.name)).map(c =>
      `<label><input type="checkbox" data-id="${esc(c.id)}"${chosen.has(c.id) ? " checked" : ""}><span>${esc(c.name)}<br><span class="r">${role(c.role)} · ${esc(c.email)}</span></span></label>`).join("")
      : `<p class="note">No recipients yet. Add them in “Email recipients” below.</p>`;
    $("contactsEdit").innerHTML = contacts.length ? contacts.slice().sort((a, b) => (a.role + a.name).localeCompare(b.role + b.name)).map(c => `<div class="crow"><span><b>${esc(c.name)}</b> <span class="r">${role(c.role)} · <span class="mono">${esc(c.email)}</span></span></span><button class="btn ghost small" type="button" data-del="${esc(c.id)}">Remove</button></div>`).join("") : `<p class="note">No one yet. Add the first person below.</p>`;
    $("recipCount").textContent = contacts.length ? `(${contacts.length})` : "";
  }
  $("who").addEventListener("change", e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? chosen.add(id) : chosen.delete(id); });
  $("contactsEdit").addEventListener("click", async e => {
    const b = e.target.closest("[data-del]"); if (!b || !db) return;
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Confirm remove"; return; }
    try { await db.collection("contacts").doc(b.dataset.del).delete(); chosen.delete(b.dataset.del); $("c_status").textContent = "Removed."; } catch (err) { $("c_status").textContent = "Could not remove (view-only access?)."; }
  });
  $("c_add").addEventListener("click", async () => {
    const name = $("c_name").value.trim(), email = $("c_email").value.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("c_status").textContent = "Enter a name and a valid email."; return; }
    if (!db) { $("c_status").textContent = "Recipients can’t be saved in this view."; return; }
    try { await db.collection("contacts").add({ name, email, role: $("c_role").value, region: "All" }); $("c_name").value = ""; $("c_email").value = ""; $("c_status").textContent = "Added."; }
    catch (err) { $("c_status").textContent = "Could not save (view-only access?)."; }
  });
  (async () => {
    try { db = window.claude && await window.claude.use("db"); } catch (e) { db = null; }
    if (!db) { $("whoNote").textContent = "The shared recipient list is not available in this view."; $("contactsEdit").innerHTML = `<p class="note">The shared recipient list is not available in this view.</p>`; return; }
    db.collection("contacts").onSnapshot(s => { contacts = s.docs.map(d => Object.assign({ id: d.id }, d.data())); renderWho(); }, () => { $("whoNote").textContent = "Could not load recipients."; });
  })();
  function listText() {
    return result.projects.map(p => { const g = p.g, x = p.fields;
      return `[${g.grade}] ${p.name} | ${p.location || ""} | ${ACQ_SHORT[x.ACQ_TYPE] || "?"} | ${fmt(x.GFA)} m2, ${x.FL_ABV ?? "?"}F | ${x.PLAN_DUR_MO ?? "?"} months` + ((p.amount ?? p.amount_bn) != null ? ` | ¥${(+(p.amount ?? p.amount_bn)).toFixed(1)} bn` : "") +
        ((g.drivers || []).length ? ` | risk: ${g.drivers.join("; ")}` : "") + (g.large ? " | LARGE PROJECT" : "") + ((p.missing || []).length ? ` | missing: ${p.missing.join("; ")}` : ""); }).join("\n");
  }
  $("approve").addEventListener("click", () => {
    const to = contacts.filter(c => chosen.has(c.id));
    if (!to.length) { $("whoNote").textContent = "Pick at least one recipient."; return; }
    $("whoNote").textContent = "";
    const d = new Date().toISOString().slice(0, 10);
    $("toAddr").textContent = to.map(c => c.email).join(", ");
    $("subj").value = `New-bid list (${d}): ${result.projects.length} projects, ${result.projects.filter(p => ["A", "B"].includes(p.g.grade)).length} need review`;
    $("body").value = [`Hello ${to.map(c => c.name).join(", ")},`, "", `Here is this week's new-bid list from the sales inbox (${files.length} files). Grade A = highest risk, D = lowest risk. A and B bids and large projects should go to bid review before estimating.`, "", listText(), "",
      (result.ignored || []).length ? `Ignored: ${result.ignored.map(o => o.file).join(", ")}` : "", "", "Prepared by the Bid Intake Agent; approved by the marketing lead.", "", "Best regards,"].join("\n");
    syncMail(); $("mailBox").hidden = false; step("route", "done"); log("route", `Email prepared for ${to.map(c => esc(c.name)).join(", ")}.`);
  });
  function syncMail() { $("mailLink").href = `mailto:${$("toAddr").textContent.replace(/\s/g, "")}?subject=${encodeURIComponent($("subj").value)}&body=${encodeURIComponent($("body").value)}`; }
  $("subj").addEventListener("input", syncMail); $("body").addEventListener("input", syncMail);
  async function copy(t, b) { const o = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = "Copied"; } catch (e) { b.textContent = "Select and copy"; } setTimeout(() => b.textContent = o, 1600); }
  $("copyTo").addEventListener("click", e => copy($("toAddr").textContent, e.currentTarget));
  $("copyBody").addEventListener("click", e => copy(`Subject: ${$("subj").value}\n\n${$("body").value}`, e.currentTarget));
  let downloads = null;
  (async () => { try { downloads = window.claude && await window.claude.use("downloads"); } catch (e) {} if (!downloads) $("saveCsv").hidden = true; })();
  $("saveCsv").addEventListener("click", async () => {
    if (!downloads || !result) return;
    const q = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = [["grade", "project", "client", "location", "way_of_winning", "floor_area_m2", "floors", "basement", "site_area_m2", "months", "start", "risk_drivers", "large_project", "sources", "missing"]].concat(result.projects.map(p => { const x = p.fields, g = p.g;
      return [g.grade, p.name, p.client, p.location, x.ACQ_TYPE, x.GFA, x.FL_ABV, x.FL_BLW, x.SITE_AREA, x.PLAN_DUR_MO, p.start, (g.drivers || []).join("; "), g.large ? "yes" : "", p.files.join("; "), (p.missing || []).join("; ")]; }));
    try { await downloads.save({ filename: `new-bid-list_${new Date().toISOString().slice(0, 10)}.csv`, data: rows.map(r => r.map(q).join(",")).join("\n") }); } catch (e) {}
  });
  // =====================================================================
  // Branch pipeline: every branch folder → month folders → files.
  // Facts pile up per project month by month; expected sales count in the
  // fiscal year (Apr–Mar) of completion; grades come from the Project 1 model.
  // =====================================================================
  const PIPE_DEMO = JSON.parse($("pipeData").textContent);
  const JAPAN = JSON.parse($("japanData").textContent);
  const BRANCHES = PIPE_DEMO.branches;           // [{key,name,jp,region}]
  const BKEY = Object.fromEntries(BRANCHES.map(b => [b.key, b]));
  const PIPE_ROOT_DEMO = { id: "1V3YTfux7aNWnIGSi43FAlYOWFm4pKSks", name: "HQ Branch Sales Folders (P2 demo)" };
  const GRADE_ORDER = ["won", "D", "C", "B", "A", "q"];
  const CHART_ORDER = ["won", "D", "C", "B", "A"];       // charts leave early leads out
  const GLABEL = { won: "Won", D: "D · lowest risk", C: "C", B: "B", A: "A · highest risk", q: "Early leads (too early to grade)" };
  const fyOf = ym => { if (!ym) return null; const [y, m] = ym.split("-").map(Number); return m >= 4 ? y : y - 1; };
  const bn = v => v == null ? "–" : (Math.round(v * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const monLabel = ym => { const [y, m] = ym.split("-").map(Number); return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1] + " " + y; };
  let PS = null;               // current pipeline state {source, months, targets, projects, ignored, lastRun}
  let pAsOf = null, pSel = null, pFilterFY = true, pRunning = false, pCtl = null;
  let PROOT = Object.assign({}, PIPE_ROOT_DEMO);

  // ---------- tabs ----------
  function showTab(which) {
    const pipe = which === "pipe";
    $("viewIntake").hidden = pipe; $("viewPipe").hidden = !pipe;
    $("tabIntake").classList.toggle("on", !pipe); $("tabPipe").classList.toggle("on", pipe);
    $("tabIntake").setAttribute("aria-selected", String(!pipe)); $("tabPipe").setAttribute("aria-selected", String(pipe));
    try { localStorage.setItem("bia.tab", which); } catch (e) {}
    if (pipe && !PS) loadSaved();
  }
  $("tabIntake").addEventListener("click", () => showTab("intake"));
  $("tabPipe").addEventListener("click", () => showTab("pipe"));
  try { if (localStorage.getItem("bia.tab") === "pipe") showTab("pipe"); } catch (e) {}

  // ---------- state helpers ----------
  // A project's view "as of" a month = its latest history entry at or before that month.
  function snap(p, asOf) {
    const h = (p.history || []).filter(x => x.month <= asOf);
    if (!h.length) return null;
    const last = h[h.length - 1];
    const latestMonth = PS.months[PS.months.length - 1];
    const status = (asOf === latestMonth && p.manual) ? p.manual : last.status;
    const s = Object.assign({}, last, { status, id: p.id, branch: p.branch, name: p.name, client: p.client, location: p.location, source: p.source, manual: p.manual, h, fy: fyOf(last.end) });
    if (status === "pipeline") {
      const f = Object.assign({}, last.fields || {}); f.REGION = f.REGION || (BKEY[p.branch] || {}).region;
      s.g = grade({ fields: f });
    }
    s.bucket = status === "won" ? "won" : status === "lost" ? "lost" : (s.g && s.g.grade !== "?" ? s.g.grade : "q");
    return s;
  }
  function views(asOf) { return PS.projects.map(p => snap(p, asOf)).filter(Boolean); }
  function sums(list, fy) {
    const o = { won: 0, A: 0, B: 0, C: 0, D: 0, q: 0, lost: 0, n: 0, noFY: 0 };
    list.forEach(v => { if (v.fy == null) { if (v.bucket !== "lost" && v.bucket !== "won") o.noFY++; return; } if (v.fy !== fy) return; o[v.bucket] += v.amount || 0; o.n++; });
    return o;
  }
  const tgtOf = (k, fy) => ((PS.targets || {})[k] || {})["FY" + fy] || 0;

  // ---------- render ----------
  function pRender() {
    const has = PS && PS.projects && PS.projects.length;
    $("pBody").hidden = !has; $("pEmpty").hidden = !!has; $("pClear").hidden = !(PS && PS.source === "db" && has) || pRunning;
    if (!has) return;
    if (!pAsOf || !PS.months.includes(pAsOf)) pAsOf = PS.months[PS.months.length - 1];
    $("pAsOf").innerHTML = PS.months.map(m => `<button type="button" data-m="${m}" class="${m === pAsOf ? "on" : ""}">${monLabel(m)}</button>`).join("");
    $("pAsOfNote").textContent = pAsOf === PS.months[PS.months.length - 1] ? "Latest. Click an earlier month to see how the pipeline grew." : "Showing what the agent knew at the end of this month.";
    const fy = +$("pFY").value, all = views(pAsOf);
    const tot = sums(all, fy), target = BRANCHES.reduce((s, b) => s + tgtOf(b.key, fy), 0), gap = Math.max(0, target - tot.won);
    const kp = [["", "Target", bn(target), `FY${fy}, all branches`], ["won", "Won", bn(tot.won), target ? `${Math.round(tot.won / target * 100)}% of target` : ""],
      ["gap", "Still needed", bn(gap), "target − won"], ["low", "Low-risk bids (C+D)", bn(tot.C + tot.D), gap ? `= ${Math.round((tot.C + tot.D) / gap * 100)}% of what is needed` : ""],
      ["high", "High-risk bids (A+B)", bn(tot.A + tot.B), "review before bidding"], ["", "Early leads", bn(tot.q), "budget known, size not yet: no grade"]];
    $("pKpis").innerHTML = kp.map(([c, k, v, s]) => `<div class="kpi ${c}"><span class="k">${k}</span><span class="v">¥${v}<small style="font-size:13px"> bn</small></span><span class="s">${esc(s)}</span></div>`).join("");
    const legHTML = `<span class="lgw"><i class="c-won"></i><b>Won</b> (secured)</span><span class="lgp">Not won yet, by risk:<i class="thin c-D"></i>D low<i class="thin c-C"></i>C<i class="thin c-B"></i>B<i class="thin c-A"></i>A high</span><span><i style="background:var(--ink);width:3px"></i>Target</span>`;
    $("pLegend").innerHTML = legHTML + `<span style="flex-basis:100%">Thick dark bar = already won. Thin colored line = still a bid, stacked from the lowest risk (D) to the highest (A). If the won bar plus the green and blue lines does not reach the target mark, the branch has to win riskier bids. Early leads (no grade yet) are not in the charts; see the Early leads card.</span>`;
    renderBars(all, fy); renderMap(all, fy); renderDetail(all, fy);
  }
  function pFills() { try { const fy = +$("pFY").value; return Object.fromEntries(branchSums(views(pAsOf), fy).map(r => [r.b.key, r.t ? r.s.won / r.t : 0])); } catch (e) { return {}; } }
  function branchSums(all, fy) { return BRANCHES.map(b => ({ b, s: sums(all.filter(v => v.branch === b.key), fy), t: tgtOf(b.key, fy) })); }
  function renderBars(all, fy) {
    const rows = branchSums(all, fy);
    const max = Math.max(1, ...rows.map(r => Math.max(r.t, CHART_ORDER.reduce((a, g) => a + r.s[g], 0))));
    $("pBars").innerHTML = rows.map(({ b, s, t }) => {
      let x = 0; const segs = CHART_ORDER.map(g => { const w = s[g] / max * 100; const el = w > 0 ? `<span class="seg2 c-${g}" style="left:${x}%;width:${w}%" title="${g === "won" ? "Won" : "Not won yet · " + GLABEL[g]}: ¥${bn(s[g])} bn"></span>` : ""; x += w; return el; }).join("");
      const w0 = s.won / max * 100, wp = x - w0;
      const pend = "";
      const short = t - s.won;
      return `<button type="button" class="brow${pSel === b.key ? " sel" : ""}" data-b="${b.key}"><span class="bn">${esc(b.name.replace(" Branch", ""))}<small>${esc(b.jp)}</small></span><span class="track">${segs}${pend}${t ? `<span class="tgt" style="left:calc(${t / max * 100}% - 1px)" title="Target ¥${bn(t)} bn"></span>` : ""}</span><span class="bv"><b>¥${bn(s.won)}</b> / ${bn(t)}<br>${short > 0 ? `<span class="short">−${bn(short)} to go</span>` : `<span class="ok">target met</span>`}</span></button>`;
    }).join("");
  }
  function arc(cx, cy, r, a0, a1) {
    const p = a => [cx + r * Math.sin(a * 2 * Math.PI), cy - r * Math.cos(a * 2 * Math.PI)];
    if (a1 - a0 >= 0.9999) a1 = a0 + 0.9999;
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${a1 - a0 > 0.5 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  const DISP = { tokyo: [-34, -30], yokohama: [-40, 30], chiba: [40, 18], hokuriku: [-30, -18], nagoya: [-6, 34], kansai: [-26, 30], hiroshima: [-6, -34], shikoku: [10, 30], kyushu: [0, 0], tohoku: [26, 0], hokkaido: [0, 0] };
  const LAND_DOTS = (JAPAN.dots || []).map(([x, y]) => `M${(x - 1.9).toFixed(1)},${y}a1.9,1.9 0 1,0 3.8,0a1.9,1.9 0 1,0 -3.8,0`).join("");
  function renderMap(all, fy) {
    const rows = branchSums(all, fy), maxT = Math.max(1, ...rows.map(r => r.t));
    const col = { won: "var(--won)", D: "var(--gD)", C: "var(--gC)", B: "var(--gB)", A: "var(--gA)", q: "var(--muted)" };
    let mk = "";
    rows.forEach(({ b, s, t }) => {
      const base = JAPAN.markers[b.key]; if (!base) return;
      const pl = (JAPAN.place || {})[b.key] || base, cx = pl[0], cy = pl[1], d = [cx - base[0], cy - base[1]];
      const r = 13 + 13 * Math.sqrt((t || 1) / maxT), denom = Math.max(t, CHART_ORDER.reduce((a, g) => a + s[g], 0)) || 1;
      let a = 0, arcs = "";
      CHART_ORDER.forEach(g => { const f = s[g] / denom; if (f > 0.002) { const gap = g === "won" ? 0 : 0.006; arcs += g === "won" ? `<path d="${arc(cx, cy, r, a, a + f)}" fill="none" stroke="${col.won}" stroke-width="11"/>` : `<path d="${arc(cx, cy, r, a + gap, a + f)}" fill="none" stroke="${col[g]}" stroke-width="4" stroke-linecap="butt"/>`; } a += f; });
      const pct = t ? Math.round(s.won / t * 100) : 0;
      const tick = t ? (() => { const f = Math.min(1, t / denom); const ang = f * 2 * Math.PI; return `<line x1="${(cx + (r - 6) * Math.sin(ang)).toFixed(1)}" y1="${(cy - (r - 6) * Math.cos(ang)).toFixed(1)}" x2="${(cx + (r + 6) * Math.sin(ang)).toFixed(1)}" y2="${(cy - (r + 6) * Math.cos(ang)).toFixed(1)}" stroke="var(--ink)" stroke-width="2.5"/>`; })() : "";
      const lead = (Math.abs(d[0]) + Math.abs(d[1]) > 20) ? `<line class="lead" x1="${base[0]}" y1="${base[1]}" x2="${cx}" y2="${cy}"/><circle cx="${base[0]}" cy="${base[1]}" r="2.5" fill="var(--muted)"/>` : "";
      const lx = cx + (b.key === "kyushu" || b.key === "hiroshima" || b.key === "yokohama" || b.key === "tokyo" ? 0 : 0), ly = cy + r + 15;
      mk += `<g class="mk${pSel === b.key ? " sel" : ""}" data-b="${b.key}" tabindex="0" role="button" aria-label="${esc(b.name)}: won ${pct}% of target">${lead}<circle class="ring-bg" cx="${cx}" cy="${cy}" r="${r + 5}"/>${arcs}${tick}<text x="${cx}" y="${cy + 4}" text-anchor="middle" class="pct">${pct}%</text><text x="${lx}" y="${ly}" text-anchor="middle">${esc(b.name.replace(" Branch", ""))}</text></g>`;
    });
    $("pMap").innerHTML = `<svg viewBox="-12 -6 ${JAPAN.w + 24} ${JAPAN.h + 12}" role="img" aria-label="Map of Japan with one ring per branch"><path class="dots" d="${LAND_DOTS}"/>${mk}</svg>`;
    $("pLegendMap").innerHTML = `<span class="lgw"><i class="c-won"></i><b>Won</b></span><span class="lgp">Not won yet:<i class="thin c-D"></i>D<i class="thin c-C"></i>C<i class="thin c-B"></i>B<i class="thin c-A"></i>A</span><span style="flex-basis:100%">Ring size = target size. Thick dark arc = won. Thin colored arcs = still a bid, from low risk (D) to high risk (A). The black tick marks 100% of target. The number is the share of target already won.</span>`;
  }
  function renderDetail(all, fy) {
    if (!pSel) pSel = BKEY.tokyo ? "tokyo" : branchSums(all, fy).sort((a, b) => (b.t - b.s.won) - (a.t - a.s.won))[0].b.key;   // open on Tokyo by default
    const b = BKEY[pSel], mine = all.filter(v => v.branch === pSel), s = sums(mine, fy), t = tgtOf(pSel, fy), gap = Math.max(0, t - s.won);
    const low = s.C + s.D, high = s.A + s.B;
    let verdict;
    if (!t) verdict = "No target set for this fiscal year.";
    else if (gap <= 0) verdict = `Target already met with won projects (¥${bn(s.won)} bn of ¥${bn(t)} bn).`;
    else if (low >= gap) verdict = `¥${bn(gap)} bn still needed. Low-risk bids (C+D) worth ¥${bn(low)} bn could close the whole gap: go after them.`;
    else if (low + high >= gap) verdict = `¥${bn(gap)} bn still needed. Low-risk bids cover only ¥${bn(low)} bn; reaching the target needs high-risk bids (A+B, ¥${bn(high)} bn). A management decision is needed.`;
    else verdict = `¥${bn(gap)} bn still needed, but all open bids together add up to only ¥${bn(low + high + s.q)} bn. New leads are needed to reach the target.`;
    const rowsAll = mine.slice().sort((a, c) => (a.bucket === "lost") - (c.bucket === "lost") || GRADE_ORDER.indexOf(a.bucket) - GRADE_ORDER.indexOf(c.bucket) || (c.amount || 0) - (a.amount || 0));
    const rows = pFilterFY ? rowsAll.filter(v => v.fy === fy || v.fy == null) : rowsAll;
    const latest = pAsOf === PS.months[PS.months.length - 1];
    const gcell = v => v.bucket === "won" ? `<span class="st won">Won</span>` : v.bucket === "lost" ? `<span class="st lost">Lost</span>` : v.bucket === "q" ? `<span class="g gq" title="Early lead: too early to grade. Missing: ${esc(((v.g && v.g.lacking) || []).map(k => LABELS[k] || k).join(", "))}">?</span>` : `<span class="g" style="--g:var(--g${v.bucket})">${v.bucket}</span>`;
    $("pDetail").innerHTML = `<div class="pdh"><h2>${esc(b.name)}<small>${esc(b.jp)} · FY${fy}</small></h2><span class="ftabs"><button type="button" class="btn ghost small" id="pF1"${pFilterFY ? ' style="border-color:var(--brand)"' : ""}>FY${fy} projects</button><button type="button" class="btn ghost small" id="pF2"${!pFilterFY ? ' style="border-color:var(--brand)"' : ""}>All projects</button></span></div>
      <div class="kpis">${[["", "Target", t], ["won", "Won", s.won], ["gap", "Still needed", gap], ["low", "Low-risk (C+D)", low], ["high", "High-risk (A+B)", high], ["", "Early leads", s.q]].map(([c, k, v]) => `<div class="kpi ${c}"><span class="k">${k}</span><span class="v">¥${bn(v)}</span></div>`).join("")}</div>
      <p class="verdict">${verdict}</p>
      <div class="tablewrap"><table class="ptbl"><thead><tr><th>Grade / status</th><th>Project</th><th>Expected sales</th><th>Completion</th><th class="hide-s">How the facts grew</th><th>Status</th></tr></thead><tbody>
      ${rows.map(v => `<tr class="${v.bucket === "lost" ? "lost" : ""}"><td>${gcell(v)}${v.g && v.g.large ? `<br><span class="tag large">large</span>` : ""}</td>
        <td><b>${esc(v.name)}</b><br><span class="note">${esc([v.client, v.location].filter(Boolean).join(" · "))}${v.source === "backlog" ? " · from backlog report" : ""}</span>${v.g && v.g.drivers && v.g.drivers.length ? `<br>${v.g.drivers.map(d => `<span class="tag drv">${esc(d)}</span>`).join("")}` : ""}</td>
        <td class="amt">¥${bn(v.amount)} bn</td><td class="amt">${v.end ? esc(monLabel(v.end)) + (v.endApprox ? " (approx.)" : "") : "–"}<br><span class="note">${v.fy ? "FY" + v.fy : "FY unknown"}</span></td>
        <td class="hide-s"><div class="tl">${v.h.map(x => `<div><b>${esc(monLabel(x.month).slice(0, 3))}</b>${esc(x.note || "")}</div>`).join("")}</div></td>
        <td>${latest ? `<select data-p="${esc(v.id)}" aria-label="Status of ${esc(v.name)}"><option value=""${!v.manual ? " selected" : ""}>Auto (${esc((v.h[v.h.length - 1] || {}).status || "")})</option><option value="pipeline"${v.manual === "pipeline" ? " selected" : ""}>Pipeline</option><option value="won"${v.manual === "won" ? " selected" : ""}>Won</option><option value="lost"${v.manual === "lost" ? " selected" : ""}>Lost</option></select>` : `<span class="note">${esc(v.status)}</span>`}</td></tr>`).join("") || `<tr><td colspan="6" class="note">No projects in FY${fy} yet.</td></tr>`}
      </tbody></table></div>
      <p class="note">“Auto” follows the files: Won or Lost only after a stamped form (S-21 award, S-22 lost bid). Change it by hand if needed${PS.source === "db" ? "; the change is saved for everyone" : "; in the prepared demo the change is not saved"}.</p>`;
    $("pF1").onclick = () => { pFilterFY = true; pRender(); }; $("pF2").onclick = () => { pFilterFY = false; pRender(); };
  }
  $("pFY").addEventListener("change", () => { pSel = null; pRender(); });
  $("pAsOf").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b) return; pAsOf = b.dataset.m; pRender(); });
  $("pBars").addEventListener("click", e => { const b = e.target.closest("[data-b]"); if (!b) return; pSel = b.dataset.b; pRender(); $("pDetail").scrollIntoView({ behavior: "smooth", block: "start" }); });
  const mapPick = e => { const g = e.target.closest("[data-b]"); if (!g) return; pSel = g.dataset.b; pRender(); };
  $("pMap").addEventListener("click", mapPick);
  $("pMap").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mapPick(e); } });
  $("pDetail").addEventListener("change", async e => {
    const s = e.target.closest("select[data-p]"); if (!s) return;
    const p = PS.projects.find(x => x.id === s.dataset.p); if (!p) return;
    p.manual = s.value || null; pRender();
    if (PS.source === "db") { try { await saveBranch(p.branch); pStatus(`Status of “${p.name}” saved.`); } catch (err) { pStatus("Could not save the change (view-only access?)."); } }
  });
  const pStatus = html => { $("pStatus").innerHTML = html; };
  const plog = (type, html, live) => { $("pLogPanel").hidden = false; document.querySelectorAll("#pLog li.live").forEach(li => li.classList.remove("live")); const li = document.createElement("li"); li.className = type + (live ? " live" : ""); li.innerHTML = `<i>${ICON[type] || "•"}</i><span>${html}</span>`; $("pLog").appendChild(li); $("pLog").scrollTop = 1e9; return li; };

  // ---------- prepared demo (replays the answer month by month; nothing saved) ----------
  $("pPrep").addEventListener("click", async () => {
    if (pRunning) return; pRunning = true; pBusy(true); $("pLog").innerHTML = "";
    PS = Object.assign(JSON.parse(JSON.stringify(PIPE_DEMO)), { source: "prepared" }); pSel = null;
    STG.open("pipe", $("stageHostP"), { phase: "Branch pipeline · prepared replay" }); STG.pipeSet(BRANCHES); BRANCHES.forEach(b => STG.pipeState(b.key, "queued"));
    plog("read", `<b>Prepared result</b> (replay, no Google Drive or Claude). ${BRANCHES.length} branch folders, ${PS.months.length} month folders each.`);
    plog("read", "Read the sales targets file (FY2027–FY2029).");
    const cnt = {}; DEMO_TREE.files.forEach(f => { const q = f.p.split("/"); if (q[0] !== "HQ" || q.length < 4) return; const b = branchOf(q[1]); if (b) cnt[b.key + "/" + q[2]] = (cnt[b.key + "/" + q[2]] || 0) + 1; });
    await sleep(500);
    for (const m of PS.months) {
      pAsOf = m; STG.ctr(`<b>${monLabel(m)}</b>`); let nm = 0;
      for (const b of BRANCHES) {
        const n = cnt[b.key + "/" + m] || 0; nm += n;
        STG.pipeState(b.key, "active", n); STG.cap(`${monLabel(m)} · ${b.name}: Claude is reading ${n} files…`);
        await sleep(240);
        const mine = PS.projects.filter(p => p.branch === b.key), born = mine.filter(p => p.history[0].month === m).length, upd = mine.filter(p => p.history.some(h => h.month === m) && p.history[0].month !== m).length;
        plog("merge", `${esc(b.name)} · ${monLabel(m)}: ${n} files → ${born} new, ${upd} updated.`);
        mine.forEach(p => p.history.filter(h => h.month === m && /Won|Lost|DRAFT/.test(h.note)).forEach(h => plog(/Lost/.test(h.note) ? "skip" : /DRAFT/.test(h.note) ? "warn" : "fill", `${esc(b.name)} · ${esc(p.name)}: ${esc(h.note)}`)));
        PS.ignored.filter(o => o.month === m && o.branch === b.key).forEach(o => plog("skip", `${esc(b.name)}: ignored ${esc(o.file)}: ${esc(o.reason)}`));
        STG.pipeState(b.key, "done", n);
      }
      pRender(); STG.pipeFills(pFills()); await sleep(350);
    }
    plog("grade", "Graded every project with enough facts and added up expected sales by fiscal year.");
    STG.pipeFills(pFills()); STG.done(`Done: ${PS.projects.length} projects. Rings show the share of each branch’s FY${$("pFY").value} target already won.`);
    pStatus(`Showing the <b>prepared demo answer</b> (not saved). Press <b>Run agent</b> to build the real, shared pipeline from Google Drive.`);
    pRunning = false; pBusy(false); pRender();
  });
  function pBusy(b) { $("pRun").disabled = b || !sample; $("pPrep").disabled = b; $("pStop").hidden = !b || !pCtl; $("pfChange").disabled = b; $("pClear").hidden = b || !(PS && PS.source === "db" && PS.projects.length); }

  // ---------- saved pipeline (shared db: one document per branch + one meta document) ----------
  async function pdb() { try { return window.claude && await window.claude.use("db"); } catch (e) { return null; } }
  async function loadSaved() {
    const d = await pdb(); if (!d) { PS = { source: "none", months: [], targets: {}, projects: [], ignored: [] }; pRender(); pStatus("The shared pipeline is not available in this view. You can still press <b>Show prepared result</b>."); return; }
    try {
      const [meta, br] = await Promise.all([d.doc("pipe/meta").get(), d.collection("pipe_branches").get()]);
      const m = meta.exists ? meta.data() : {};
      const projects = [], files = {};
      br.docs.forEach(x => { const v = x.data() || {}; (v.projects || []).forEach(p => projects.push(p)); Object.assign(files, v.files || {}); });
      PS = { source: "db", months: (m.months || []).slice().sort(), targets: m.targets || {}, projects, ignored: [], files, lastRun: m.lastRun || null, by: m.by || "" };
      if (m.rootId && !PROOT.custom) { /* keep the person's own folder choice */ }
      pRender();
      pStatus(projects.length ? `Shared pipeline: <b>${projects.length}</b> projects from <b>${Object.keys(files).length}</b> files. Last run ${m.lastRun ? new Date(m.lastRun).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "–"}.` : "The shared pipeline is empty. Press <b>Run agent</b> to build it.");
    } catch (e) { PS = { source: "db", months: [], targets: {}, projects: [], ignored: [], files: {} }; pRender(); pStatus("Could not load the shared pipeline."); }
    pBusy(false);
  }
  async function saveBranch(k) {
    const d = await pdb(); if (!d) throw new Error("no db");
    const projects = PS.projects.filter(p => p.branch === k), files = Object.fromEntries(Object.entries(PS.files || {}).filter(([, v]) => v.branch === k));
    await d.doc("pipe_branches/" + k).set({ projects, files, at: Date.now() });
  }
  // Demo baseline = the prepared answer for every demo file in the HQ folder (Sep – week 3 of Nov).
  // With it saved, a live Branch pipeline run reads only files added later (e.g. Tokyo's hand-off).
  async function seedBaseline() {
    const d = await pdb(); if (!d) return false;
    const files = {};
    DEMO_TREE.files.filter(f => f.p.startsWith("HQ/")).forEach(f => { const parts = f.p.split("/"); if (parts.length < 4) return; const b = branchOf(parts[1]); if (b) files["demo:" + f.p] = { name: parts[3], branch: b.key, month: parts[2], project: null, baseline: true }; });
    PS = { source: "db", months: PIPE_DEMO.months.slice(), targets: JSON.parse(JSON.stringify(PIPE_DEMO.targets)), projects: JSON.parse(JSON.stringify(PIPE_DEMO.projects)), ignored: [], files };
    await Promise.all(BRANCHES.map(b => saveBranch(b.key)));
    await d.doc("pipe/meta").set({ months: PS.months, targets: PS.targets, lastRun: Date.now(), rootId: PROOT.id, rootName: PROOT.name, baseline: true });
    return true;
  }
  async function saveMeta() { const d = await pdb(); if (!d) return; await d.doc("pipe/meta").set({ months: PS.months, targets: PS.targets, lastRun: Date.now(), rootId: PROOT.id, rootName: PROOT.name }); }
  $("pClear").addEventListener("click", async () => {
    const b = $("pClear"); if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Click again to delete the saved pipeline"; setTimeout(() => { delete b.dataset.c; b.textContent = "Reset saved pipeline"; }, 4000); return; }
    const d = await pdb(); if (!d) return;
    try { for (const bb of BRANCHES) await d.doc("pipe_branches/" + bb.key).delete(); await d.doc("pipe/meta").delete(); } catch (e) {}
    delete b.dataset.c; b.textContent = "Reset saved pipeline"; $("pLog").innerHTML = ""; $("pLogPanel").hidden = true; PS = null; await loadSaved();
  });

  // ---------- which root folder (saved per person) ----------
  function setPRoot(id, name, custom) {
    PROOT = { id, name: name || "Google Drive folder", custom: !!custom };
    $("pfName").innerHTML = `<a href="https://drive.google.com/drive/folders/${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc(PROOT.name)}</a>${id === PIPE_ROOT_DEMO.id ? ' <span class="note">(demo folder)</span>' : ""}`;
    $("pfReset").hidden = id === PIPE_ROOT_DEMO.id;
  }
  setPRoot(PIPE_ROOT_DEMO.id, PIPE_ROOT_DEMO.name);
  (async () => {
    try { const v = JSON.parse(localStorage.getItem("bia.proot") || "null"); if (v && v.id) setPRoot(v.id, v.name, true); } catch (e) {}
    try { const d = await prefsDoc(); if (d) { const s2 = await d.get(); const v = s2.exists ? s2.data() : null; if (v && v.pRootId) setPRoot(v.pRootId, v.pRootName, true); } } catch (e) {}
  })();
  async function savePRoot(id, name) {
    try { localStorage.setItem("bia.proot", JSON.stringify({ id, name })); } catch (e) {}
    try { const d = await prefsDoc(); if (d) { const s2 = await d.get(); await d.set(Object.assign({}, s2.exists ? s2.data() : {}, { pRootId: id, pRootName: name, at: Date.now() })); } } catch (e) {}
  }
  $("pfChange").addEventListener("click", () => { const e = $("pfEdit"); e.hidden = !e.hidden; $("pfChange").textContent = e.hidden ? "Change" : "Cancel"; $("pfNote").textContent = ""; if (!e.hidden) $("pfInput").focus(); });
  $("pfSave").addEventListener("click", async () => {
    const id = folderIdFrom($("pfInput").value);
    if (!id) { $("pfNote").textContent = "Paste a Google Drive folder link (drive.google.com/drive/folders/…) or its ID."; return; }
    $("pfSave").disabled = true; $("pfNote").textContent = "Checking the folder in Google Drive…";
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      const m = await call("get_file_metadata", { fileId: id, excludeContentSnippets: true });
      if (m.mimeType !== "application/vnd.google-apps.folder") $("pfNote").textContent = "That link is a file, not a folder.";
      else { setPRoot(id, m.title, true); await savePRoot(id, m.title); $("pfEdit").hidden = true; $("pfChange").textContent = "Change"; $("pfInput").value = ""; }
    } catch (e) { $("pfNote").textContent = e && e.code === "unavailable_here" ? "This view can’t use your Google Drive connection." : driveMsg(e); }
    $("pfSave").disabled = false;
  });
  $("pfReset").addEventListener("click", async () => { setPRoot(PIPE_ROOT_DEMO.id, PIPE_ROOT_DEMO.name); await savePRoot(PIPE_ROOT_DEMO.id, PIPE_ROOT_DEMO.name); $("pfEdit").hidden = true; $("pfChange").textContent = "Change"; });

  // ---------- live run ----------
  async function listChildren(id) {
    const out = []; let token = null;
    for (let k = 0; k < 20; k++) {
      const q = { query: `parentId = '${id}' and trashed = false`, excludeContentSnippets: true, pageSize: 100 }; if (token) q.pageToken = token;
      const p = await call("search_files", q);
      (p.files || []).forEach(f => { if (!out.some(o => o.id === f.id)) out.push({ id: f.id, name: f.title, mime: f.mimeType, url: f.viewUrl, created: f.createdTime }); });
      token = p.nextPageToken; if (!token || !(p.files || []).length) break;
    }
    return out;
  }
  const isFolder = f => f.mime === "application/vnd.google-apps.folder";
  function branchOf(name) { const n = name.toLowerCase(); return BRANCHES.find(b => n.includes(b.key) || n.includes(b.name.toLowerCase().replace(" branch", "")) || name.includes(b.jp.replace("支店", ""))); }
  function parseTargets(text) {
    const out = {}; const lines = text.split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith("#"));
    const head = (lines.shift() || "").split(",").map(s => s.trim());
    lines.forEach(l => { const c = l.split(",").map(s => s.trim()); const b = branchOf(c[0] || ""); if (!b) return; out[b.key] = {}; head.forEach((h, i) => { const m = h.match(/FY\s?(\d{4})/i); if (m && c[i] !== "" && !isNaN(+c[i])) out[b.key]["FY" + m[1]] = +c[i]; }); });
    return out;
  }
  const PROMPT = (b, known, filesTxt, imgNames) => `You are the pipeline agent for the ${b.name} of a Japanese general contractor (region: ${b.region}).
You keep one record per construction project and add new facts as new sales files arrive each month.

KNOWN PROJECTS (their current state, JSON):
${JSON.stringify(known)}

NEW FILES for this branch, oldest first. Each starts with its month folder and file name.${imgNames.length ? `\nScanned images attached, in this order: ${imgNames.join(" | ")}` : ""}
${filesTxt}

For EVERY new file decide one of:
(a) it updates a known project (same client and building, even if written differently or in Japanese) → use that project's id;
(b) it is a new project → id null;
(c) it is an order backlog report → one project per row, status "won", id null unless already known;
(d) it is not about any construction project → put it in "ignored" with a short reason.
Status rules (strict):
- "won" ONLY if a scanned Contract Award Notice (internal form S-21) carries a red approval stamp, or the project is a row of a backlog report.
- "lost" ONLY if a scanned Lost Bid Report (internal form S-22) carries a red stamp.
- A draft or unstamped form, or an email saying approval is pending, does NOT change the status; say so in "note".
- Otherwise "pipeline".
amount_bn = expected contract / sales amount in JPY billion (1 billion yen = 10億円); use the newest figure stated.
completion = YYYY-MM of planned completion; if only a year is known use YYYY-12 and completion_approx = true.
fields: only facts stated in the files (keep known facts unless a file corrects them; null if unknown). Allowed values:
SECTOR Private/Public (government, city, prefecture, public university = Public); ACQ_TYPE ${IN.ACQ_TYPE.join("/")} (open or price-based tender = Bid; design-build competition = Design-Build Bid; design-build negotiated / 設計施工・特命 = Design-Build Negotiated; negotiated / 特命 / no tender = Negotiated); USE_GROUP ${IN.USE_GROUP.join("/")}; STRUCT_MAIN S/RC/SRC/Mixed/Other; GFA m2; FL_ABV floors above ground; FL_BLW basement floors (0 only if the file says none); SITE_AREA m2; PLAN_DUR_MO months of construction.
Matching: the same client in the same city is usually the same project, even if the building is named differently (for example “Osaka hotel” and “Umeda hotel tower”), unless the files clearly describe two different buildings.
A file named like “…_BidIntake_…_summary.csv” is the branch's own checked list of the files next to it in the same month folder: use it to match those files to projects and to confirm facts, and never create a second project for a building that is already listed.
Return ONLY projects that are new or changed by these files.
Return JSON only, exactly this shape:
{"updates":[{"id":null,"name":"Client – building","client":"","location":"City","status":"pipeline","amount_bn":null,"completion":"YYYY-MM","completion_approx":false,"fields":{"SECTOR":null,"ACQ_TYPE":null,"USE_GROUP":null,"STRUCT_MAIN":null,"GFA":null,"FL_ABV":null,"FL_BLW":null,"SITE_AREA":null,"PLAN_DUR_MO":null},"files":["file names"],"note":"one short sentence: what changed"}],"ignored":[{"file":"","reason":""}]}`;
  $("pStop").addEventListener("click", () => pCtl && pCtl.abort());
  $("pRun").addEventListener("click", async () => {
    if (pRunning || !sample) return;
    pRunning = true; pCtl = new AbortController(); $("pLog").innerHTML = ""; pBusy(true);
    STG.open("pipe", $("stageHostP"), { phase: "Branch pipeline", cap: "Opening the head-office folder…" }); STG.pipeSet(BRANCHES);
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      if (!PS || PS.source !== "db") { PS = null; await loadSaved(); }
      if (PS.source !== "db") throw { code: "no_db" };
      STG.pipeFills(pFills());
      PS.files = PS.files || {};
      let li = plog("read", `Opening <b>${esc(PROOT.name)}</b>…`, true);
      const top = await listChildren(PROOT.id); li.classList.remove("live");
      const tfile = top.find(f => !isFolder(f) && /target/i.test(f.name));
      if (tfile) { const p = await call("download_file_content", { fileId: tfile.id }); const t = parseTargets(new TextDecoder().decode(b64ToBytes(p.content || ""))); if (Object.keys(t).length) { PS.targets = t; plog("read", `Read sales targets for ${Object.keys(t).length} branches from “${esc(tfile.name)}”.`); } }
      else plog("warn", "No sales targets file found in the folder; targets stay as they were.");
      const bfolders = top.filter(isFolder);
      const work = [], seen = new Set(Object.values(PS.files).map(v => `${v.branch}/${v.month}/${v.name}`));
      // list every branch and month folder in parallel (Drive listing is the slow part when nothing is new)
      const scans = await Promise.all(bfolders.map(async bf => {
        const b = branchOf(bf.name); if (!b) return { bf };
        const months = (await listChildren(bf.id)).filter(f => isFolder(f) && /^\d{4}-\d{2}$/.test(f.name.trim()));
        const lists = await Promise.all(months.map(mf => listChildren(mf.id).then(l => ({ mf, l }))));
        return { bf, b, months, lists };
      }));
      for (const { bf, b, months, lists } of scans) {
        if (!b) { plog("warn", `Skipped folder “${esc(bf.name)}”: not a known branch name.`); continue; }
        const fresh = [];
        for (const { mf, l } of lists) { l.filter(f => !isFolder(f)).forEach(f => { const m = mf.name.trim(); if (!PS.files[f.id] && !seen.has(`${b.key}/${m}/${f.name}`)) fresh.push(Object.assign(f, { driveId: f.id, month: m, kind: kindOf(f.name), ext: extOf(f.name) })); }); }
        fresh.sort((a, c) => (a.month + a.name).localeCompare(c.month + c.name));
        plog("read", `${esc(b.name)}: ${months.length} month folders, <b>${fresh.length}</b> new file${fresh.length === 1 ? "" : "s"}.`);
        STG.pipeState(b.key, fresh.length ? "queued" : "done", fresh.length); STG.cap(`Looking in ${b.name}: ${fresh.length} new file${fresh.length === 1 ? "" : "s"}.`);
        if (fresh.length) work.push({ b, fresh });
      }
      if (!work.length) { plog("grade", "No new files since the last run. The pipeline is up to date."); await saveMeta(); }
      const lim = await sample.limits().catch(() => null), maxImg = lim && lim.images ? lim.images.maxCount : 0;
      let done = 0;
      const runBranch = async ({ b, fresh }) => {
        const li2 = plog("merge", `${esc(b.name)}: reading ${fresh.length} files…`, true);
        STG.pipeState(b.key, "active"); STG.cap(`Claude is reading ${b.name}: ${fresh.length} files…`);
        await Promise.all(fresh.map(f => readOne(f).catch(() => { f.text = "(could not open this file)"; })));
        // one Claude call per month folder (oldest first), so facts pile up month by month;
        // a month is split further if it has more scans than one call can carry
        const groups = []; let g = [], ni = 0;
        fresh.forEach(f => { if (g.length && (g[0].month !== f.month || (f.img && maxImg && ni >= maxImg))) { groups.push(g); g = []; ni = 0; } g.push(f); if (f.img) ni++; });
        if (g.length) groups.push(g);
        for (const grp of groups) {
          const known = PS.projects.filter(p => p.branch === b.key).map(p => { const l = p.history[p.history.length - 1] || {}; return { id: p.id, name: p.name, client: p.client, location: p.location, status: p.manual || l.status, amount_bn: l.amount, completion: l.end, fields: l.fields }; });
          const imgs = grp.filter(f => f.img && maxImg), txt = grp.map(f => `=== ${f.month} / ${f.name} (${f.kind}) ===\n${f.img ? (maxImg ? "[scanned image attached]" : "[scanned image: this view cannot send images]") : f.text}`).join("\n\n");
          const res = await sample.json(PROMPT(b, known, txt, imgs.map(f => f.name)), Object.assign({ signal: pCtl.signal, modelTier: TIER() }, imgs.length ? { images: imgs.map(f => dataUrlToBlob(f.img)) } : {}));
          applyUpdates(b, grp, res || {});
          li2.querySelector("span").innerHTML = `${esc(b.name)}: ${esc(monLabel(grp[0].month))} done…`;
        }
        fresh.forEach(f => { if (!PS.files[f.id]) PS.files[f.id] = { name: f.name, branch: b.key, month: f.month, project: null }; });
        PS.months = Array.from(new Set(PS.months.concat(fresh.map(f => f.month)))).sort();
        await saveBranch(b.key);
        li2.classList.remove("live"); done++; pRender();
        STG.pipeState(b.key, "done"); STG.pipeFills(pFills()); STG.ctr(`<b>${done}</b> / ${work.length} branches`); STG.cap(`${b.name} done and saved.`);
      };
      for (let i = 0; i < work.length; i += 4) await Promise.all(work.slice(i, i + 4).map(runBranch));
      if (work.length) { await saveMeta(); plog("grade", `Done: ${done} branch${done === 1 ? "" : "es"} updated, graded with the Project 1 model, and saved for everyone.`); }
      pStatus(`Shared pipeline updated just now: <b>${PS.projects.length}</b> projects from <b>${Object.keys(PS.files).length}</b> files.`);
      STG.pipeFills(pFills()); STG.done(`Done: ${PS.projects.length} projects from ${Object.keys(PS.files).length} files. Rings show the share of each branch’s target already won.`);
    } catch (e) {
      const msg = e && e.code === "cancelled" ? "Stopped. Branches already finished are saved." : e && e.code === "unavailable_here" ? "This view can’t use Google Drive." : e && e.code === "no_db" ? "The shared pipeline can’t be saved in this view." : (e && e.code && /needs_reauth|server_not_connected|not_in_manifest|approval_required|consent_required|tool_error|selection_required|blocked_by_policy/.test(e.code)) ? driveMsg(e) : "The run failed. Try again, or use “Show prepared result”.";
      plog("skip", esc(msg) + (e && (e.code || e.message) ? ` <span class="note">[${esc(e.code || "")}${e.message ? ": " + esc(e.message) : ""}]</span>` : ""));
      STG.fail(msg);
    }
    pRunning = false; pCtl = null; pBusy(false); pRender();
  });
  function applyUpdates(b, grp, res) {
    const month = grp.reduce((m, f) => f.month > m ? f.month : m, "");
    const byName = Object.fromEntries(grp.map(f => [f.name, f]));
    (res.ignored || []).forEach(o => { plog("skip", `${esc(b.name)}: ignored ${esc(o.file)}: ${esc(o.reason || "")}`); const f = byName[o.file]; if (f) PS.files[f.id] = { name: f.name, branch: b.key, month: f.month, project: null, ignored: o.reason || "" }; });
    (res.updates || []).forEach(u => {
      const st = ["won", "lost", "pipeline"].includes(u.status) ? u.status : "pipeline";
      let p = u.id && PS.projects.find(x => x.id === u.id && x.branch === b.key);
      const prev = p ? (p.history[p.history.length - 1] || {}) : {};
      const fields = Object.assign({}, prev.fields || {});
      Object.entries(u.fields || {}).forEach(([k, v]) => { if (v != null && v !== "") fields[k] = v; });
      fields.REGION = b.region;
      const fm = (u.files || []).map(n => byName[n]).filter(Boolean).reduce((m, f) => f.month > m ? f.month : m, "") || month;
      const entry = { month: fm, status: st, amount: u.amount_bn != null ? +u.amount_bn : prev.amount ?? null, end: u.completion || prev.end || null, endApprox: !!u.completion_approx, fields, note: u.note || "", files: u.files || [] };
      if (!p) {
        p = { id: b.key + "-" + Math.random().toString(36).slice(2, 8), branch: b.key, name: u.name || "Unnamed project", client: u.client || "", location: u.location || "", source: /backlog/i.test((u.files || []).join(" ")) ? "backlog" : "lead", history: [] };
        PS.projects.push(p); plog("fill", `${esc(b.name)}: new project <b>${esc(p.name)}</b>${entry.amount != null ? ` (¥${bn(entry.amount)} bn)` : ""}.`);
      } else plog(st !== prev.status ? (st === "lost" ? "skip" : "fill") : "merge", `${esc(b.name)} · ${esc(p.name)}: ${esc(entry.note || "updated")}`);
      if (p.history.length && p.history[p.history.length - 1].month === fm) p.history[p.history.length - 1] = entry; else p.history.push(entry);
      p.history.sort((a, c) => a.month.localeCompare(c.month));
      (u.files || []).forEach(n => { const f = byName[n]; if (f) PS.files[f.id] = { name: f.name, branch: b.key, month: f.month, project: p.id }; });
    });
  }
  (async () => { await new Promise(r => setTimeout(r, 0)); pBusy(false); })();

  // =====================================================================
  // Weekly → monthly flow: the branch person runs Bid intake each week and
  // sends the files + the graded list to the head-office folder; head office
  // runs Branch pipeline once a month on everything that piled up.
  // =====================================================================
  let MYB = "tokyo", hoSent = false;
  function setMyBranch(k) {
    if (!BKEY[k]) return; MYB = k;
    $("myBranch").value = k; $("inboxTitle").textContent = `${BKEY[k].name} · sales inbox`;
    updateHandoff();
  }
  $("myBranch").innerHTML = BRANCHES.map(b => `<option value="${b.key}">${esc(b.name)} (${esc(b.jp)})</option>`).join("");
  setMyBranch("tokyo");
  (async () => {
    try { const v = localStorage.getItem("bia.branch"); if (v) setMyBranch(v); } catch (e) {}
    try { const d = await prefsDoc(); if (d) { const s2 = await d.get(); const v = s2.exists ? s2.data() : null; if (v && v.branch) setMyBranch(v.branch); } } catch (e) {}
  })();
  $("myBranch").addEventListener("change", async () => {
    setMyBranch($("myBranch").value);
    try { localStorage.setItem("bia.branch", MYB); } catch (e) {}
    try { const d = await prefsDoc(); if (d) { const s2 = await d.get(); await d.set(Object.assign({}, s2.exists ? s2.data() : {}, { branch: MYB, at: Date.now() })); } } catch (e) {}
  });

  // ---------- find or create a folder by name ----------
  const qs = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  async function findFolder(parentId, title) {
    const p = await call("search_files", { query: `parentId = '${parentId}' and title = '${qs(title)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, excludeContentSnippets: true });
    return ((p.files || [])[0] || {}).id || null;
  }
  async function folderIn(parentId, title) {
    const id = await findFolder(parentId, title); if (id) return id;
    const c = await call("create_file", Object.assign({ title, contentMimeType: "application/vnd.google-apps.folder" }, parentId && parentId !== "root" ? { parentId } : {}));
    return c.id;
  }

  // ---------- Bid intake → head office ----------
  function updateHandoff() {
    if (!$("hoNote")) return;
    const b = BKEY[MYB] || {}, n = files.length, months = Array.from(new Set(files.map(f => f.date.slice(0, 7)))).sort();
    const where = `HQ › ${b.name || "your branch"} › ${months.join(", ") || "this month"}`;
    if (source !== "drive") { $("hoSend").disabled = true; $("hoNote").innerHTML = `Sending works on files read from Google Drive. This run used the built-in demo copy, so nothing can be sent. Destination would be <b>${esc(where)}</b>.`; return; }
    $("hoSend").disabled = hoSent || !n || running;
    $("hoNote").innerHTML = hoSent ? $("hoNote").innerHTML : `Adds the <b>${n}</b> original files from this run and this graded list to <b>${esc(where)}</b> in “${esc(PROOT.name)}”. The monthly Branch pipeline reads them from there with the same model, so branch and head office see the same projects and grades.`;
  }
  function summaryCsv() {
    const q = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = [["grade", "project", "client", "location", "way_of_winning", "floor_area_m2", "floors", "months", "start", "completion", "amount_jpy_bn", "source_files"]];
    (result ? result.projects : []).forEach(p => { const x = p.fields || {}; rows.push([p.g.grade, p.name, p.client, p.location, x.ACQ_TYPE, x.GFA, x.FL_ABV, x.PLAN_DUR_MO, p.start, p.end, p.amount ?? p.amount_bn, (p.files || []).join("; ")]); });
    (result ? result.ignored || [] : []).forEach(o => rows.push(["ignored", "", "", "", "", "", "", "", "", "", "", `${o.file} (${o.reason || ""})`]));
    return `# Bid intake summary – ${BKEY[MYB].name} – checked by the branch on ${iso(new Date())}\n# The original files sit next to this file. Same model and rules as the head-office pipeline.\n` + rows.map(r => r.map(q).join(",")).join("\n") + "\n";
  }
  $("hoSend").addEventListener("click", async () => {
    if (hoSent || source !== "drive" || !files.length) return;
    $("hoSend").disabled = true; const b = BKEY[MYB];
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      $("hoNote").textContent = "Finding the head-office folder…";
      { const ms = Array.from(new Set(files.map(f => f.date.slice(0, 7)))).sort(); STG.open("send", $("stageHostI")); STG.sendOpen(`${b.name.toUpperCase()}\n${files.length} files + graded list`, `HQ › ${b.name.replace(" Branch", "")} › ${ms[ms.length - 1] || ""}\n${PROOT.name}`); }
      const top = await listChildren(PROOT.id);
      let bf = top.find(f => isFolder(f) && (branchOf(f.name) || {}).key === MYB);
      const bfId = bf ? bf.id : await folderIn(PROOT.id, `${String(BRANCHES.indexOf(b) + 1).padStart(2, "0")} ${b.name}`);
      const byMonth = {}; files.forEach(f => (byMonth[f.date.slice(0, 7)] = byMonth[f.date.slice(0, 7)] || []).push(f));
      let copied = 0, skipped = 0, lastMonthId = null, lastMonth = "";
      for (const m of Object.keys(byMonth).sort()) {
        const mId = await folderIn(bfId, m); lastMonthId = mId; lastMonth = m;
        const have = new Set((await listChildren(mId)).map(f => f.name));
        const todo = byMonth[m].filter(f => !have.has(f.name)); skipped += byMonth[m].length - todo.length;
        await Promise.all(todo.map((f, i) => sleep(i * 140).then(() => { $("hoNote").textContent = `Copying ${f.name}…`; STG.copy(f.name, f.kind); return call("copy_file", { fileId: f.driveId, parentId: mId, title: f.name }); }).then(() => { copied++; })));
      }
      const sumName = `${iso(new Date())}_BidIntake_${b.name.replace(/\s+/g, "-")}_summary_${new Date().toTimeString().slice(0, 5).replace(":", "")}.csv`;
      STG.copy(sumName, "csv", true);
      await call("create_file", { title: sumName, parentId: lastMonthId, textContent: summaryCsv(), contentMimeType: "text/csv", disableConversionToGoogleType: true });
      hoSent = true;
      $("hoNote").innerHTML = `Sent: <b>${copied}</b> files${skipped ? ` (${skipped} were already there)` : ""} and the graded list “${esc(sumName)}” → <a href="https://drive.google.com/drive/folders/${encodeURIComponent(lastMonthId)}" target="_blank" rel="noopener">HQ › ${esc(b.name)} › ${esc(lastMonth)}</a>. Head office will see them in the next Branch pipeline run.`;
      log("route", `Sent ${copied} files and the graded list to head office (${esc(b.name)} › ${esc(lastMonth)}).`);
      STG.done(`Sent: ${copied} files${skipped ? ` (${skipped} already there)` : ""} + the graded list → HQ › ${b.name} › ${lastMonth}.`);
    } catch (e) {
      $("hoNote").innerHTML = `Could not send: ${esc(e && e.code === "unavailable_here" ? "this view can’t use Google Drive." : driveMsg(e))}${e && (e.code || e.message) ? ` <span class="note">[${esc(e.code || "")}${e.message ? ": " + esc(e.message) : ""}]</span>` : ""}`;
      $("hoSend").disabled = false; STG.fail("Could not send. See the note below.");
    }
  });
  // a new run resets the hand-off
  ["runLive", "runPrepared", "checkFolder"].forEach(id => $(id).addEventListener("click", () => { hoSent = false; }, true));

  // ---------- one-click demo set-up in the viewer's own Drive ----------
  try { const dm = JSON.parse(localStorage.getItem("bia.demo") || "null"); if (dm && dm.hqId) { PIPE_ROOT_DEMO.id = dm.hqId; PIPE_ROOT_DEMO.name = dm.hqName; if (!PROOT.custom) setPRoot(dm.hqId, dm.hqName); } } catch (e) {}
  $("dsOpen").addEventListener("click", () => { $("dsPanel").hidden = false; $("dsPanel").scrollIntoView({ behavior: "smooth", block: "start" }); });
  $("dsClose").addEventListener("click", () => { $("dsPanel").hidden = true; });
  // Sync the demo folders with the built-in demo set. reset=true also removes
  // everything added after set-up (files sent by Bid intake, new month folders)
  // and clears the saved pipeline, so the next demo starts from the same point.
  async function demoSync(reset) {
    const btns = ["dsGo", "dsReset", "dsReset2"].map($).filter(Boolean); btns.forEach(x => x.disabled = true);
    $("dsPanel").hidden = false; $("dsBar").hidden = false; $("dsFill").style.width = "0%";
    const note = t => { $("dsNote").innerHTML = t; };
    try {
      if (!(await mcpReady)) throw { code: "unavailable_here" };
      let tops;
      const saved = (() => { try { return JSON.parse(localStorage.getItem("bia.demo") || "null"); } catch (e) { return null; } })();
      if (reset) {
        tops = { HQ: (saved && saved.hqId) || PIPE_ROOT_DEMO.id, INBOX: (saved && saved.inboxId) || DEMO_FOLDER.id };
      } else {
        let parent = "root";
        if ($("dsParent").value.trim()) { parent = folderIdFrom($("dsParent").value); if (!parent) { note("That is not a Google Drive folder link."); btns.forEach(x => x.disabled = false); return; } }
        note("Creating the folders…");
        tops = { HQ: await folderIn(parent, DEMO_TREE.hq), INBOX: await folderIn(parent, DEMO_TREE.inbox) };
      }
      const byDir = {};
      DEMO_TREE.files.forEach(f => { const parts = f.p.split("/"), dir = parts.slice(0, -1).join("/"); (byDir[dir] = byDir[dir] || []).push(Object.assign({ name: parts[parts.length - 1] }, f)); });
      const folderIds = {}, total = DEMO_TREE.files.length; let done = 0, made = 0, removed = 0;
      async function dirId(dir) {
        if (folderIds[dir]) return folderIds[dir];
        const parts = dir.split("/"); if (parts.length === 1) return (folderIds[dir] = tops[parts[0]]);
        const pid = await dirId(parts.slice(0, -1).join("/")); return (folderIds[dir] = await folderIn(pid, parts[parts.length - 1]));
      }
      const trash = async (f, why) => { await call("trash_file", { fileId: f.id }); removed++; note(`Removing ${esc(f.name)} (${why})…`); };
      if (reset) {
        // month folders that are not part of the demo set (e.g. created by a later hand-off)
        const known = new Set(Object.keys(byDir));
        for (const bf of (await listChildren(tops.HQ)).filter(isFolder)) {
          for (const mf of (await listChildren(bf.id)).filter(isFolder)) {
            if (!known.has(`HQ/${bf.name}/${mf.name}`)) { for (const f of await listChildren(mf.id)) await trash(f, "added after set-up"); await trash(mf, "folder added after set-up"); }
          }
        }
      }
      for (const dir of Object.keys(byDir).sort()) {
        const id = await dirId(dir), want = new Set(byDir[dir].map(f => f.name));
        const kids = await listChildren(id);
        if (reset) for (const f of kids) if (!isFolder(f) && !want.has(f.name)) await trash(f, "added after set-up");
        const have = new Set(kids.map(f => f.name));
        const todo = byDir[dir].filter(f => !have.has(f.name)); done += byDir[dir].length - todo.length;
        for (let i = 0; i < todo.length; i += 4) {
          await Promise.all(todo.slice(i, i + 4).map(async f => {
            const args = { title: f.name, parentId: id, contentMimeType: f.m, disableConversionToGoogleType: true };
            if (f.t != null) args.textContent = f.t; else args.base64Content = f.b;
            await call("create_file", args); made++; done++;
          }));
          note(`${done} / ${total} files · ${esc(dir.replace(/^INBOX/, "Tokyo inbox"))}`);
        }
        $("dsFill").style.width = `${Math.round(done / total * 100)}%`;
      }
      const hqName = DEMO_TREE.hq, inboxName = DEMO_TREE.inbox;
      const dm = { hqId: tops.HQ, hqName, inboxId: tops.INBOX, inboxName };
      try { localStorage.setItem("bia.demo", JSON.stringify(dm)); } catch (e) {}
      DEMO_FOLDER.id = dm.inboxId; DEMO_FOLDER.name = inboxName; PIPE_ROOT_DEMO.id = dm.hqId; PIPE_ROOT_DEMO.name = hqName;
      setFolder(dm.inboxId, inboxName); await saveFolderPref(dm.inboxId, inboxName);
      setPRoot(dm.hqId, hqName); await savePRoot(dm.hqId, hqName);
      setMyBranch("tokyo");
      if (!reset) { try { const d = await pdb(); const m = d && await d.doc("pipe/meta").get(); if (d && !m.exists) await seedBaseline(); } catch (e) {} PS = null; }
      if (reset) {
        // clear the saved (shared) pipeline and both screens
        let based = false; try { based = await seedBaseline(); } catch (e) {}
        PS = null; $("pLog").innerHTML = ""; $("pLogPanel").hidden = true; pStatus(""); if (!$("viewPipe").hidden) await loadSaved();
        closePreview(); files = []; checked = false; result = null; source = "drive"; hoSent = false;
        $("dPreset").value = "demo"; setPreset(); $("checkFolder").textContent = "Check folder"; $("useDemo").hidden = true;
        $("inboxSub").textContent = "Not checked yet. Choose the dates, then press Run agent, or check the folder first to look at the files.";
        $("instr").value = "Make this week’s new-bid list from our branch inbox."; $("trace").innerHTML = ""; $("stats").innerHTML = ""; $("tbody").innerHTML = "";
        resetRun(); setBusy(false); renderFiles();
      }
      $("dsFill").style.width = "100%";
      note(reset
        ? `Demo reset: removed <b>${removed}</b> item${removed === 1 ? "" : "s"} added after set-up${made ? `, restored ${made} missing file${made === 1 ? "" : "s"}` : ""}, and put the Branch pipeline back to the end of week 3 of November. Ready for the next demo.`
        : `Done: ${made} files created${total - made ? `, ${total - made} were already there` : ""}. Both tabs now use your folders: <a href="https://drive.google.com/drive/folders/${encodeURIComponent(dm.hqId)}" target="_blank" rel="noopener">${esc(hqName)}</a> and <a href="https://drive.google.com/drive/folders/${encodeURIComponent(dm.inboxId)}" target="_blank" rel="noopener">${esc(inboxName)}</a>.`);
    } catch (e) {
      note(`Stopped: ${esc(e && e.code === "unavailable_here" ? "this view can’t use Google Drive." : driveMsg(e))} Press the button again to continue; finished steps are skipped.${e && (e.code || e.message) ? ` <span class="note">[${esc(e.code || "")}${e.message ? ": " + esc(e.message) : ""}]</span>` : ""}`);
    }
    btns.forEach(x => x.disabled = false);
  }
  $("dsGo").addEventListener("click", () => demoSync(false));
  const confirmThen = (btn, label, fn) => btn.addEventListener("click", () => {
    if (btn.dataset.c !== "1") { btn.dataset.c = "1"; btn.textContent = "Click again to reset the demo"; setTimeout(() => { delete btn.dataset.c; btn.textContent = label; }, 4000); return; }
    delete btn.dataset.c; btn.textContent = label; fn();
  });
  confirmThen($("dsReset2"), "↺ Reset demo", () => demoSync(true));

})();

