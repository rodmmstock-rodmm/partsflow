import { useEffect, useState } from "react";
import { apiGet, apiPost, apiDelete } from "../api";
import { Alert, PageHeader } from "../components/Common";
import PartDetailModal from "../components/PartDetailModal";
import { useFeedback } from "../feedback";
import { useAuth } from "../auth";

export default function DiscontinuedParts() {
  const auth = useAuth();
  const { showToast, confirm } = useFeedback();
  const [rows, setRows] = useState([]);
  const [parts, setParts] = useState([]);
  const [partQuery, setPartQuery] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [linkedPart, setLinkedPart] = useState(null);
  const [form, setForm] = useState({ reason: "", source: "", notes: "" });
  const [replacement, setReplacement] = useState({ replacement_part_id: "", relation_type: "ALTERNATIVE", notes: "" });

  async function load() {
    setError("");
    try {
      const d = await apiGet(`/discontinued-parts/?q=${encodeURIComponent(q)}`);
      setRows(d.results || []);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => {
    const timer = setTimeout(() => load(), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    if (!auth.can("can_view_parts") || !partQuery.trim()) { setParts([]); return undefined; }
    const timer = setTimeout(async () => {
      try {
        const encoded = encodeURIComponent(partQuery.trim());
        const [active, inactive] = await Promise.all([
          apiGet("/parts/?active=true&page_size=100&q=" + encoded),
          apiGet("/parts/?active=false&page_size=100&q=" + encoded),
        ]);
        setParts([...(active.results || []), ...(inactive.results || [])]);
      } catch (e) { setError(e.message); }
    }, 250);
    return () => clearTimeout(timer);
  }, [partQuery]);

  async function mark(part) {
    setSelected(part);
    setForm({ reason: "", source: "", notes: "" });
  }
  async function submitMark(e) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await apiPost(`/parts/${selected.id}/discontinuation/`, form);
      setSelected(null); await load(); showToast("บันทึก Discontinued Part แล้ว");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function openDetail(row) {
    try {
      setSelected(await apiGet("/discontinued-parts/" + row.id + "/"));
      setForm({ reason: row.reason || "", source: row.source || "", notes: row.notes || "" });
    } catch (e) { setError(e.message); }
  }
  async function restore(row) {
    const ok = await confirm(`ยืนยันยกเลิกสถานะ Discontinued ของ ${row.sku}?`, { title: "ยกเลิก Discontinued", confirmLabel: "ยืนยัน" });
    if (!ok) return;
    try { await apiDelete(`/parts/${row.id}/discontinuation/`); await load(); showToast("ยกเลิกสถานะ Discontinued แล้ว"); }
    catch (e) { setError(e.message); }
  }
  async function removeReplacement(row) {
    const ok = await confirm("ยืนยันลบความสัมพันธ์กับ " + row.sku + "?", { title: "ลบ Replacement", confirmLabel: "ลบ", danger: true });
    if (!ok || !selected) return;
    try {
      await apiDelete("/parts/" + selected.id + "/replacements/?replacement_part_id=" + encodeURIComponent(row.id));
      setSelected(await apiGet("/discontinued-parts/" + selected.id + "/"));
      await load(); showToast("ลบความสัมพันธ์แล้ว");
    } catch (e) { setError(e.message); }
  }
  async function addReplacement(e) {
    e.preventDefault();
    if (!selected || !replacement.replacement_part_id) return;
    try {
      await apiPost(`/parts/${selected.id}/replacements/`, replacement);
      setReplacement({ replacement_part_id: "", relation_type: "ALTERNATIVE", notes: "" });
      const fresh = await apiGet("/discontinued-parts/" + selected.id + "/");
      setSelected(fresh);
      await load(); showToast("บันทึกอะไหล่ทดแทนแล้ว");
    } catch (e) { setError(e.message); }
  }
  const availableParts = parts.filter(p => p.id !== selected?.id);
  return <>
    <PageHeader title="Discontinued Part" subtitle="รายการอะไหล่ที่ผู้ผลิตยืนยันเลิกผลิต แยกจาก Inactive Part" />
    <Alert>{error}</Alert>
    <div className="panel">
      <div className="toolbar">
        <input className="search-input" value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหา Part ID / ชื่ออะไหล่ / เหตุผล / แหล่งข้อมูล..." />
      </div>
      {auth.can("can_manage_discontinued_parts") && <div className="section-head"><span>เพิ่มสถานะจากรายการ Stock</span><small>เลือกอะไหล่เพื่อระบุว่าเลิกผลิต</small></div>}
      {auth.can("can_manage_discontinued_parts") && <div className="toolbar" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,220px),1fr))",gap:8}}>
        <input className="search-input" value={partQuery} onChange={e=>setPartQuery(e.target.value)} placeholder="ค้นหา Part ID / ชื่ออะไหล่..." />
        <select className="search-input" value="" onChange={e => { const p = parts.find(x => x.id === e.target.value); if (p) mark(p); }}>
          <option value="">{partQuery.trim() ? "เลือกอะไหล่ที่ค้นพบ" : "พิมพ์เพื่อค้นหาอะไหล่ก่อน"}</option>
          {parts.filter(p => !rows.some(r => r.id === p.id)).map(p => <option key={p.id} value={p.id}>{p.sku} · {p.name} {p.active ? "" : "(Inactive)"}</option>)}
        </select>
      </div>}
      <div className="table-wrap">
        <table><thead><tr><th>Part ID</th><th>Part Name</th><th>วันที่บันทึก</th><th>ผู้บันทึก</th><th>เหตุผล / แหล่งข้อมูล</th><th>Replacement</th><th>Action</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <td><b>{row.sku}</b></td><td>{row.name}</td><td>{new Date(row.marked_at).toLocaleDateString("en-GB")}</td><td>{row.marked_by || "-"}</td>
            <td>{row.reason || "-"}<small style={{display:"block",color:"#64748b"}}>{row.source || ""}</small></td>
            <td>{row.replacements?.map(x => <div key={x.id}>{x.sku} · {x.relation_type === "USED_TOGETHER" ? "ใช้ร่วมกัน" : "ตัวเลือกทดแทน"}</div>)}</td>
            <td><div className="row-actions">{auth.can("can_manage_discontinued_parts") && <><button className="mini" onClick={() => openDetail(row)}>รายละเอียด / เพิ่ม Replacement</button><button className="mini" onClick={() => restore(row)}>ยกเลิกสถานะ</button></>}</div></td>
          </tr>)}</tbody>
        </table>
        {!rows.length && <div className="empty">ไม่พบรายการ Discontinued Part</div>}
      </div>
    </div>
    {selected && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }}>
      <section className="modal" style={{maxWidth:640,width:"min(640px,96vw)"}}>
        <div className="modal-head"><h2>{selected.sku} · {selected.name}</h2><button className="icon-btn" onClick={() => setSelected(null)}>×</button></div>
        <form onSubmit={submitMark}>
          <label className="field"><span>เหตุผลที่เลิกผลิต</span><textarea value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})} rows={2}/></label>
          <label className="field"><span>แหล่งข้อมูล / ผู้ผลิต / เอกสารอ้างอิง</span><input value={form.source} onChange={e=>setForm({...form,source:e.target.value})}/></label>
          <label className="field"><span>หมายเหตุ</span><textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} rows={2}/></label>
          <div className="modal-actions"><button type="button" className="btn ghost" onClick={()=>setSelected(null)}>ปิด</button><button className="btn primary" disabled={busy}>{selected.discontinued ? "บันทึกข้อมูล" : "ยืนยัน Discontinued"}</button></div>
        </form>
        <form onSubmit={addReplacement} style={{borderTop:"1px solid #e2e8f0",marginTop:16,paddingTop:16}}>
          <h3>อะไหล่ทดแทน</h3>
          {(selected.replacements || []).map(x => <div key={x.id} className="row-actions" style={{justifyContent:"space-between",padding:"6px 0"}}><span><button type="button" className="mini" onClick={() => setLinkedPart(x)}>{x.sku} · {x.name}</button> — {x.relation_type === "USED_TOGETHER" ? "ใช้ร่วมกัน" : "ตัวเลือกทดแทน"}</span><button type="button" className="mini danger" onClick={() => removeReplacement(x)}>ลบความสัมพันธ์</button></div>)}
          {(selected.replaced_from || []).map(x => <div key={x.id} style={{padding:"6px 0",color:"#64748b"}}>อะไหล่นี้เป็น Replacement ของ <button type="button" className="mini" onClick={() => setLinkedPart(x)}>{x.sku} · {x.name}</button></div>)}
          <label className="field"><span>Part ที่ใช้แทน / ใช้ร่วมกัน</span><select required value={replacement.replacement_part_id} onChange={e=>setReplacement({...replacement,replacement_part_id:e.target.value})}><option value="">เลือกอะไหล่</option>{availableParts.map(p=><option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}</select></label>
          <label className="field"><span>ประเภทความสัมพันธ์</span><select value={replacement.relation_type} onChange={e=>setReplacement({...replacement,relation_type:e.target.value})}><option value="ALTERNATIVE">เป็นตัวเลือกทดแทน (เลือกใช้ตัวใดตัวหนึ่ง)</option><option value="USED_TOGETHER">ต้องใช้ร่วมกัน</option></select></label>
          <label className="field"><span>หมายเหตุ</span><input value={replacement.notes} onChange={e=>setReplacement({...replacement,notes:e.target.value})}/></label>
          <div className="modal-actions"><button className="btn primary" type="submit">เพิ่ม Replacement</button></div>
        </form>
        {selected.history?.length > 0 && <div style={{borderTop:"1px solid #e2e8f0",marginTop:16,paddingTop:12}}><h3>ประวัติ</h3>{selected.history.map((h,i)=><p key={i}>{h.action} · {h.actor} · {new Date(h.created_at).toLocaleString("en-GB")}</p>)}</div>}
        {selected.replacement_history?.length > 0 && <div style={{borderTop:"1px solid #e2e8f0",marginTop:16,paddingTop:12}}><h3>ประวัติ Replacement</h3>{selected.replacement_history.map((h,i)=><p key={i}>{h.action === "LINKED" ? "เพิ่ม" : h.action === "UPDATED" ? "แก้ไข" : "ยกเลิก"} · {h.source_sku} → {h.replacement_sku} · {h.relation_type === "USED_TOGETHER" ? "ใช้ร่วมกัน" : "ตัวเลือกทดแทน"} · {h.actor || "-"} · {new Date(h.created_at).toLocaleString("en-GB")}</p>)}</div>}
      </section>
    </div>}
    {linkedPart && <PartDetailModal part={linkedPart} onClose={() => setLinkedPart(null)} />}
  </>;
}
