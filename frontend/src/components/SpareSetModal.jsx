import { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload } from "../api";
import { optimizeImageForUpload } from "../utils/imageUpload";
import { Alert, Modal, SearchableSelect } from "./Common";

const partLabel = (p) => `${p.sku} · ${p.name}`;

export default function SpareSetModal({ spareSet, options, onClose, onSaved }) {
  const [savedSet, setSavedSet] = useState(spareSet || null);
  const edit = !!savedSet?.id;
  const initialItems = (savedSet?.items || []).map((x) => ({
    partText: `${x.sku} · ${x.name}`,
    part_id: x.part_id,
    quantity: x.quantity || 1,
    remark: x.remark || "",
  }));
  const [form, setForm] = useState({
    name: savedSet?.name || "",
    description: savedSet?.description || "",
    active: savedSet?.active !== false,
    items: initialItems.length
      ? initialItems
      : [{ partText: "", part_id: "", quantity: 1, remark: "" }],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const fileInputRef = useRef(null);
  const [imagePreview, setImagePreview] = useState("");
  useEffect(() => {
    if (!imageFile) {
      setImagePreview("");
      return undefined;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const duplicateIds = useMemo(() => {
    const seen = new Set();
    const dup = new Set();
    form.items.forEach((x) => {
      if (!x.part_id) return;
      seen.has(x.part_id) ? dup.add(x.part_id) : seen.add(x.part_id);
    });
    return dup;
  }, [form.items]);

  const set = (k, v) => setForm((x) => ({ ...x, [k]: v }));
  const updateItem = (i, p) =>
    setForm((x) => ({
      ...x,
      items: x.items.map((r, n) => (n === i ? { ...r, ...p } : r)),
    }));
  const choosePart = (i, part) =>
    updateItem(i, {
      partText: part ? partLabel(part) : "",
      part_id: part?.id || "",
    });
  const addItem = () =>
    setForm((x) => ({
      ...x,
      items: [...x.items, { partText: "", part_id: "", quantity: 1, remark: "" }],
    }));
  const removeItem = (i) =>
    setForm((x) => ({ ...x, items: x.items.filter((_, n) => n !== i) }));

  async function searchParts(text) {
    if (!text.trim()) return [];
    const data = await apiGet(`/parts/?q=${encodeURIComponent(text.trim())}&page_size=15`);
    return data.results || [];
  }

  async function save(e) {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) return setError("กรุณาระบุชื่อ Set");
    if (form.items.some((x) => !x.part_id))
      return setError("กรุณาเลือกอะไหล่จากรายการให้ครบ");
    if (duplicateIds.size) return setError("มีอะไหล่ซ้ำใน Set");
    if (form.items.some((x) => Number(x.quantity) <= 0))
      return setError("จำนวนต่อ Set ต้องมากกว่า 0");
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      active: !!form.active,
      items: form.items.map((x) => ({
        part_id: x.part_id,
        quantity: x.quantity,
        remark: x.remark || "",
      })),
    };
    setBusy(true);
    try {
      const saved = edit
        ? await apiPatch(`/spare-sets/${savedSet.id}/`, payload)
        : await apiPost("/spare-sets/", payload);
      setSavedSet(saved);
      if (imageFile) {
        const data = new FormData();
        data.append("image", await optimizeImageForUpload(imageFile));
        await apiUpload(`/spare-sets/${saved.id}/image/`, data);
      } else if (removeImage && saved.image_path) {
        await apiDelete(`/spare-sets/${saved.id}/image/`);
      }
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={edit ? "แก้ไข Machine Spare Set" : "สร้าง Machine Spare Set"} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="form-grid three">
          <div className="field span3">
            <span>รูปภาพประจำ Set</span>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              {(imagePreview || (!removeImage && savedSet?.image_url)) && (
                <img src={imagePreview || savedSet.image_url} alt={`รูป ${form.name || "Set"}`} style={{ width: 112, height: 88, objectFit: "contain", borderRadius: 8, border: "1px solid #dbe3ec", background: "#f7f9fc" }} />
              )}
              <button type="button" className="btn ghost" onClick={() => fileInputRef.current?.click()}>{imageFile || savedSet?.image_url ? "เปลี่ยนรูป" : "เพิ่มรูป"}</button>
              {savedSet?.image_url && !removeImage && <button type="button" className="btn ghost danger" onClick={() => { setImageFile(null); setRemoveImage(true); }}>ลบรูป</button>}
              {removeImage && <button type="button" className="btn ghost" onClick={() => setRemoveImage(false)}>ยกเลิกการลบรูป</button>}
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" onChange={(e) => { setImageFile(e.target.files?.[0] || null); setRemoveImage(false); }} style={{ display: "none" }} />
            </div>
            <small className="field-help">JPG / PNG / WEBP ไม่เกิน 10 MB · GIF ไม่เกิน 5 MB</small>
          </div>
          <label className="check">
            <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} /> Active
          </label>
          <label className="field span3">
            <span>ชื่อ Set *</span>
            <input value={form.name} onChange={(e) => set("name", e.target.value)} required />
          </label>
          <label className="field span3">
            <span>รายละเอียด Set</span>
            <textarea rows="2" value={form.description} onChange={(e) => set("description", e.target.value)} />
          </label>
        </div>

        <div className="section-head spare-set-items-head">
          <div>
            <h2>รายการอะไหล่ใน Set</h2>
            <p>เลือกอะไหล่และกำหนดจำนวนที่ใช้ต่อ 1 Set</p>
          </div>
          <button type="button" className="btn ghost" onClick={addItem}>
            + เพิ่มอะไหล่
          </button>
        </div>

        <div className="spare-set-editor-list">
          {form.items.map((row, index) => (
            <div
              className={`spare-set-editor-row ${row.part_id && duplicateIds.has(row.part_id) ? "duplicate" : ""}`}
              key={index}
            >
              <div className="spare-set-editor-no">{index + 1}</div>
              <label className="field spare-set-part-field">
                <span>อะไหล่ *</span>
                <SearchableSelect
                  value={row.part_id}
                  portalMenu
                  initialLabel={row.partText}
                  onSearch={searchParts}
                  onChange={(_, part) => choosePart(index, part)}
                  getLabel={partLabel}
                  getSearchText={(p) => `${p.sku || ""} ${p.name || ""}`}
                  placeholder="พิมพ์ Part ID หรือชื่อ Part"
                />
              </label>
              <label className="field">
                <span>จำนวน / Set *</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={row.quantity}
                  onChange={(e) => updateItem(index, { quantity: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Remark</span>
                <input value={row.remark} onChange={(e) => updateItem(index, { remark: e.target.value })} />
              </label>
              <button
                type="button"
                className="mini danger spare-set-remove"
                onClick={() => removeItem(index)}
                disabled={form.items.length === 1}
              >
                ลบ
              </button>
            </div>
          ))}
        </div>

        <Alert>{error}</Alert>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? "กำลังบันทึก..." : "บันทึก Set"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
