import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload } from "../api";
import { optimizeImageForUpload } from "../utils/imageUpload";
import { useAuth } from "../auth";
import { Alert, Modal, PageHeader, Pagination, PartImage, SearchableSelect, SkeletonRows, fmt, stockDisplay, isNoCountSku } from "../components/Common";
import { useFeedback } from "../feedback";
import { useOptions } from "../optionsContext";
import BarcodeScannerModal from "../components/BarcodeScannerModal";
import QrCode01Icon from "../components/QrCode01Icon";
import PartDetailModal from "../components/PartDetailModal";
import BackupDownloadButton from "../components/BackupDownloadButton";
import StockFastOrderActions, { StockFastOrderCheckbox } from "../components/StockFastOrderActions";
import "./StockImageUpload.css";

const blankPart = {
  sku: "",
  name: "",
  description: "",
  maker_name: "",
  unit_code: "",
  supplier_id: "",
  location_id: "",
  location_code: "",
  warehouse: "MM-4",
  image_path: "",
  min_stock: 0,
  reorder_qty: 0,
  default_purchase_unit: "",
  default_purchase_unit_conversion: 1,
  vendor_lead_time_days: 0,
  last_purchase_price: 0,
  critical: false,
  active: true,
  remark: "",
};

export function PartModal({ part, options, onClose, onSaved }) {
  const [form, setForm] = useState(() => {
    const merged = part ? { ...blankPart, ...part } : { ...blankPart };
    if (merged.warehouse !== "MM-11") merged.warehouse = "MM-4";
    return merged;
  });
  const [partId, setPartId] = useState(part?.id || "");
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const imageInputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const edit = !!partId;
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    if (!imageFile) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  function acceptImage(file) {
    setError("");
    if (!file) return;
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"];
    if (!allowed.includes(file.type)) {
      setError("รองรับเฉพาะ JPG, PNG, WEBP, HEIC และ GIF");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("รูปภาพต้องมีขนาดไม่เกิน 10 MB");
      return;
    }
    setImageFile(file);
  }

  function chooseImage(event) {
    acceptImage(event.target.files?.[0] || null);
    event.target.value = "";
  }

  function handleImageDrop(event) {
    event.preventDefault();
    setIsDraggingImage(false);
    acceptImage(event.dataTransfer.files?.[0] || null);
  }

  function clearSavedImage() {
    setImageFile(null);
    setForm((current) => ({
      ...current,
      image_path: "",
      image_url: "",
      image_fallback_url: "",
    }));
  }

  async function save(event) {
    event.preventDefault();
    const conversion = Number(form.default_purchase_unit_conversion);
    if (purchaseUnit && !samePurchaseUnit && (!Number.isInteger(conversion) || conversion <= 0)) {
      setError("จำนวนหน่วย Stock ต่อ 1 หน่วยจัดซื้อต้องเป็นเลขจำนวนเต็มมากกว่า 0");
      return;
    }
    setBusy(true);
    setError("");
    let savedPart = null;
    try {
      savedPart = partId
        ? await apiPatch(`/parts/${partId}/`, form)
        : await apiPost("/parts/", form);

      if (!partId) setPartId(savedPart.id);
      setForm((current) => ({ ...current, ...savedPart }));

      if (imageFile) {
        const uploadData = new FormData();
        const optimizedImage = await optimizeImageForUpload(imageFile);
        uploadData.append("image", optimizedImage);
        savedPart = await apiUpload(`/parts/${savedPart.id}/image/`, uploadData);
        setImageFile(null);
        setForm((current) => ({ ...current, ...savedPart }));
      }
      onSaved(savedPart);
    } catch (err) {
      if (savedPart?.id) {
        setError(
          `ข้อมูลอะไหล่ถูกบันทึกแล้ว แต่รูปภาพยังไม่สำเร็จ: ${err.message || "Upload failed"} กดบันทึกอีกครั้งเพื่อ Retry ได้`
        );
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const savedPreview = form.image_url || form.image_path || "";
  const purchaseUnit = String(form.default_purchase_unit || form.unit_code || "").trim();
  const samePurchaseUnit = !!purchaseUnit && purchaseUnit.toUpperCase() === String(form.unit_code || "").trim().toUpperCase();

  return (
    <Modal title={edit ? "แก้ไขข้อมูลอะไหล่" : "เพิ่มรายการอะไหล่"} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="part-preview">
          <div className="part-thumb">
            <PartImage
              src={previewUrl || savedPreview}
              fallbackSrc={previewUrl ? "" : form.image_fallback_url}
              alt={form.name || "รูปอะไหล่"}
            />
          </div>
          <div>
            <strong>{form.sku || "New Part"}</strong>
            <h3>{imageFile ? "ตัวอย่างรูปใหม่" : savedPreview ? "รูปปัจจุบัน" : "ยังไม่มีรูป"}</h3>
            <small>รูปใหม่จะอัปโหลดไป Supabase Storage ตอนกดบันทึก</small>
          </div>
        </div>

        <div className="form-grid three">
          <label className="field">
            <span>Part ID *</span>
            <input value={form.sku} onChange={(e) => set("sku", e.target.value)} required />
          </label>
          <label className="field span2">
            <span>Part Name *</span>
            <input value={form.name} onChange={(e) => set("name", e.target.value)} required />
          </label>
          <label className="field span3">
            <span>Part Detail</span>
            <textarea rows="2" value={form.description} onChange={(e) => set("description", e.target.value)} />
          </label>
          <label className="field">
            <span>Maker</span>
            <input value={form.maker_name} onChange={(e) => set("maker_name", e.target.value)} />
          </label>
          <label className="field">
            <span>Unit</span>
            <input list="unit-list" value={form.unit_code} onChange={(e) => {
              const nextUnit = e.target.value;
              setForm((current) => ({
                ...current,
                unit_code: nextUnit,
                default_purchase_unit: !current.default_purchase_unit || current.default_purchase_unit.trim().toUpperCase() === String(current.unit_code || "").trim().toUpperCase() ? nextUnit : current.default_purchase_unit,
                default_purchase_unit_conversion: !current.default_purchase_unit || current.default_purchase_unit.trim().toUpperCase() === String(current.unit_code || "").trim().toUpperCase() ? 1 : current.default_purchase_unit_conversion,
              }));
            }} />
            <datalist id="unit-list">
              {(options.units || []).map((item) => <option key={item.id} value={item.code} />)}
            </datalist>
          </label>
          <label className="field">
            <span>หน่วยซื้อเริ่มต้น</span>
            <select
              value={form.default_purchase_unit || ""}
              onChange={(e) => {
                const nextUnit = e.target.value;
                setForm((current) => ({
                  ...current,
                  default_purchase_unit: nextUnit,
                  default_purchase_unit_conversion: !nextUnit || nextUnit.trim().toUpperCase() === String(current.unit_code || "").trim().toUpperCase() ? 1 : current.default_purchase_unit_conversion,
                }));
              }}
            >
              <option value="">ใช้หน่วย Stock</option>
              {Array.from(new Set([...(options.units || []).map((item) => item.code), purchaseUnit].filter(Boolean))).map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
            <small className="field-help">กำหนดหน่วยซื้อที่ใช้เป็นค่าเริ่มต้นใน Safety Stock</small>
          </label>
          {!samePurchaseUnit && purchaseUnit && <label className="field">
            <span>{form.unit_code || "หน่วย Stock"} ต่อ 1 {purchaseUnit}</span>
            <input
              type="number"
              min="1"
              step="1"
              value={form.default_purchase_unit_conversion}
              onChange={(e) => set("default_purchase_unit_conversion", e.target.value)}
            />
            <small className="field-help">อัตราแปลงเริ่มต้น แก้ไขได้อีกครั้งในแต่ละ Order</small>
          </label>}
          {samePurchaseUnit && <div className="field">
            <span>การแปลงหน่วย</span>
            <small className="field-help">หน่วยซื้อเหมือนหน่วย Stock จึงใช้ 1:1 โดยอัตโนมัติ</small>
          </div>}
          <label className="field">
            <span>Vendor</span>
            <SearchableSelect
              value={form.supplier_id || ""}
              options={options.vendors || []}
              onChange={(value) => set("supplier_id", value)}
              getLabel={(item) => item.name}
              getSearchText={(item) => `${item.name || ""} ${item.email || ""} ${item.contact_person || ""}`}
              placeholder="ค้นหาชื่อ Vendor"
            />
          </label>
          <label className="field">
            <span>Location</span>
            <input
              list="location-list"
              value={form.location_code || ""}
              onChange={(e) => {
                const typed = e.target.value;
                set("location_code", typed);
                set("location_id", "");
                const matched = (options.locations || []).find(
                  (loc) => String(loc.code).toLowerCase() === typed.trim().toLowerCase()
                );
                if (matched) set("warehouse", matched.warehouse || "MM-4");
              }}
              placeholder="พิมพ์ Location ได้"
            />
            <datalist id="location-list">
              {(options.locations || []).map((item) => <option key={item.id} value={item.code} />)}
            </datalist>
          </label>
          <label className="field">
            <span>Warehouse</span>
            <select value={form.warehouse || "MM-4"} onChange={(e) => set("warehouse", e.target.value)}>
              <option value="MM-4">Phase4</option>
              <option value="MM-11">Phase11</option>
            </select>
          </label>
          <label className="field">
            <span>Min</span>
            <input type="number" step="any" value={form.min_stock} onChange={(e) => set("min_stock", e.target.value)} />
          </label>
          <label className="field">
            <span>จำนวนที่ Order</span>
            <input type="number" step="any" value={form.reorder_qty} onChange={(e) => set("reorder_qty", e.target.value)} />
          </label>
          <label className="field">
            <span>Last Purchase Price</span>
            <div className="input-suffix">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.last_purchase_price}
                onChange={(e) => set("last_purchase_price", e.target.value)}
              />
              <b>฿</b>
            </div>
          </label>
          <div className="field span3">
            <span>รูปภาพอะไหล่</span>
            <div
              className={`stock-image-upload ${isDraggingImage ? "is-dragging" : ""}`}
              onDragEnter={(event) => { event.preventDefault(); setIsDraggingImage(true); }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setIsDraggingImage(false);
              }}
              onDrop={handleImageDrop}
            >
              <input
                ref={imageInputRef}
                className="stock-image-upload-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
                onChange={chooseImage}
                tabIndex={-1}
                aria-label="เลือกรูปภาพอะไหล่"
              />
              <div className="stock-image-upload-preview">
                {(previewUrl || savedPreview) ? (
                  <PartImage
                    src={previewUrl || savedPreview}
                    fallbackSrc={previewUrl ? "" : form.image_fallback_url}
                    alt={form.name || "รูปอะไหล่"}
                  />
                ) : (
                  <svg viewBox="0 0 48 48" aria-hidden="true">
                    <rect x="5" y="7" width="38" height="34" rx="5" />
                    <circle cx="17" cy="18" r="3" />
                    <path d="m8 35 11-11 7 7 5-5 9 9" />
                  </svg>
                )}
              </div>
              <div className="stock-image-upload-copy">
                <strong>{imageFile ? "เลือกรูปภาพแล้ว" : savedPreview ? "มีรูปภาพอะไหล่แล้ว" : "ลากรูปภาพมาวางที่นี่"}</strong>
                <span>หรือเลือกรูปจากอุปกรณ์ของคุณ</span>
                <small>JPG, PNG, WEBP, GIF, HEIC · ไม่เกิน 10 MB</small>
                {imageFile && <small className="stock-image-upload-filename">{imageFile.name}</small>}
                {!imageFile && savedPreview && <small>รูปปัจจุบันจะแสดงต่อไปจนกว่าจะบันทึกรูปใหม่</small>}
              </div>
              <div className="stock-image-upload-actions">
                <button type="button" className="btn primary" onClick={() => imageInputRef.current?.click()}>
                  {imageFile || savedPreview ? "เปลี่ยนรูปภาพ" : "เลือกรูปภาพ"}
                </button>
                {(imageFile || savedPreview) && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => imageFile ? setImageFile(null) : clearSavedImage()}
                  >
                    {imageFile ? "ยกเลิกรูปใหม่" : "ลบรูปภาพ"}
                  </button>
                )}
              </div>
            </div>
            <small className="field-help">ระบบยังคงปรับขนาดและบีบอัดรูปก่อนอัปโหลดเมื่อกดบันทึก</small>
            <small className="field-help">การลบรูปจะล้างการเชื่อมรูปจากรายการเท่านั้น ไม่ลบไฟล์ต้นฉบับจาก Storage/Drive</small>
          </div>
          <label className="field span3">
            <span>Remark</span>
            <textarea rows="2" value={form.remark} onChange={(e) => set("remark", e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={!!form.critical} onChange={(e) => set("critical", e.target.checked)} />
            Critical Part
          </label>
          <label className="check">
            <input type="checkbox" checked={!!form.active} onChange={(e) => set("active", e.target.checked)} />
            Active
          </label>
        </div>

        <Alert>{error}</Alert>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button>
          <button className="btn primary" disabled={busy}>
            {busy ? (imageFile ? "กำลังบันทึกและอัปโหลด..." : "กำลังบันทึก...") : "บันทึก"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StockModal({ mode, part, options, canSelectRequester, onClose, onSaved }) {
  const [qty, setQty] = useState("");
  const [requesterId, setRequesterId] = useState("");
  const [machineId, setMachineId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const issue = mode === "issue";

  async function save(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = { part_id: part.id, quantity: qty, note };
      if (issue) {
        if (canSelectRequester && !requesterId) throw new Error("กรุณาเลือกผู้เบิกจากรายการ");
        if (!machineId) throw new Error("กรุณาเลือกเครื่องจักรจากรายการ");
        if (canSelectRequester) payload.requester_id = requesterId;
        payload.machine_id = machineId;
      }
      await apiPost(issue ? "/stock/issue/" : "/stock/receive/", payload);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={issue ? "เบิกอะไหล่" : "รับอะไหล่เข้าสต็อก"} onClose={onClose}>
      <form onSubmit={save}>
        <div className="part-preview">
          <div className="part-thumb">
            <PartImage src={part.image_url || part.image_path} fallbackSrc={part.image_fallback_url} alt={part.name} />
          </div>
          <div>
            <strong>{part.sku}</strong>
            <h3>{part.name}</h3>
            <p>{part.description || "-"}</p>
            <small>Stock {stockDisplay(part)} {part.unit_code}</small>
          </div>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>จำนวน *</span>
            <input type="number" min="0.0001" step="any" required value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          {issue && (
            <>
              {canSelectRequester && (
                <label className="field">
                  <span>ผู้เบิก *</span>
                  <SearchableSelect
                    required
                    value={requesterId}
                    options={(options.employees || []).filter((item) => item.active !== false)}
                    onChange={setRequesterId}
                    getLabel={(item) => item.name}
                    getSearchText={(item) => `${item.employee_code || ""} ${item.name || ""} ${item.department || ""}`}
                    placeholder="พิมพ์ชื่อพนักงาน"
                  />
                </label>
              )}
              <label className="field span2">
                <span>เครื่องจักร *</span>
                <SearchableSelect
                  required
                  value={machineId}
                  options={options.machines || []}
                  onChange={setMachineId}
                  getLabel={(item) => item.code}
                  getSearchText={(item) => `${item.code || ""} ${item.location || ""}`}
                  placeholder="พิมพ์รหัส Machine"
                />
              </label>
            </>
          )}
          <label className="field span2">
            <span>Remark</span>
            <textarea rows="2" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        <Alert>{error}</Alert>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button>
          <button className={`btn ${issue ? "danger" : "success"}`} disabled={busy}>
            {busy ? "กำลังบันทึก..." : issue ? "ยืนยันการเบิก" : "ยืนยันการรับเข้า"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustModal({ part, onClose, onSaved }) {
  const [actual, setActual] = useState(part.stock_qty);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const diff = Number(actual || 0) - Number(part.stock_qty || 0);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiPost("/stock/adjust/", { part_id: part.id, actual_quantity: actual, reason });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="ปรับยอด Stock" onClose={onClose}>
      <form onSubmit={save}>
        <div className="metric-inline">
          <div><span>ยอดในระบบ</span><strong>{stockDisplay(part)}</strong></div>
          <div><span>ยอดตรวจนับจริง</span><strong>{fmt(actual)}</strong></div>
          <div><span>ผลต่าง</span><strong>{diff > 0 ? "+" : ""}{fmt(diff)}</strong></div>
        </div>
        <label className="field">
          <span>ยอดตรวจนับจริง *</span>
          <input type="number" min="0" step="any" value={actual} onChange={(e) => setActual(e.target.value)} />
        </label>
        <label className="field">
          <span>เหตุผล *</span>
          <textarea required rows="3" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <Alert>{error}</Alert>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button>
          <button className="btn primary" disabled={busy}>ยืนยันปรับยอด</button>
        </div>
      </form>
    </Modal>
  );
}


function StockKpiIcon({ type }) {
  const shapes = {
    parts: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v9" /></>,
    safety: <><path d="m12 3 9 16H3L12 3Z" /><path d="M12 9v4M12 16h.01" /></>,
    orders: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
  };
  return <span className={`overview-icon overview-icon-${type}`} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{shapes[type]}</svg></span>;
}

export default function Dashboard() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { showToast, confirm } = useFeedback();
  const tableScrollRef = useRef(null);
  const topScrollRef = useRef(null);
  const searchTimerRef = useRef(null);

  const [tableScrollWidth, setTableScrollWidth] = useState(0);
  const [kpi, setKpi] = useState({});
  const [parts, setParts] = useState([]);
  const { options } = useOptions();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [warehouse, setWarehouse] = useState("");
  const [partView, setPartView] = useState("active");
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({
    count: 0,
    page: 1,
    page_size: 50,
    total_pages: 1,
    has_next: false,
    has_previous: false,
  });
  const [loading, setLoading] = useState(true);
  const optionsLoading = false;
  const [partModal, setPartModal] = useState(null);
  const [stockModal, setStockModal] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [detail, setDetail] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedFastOrderParts, setSelectedFastOrderParts] = useState({});
  const [selectedBackupParts, setSelectedBackupParts] = useState({});
  const selectedBackupIds = Object.keys(selectedBackupParts);
  const toggleBackupPart = (part, checked) => setSelectedBackupParts((current) => {
    const next = { ...current };
    if (checked) next[part.id] = true;
    else delete next[part.id];
    return next;
  });
  const toggleVisibleBackupParts = (checked) => setSelectedBackupParts((current) => {
    const next = { ...current };
    parts.forEach((part) => {
      if (checked) next[part.id] = true;
      else delete next[part.id];
    });
    return next;
  });
  const selectedFastOrderRows = Object.values(selectedFastOrderParts);
  const toggleFastOrderPart = (part, checked) => setSelectedFastOrderParts((current) => {
    const next = { ...current };
    if (checked) next[part.id] = part;
    else delete next[part.id];
    return next;
  });
  const toggleVisibleFastOrderParts = (checked) => setSelectedFastOrderParts((current) => {
    const next = { ...current };
    parts.filter((part) => part.active !== false).forEach((part) => {
      if (checked) next[part.id] = part;
      else delete next[part.id];
    });
    return next;
  });

  useEffect(() => {
    clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setPage(1);
      setDebouncedQ(q.trim());
    }, 350);
    return () => clearTimeout(searchTimerRef.current);
  }, [q]);

  async function loadKpi(forceRefresh = false) {
    const data = await apiGet("/dashboard/", { forceRefresh });
    setKpi(data.kpi || {});
  }

  async function loadParts(forceRefresh = false) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", "50");
      if (debouncedQ) params.set("q", debouncedQ);
      if (warehouse) params.set("warehouse", warehouse);
      params.set("active", partView === "active" ? "true" : "false");

      const response = await apiGet(`/parts/?${params.toString()}`, { forceRefresh });
      setParts(response.results || []);
      setMeta({
        count: Number(response.count || 0),
        page: Number(response.page || 1),
        page_size: Number(response.page_size || 50),
        total_pages: Number(response.total_pages || 1),
        has_next: !!response.has_next,
        has_previous: !!response.has_previous,
      });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function ensureOptions() {
    return options || {};
  }

  async function openAddPart() {
    const loaded = await ensureOptions();
    if (loaded) setPartModal({});
  }

  async function openEditPart(part) {
    const loaded = await ensureOptions();
    if (loaded) setPartModal(part);
  }

  async function openStock(mode, part) {
    if (part?.active === false || partView === "inactive") return;
    const loaded = await ensureOptions();
    if (loaded) setStockModal({ mode, part });
  }

  async function refreshAfterMutation() {
    const requests = [loadParts(true)];
    if (auth.can("can_view_dashboard")) requests.push(loadKpi(true));
    await Promise.all(requests);
  }

  async function deletePart(part) {
    const ok = await confirm(
      `ลบอะไหล่ ${part.sku} · ${part.name} ถาวร? การลบนี้ย้อนกลับไม่ได้`,
      { title: "ยืนยันการลบ", confirmLabel: "ลบ", danger: true }
    );
    if (!ok) return;
    try {
      await apiDelete(`/parts/${part.id}/`);
      showToast(`ลบ ${part.sku} สำเร็จ`, "success");
      await refreshAfterMutation();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function handleDetected(value) {
    const scanned = String(value || "").trim();
    setScannerOpen(false);
    if (!scanned) return;
    setQ(scanned);
    setDebouncedQ(scanned);
    setPage(1);
  }

  useEffect(() => {
    // The Stock page is available to roles that do not have Dashboard access.
    // Do not call the protected dashboard KPI endpoint for those roles,
    // otherwise the expected 403 response shows a misleading permission popup.
    if (!auth.can("can_view_dashboard")) {
      setKpi({});
      return;
    }
    loadKpi().catch((err) => showToast(err.message, "error"));
  }, [auth.employee?.permissions?.can_view_dashboard]);

  useEffect(() => {
    loadParts();
  }, [page, debouncedQ, warehouse, partView]);

  useEffect(() => {
    const wrap = tableScrollRef.current;
    if (!wrap) return undefined;
    const update = () => setTableScrollWidth(wrap.scrollWidth);
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(wrap);
    if (wrap.firstElementChild) observer?.observe(wrap.firstElementChild);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [parts.length, loading]);

  const syncTop = (event) => {
    if (tableScrollRef.current) tableScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };
  const syncTable = (event) => {
    if (topScrollRef.current) topScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
  };

  const firstRow = meta.count ? (meta.page - 1) * meta.page_size + 1 : 0;
  const lastRow = Math.min(meta.page * meta.page_size, meta.count);

  return (
    <>
      <PageHeader
        title="Stock"
        actions={
          <>
            <BackupDownloadButton type="stock" selectedIds={selectedBackupIds} />
            {auth.can("can_view_parts") && auth.can("can_view_tooling") && auth.can("can_view_tools") && <BackupDownloadButton type="images" />}
            {auth.can("can_view_spare_sets") && <button className="btn ghost" onClick={() => navigate("/spare-sets")}>⚙ ชุดอะไหล่เครื่องจักร</button>}
            {auth.can("can_edit_parts") && (
              <button className="btn primary" onClick={openAddPart} disabled={optionsLoading}>
                {optionsLoading ? "กำลังโหลด..." : "+ เพิ่มรายการอะไหล่"}
              </button>
            )}
          </>
        }
      />


      {auth.can("can_view_dashboard") && (
        <div className="kpi-grid three stock-summary-kpis">
          <button type="button" className="kpi-card kpi-card-link overview-kpi-card" onClick={() => navigate("/stock")}>
            <span>จำนวนรายการอะไหล่</span>
            <StockKpiIcon type="parts" />
            <strong>{fmt(kpi.parts)}</strong>
            <small>รายการอะไหล่ทั้งหมด</small>
          </button>
          <button type="button" className="kpi-card danger kpi-card-link overview-kpi-card" onClick={() => navigate("/safety-stock")}>
            <span>Safety Stock</span>
            <StockKpiIcon type="safety" />
            <strong>{fmt(kpi.safety_stock)}</strong>
            <small>ต่ำกว่า Min และยังไม่ได้สั่ง</small>
          </button>
          <button type="button" className="kpi-card warning kpi-card-link overview-kpi-card" onClick={() => navigate("/orders")}>
            <span>Safety Stock currently Order</span>
            <StockKpiIcon type="orders" />
            <strong>{fmt(kpi.safety_stock_ordered)}</strong>
            <small>ต่ำกว่า Min แต่มี Order อยู่</small>
          </button>
        </div>
      )}

      <div className="tab-row page-tabs">
        <button className={`tab ${partView === "active" ? "active" : ""}`} onClick={() => { setPartView("active"); setPage(1); }}>
          Active Parts
        </button>
        <button className={`tab ${partView === "inactive" ? "active" : ""}`} onClick={() => { setPartView("inactive"); setPage(1); }}>
          Inactive Parts
        </button>
      </div>

      {auth.can("can_add_fast_order_from_stock") && partView === "active" && (
        <StockFastOrderActions
          parts={selectedFastOrderRows}
          defaultFactory={warehouse || "MM-4"}
          onClear={() => setSelectedFastOrderParts({})}
          onComplete={(result) => {
            if (result.error) showToast(result.error, "error");
            else showToast(`Fast Order: เพิ่มใหม่ ${result.added} · คืนรายการ ${result.restored} · มีอยู่แล้ว ${result.skipped}`, "success");
          }}
        />
      )}

      <section className="panel">
        <div className="toolbar">
          <input
            className="search-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหา Location / Part ID / Part Name / Detail / Maker / Remark..."
          />
          <button
            type="button"
            className="btn ghost"
            title="สแกน Barcode / QR Code"
            aria-label="สแกน Barcode หรือ QR Code"
            onClick={() => setScannerOpen(true)}
          >
            <QrCode01Icon size={18} aria-hidden="true" /> สแกน Barcode / QR
          </button>
          <select value={warehouse} onChange={(e) => { setWarehouse(e.target.value); setPage(1); }}>
            <option value="">คลังทั้งหมด</option>
            <option value="MM-4">Phase4</option>
            <option value="MM-11">Phase11</option>
          </select>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", margin: "4px 0 12px" }}>
          <small>{meta.count ? `แสดง ${firstRow}-${lastRow} จาก ${meta.count} รายการ` : "ไม่พบรายการ"}</small>
          <Pagination
            page={meta.page || 1}
            totalPages={meta.total_pages || 1}
            onChange={setPage}
            disabled={loading}
          />
        </div>

        {loading ? (
          <SkeletonRows count={8} columns={11} />
        ) : (
          <>
            <div ref={topScrollRef} className="table-scroll-top" onScroll={syncTop}>
              <div style={{ width: tableScrollWidth }} />
            </div>
            <div ref={tableScrollRef} className="table-wrap dashboard-stock-wrap" onScroll={syncTable}>
              <table className="dashboard-stock-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="เลือก Stock ทั้งหมดในหน้านี้เพื่อ Backup"
                        checked={parts.length > 0 && parts.every((part) => !!selectedBackupParts[part.id])}
                        onChange={(event) => toggleVisibleBackupParts(event.target.checked)}
                      />
                    </th>
                    {auth.can("can_add_fast_order_from_stock") && partView === "active" && (
                      <th><input type="checkbox" aria-label="เลือกอะไหล่ทั้งหมดในหน้านี้" checked={parts.length > 0 && parts.filter((part) => part.active !== false).every((part) => !!selectedFastOrderParts[part.id])} onChange={(event) => toggleVisibleFastOrderParts(event.target.checked)} /></th>
                    )}
                    <th>รูป</th>
                    <th>Warehouse</th>
                    <th>Location</th>
                    <th>Part ID</th>
                    <th>Part Name</th>
                    <th>Part Detail</th>
                    <th>Maker</th>
                    <th>Stock</th>
                    <th>Unit</th>
                    <th>สถานะ</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {parts.map((part) => {
                    const inactive = part.active === false || partView === "inactive";
                    return (
                      <tr
                        key={part.id}
                        onClick={() => setDetail(part)}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setDetail(part);
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        title="คลิกเพื่อดูรายละเอียด"
                        style={{ cursor: "pointer" }}
                      >
                        <td onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`เลือก ${part.sku} เพื่อ Backup`}
                            checked={!!selectedBackupParts[part.id]}
                            onChange={(event) => toggleBackupPart(part, event.target.checked)}
                          />
                        </td>
                        {auth.can("can_add_fast_order_from_stock") && partView === "active" && (
                          <td onClick={(event) => event.stopPropagation()}>
                            {!inactive && <StockFastOrderCheckbox part={part} checked={!!selectedFastOrderParts[part.id]} onChange={(checked) => toggleFastOrderPart(part, checked)} />}
                          </td>
                        )}
                        <td>
                          <div className="table-thumb">
                            <PartImage src={part.image_url || part.image_path} fallbackSrc={part.image_fallback_url} alt={part.name} />
                          </div>
                        </td>
                        <td>{part.warehouse_label}</td>
                        <td>{part.location_code || "-"}</td>
                        <td className="mono-cell"><b>{part.sku}</b></td>
                        <td className="part-name-cell">{part.name}</td>
                        <td className="detail-cell">{part.description || "-"}</td>
                        <td>{part.maker_name || "-"}</td>
                        <td className={`mono-cell ${!inactive && !isNoCountSku(part.sku) && Number(part.stock_qty) < Number(part.min_stock) ? "text-danger" : ""}`}>
                          <b>{stockDisplay(part)}</b>
                        </td>
                        <td>{part.unit_code}</td>
                        <td>
                          {inactive ? (
                            <span className="status muted">Inactive</span>
                          ) : (
                            part.stock_status === "ordering_now" && auth.can("can_view_orders") ? (
                              <span
                                className={`stock-state ${part.stock_status}`}
                                role="button"
                                tabIndex={0}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  navigate(`/orders?part=${encodeURIComponent(part.sku)}`);
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    navigate(`/orders?part=${encodeURIComponent(part.sku)}`);
                                  }
                                }}
                                aria-label={`ดู Order ของอะไหล่ ${part.sku}`}
                              >
                                {part.stock_status_label || "กำลังออเดอร์"}
                              </span>
                            ) : (
                              <span className={`stock-state ${part.stock_status || "normal"}`}>{part.stock_status_label || "normal"}</span>
                            )
                          )}
                        </td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <div className="row-actions">
                            <button className="mini primary" onClick={() => setDetail(part)}>รายละเอียด</button>
                            {auth.can("can_edit_parts") && (
                              <button className="mini" onClick={() => openEditPart(part)}>แก้ไข</button>
                            )}
                            {!inactive && auth.can("can_adjust_stock") && (
                              <button className="mini" onClick={() => setAdjust(part)}>ปรับยอด</button>
                            )}
                            {!inactive && auth.can("can_issue_stock") && (
                              <button className="mini danger" onClick={() => openStock("issue", part)}>เบิก</button>
                            )}
                            {!inactive && auth.can("can_receive_stock") && (
                              <button className="mini success" onClick={() => openStock("receive", part)}>รับเข้า</button>
                            )}
                            {inactive && auth.can("can_delete_parts") && (
                              <button className="mini danger" onClick={() => deletePart(part)}>ลบ</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {scannerOpen && (
        <BarcodeScannerModal onClose={() => setScannerOpen(false)} onDetected={handleDetected} />
      )}

      {detail && <PartDetailModal part={detail} onClose={() => setDetail(null)} />}

      {partModal !== null && (
        <PartModal
          part={partModal.id ? partModal : null}
          options={options || {}}
          onClose={() => setPartModal(null)}
          onSaved={async () => {
            const wasEdit = !!partModal.id;
            setPartModal(null);
            showToast(wasEdit ? "บันทึกการแก้ไขสำเร็จ" : "เพิ่มอะไหล่สำเร็จ", "success");
            await refreshAfterMutation();
          }}
        />
      )}

      {stockModal && (
        <StockModal
          {...stockModal}
          options={options || {}}
          canSelectRequester={auth.can("can_select_issue_requester")}
          onClose={() => setStockModal(null)}
          onSaved={async () => {
            const mode = stockModal.mode;
            setStockModal(null);
            showToast(
              mode === "issue" ? "เบิกของสำเร็จ" : "รับของเข้าสำเร็จ",
              "success"
            );
            await refreshAfterMutation();
          }}
        />
      )}

      {adjust && (
        <AdjustModal
          part={adjust}
          onClose={() => setAdjust(null)}
          onSaved={async () => {
            setAdjust(null);
            showToast("ปรับยอดสต็อกสำเร็จ", "success");
            await refreshAfterMutation();
          }}
        />
      )}
    </>
  );
}
