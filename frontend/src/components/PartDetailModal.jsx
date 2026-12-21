import { useEffect, useState } from "react";
import { apiDelete, apiDownload, apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { useFeedback } from "../feedback";
import { Alert, Modal, PartImage, fmt, formatDMY, money, stockDisplay } from "./Common";

function dateText(value, withTime = false) {
  return formatDMY(value, withTime);
}

function Info({ label, children }) {
  return <div className="part-detail-info"><span>{label}</span><b>{children ?? "-"}</b></div>;
}

function Section({ title, count, children }) {
  return <section className="part-detail-section">
    <div className="part-detail-section-head"><h3>{title}</h3>{count !== undefined && <span>{count} รายการ</span>}</div>
    {children}
  </section>;
}

export default function PartDetailModal({ part, onClose, onUpdated }) {
  const auth = useAuth();
  const { confirm, showToast } = useFeedback();
  const [detail, setDetail] = useState(null);
  const [linkedPart, setLinkedPart] = useState(null);
  const [showDiscontinuedForm, setShowDiscontinuedForm] = useState(false);
  const [discontinuedForm, setDiscontinuedForm] = useState({ reason: "", source: "", notes: "" });
  const [discontinuedBusy, setDiscontinuedBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [imageZoom, setImageZoom] = useState(false);
  const [imageDownloading, setImageDownloading] = useState(false);
  const [imageDownloadError, setImageDownloadError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    apiGet(`/parts/${part.id}/`, { forceRefresh: true })
      .then((data) => alive && setDetail(data))
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [part.id]);

  useEffect(() => {
    if (!imageZoom) return;
    const onKey = (e) => { if (e.key === "Escape") setImageZoom(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [imageZoom]);

  const p = detail || part;

  async function saveDiscontinued(event) {
    event.preventDefault(); setDiscontinuedBusy(true);
    try { await apiPost("/parts/" + p.id + "/discontinuation/", discontinuedForm); setShowDiscontinuedForm(false); setDetail(await apiGet("/parts/" + p.id + "/", { forceRefresh: true })); onUpdated?.(); showToast("บันทึกสถานะ Discontinued แล้ว"); }
    catch (err) { showToast(err.message, "error"); } finally { setDiscontinuedBusy(false); }
  }
  async function restoreDiscontinued() {
    const ok = await confirm("ยืนยันยกเลิกสถานะ Discontinued ของ " + p.sku + "?", { title: "ยกเลิก Discontinued", confirmLabel: "ยืนยัน" });
    if (!ok) return;
    try { await apiDelete("/parts/" + p.id + "/discontinuation/"); setDetail(await apiGet("/parts/" + p.id + "/", { forceRefresh: true })); onUpdated?.(); showToast("ยกเลิกสถานะ Discontinued แล้ว"); }
    catch (err) { showToast(err.message, "error"); }
  }

  async function downloadImage() {
    if (imageDownloading || !p.image_path) return;
    setImageDownloading(true);
    setImageDownloadError("");
    try {
      await apiDownload(`/parts/${p.id}/image/download/`, `${p.sku || "part"}.jpg`);
    } catch (err) {
      setImageDownloadError(err.message || "ดาวน์โหลดรูปไม่สำเร็จ");
    } finally {
      setImageDownloading(false);
    }
  }
  return <Modal title={`รายละเอียดอะไหล่ · ${p.sku || ""}`} onClose={onClose} wide>
    <Alert>{error || imageDownloadError}</Alert>
    {loading ? <div className="empty">กำลังโหลดรายละเอียด...</div> : <div className="part-detail-shell">
      <div className="part-detail-hero">
        <div
          className={`part-detail-image${p.image_url || p.image_path ? " zoomable" : ""}`}
          role={p.image_url || p.image_path ? "button" : undefined}
          tabIndex={p.image_url || p.image_path ? 0 : undefined}
          aria-label="ดูรูปอะไหล่แบบขยาย"
          onClick={() => (p.image_url || p.image_path) && setImageZoom(true)}
          onKeyDown={(e) => { if ((p.image_url || p.image_path) && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setImageZoom(true); } }}
        >
          <PartImage src={p.image_url || p.image_path} fallbackSrc={p.image_fallback_url} alt={p.name}/>
          {(p.image_url || p.image_path) && <span className="zoom-hint">🔍 ดูขยาย</span>}
        </div>
        {(p.image_url || p.image_path) && (
          <button
            type="button"
            className="mini primary"
            disabled={imageDownloading}
            onClick={downloadImage}
          >
            {imageDownloading ? "กำลังดาวน์โหลด..." : "ดาวน์โหลดรูป"}
          </button>
        )}
        <div className="part-detail-title">
          <div className="m-card-code">{p.sku}</div>
          <h2>{p.name}</h2>
          <p>{p.description || "-"}</p>
          <div className="part-detail-badges">
            <span className={`stock-state ${p.stock_status || "normal"}`}>{p.stock_status_label || "normal"}</span>
            {p.critical && <span className="status danger">Critical</span>}
            <span className={`status ${p.active ? "success" : "muted"}`}>{p.active ? "Active" : "Inactive"}</span>
            {p.discontinued && <span className="status danger">Discontinued</span>}
          </div>
        </div>
        <div className="part-detail-stock">
          <span>Stock คงเหลือ</span>
          <strong>{stockDisplay(p)}</strong>
          <small>{p.unit_code || ""} · Min {fmt(p.min_stock)}</small>
        </div>
      </div>

      {p.discontinued && <div className="alert danger" style={{marginBottom:12}}>อะไหล่นี้ถูกระบุว่าเลิกผลิตแล้ว{p.discontinuation?.reason ? ` · ${p.discontinuation.reason}` : ""}{p.discontinuation?.source ? ` · ${p.discontinuation.source}` : ""}</div>}
      {(p.replacement_parts?.length || p.replaced_from_parts?.length) ? <Section title="อะไหล่ทดแทน / ความสัมพันธ์">
        {p.replacement_parts?.map(x => <div key={x.id}><button type="button" className="mini" onClick={() => setLinkedPart(x)}>{x.sku} · {x.name}</button> — {x.relation_type === "USED_TOGETHER" ? "ใช้ร่วมกัน" : "ตัวเลือกทดแทน"}</div>)}
        {p.replaced_from_parts?.map(x => <div key={x.id}>ทดแทนอะไหล่เดิม <button type="button" className="mini" onClick={() => setLinkedPart(x)}>{x.sku} · {x.name}</button></div>)}
      </Section> : null}
      {auth.can("can_manage_discontinued_parts") && <div className="part-detail-section">
        {p.discontinued ? <button type="button" className="btn ghost" onClick={restoreDiscontinued}>ยกเลิกสถานะ Discontinued</button> : <button type="button" className="btn ghost" onClick={() => setShowDiscontinuedForm(v => !v)}>กำหนดเป็น Discontinued</button>}
        {showDiscontinuedForm && <form onSubmit={saveDiscontinued} className="form-grid" style={{marginTop:12}}>
          <label className="field span2"><span>เหตุผลที่เลิกผลิต</span><textarea rows={2} value={discontinuedForm.reason} onChange={e=>setDiscontinuedForm({...discontinuedForm,reason:e.target.value})}/></label>
          <label className="field span2"><span>แหล่งข้อมูล / ผู้ผลิต / เอกสารอ้างอิง</span><input value={discontinuedForm.source} onChange={e=>setDiscontinuedForm({...discontinuedForm,source:e.target.value})}/></label>
          <label className="field span2"><span>หมายเหตุ</span><textarea rows={2} value={discontinuedForm.notes} onChange={e=>setDiscontinuedForm({...discontinuedForm,notes:e.target.value})}/></label>
          <div className="modal-actions span2"><button type="button" className="btn ghost" onClick={()=>setShowDiscontinuedForm(false)}>ยกเลิก</button><button className="btn primary" disabled={discontinuedBusy}>บันทึก</button></div>
        </form>}
      </div>}
      {p.discontinuation_history?.length > 0 && <Section title="ประวัติ Discontinued" count={p.discontinuation_history.length}>
        {p.discontinuation_history.map((item, index) => <div key={index} style={{padding:"7px 0",borderBottom:"1px solid #e2e8f0"}}>
          <b>{item.action === "MARKED" ? "กำหนดเป็น Discontinued" : "ยกเลิกสถานะ Discontinued"}</b>
          <div>{dateText(item.created_at, true)} · {item.actor || "-"}</div>
          {item.reason && <div>เหตุผล: {item.reason}</div>}
          {item.source && <div>แหล่งข้อมูล: {item.source}</div>}
          {item.notes && <div>หมายเหตุ: {item.notes}</div>}
        </div>)}
      </Section>}
      {p.replacement_history?.length > 0 && <Section title="ประวัติ Replacement" count={p.replacement_history.length}>
        {p.replacement_history.map((item, index) => <div key={index} style={{padding:"7px 0",borderBottom:"1px solid #e2e8f0"}}>
          <b>{item.action === "LINKED" ? "เพิ่มความสัมพันธ์" : item.action === "UPDATED" ? "แก้ไขความสัมพันธ์" : "ยกเลิกความสัมพันธ์"}</b>
          <div>{item.source_sku || "-"} → {item.replacement_sku || "-"} · {item.relation_type === "USED_TOGETHER" ? "ใช้ร่วมกัน" : "ตัวเลือกทดแทน"}</div>
          <div>{dateText(item.created_at, true)} · {item.actor || "-"}</div>
          {item.notes && <div>หมายเหตุ: {item.notes}</div>}
        </div>)}
      </Section>}
      <Section title="ข้อมูลหลัก">
        <div className="part-detail-grid">
          <Info label="Warehouse">{p.warehouse_label || p.warehouse || "-"}</Info>
          <Info label="Location">{p.location_code || "-"}</Info>
          <Info label="Maker">{p.maker_name || "-"}</Info>
          <Info label="Unit">{p.unit_code || "-"}</Info>
          <Info label="Vendor หลัก">{p.supplier_name || "-"}</Info>
          <Info label="Min Stock">{fmt(p.min_stock)}</Info>
          <Info label="จำนวนที่ Order">{fmt(p.reorder_qty)}</Info>
          <Info label="Last Purchase Price">฿ {money(p.last_purchase_price)}</Info>
        </div>
        {p.remark && <div className="part-detail-note"><b>Remark</b><p>{p.remark}</p></div>}
      </Section>

      <Section title="Stock แยกตาม Location" count={(p.inventory_locations || []).length}>
        {(p.inventory_locations || []).length === 0 ? <div className="empty compact">ไม่มีข้อมูล</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Warehouse</th><th>Location</th><th>Stock</th><th>Updated</th></tr></thead><tbody>
            {p.inventory_locations.map(x => <tr key={x.id}><td>{x.warehouse || "-"}</td><td>{x.location_code || "-"}</td><td><b>{fmt(x.quantity)}</b> {p.unit_code}</td><td>{dateText(x.updated_at, true)}</td></tr>)}
          </tbody></table></div>}
      </Section>

      <Section title="เครื่องจักรที่ใช้อะไหล่นี้" count={(p.machines || []).length}>
        {(p.machines || []).length === 0 ? <div className="empty compact">ยังไม่มี Machine ที่ผูกไว้หรือเคยเบิกอะไหล่นี้</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Machine Code</th><th>ประวัติการเบิก</th><th>Qty / Machine</th><th>Position</th><th>Critical</th></tr></thead><tbody>
            {p.machines.map(x => <tr key={x.id}><td><b>{x.code}</b></td><td>{x.from_issue_history ? <><b>{fmt(x.issue_count)} ครั้ง</b><br/><small>รวม {fmt(x.total_issued)} {p.unit_code}{x.last_issued_at ? ` · ล่าสุด ${dateText(x.last_issued_at)}` : ""}</small></> : "-"}</td><td>{x.linked === false ? "-" : fmt(x.quantity_per_machine)}</td><td>{x.position || "-"}</td><td>{x.is_critical ? "Yes" : "-"}</td></tr>)}
          </tbody></table></div>}
      </Section>

      <Section title="Vendor / Supplier" count={(p.suppliers || []).length}>
        {(p.suppliers || []).length === 0 ? <div className="empty compact">ยังไม่มี Supplier Link</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Vendor</th><th>Supplier Part No.</th><th>ราคา</th><th>MOQ</th><th>Preferred</th></tr></thead><tbody>
            {p.suppliers.map(x => <tr key={x.id}><td>{x.name}</td><td>{x.supplier_part_no || "-"}</td><td>{x.currency} {money(x.unit_price)}</td><td>{fmt(x.minimum_order_qty)}</td><td>{x.is_preferred ? "✓" : "-"}</td></tr>)}
          </tbody></table></div>}
      </Section>

      <Section title="Machine Spare Sets ที่ใช้อะไหล่นี้" count={(p.spare_sets || []).length}>
        {(p.spare_sets || []).length === 0 ? <div className="empty compact">ยังไม่ได้อยู่ใน Spare Set</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Machine</th><th>Set</th><th>Qty / Set</th><th>Remark</th></tr></thead><tbody>
            {p.spare_sets.map((x, index) => <tr key={`${x.id}-${index}`}><td><b>{x.machine_code}</b></td><td>{x.name}</td><td>{fmt(x.quantity)} {p.unit_code}</td><td>{x.remark || "-"}</td></tr>)}
          </tbody></table></div>}
      </Section>

      <Section title="Order ล่าสุด" count={(p.recent_orders || []).length}>
        {(p.recent_orders || []).length === 0 ? <div className="empty compact">ยังไม่มี Order</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Date</th><th>Order</th><th>Machine</th><th>Qty</th><th>Status</th><th>PO</th><th>Vendor</th></tr></thead><tbody>
            {p.recent_orders.map(x => <tr key={x.id}><td>{formatDMY(x.date)}</td><td><b>{x.order_number}</b></td><td>{x.machine_code || "-"}</td><td>{fmt(x.amount)}</td><td>{x.status}</td><td>{x.po_number || "-"}</td><td>{x.vendor_name || "-"}</td></tr>)}
          </tbody></table></div>}
      </Section>

      <Section title="ประวัติ Stock ล่าสุด" count={(p.recent_transactions || []).length}>
        {(p.recent_transactions || []).length === 0 ? <div className="empty compact">ยังไม่มี Transaction</div> :
          <div className="detail-table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Qty</th><th>Machine</th><th>ผู้เบิก</th><th>ผู้บันทึก</th><th>Remark</th></tr></thead><tbody>
            {p.recent_transactions.map(x => <tr key={x.id}><td>{dateText(x.transaction_date, true)}</td><td>{x.transaction_type}</td><td><b>{fmt(x.quantity)}</b></td><td>{x.machine_code || "-"}</td><td>{x.employee || "-"}</td><td>{x.recorded_by || "-"}</td><td>{x.remark || "-"}</td></tr>)}
          </tbody></table></div>}
      </Section>
    </div>}
    {linkedPart && <PartDetailModal part={linkedPart} onClose={() => setLinkedPart(null)} />}
    {imageZoom && (
      <div className="image-lightbox" onClick={() => setImageZoom(false)}>
        <button
          type="button"
          className="image-lightbox-close"
          aria-label="ปิด"
          onClick={(e) => { e.stopPropagation(); setImageZoom(false); }}
        >
          ✕
        </button>
        <div className="image-lightbox-content" onClick={(e) => e.stopPropagation()}>
          <PartImage src={p.image_url || p.image_path} fallbackSrc={p.image_fallback_url} alt={p.name}/>
        </div>
      </div>
    )}
  </Modal>;
}
