(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const CFG = window.APP_CONFIG || {};
  const isMock = CFG.MODE === "mock";
  const MOCK_ITEMS = [{ code:"PREVIEW-TEST-001", name:"ตัวอย่างอะไหล่สำหรับทดสอบ", spec:"ข้อมูลจำลองเท่านั้น · ไม่บันทึกลงฐานข้อมูล" }];
  const SB = (CFG.SUPABASE_URL || "").replace(/\/+$/, ""), SBK = CFG.SUPABASE_KEY || "";
  const hasPublishableKey = !!SBK && !/^REPLACE_WITH_/i.test(SBK);
  const API = SB && hasPublishableKey ? SB : "";
  const PATH = (() => { try { return decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, "")); } catch { return ""; } })();
  const isAdmin = PATH.toLowerCase() === "admin";
  // The isolated mock preview must never expose admin CRUD controls.
  if (isMock && isAdmin) { document.body.textContent = "หน้า Admin ปิดใช้งานในโหมดทดสอบ"; return; }
  const isDirect = !!PATH && PATH !== "index.html" && !isAdmin;
  const linkFor = code => `${location.origin}/${encodeURIComponent(code)}`;
  function codeFromText(t) {
    t = String(t).trim();
    try { const u = new URL(t); const p = decodeURIComponent(u.pathname.replace(/^\/+|\/+$/g, "")); if (p) return p; } catch {}
    return t;
  }
  const S = { items:new Map(), logs:[], scanner:null, scanning:false, editing:null };
  const LS_NAME = "qrw.requester", LS_KEY = "qrw.key", LS_PROC = "qrw.procs", LS_ITEMS = "qrw.items";
  const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  let KEY = lsGet(LS_KEY);

  let tTimer;
  function toast(msg, isErr) {
    const t = $("#toast"); t.textContent = msg; t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(tTimer); tTimer = setTimeout(() => t.className = "toast" + (isErr ? " err" : ""), 2800);
  }
  let connOk = true;
  function setConn(ok, msg) {
    connOk = ok;
    $("#dbDot").className = "dot " + (ok ? "on" : "off");
    $("#dbText").textContent = ok ? "เชื่อมต่อแล้ว" : "เชื่อมต่อไม่ได้";
    $("#dbBanner").hidden = ok; if (!ok) $("#dbBanner").textContent = msg || "เชื่อมต่อฐานข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วรีเฟรชหน้า";
  }

  async function rpc(fn, args) {
    const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
      method: "POST", headers: { apikey: SBK, "Content-Type": "application/json" }, body: JSON.stringify(args || {})
    });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw new Error((j && j.message) || "api_error");
    return j;
  }
  function handleAdminErr(e) {
    if (String(e.message) === "unauthorized") { askKey("รหัส admin ไม่ถูกต้อง"); setConn(true); }
    else setConn(false);
  }
  async function loadItems() {
    try { const rows = await rpc("admin_items", { p_key: KEY }); S.items = new Map(rows.map(i => [i.code, i])); setConn(true); }
    catch (e) { handleAdminErr(e); }
    renderItems();
  }
  async function loadLogs() {
    try {
      const rows = await rpc("admin_logs", { p_key: KEY, p_limit: 5000 });
      S.logs = rows.map(l => ({ ...l, ts: Date.parse(l.created_at) })); setConn(true);
    } catch (e) { handleAdminErr(e); }
    renderHistory();
  }
  async function fetchItem(code) {
    if (isMock) return MOCK_ITEMS.find(i => i.code === code) || null;
    try { const it = await rpc("get_item", { p_code: code }); setConn(true); return it || null; }
    catch { setConn(false); return undefined; }
  }
  function cachedItem(code) { try { return (JSON.parse(lsGet(LS_ITEMS) || "{}"))[code] || null; } catch { return null; } }
  function cacheItem(item) {
    try { const m = JSON.parse(lsGet(LS_ITEMS) || "{}"); m[item.code] = { code:item.code, name:item.name, spec:item.spec }; lsSet(LS_ITEMS, JSON.stringify(m)); } catch {}
  }
  function uncacheItem(code) { try { const m = JSON.parse(lsGet(LS_ITEMS) || "{}"); delete m[code]; lsSet(LS_ITEMS, JSON.stringify(m)); } catch {} }
  function askKey(msg) {
    $("#keyBox").hidden = false;
    $("#keyMsg").textContent = msg || "";
    $("#keyInput").focus();
  }
  $("#keyForm").addEventListener("submit", e => {
    e.preventDefault(); KEY = $("#keyInput").value.trim(); if (!KEY) return;
    lsSet(LS_KEY, KEY); $("#keyBox").hidden = true; loadLogs(); loadItems();
  });

  document.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
  function showTab(name) {
    document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === name));
    ["scan","history","items"].forEach(n => $("#tab-" + n).hidden = n !== name);
    if (name !== "scan") stopCam();
    if (API && isAdmin && KEY && name === "history") loadLogs();
    if (API && isAdmin && KEY && name === "items") loadItems();
  }
  $("#refreshBtn").addEventListener("click", loadLogs);
  $("#itemsRefresh").addEventListener("click", loadItems);

  let libP;
  function loadScannerLib() {
    if (window.Html5Qrcode) return Promise.resolve(true);
    if (!libP) libP = new Promise(res => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js";
      s.onload = () => res(true); s.onerror = () => { libP = null; res(false); };
      document.head.appendChild(s);
    });
    return libP;
  }
  async function getScanner() {
    if (!(await loadScannerLib())) return null;
    if (!S.scanner) S.scanner = new Html5Qrcode("reader");
    return S.scanner;
  }
  async function stopCam() {
    if (S.scanning && S.scanner) { try { await S.scanner.stop(); } catch {} }
    S.scanning = false; $("#camBtn").textContent = "เปิดกล้องสแกน"; $("#idle").hidden = false;
  }
  $("#camBtn").addEventListener("click", async () => {
    if (S.scanning) return stopCam();
    const sc = await getScanner();
    if (!sc) return toast("โหลดตัวสแกนไม่สำเร็จ ใช้การพิมพ์รหัสแทน", true);
    $("#scanResult").innerHTML = "";
    try {
      $("#idle").hidden = true;
      await sc.start({ facingMode:"environment" }, { fps:10, qrbox:(w,h)=>{const s=Math.floor(Math.min(w,h)*0.7);return {width:s,height:s};} },
        text => { stopCam(); if (navigator.vibrate) navigator.vibrate(60); openCode(text); }, () => {});
      S.scanning = true; $("#camBtn").textContent = "ปิดกล้อง";
    } catch {
      $("#idle").hidden = false;
      toast("เปิดกล้องไม่ได้ อนุญาตการใช้กล้องในเบราว์เซอร์ หรือใช้ปุ่ม “ถ่ายรูป QR”", true);
    }
  });
  $("#photoBtn").addEventListener("click", () => $("#photoInput").click());
  $("#photoInput").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (!(await loadScannerLib())) return toast("โหลดตัวสแกนไม่สำเร็จ ใช้การพิมพ์รหัสแทน", true);
    await stopCam();
    try {
      const fr = new Html5Qrcode("fileReader");
      const text = await fr.scanFile(f, false);
      try { fr.clear(); } catch {}
      openCode(text);
    } catch { toast("อ่าน QR ในรูปไม่ได้ ถ่ายให้ใกล้และชัดขึ้น", true); }
  });
  $("#manualForm").addEventListener("submit", e => {
    e.preventDefault(); const v = $("#manualCode").value.trim(); if (v) openCode(v);
  });

  function scanNew() {
    document.body.classList.remove("direct");
    $("#scanResult").innerHTML = ""; $("#manualCode").value = "";
    window.scrollTo(0, 0);
    $("#camBtn").click();
  }
  let openSeq = 0;
  async function openCode(raw) {
    const code = codeFromText(raw);
    const seq = ++openSeq;
    if (isDirect) {
      document.body.classList.add("direct");
      try { history.replaceState(null, "", "/" + encodeURIComponent(code)); } catch {}
    }
    $("#manualCode").value = code;
    const box = $("#scanResult");
    let item = cachedItem(code);
    const notFound = () => {
      box.innerHTML = `<div class="notfound"><strong>ไม่พบรหัส <span style="font-family:var(--mono)">${esc(code)}</span></strong>
        <p class="hint" style="margin:6px 0 0">ของชิ้นนี้ยังไม่อยู่ในรายการ แจ้งผู้ดูแลให้เพิ่มรหัสนี้ก่อน</p>${isDirect ? `<div class="row" style="margin-top:12px"><button class="btn tapebtn" type="button" id="nfScan">สแกนชิ้นอื่น</button></div>` : ""}</div>`;
      if (isDirect) $("#nfScan").onclick = scanNew;
    };
    const setItemView = it => {
      $("#fName").textContent = it ? it.name : "กำลังโหลดข้อมูล…";
      $("#fName").style.opacity = it ? "1" : ".45";
      $("#fSpec").textContent = it && it.spec ? it.spec : "";
      $("#fSpec").hidden = !(it && it.spec);
      $("#wSave").disabled = !it; $("#wSave").textContent = it ? "บันทึกการเบิก" : "กำลังโหลดข้อมูล…";
    };
    box.innerHTML = `<div class="item">
      <div class="item-head"><div class="code">${esc(code)}</div>
        <div class="item-name" id="fName"></div>
        <div class="spec" id="fSpec" hidden></div></div>
      <form id="wForm" autocomplete="off">
        <div class="grid2">
          <div class="field"><label class="f" for="wQty">จำนวน</label><input class="qty" id="wQty" type="number" inputmode="decimal" min="0" step="any" required></div>
          <div class="field"><label class="f" for="wWho">ชื่อผู้เบิก</label><input id="wWho" required></div>
        </div>
        <div class="field"><label class="f" for="wProc">เบิกไปใช้ที่ (Process / Machine)</label><input id="wProc" list="procList" required></div>
        <datalist id="procList"></datalist>
        <div class="row"><button class="btn solid grow" type="submit" id="wSave">บันทึกการเบิก</button>
          <button class="btn quiet" type="button" id="wCancel">${isDirect ? "สแกนชิ้นอื่น" : "ยกเลิก"}</button></div>
      </form></div>`;
    setItemView(item);
    if (API || isMock) fetchItem(code).then(fresh => {
      if (seq !== openSeq || !$("#fName")) return;
      if (fresh) { item = fresh; cacheItem(fresh); setItemView(fresh); }
      else if (fresh === null && connOk) { uncacheItem(code); notFound(); }
      else if (!item) setItemView(null);
    });
    fillProcessList();
    $("#wWho").value = lsGet(LS_NAME);
    $("#wQty").focus();
    $("#wCancel").onclick = isDirect ? scanNew : () => { box.innerHTML = ""; $("#manualCode").value = ""; };
    $("#wForm").onsubmit = async e => {
      e.preventDefault();
      if (!item) return;
      const qty = Number($("#wQty").value), who = $("#wWho").value.trim(), proc = $("#wProc").value.trim();
      if (!(qty > 0)) return toast("ใส่จำนวนมากกว่า 0", true);
      if (!who || !proc) return toast("กรอกชื่อผู้เบิกและ Process", true);
      if (isMock) {
        lsSet(LS_NAME, who);
        const procs = [proc, ...recentProcs().filter(p => p !== proc)].slice(0, 20);
        lsSet(LS_PROC, JSON.stringify(procs));
        const log = { code:item.code, name:item.name, spec:item.spec, qty, requester:who, process:proc, ts:Date.now() };
        S.logs.unshift(log); renderHistory();
        toast("บันทึกตัวอย่างสำเร็จ (ข้อมูลจำลอง ไม่ส่งเข้าฐานข้อมูล)");
        box.innerHTML = `<div class="done"><strong>บันทึกตัวอย่างแล้ว</strong><p style="margin:6px 0 12px">${esc(item.name)} จำนวน ${esc(qty)} โดย ${esc(who)} ไปที่ ${esc(proc)}</p><p class="hint">ข้อมูลนี้อยู่ในหน่วยความจำของหน้านี้เท่านั้น ไม่ได้บันทึกลงฐานข้อมูล</p><div class="row"><button class="btn tapebtn grow" type="button" id="nextBtn">ทดสอบอีกชิ้น</button><button class="btn quiet" type="button" id="againBtn">ทดสอบชิ้นนี้อีก</button></div></div>`;
        $("#againBtn").onclick = () => openCode(item.code);
        $("#nextBtn").onclick = scanNew;
        return;
      }
      if (!API) return toast("ยังไม่ได้ตั้งค่าการเชื่อมต่อ บันทึกไม่ได้", true);
      $("#wSave").disabled = true; $("#wSave").textContent = "กำลังบันทึก…";
      try {
        await rpc("withdraw", { p_code:item.code, p_qty:qty, p_requester:who, p_process:proc });
        lsSet(LS_NAME, who);
        const procs = [proc, ...recentProcs().filter(p => p !== proc)].slice(0, 20);
        lsSet(LS_PROC, JSON.stringify(procs));
        toast(`บันทึกการเบิก ${item.name} ${qty} ชิ้นแล้ว`);
        if (isDirect) {
          box.innerHTML = `<div class="done"><strong>บันทึกการเบิกแล้ว</strong>
            <p style="margin:6px 0 12px">${esc(item.name)} จำนวน ${esc(qty)} โดย ${esc(who)} ไปที่ ${esc(proc)}</p>
            <div class="row"><button class="btn tapebtn grow" type="button" id="nextBtn">เบิกของชิ้นอื่น</button>
            <button class="btn quiet" type="button" id="againBtn">เบิกชิ้นนี้อีก</button></div></div>`;
          $("#againBtn").onclick = () => openCode(item.code);
          $("#nextBtn").onclick = scanNew;
        } else { box.innerHTML = ""; $("#manualCode").value = ""; }
      } catch (err) {
        if (String(err.message) === "item_not_found") { uncacheItem(item.code); toast("รหัสนี้ไม่มีในรายการแล้ว", true); }
        else toast("บันทึกไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง", true);
        $("#wSave").disabled = false; $("#wSave").textContent = "บันทึกการเบิก";
      }
    };
  }
  function recentProcs() { try { return JSON.parse(lsGet(LS_PROC) || "[]"); } catch { return []; } }
  function fillProcessList() {
    const dl = $("#procList"); if (!dl) return;
    dl.innerHTML = recentProcs().map(p => `<option value="${esc(p)}">`).join("");
  }

  const fmt = ts => {
    const d = new Date(ts); const p = n => String(n).padStart(2, "0");
    return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  function filteredLogs() {
    const q = $("#hSearch").value.trim().toLowerCase();
    const from = $("#hFrom").value ? new Date($("#hFrom").value + "T00:00:00").getTime() : -Infinity;
    const to = $("#hTo").value ? new Date($("#hTo").value + "T23:59:59.999").getTime() : Infinity;
    return S.logs.filter(l => l.ts >= from && l.ts <= to &&
      (!q || [l.code, l.name, l.requester, l.process].some(v => String(v || "").toLowerCase().includes(q))));
  }
  function renderHistory() {
    const rows = filteredLogs();
    $("#hCount").textContent = S.logs.length ? `แสดง ${rows.length} จาก ${S.logs.length} รายการล่าสุด` : "";
    $("#hBody").innerHTML = rows.length ? rows.map(l => `<tr>
      <td class="when">${esc(fmt(l.ts))}</td>
      <td>${esc(l.name)}<span class="sub" style="font-family:var(--mono)">${esc(l.code)}</span>${l.spec ? `<span class="sub">${esc(l.spec)}</span>` : ""}</td>
      <td class="num">${esc(l.qty)}</td><td>${esc(l.requester)}</td><td>${esc(l.process)}</td></tr>`).join("")
      : `<tr><td colspan="5" class="empty">${S.logs.length ? "ไม่มีรายการที่ตรงกับตัวกรอง" : "ยังไม่มีการเบิก"}</td></tr>`;
  }
  ["#hSearch","#hFrom","#hTo"].forEach(s => $(s).addEventListener("input", renderHistory));

  function download(filename, blob) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const csvCell = v => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; };
  $("#csvBtn").addEventListener("click", () => {
    const rows = filteredLogs();
    if (!rows.length) return toast("ไม่มีรายการให้ดาวน์โหลด", true);
    const lines = [["วันเวลา","รหัส","ชื่อของ","Spec","จำนวน","ผู้เบิก","Process"].join(",")]
      .concat(rows.map(l => [fmt(l.ts), l.code, l.name, l.spec, l.qty, l.requester, l.process].map(csvCell).join(",")));
    download(`withdrawals-${new Date().toISOString().slice(0,10)}.csv`, new Blob(["\ufeff" + lines.join("\r\n")], { type:"text/csv" }));
  });

  function qrCanvas(code, size) {
    if (!window.QRCode) return null;
    const tmp = document.createElement("div");
    new QRCode(tmp, { text: linkFor(code), width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
    return tmp.querySelector("canvas");
  }
  const qrCache = new Map();
  const qrThumb = code => { if (!qrCache.has(code)) { const c = qrCanvas(code, 160); qrCache.set(code, c ? c.toDataURL() : ""); } return qrCache.get(code); };
  function sortedItems() {
    return [...S.items.values()].sort((a,b) => String(a.code).localeCompare(String(b.code), undefined, { numeric:true }));
  }
  function renderItems() {
    const q = $("#iSearch").value.trim().toLowerCase();
    const all = sortedItems();
    const list = all.filter(i => !q || [i.code, i.name].some(v => String(v||"").toLowerCase().includes(q)));
    $("#iCount").textContent = all.length ? `${list.length} จาก ${all.length} ชิ้น` : "";
    $("#iList").innerHTML = list.length ? list.map(i => `<div class="irow" data-code="${esc(i.code)}">
      <img alt="QR ของ ${esc(i.code)}" src="${qrThumb(i.code)}">
      <div><div class="code">${esc(i.code)}</div><div class="nm">${esc(i.name)}</div>${i.spec ? `<div class="spec">${esc(i.spec)}</div>` : ""}</div>
      <div class="acts"><a class="btn small quiet" href="/${encodeURIComponent(i.code)}" target="_blank" style="text-decoration:none">เปิดฟอร์ม</a><button class="btn small quiet" data-act="png" type="button">ดาวน์โหลด QR</button><button class="btn small quiet" data-act="edit" type="button">แก้ไข</button><button class="btn small danger" data-act="del" type="button">ลบ</button></div></div>`).join("")
      : `<div class="empty">${all.length ? "ไม่พบของที่ค้นหา" : "ยังไม่มีของในรายการ เพิ่มชิ้นแรกด้วยฟอร์มด้านบน"}</div>`;
  }
  $("#iSearch").addEventListener("input", renderItems);
  $("#iList").addEventListener("click", async e => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const item = S.items.get(b.closest(".irow").dataset.code); if (!item) return;
    if (b.dataset.act === "edit") {
      S.editing = item.code; $("#iCode").value = item.code; $("#iCode").disabled = true;
      $("#iName").value = item.name || ""; $("#iSpec").value = item.spec || "";
      $("#itemFormTitle").textContent = "แก้ไขของ " + item.code; $("#itemCancel").hidden = false;
      $("#itemFormBox").scrollIntoView({ behavior:"smooth", block:"start" }); $("#iName").focus();
      return;
    }
    if (b.dataset.act === "del") {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "กดอีกครั้งเพื่อลบ"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "ลบ"; }, 3000); return; }
      try { await rpc("admin_delete_item", { p_key:KEY, p_code:item.code }); toast(`ลบ ${item.name} แล้ว`); loadItems(); }
      catch (err) { String(err.message) === "unauthorized" ? askKey("รหัส admin ไม่ถูกต้อง") : toast("ลบไม่สำเร็จ", true); }
      return;
    }
    const qc = qrCanvas(item.code, 480); if (!qc) return toast("สร้าง QR ไม่สำเร็จ", true);
    const c = document.createElement("canvas"); c.width = 560; c.height = 720;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(qc, 40, 30); g.fillStyle = "#15202B"; g.textAlign = "center";
    g.font = "600 40px 'IBM Plex Mono', monospace"; g.fillText(item.code, 280, 580);
    g.font = "600 30px 'IBM Plex Sans Thai', sans-serif";
    const nm = item.name; g.fillText(nm.length > 26 ? nm.slice(0, 25) + "…" : nm, 280, 640);
    c.toBlob(blob => download(`qr-${item.code.replace(/[^\w.-]/g, "_")}.png`, blob), "image/png");
  });
  function resetItemForm() {
    S.editing = null; $("#itemForm").reset(); $("#iCode").disabled = false;
    $("#itemFormTitle").textContent = "เพิ่มของ"; $("#itemCancel").hidden = true;
  }
  $("#itemCancel").addEventListener("click", resetItemForm);
  $("#itemForm").addEventListener("submit", async e => {
    e.preventDefault();
    const code = (S.editing || $("#iCode").value).trim(), name = $("#iName").value.trim(), spec = $("#iSpec").value.trim();
    if (!code || !name) return toast("กรอกรหัสและชื่อของ", true);
    if (code.includes("/")) return toast("รหัสห้ามมีเครื่องหมาย /", true);
    $("#itemSave").disabled = true;
    try {
      await rpc("admin_upsert_item", { p_key:KEY, p_code:code, p_name:name, p_spec:spec });
      toast(S.editing ? `แก้ไข ${code} แล้ว` : `เพิ่ม ${code} แล้ว`); resetItemForm(); loadItems();
    } catch (err) { String(err.message) === "unauthorized" ? askKey("รหัส admin ไม่ถูกต้อง") : toast("บันทึกไม่สำเร็จ", true); }
    $("#itemSave").disabled = false;
  });
  $("#bulkBtn").addEventListener("click", async () => {
    const rows = $("#bulkText").value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const tab = l.includes("\t"); const p = tab ? l.split("\t") : l.split(",");
      return { code:(p[0]||"").trim(), name:(p[1]||"").trim(), spec:p.slice(2).join(tab ? " " : ",").trim() };
    }).filter(r => r.code && r.name && !r.code.includes("/"));
    if (!rows.length) return toast("ไม่พบบรรทัดที่มีทั้งรหัสและชื่อ", true);
    const btn = $("#bulkBtn"); btn.disabled = true; let ok = 0;
    for (const r of rows) {
      btn.textContent = `กำลังนำเข้า ${ok + 1}/${rows.length}`;
      try { await rpc("admin_upsert_item", { p_key:KEY, p_code:r.code, p_name:r.name, p_spec:r.spec }); ok++; }
      catch (err) { toast(String(err.message) === "unauthorized" ? "รหัส admin ไม่ถูกต้อง" : "นำเข้าไม่สำเร็จบางรายการ", true); break; }
    }
    btn.disabled = false; btn.textContent = "นำเข้ารายการ";
    if (ok) { toast(`นำเข้า ${ok} รายการแล้ว`); if (ok === rows.length) $("#bulkText").value = ""; loadItems(); }
  });
  $("#labelsBtn").addEventListener("click", () => {
    const items = sortedItems(); if (!items.length) return toast("ยังไม่มีของในรายการ", true);
    const cards = items.map(i => { const c = qrCanvas(i.code, 240); return `<div class="l"><img src="${c ? c.toDataURL() : ""}"><div class="c">${esc(i.code)}</div><div class="n">${esc(i.name)}</div></div>`; }).join("");
    const w = window.open("", "_blank");
    if (!w) return toast("เบราว์เซอร์บล็อกหน้าต่างใหม่ อนุญาต pop-up แล้วลองอีกครั้ง", true);
    w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>ป้าย QR</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@600&family=IBM+Plex+Sans+Thai:wght@500&display=swap" rel="stylesheet">
<style>@page{size:A4;margin:10mm}body{margin:0;font-family:"IBM Plex Sans Thai",sans-serif;color:#15202B}
.g{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}.l{border:1px dashed #9aa6af;padding:3mm;text-align:center;break-inside:avoid}
.l img{width:100%;max-width:40mm}.c{font-family:"IBM Plex Mono",monospace;font-weight:600;font-size:11pt}.n{font-size:9pt;line-height:1.3}</style></head>
<body><div class="g">${cards}</div><script>window.onload=()=>setTimeout(()=>print(),400)<\/script></body></html>`);
    w.document.close();
  });

  if (isAdmin) {
    document.body.classList.add("admin");
    document.title = "เบิกของ · Admin";
    showTab("history");
  }
  if (isMock) {
    setConn(true);
    $("#dbText").textContent = "โหมดทดสอบ";
    $("#dbBanner").hidden = false;
    $("#dbBanner").textContent = "โหมดทดสอบ: ใช้ข้อมูลจำลองเท่านั้น การเบิกจะไม่ถูกส่งหรือบันทึกลงฐานข้อมูล";
    S.items = new Map(MOCK_ITEMS.map(i => [i.code, i]));
  }
  else if (!API) setConn(false, "ยังไม่ได้ตั้งค่าฐานข้อมูลใน config.js");
  else if (isAdmin) { if (KEY) loadItems(); else { askKey(); setConn(true); } }
  else if (isDirect) { document.body.classList.add("direct"); openCode(PATH); }
  else setTimeout(loadScannerLib, 800);
  renderItems(); renderHistory();
})();
