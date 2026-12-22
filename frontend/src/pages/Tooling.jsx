import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload } from "../api";
import { optimizeImageForUpload } from "../utils/imageUpload";
import { useAuth } from "../auth";
import { Alert, PageHeader, Pagination, formatDMY } from "../components/Common";
import BackupDownloadButton from "../components/BackupDownloadButton";
import "./ToolingMobile.css";

const empty = { name: "", equipment_number: "", detail: "", location: "", maker: "", quantity: 0, min_quantity: 0, order_quantity: 0, unit: "" };
export default function Tooling() {
  const auth = useAuth();
  const [items, setItems] = useState([]);
  const [suggestedEquipmentNumber, setSuggestedEquipmentNumber] = useState("");
  const [employees, setEmployees] = useState([]);
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState("items");
  const [itemQuery, setItemQuery] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const [historyFilter, setHistoryFilter] = useState("");
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [imageFile, setImageFile] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [withdrawItem, setWithdrawItem] = useState(null);
  const [qrItem, setQrItem] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [historyDeleteTarget, setHistoryDeleteTarget] = useState(null);
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [withdraw, setWithdraw] = useState({ quantity: 1, requester_id: "", reason: "LOST", vehicle_number: "", remark: "" });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setError("");
    const [itemsResult, historyResult, optionsResult] = await Promise.allSettled([
      apiGet("/tooling/items/", { forceRefresh: true }),
      apiGet("/tooling/history/", { forceRefresh: true }),
      apiGet("/options/")
    ]);
    const errors = [];
    if (itemsResult.status === "fulfilled") {
      setItems(itemsResult.value.results || []);
      setSuggestedEquipmentNumber(itemsResult.value.suggested_equipment_number || "");
    }
    else { setItems([]); errors.push("โหลดรายการ Tooling ไม่สำเร็จ: " + (itemsResult.reason?.message || "เกิดข้อผิดพลาด")); }
    if (historyResult.status === "fulfilled") setHistory(historyResult.value.results || []);
    else { setHistory([]); errors.push("โหลดประวัติ Tooling ไม่สำเร็จ: " + (historyResult.reason?.message || "เกิดข้อผิดพลาด")); }
    if (optionsResult.status === "fulfilled") setEmployees(optionsResult.value.employees || []);
    else { setEmployees([]); errors.push("โหลดรายชื่อพนักงานไม่สำเร็จ: " + (optionsResult.reason?.message || "เกิดข้อผิดพลาด")); }
    if (errors.length) setError(errors.join(" · "));
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!previewImage) return;
    const closeOnEscape = event => { if (event.key === "Escape") setPreviewImage(null); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewImage]);
  useEffect(() => {
    const targetId = new URLSearchParams(window.location.search).get("withdraw");
    if (!targetId || !items.length || withdrawItem) return;
    const target = items.find(item => item.id === targetId);
    if (target) {
      setTab("items");
      window.history.replaceState({}, "", window.location.pathname);
      if (!auth.can("can_withdraw_tooling")) {
        setError("คุณไม่มีสิทธิ์เบิก Tooling");
        return;
      }
      setWithdrawItem(target);
      setWithdraw({ quantity: 1, requester_id: auth.employee?.id || "", reason: "LOST", vehicle_number: "", remark: "" });
    }
  }, [items, auth.employee?.id, withdrawItem]);
  async function showQr(item) {
    const url = new URL("/tooling", window.location.origin);
    url.searchParams.set("withdraw", item.id);
    try {
      setQrDataUrl(await QRCode.toDataURL(url.toString(), { width: 320, margin: 2, errorCorrectionLevel: "M" }));
      setQrItem(item);
    } catch (e) { setError("สร้าง QR Code ไม่สำเร็จ: " + e.message); }
  }
  function downloadQr() {
    if (!qrDataUrl || !qrItem) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = "tooling-" + qrItem.name.replace(/[^a-z0-9ก-๙_-]+/gi, "-") + ".png";
    document.body.appendChild(link); link.click(); link.remove();
  }
  async function save(e) {
    e.preventDefault(); setBusy(true); setError("");
    let saved = null;
    try {
      saved = editing
        ? await apiPatch(`/tooling/items/${editing.id}/`, form)
        : await apiPost("/tooling/items/", form);
      if (imageFile) {
        const payload = new FormData();
        const optimizedImage = await optimizeImageForUpload(imageFile);
        payload.append("image", optimizedImage);
        await apiUpload(`/tooling/items/${saved.id}/image/`, payload);
      }
      setEditing(null); setForm(empty); setImageFile(null); setFormOpen(false);
      setSuccess(imageFile ? "บันทึกข้อมูลและรูปภาพ Tooling แล้ว" : "บันทึกข้อมูล Tooling แล้ว");
      await load();
    } catch (e) {
      if (saved && !editing) { setEditing(saved); setForm({...saved}); }
      setError(e.message);
    } finally { setBusy(false); }
  }
  async function submitWithdraw(e) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await apiPost(`/tooling/items/${withdrawItem.id}/withdraw/`, withdraw);
      setWithdrawItem(null); setWithdraw({ quantity: 1, requester_id: "", reason: "LOST", vehicle_number: "", remark: "" }); setSuccess("บันทึกการเบิกแล้ว"); await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function remove(item) {
    setRemoveTarget(item);
  }
  async function confirmDeleteHistory() {
    if (!historyDeleteTarget || !auth.can("can_delete_tooling_history")) return;
    setDeletingHistory(true); setError("");
    try { await apiDelete(`/tooling/history/${historyDeleteTarget.id}/`); setHistoryDeleteTarget(null); await load(); setSuccess("ลบประวัติ Tooling สำเร็จ"); }
    catch (e) { setError(e.message || "ลบประวัติไม่สำเร็จ"); }
    finally { setDeletingHistory(false); }
  }
  async function confirmRemove() {
    if (!removeTarget) return;
    try {
      await apiDelete(`/tooling/items/${removeTarget.id}/`);
      setRemoveTarget(null);
      setSuccess(`ปิดใช้งาน ${removeTarget.name} แล้ว`);
      await load();
    } catch (e) { setError(e.message); }
  }
  const shown = [...items].sort((a, b) => {
    const numberA = (a.equipment_number || "").trim();
    const numberB = (b.equipment_number || "").trim();
    if (!numberA && !numberB) return 0;
    if (!numberA) return 1;
    if (!numberB) return -1;
    return numberA.localeCompare(numberB, undefined, { numeric: true, sensitivity: "base" });
  }).filter(x => !itemQuery || `${x.name} ${x.equipment_number || ""} ${x.detail} ${x.location || ""} ${x.maker}`.toLowerCase().includes(itemQuery.toLowerCase()));
  const totalPages = Math.max(1, Math.ceil(shown.length / pageSize));
  const pageShown = shown.slice((page - 1) * pageSize, page * pageSize);
  const firstRow = shown.length ? (page - 1) * pageSize + 1 : 0;
  const lastRow = Math.min(page * pageSize, shown.length);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  return <div className="tooling-page">
    <PageHeader title="Tooling" subtitle="รายการอุปกรณ์ที่มีสต็อกและสามารถเบิกตัดจำนวนได้" actions={<><BackupDownloadButton type="tooling" />{auth.can("can_view_parts") && auth.can("can_view_tooling") && auth.can("can_view_tools") && <BackupDownloadButton type="images" />}{auth.can("can_add_tooling") && <button className="btn primary" onClick={() => {setEditing(null);setForm(empty);setImageFile(null);setFormOpen(true);setTab("items");}}>+ เพิ่มอุปกรณ์</button>}</>} />
    <Alert>{error}</Alert><Alert type="success">{success}</Alert>
    <div className="toolbar" style={{marginBottom:16}}>
      <button className={tab==="items"?"btn primary":"btn ghost"} onClick={()=>setTab("items")}>รายการอุปกรณ์ ({items.length})</button>
      <button className={tab==="history"?"btn primary":"btn ghost"} onClick={()=>setTab("history")}>ประวัติการรับ-เบิก ({history.length})</button>
      {tab==="items" && <input className="search-input" placeholder="ค้นหาอุปกรณ์..." value={itemQuery} onChange={e=>{setItemQuery(e.target.value);setPage(1);}} />}
    </div>
    {tab==="items" ? <>
      <div className="tooling-pagination-bar" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",margin:"4px 0 12px"}}>
        <small>{shown.length ? `แสดง ${firstRow}-${lastRow} จาก ${shown.length} รายการ` : "ไม่พบรายการ"}</small>
        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      </div>
      {(editing || formOpen) && <section className="panel"><h3>{editing?"แก้ไขอุปกรณ์":"เพิ่มอุปกรณ์"}</h3><form onSubmit={save} className="form-grid">
        <label className="field"><span>ชื่ออุปกรณ์ *</span><input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
        <label className="field"><span>หมายเลขอุปกรณ์</span><input value={form.equipment_number || ""} placeholder={!editing ? (suggestedEquipmentNumber || "ไม่มีหมายเลขถัดไป") : ""} onChange={e=>setForm({...form,equipment_number:e.target.value.toUpperCase()})} maxLength={10} /></label>
        <label className="field"><span>Location</span><input value={form.location || ""} onChange={e=>setForm({...form,location:e.target.value})}/></label>
        <label className="field"><span>Maker</span><input value={form.maker} onChange={e=>setForm({...form,maker:e.target.value})}/></label>
        <label className="field span2"><span>Model</span><input value={form.detail} onChange={e=>setForm({...form,detail:e.target.value})}/></label>
        <div className="field span2"><span>รูปภาพอุปกรณ์</span>
          {editing?.image_url && !imageFile && <img src={editing.image_url} alt={editing.name} style={{width:112,height:84,objectFit:"contain",border:"1px solid var(--border,#e2e8f0)",borderRadius:8,background:"#fff",marginBottom:8}} />}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" onChange={e=>setImageFile(e.target.files?.[0] || null)} />
          <small>รองรับ JPG, PNG, WEBP, GIF, HEIC ขนาดไม่เกิน 10 MB รูปจะถูกปรับขนาดก่อนจัดเก็บ</small>
          {imageFile && <small>ไฟล์ที่เลือก: {imageFile.name}</small>}
        </div>
        <label className="field"><span>จำนวนคงเหลือ</span><input type="number" min="0" required value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})}/></label>
        <label className="field"><span>จำนวนขั้นต่ำ (Min)</span><input type="number" min="0" required value={form.min_quantity} onChange={e=>setForm({...form,min_quantity:e.target.value})}/></label>
        <label className="field"><span>จำนวนที่ต้องสั่ง</span><input type="number" min="0" step="1" required value={form.order_quantity ?? 0} onChange={e=>setForm({...form,order_quantity:e.target.value})}/></label>
        <label className="field"><span>หน่วย</span><input value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}/></label>
        <div className="field"><span>&nbsp;</span><div><button className="btn primary" disabled={busy}>{busy?"กำลังบันทึก...":"บันทึก"}</button> <button type="button" className="btn ghost" onClick={()=>{setEditing(null);setForm(empty);setImageFile(null);setFormOpen(false)}}>ยกเลิก</button></div></div>
      </form></section>}
      <section className="panel tooling-items-panel"><div className="table-wrap tooling-items-table-wrap"><table><thead><tr><th>รูปภาพ</th><th>หมายเลขอุปกรณ์</th><th>ชื่ออุปกรณ์</th><th>Model</th><th>Location</th><th>Maker</th><th>คงเหลือ</th><th>Min</th><th>จำนวนที่ต้องสั่ง</th><th>หน่วย</th><th>QR / จัดการ</th></tr></thead><tbody>
        {pageShown.map(x=><tr key={x.id}><td style={{width:76}}>{x.image_url ? <button type="button" aria-label={`ขยายรูปภาพ ${x.name}`} title="คลิกเพื่อขยายรูปภาพ" onClick={()=>setPreviewImage({url:x.image_url,name:x.name})} style={{display:"block",padding:0,border:0,background:"transparent",cursor:"zoom-in"}}><img src={x.image_url} alt={x.name} loading="lazy" style={{display:"block",width:56,height:44,objectFit:"contain",borderRadius:6,background:"#fff"}} /></button> : <span aria-label="ไม่มีรูปภาพ" title="ไม่มีรูปภาพ" style={{display:"grid",placeItems:"center",width:56,height:44,border:"1px solid var(--border,#e2e8f0)",borderRadius:6,background:"#f8fafc",color:"#94a3b8"}}><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4-9-4Z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/><path d="m7.5 5 9 4"/></svg></span>}</td><td>{x.equipment_number||"-"}</td><td><b>{x.name}</b></td><td>{x.detail||"-"}</td><td>{x.location||"-"}</td><td>{x.maker||"-"}</td><td className={x.low_stock?"text-danger":""}><b>{x.quantity}</b></td><td>{x.min_quantity}</td><td>{x.order_quantity ?? 0}</td><td>{x.unit||"-"}</td><td><div className="toolbar"><button className="btn ghost" onClick={()=>showQr(x)}>QR</button>{auth.can("can_withdraw_tooling")&&<button className="btn primary" onClick={()=>{setWithdrawItem(x);setWithdraw({quantity:1,requester_id:auth.employee?.id||"",reason:"LOST",vehicle_number:"",remark:""})}}>เบิก</button>}{auth.can("can_edit_tooling")&&<button className="btn ghost" onClick={()=>{setEditing(x);setForm({...x});setImageFile(null);setFormOpen(true);}}>แก้ไข</button>}{auth.can("can_delete_tooling")&&<button className="btn ghost" onClick={()=>remove(x)}>ปิดใช้งาน</button>}</div></td></tr>)}
        {!shown.length&&<tr><td colSpan="11">ไม่พบรายการ Tooling</td></tr>}
      </tbody></table></div>
      <div className="tooling-mobile-cards">
        {pageShown.map(x => <article className="tooling-mobile-card" key={x.id}>
          <div className="tooling-mobile-card-head">
            {x.image_url
              ? <button type="button" className="tooling-mobile-image-button" aria-label={`ขยายรูปภาพ ${x.name}`} onClick={()=>setPreviewImage({url:x.image_url,name:x.name})}><img src={x.image_url} alt={x.name} loading="lazy" /></button>
              : <span className="tooling-mobile-image-placeholder" aria-label="ไม่มีรูปภาพ" title="ไม่มีรูปภาพ"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4-9-4Z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/><path d="m7.5 5 9 4"/></svg></span>}
            <div className="tooling-mobile-card-title"><span className="tooling-mobile-equipment-number">{x.equipment_number || "ไม่มีหมายเลข"}</span><strong>{x.name}</strong><span className="tooling-mobile-model">Model: {x.detail || "-"}</span></div>
          </div>
          <div className="tooling-mobile-card-details">
            <div><span>Location</span><b>{x.location || "-"}</b></div>
            <div><span>Maker</span><b>{x.maker || "-"}</b></div>
            <div><span>คงเหลือ</span><b className={x.low_stock ? "text-danger" : ""}>{x.quantity} {x.unit || ""}</b></div>
            <div><span>Min</span><b>{x.min_quantity}</b></div>
            <div><span>จำนวนที่ต้องสั่ง</span><b>{x.order_quantity ?? 0} {x.unit || ""}</b></div>
          </div>
          <div className="tooling-mobile-card-actions">
            <button className="btn ghost" onClick={()=>showQr(x)}>QR</button>
            {auth.can("can_withdraw_tooling") && <button className="btn primary" onClick={()=>{setWithdrawItem(x);setWithdraw({quantity:1,requester_id:auth.employee?.id||"",reason:"LOST",vehicle_number:"",remark:""})}}>เบิก</button>}
            {auth.can("can_edit_tooling") && <button className="btn ghost" onClick={()=>{setEditing(x);setForm({...x});setImageFile(null);setFormOpen(true);}}>แก้ไข</button>}
            {auth.can("can_delete_tooling") && <button className="btn ghost" onClick={()=>remove(x)}>ปิดใช้งาน</button>}
          </div>
        </article>)}
        {!shown.length && <div className="tooling-mobile-empty">ไม่พบรายการ Tooling</div>}
      </div>
      </section>
    </> : <section className="panel"><div className="toolbar"><button className={historyFilter===""?"btn primary":"btn ghost"} onClick={()=>setHistoryFilter("")}>ทั้งหมด</button><button className={historyFilter==="RECEIVED"?"btn primary":"btn ghost"} onClick={()=>setHistoryFilter("RECEIVED")}>รับเข้า</button><button className={historyFilter==="LOST"?"btn primary":"btn ghost"} onClick={()=>setHistoryFilter("LOST")}>เบิก: หาย</button><button className={historyFilter==="DAMAGED"?"btn primary":"btn ghost"} onClick={()=>setHistoryFilter("DAMAGED")}>เบิก: ชำรุด</button></div><div className="table-wrap"><table><thead><tr><th>วันที่</th><th>ประเภท</th><th>หมายเลขอุปกรณ์</th><th>อุปกรณ์</th><th>Detail</th><th>จำนวน</th><th>ผู้เบิก / ผู้สั่ง</th><th>ผู้ทำรายการ</th><th>เบอร์รถเครื่องมือ</th><th>Order / เหตุผล</th><th>หมายเหตุ</th>{auth.can("can_delete_tooling_history") && <th>จัดการ</th>}</tr></thead><tbody>{history.filter(x=>!historyFilter||(historyFilter==="RECEIVED"?x.transaction_type==="IN":x.reason===historyFilter)).map(x=><tr key={x.id}><td>{formatDMY(x.created_at,true)}</td><td><b style={{color:x.transaction_type==="IN"?"#15803d":"#334155"}}>{x.transaction_label||"เบิก"}</b></td><td>{x.equipment_number||"-"}</td><td>{x.item_name}</td><td>{x.detail||"-"}</td><td>{x.quantity}</td><td>{x.requester_name||"-"}</td><td>{x.created_by_name||"-"}</td><td>{x.vehicle_number ?? "-"}</td><td>{x.order_number||x.reason_label}</td><td>{x.remark||"-"}</td>{auth.can("can_delete_tooling_history") && <td>{x.source==="WITHDRAWAL" && <button className="btn ghost" style={{color:"#be344b"}} onClick={()=>setHistoryDeleteTarget(x)}>ลบ</button>}</td>}</tr>)}{!history.filter(x=>!historyFilter||(historyFilter==="RECEIVED"?x.transaction_type==="IN":x.reason===historyFilter)).length&&<tr><td colSpan={auth.can("can_delete_tooling_history")?"12":"11"}>ยังไม่มีประวัติการรับ-เบิก</td></tr>}</tbody></table></div></section>}
    {previewImage && <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setPreviewImage(null); }} style={{zIndex:1200}}><section className="modal" role="dialog" aria-modal="true" aria-label={`รูปภาพ ${previewImage.name}`} style={{width:"min(94vw,1000px)",maxWidth:"1000px",padding:16}}><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:12}}><h3 style={{margin:0}}>{previewImage.name}</h3><button type="button" className="btn ghost" aria-label="ปิดรูปภาพ" onClick={()=>setPreviewImage(null)}>ปิด ✕</button></div><img src={previewImage.url} alt={previewImage.name} style={{display:"block",width:"100%",height:"min(78vh,760px)",objectFit:"contain",background:"#f8fafc",borderRadius:8}} /></section></div>}\n    {historyDeleteTarget && <div className="modal-backdrop" role="presentation"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="tooling-history-delete-title"><h3 id="tooling-history-delete-title">ยืนยันลบประวัติการเบิก Tooling</h3><p>ต้องการลบประวัติการเบิก {historyDeleteTarget.item_name} จำนวน {historyDeleteTarget.quantity} รายการนี้ใช่หรือไม่?</p><p style={{color:"var(--muted,#64748b)"}}>ยอดคงเหลือจะถูกปรับกลับตามรายการที่ลบ</p><div className="toolbar" style={{justifyContent:"flex-end",marginTop:20}}><button className="btn ghost" disabled={deletingHistory} onClick={()=>setHistoryDeleteTarget(null)}>ยกเลิก</button><button className="btn danger" disabled={deletingHistory} onClick={confirmDeleteHistory}>{deletingHistory?"กำลังลบ...":"ยืนยันลบ"}</button></div></section></div>}
    {removeTarget && <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setRemoveTarget(null); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="tooling-remove-title">
      <div style={{width:46,height:46,borderRadius:14,display:"grid",placeItems:"center",background:"#fff1f2",color:"#be123c",fontSize:22,marginBottom:14}} aria-hidden="true">!</div>
      <h3 id="tooling-remove-title">ยืนยันปิดใช้งานอุปกรณ์</h3>
      <p style={{color:"var(--muted,#64748b)",lineHeight:1.7}}>ต้องการปิดใช้งาน <strong>{removeTarget.name}</strong> ใช่หรือไม่? รายการจะไม่สามารถใช้งานต่อได้ แต่ประวัติเดิมจะยังคงอยู่</p>
      <div className="toolbar" style={{justifyContent:"flex-end",marginTop:20}}><button type="button" className="btn ghost" onClick={()=>setRemoveTarget(null)}>ยกเลิก</button><button type="button" className="btn danger" onClick={confirmRemove}>ยืนยันปิดใช้งาน</button></div>
    </section></div>}
    {qrItem && <div className="modal-backdrop" role="presentation"><section className="modal" role="dialog" aria-modal="true"><h3>QR เบิก {qrItem.name}</h3><p>สแกน QR เพื่อเปิดหน้า Tooling และเลือกอุปกรณ์นี้สำหรับเบิก (ต้องเข้าสู่ระบบก่อน)</p>{qrDataUrl && <img src={qrDataUrl} alt={"QR Code " + qrItem.name} style={{display:"block",width:240,maxWidth:"100%",height:"auto",margin:"16px auto"}}/>}<div className="toolbar"><button className="btn primary" onClick={downloadQr}>ดาวน์โหลด QR</button><button className="btn ghost" onClick={()=>{setQrItem(null);setQrDataUrl("");}}>ปิด</button></div></section></div>}
    {withdrawItem && <div className="modal-backdrop" role="presentation"><section className="modal" role="dialog" aria-modal="true"><h3>เบิก {withdrawItem.name}</h3><form onSubmit={submitWithdraw} className="form-grid">
      <label className="field"><span>จำนวนที่เบิก *</span><input type="number" min="1" max={withdrawItem.quantity} required value={withdraw.quantity} onChange={e=>setWithdraw({...withdraw,quantity:e.target.value})}/><small>คงเหลือ {withdrawItem.quantity} {withdrawItem.unit}</small></label>
      <label className="field"><span>ผู้เบิก *</span><select required value={withdraw.requester_id} onChange={e=>setWithdraw({...withdraw,requester_id:e.target.value})}><option value="">เลือกพนักงาน</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
      <label className="field"><span>เบอร์รถเครื่องมือ *</span><select required value={withdraw.vehicle_number} onChange={e=>setWithdraw({...withdraw,vehicle_number:e.target.value})}><option value="">เลือกเบอร์รถเครื่องมือ</option>{Array.from({length:13},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}</select></label>
      <label className="field"><span>เหตุผล *</span><select required value={withdraw.reason} onChange={e=>setWithdraw({...withdraw,reason:e.target.value})}><option value="LOST">หาย</option><option value="DAMAGED">ชำรุด</option></select></label>
      <label className="field span2"><span>Remark</span><textarea value={withdraw.remark} onChange={e=>setWithdraw({...withdraw,remark:e.target.value})}/></label>
      <div className="field span2"><button className="btn primary" disabled={busy}>ยืนยันเบิก</button> <button type="button" className="btn ghost" onClick={()=>setWithdrawItem(null)}>ยกเลิก</button></div>
    </form></section></div>}
  </div>;
}
