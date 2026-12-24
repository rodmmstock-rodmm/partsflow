import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload } from "../api";
import { optimizeImageForUpload } from "../utils/imageUpload";
import { useAuth } from "../auth";
import { Alert, Modal, PageHeader, formatDMY } from "../components/Common";
import { useFeedback } from "../feedback";
import BackupDownloadButton from "../components/BackupDownloadButton";
import CorbelMetricCard from "../components/CorbelMetricCard";
import "./ToolsCards.css";

function EmptyToolImage({ className = "" }) {
  return (
    <span className={`tool-empty-image ${className}`} aria-label="ยังไม่มีรูปภาพ" role="img">
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="m24 5 17 9.5v19L24 43 7 33.5v-19L24 5Z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"/>
        <path d="m7.5 14.8 16.5 9.4 16.5-9.4M24 24.2V42M15.5 10l17 9.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"/>
      </svg>
    </span>
  );
}

// The URL encoded in every QR code. Scanning it opens the public,
// no-login borrow/return form at /tool-scan/<code>.
function scanUrl(code) {
  return `${window.location.origin}/tool-scan/${encodeURIComponent(code)}`;
}

export function ToolModal({ row, onClose, onSaved }) {
  const [form, setForm] = useState(
    row || { code: "", name: "", category: "", maker: "", serial_number: "", warehouse: "", location: "", remark: "", active: true }
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const set = (k, v) => setForm((x) => ({ ...x, [k]: v }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const saved = row
        ? await apiPatch(`/tools/${row.id}/`, form)
        : await apiPost("/tools/", form);
      if (imageFile && saved?.id) {
        const data = new FormData();
        const optimizedImage = await optimizeImageForUpload(imageFile);
        data.append("image", optimizedImage);
        await apiUpload(`/tools/${saved.id}/image/`, data);
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={row ? "แก้ไขอุปกรณ์" : "เพิ่มอุปกรณ์"} onClose={onClose}>
      <form onSubmit={save}>
        <div className="form-grid">
          <label className="field">
            <span>Code *</span>
            <input required value={form.code} onChange={(e) => set("code", e.target.value)} />
          </label>
          <label className="field">
            <span>ชื่ออุปกรณ์ *</span>
            <input required value={form.name} onChange={(e) => set("name", e.target.value)} />
          </label>
          <label className="field">
            <span>Model</span>
            <input value={form.category || ""} onChange={(e) => set("category", e.target.value)} />
          </label>
          <label className="field">
            <span>Maker</span>
            <input value={form.maker || ""} onChange={(e) => set("maker", e.target.value)} />
          </label>
          <label className="field">
            <span>Serial Number</span>
            <input value={form.serial_number || ""} onChange={(e) => set("serial_number", e.target.value)} />
          </label>
          <label className="field">
            <span>Warehouse *</span>
            <select required value={form.warehouse || ""} onChange={(e) => set("warehouse", e.target.value)}>
              <option value="">เลือก Warehouse</option>
              <option value="Phase4">Phase4</option>
              <option value="Phase11">Phase11</option>
            </select>
          </label>
          <label className="field">
            <span>เก็บไว้ที่</span>
            <input value={form.location || ""} onChange={(e) => set("location", e.target.value)} />
          </label>
          <label className="field span2">
            <span>รูปภาพอุปกรณ์</span>
            {form.image_url && !imageFile && <img src={form.image_url} alt="รูปอุปกรณ์ปัจจุบัน" style={{ width: 120, height: 90, objectFit: "contain", borderRadius: 8, background: "#f3f6fa" }} />}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
            <small>รองรับ JPG, PNG, WEBP, GIF, HEIC ขนาดไม่เกิน 10 MB</small>
          </label>
          <label className="field span2">
            <span>Remark</span>
            <textarea rows="2" value={form.remark || ""} onChange={(e) => set("remark", e.target.value)} />
          </label>
        </div>
        <Alert>{error}</Alert>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={busy}>
            บันทึก
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ToolQrModal({ tool, onClose }) {
  const [dataUrl, setDataUrl] = useState("");

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(scanUrl(tool.code), { width: 320, margin: 1 }).then((url) => {
      if (alive) setDataUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [tool.code]);

  function printQr() {
    const win = window.open("", "_blank", "width=420,height=560");
    if (!win) return;
    win.document.write(`
      <html><head><title>QR ${tool.code}</title>
      <style>
        body{font-family:sans-serif;text-align:center;padding:24px}
        img{width:260px;height:260px}
        h2{margin:12px 0 2px;font-size:16px}
        p{margin:0;color:#555;font-size:12px}
      </style></head>
      <body>
        <img src="${dataUrl}"/>
        <h2>${tool.code}</h2>
        <p>${tool.name}</p>
        <script>window.onload=()=>{window.print();}</script>
      </body></html>
    `);
    win.document.close();
  }

  return (
    <Modal title={`QR Code - ${tool.code}`} onClose={onClose}>
      <div className="tool-qr-box">
        {dataUrl ? <img src={dataUrl} alt={`QR ${tool.code}`} /> : <div className="empty">กำลังสร้าง QR...</div>}
        <div className="tool-qr-caption">
          <strong>{tool.code}</strong>
          <span>{tool.name}</span>
        </div>
      </div>
      <div className="modal-actions">
        <a className="btn ghost" href={dataUrl} download={`${tool.code}.png`}>
          ดาวน์โหลด PNG
        </a>
        <button type="button" className="btn primary" onClick={printQr} disabled={!dataUrl}>
          พิมพ์
        </button>
      </div>
    </Modal>
  );
}

function EquipmentTab() {
  const auth = useAuth();
  const { confirm } = useFeedback();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [modal, setModal] = useState(undefined);
  const [qrTool, setQrTool] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);

  async function load() {
    try {
      const d = await apiGet("/tools/");
      setRows(d.results || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    let alive = true;
    // Keep automatic cross-user status refresh while using the shared
    // 60-second GET cache to avoid repeatedly downloading the full list.
    const refresh = async () => {
      try {
        const d = await apiGet("/tools/");
        if (alive) {
          setRows(d.results || []);
          setError("");
        }
      } catch (err) {
        if (alive) setError(err.message);
      }
    };
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!previewImage) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewImage]);

  const borrowedCount = useMemo(() => rows.filter((row) => row.status === "BORROWED").length, [rows]);
  const availableCount = rows.length - borrowedCount;

  const shown = useMemo(
    () =>
      rows.filter(
        (x) => !q || `${x.code} ${x.name} ${x.category} ${x.maker} ${x.serial_number} ${x.warehouse} ${x.location}`.toLowerCase().includes(q.toLowerCase())
      ),
    [rows, q]
  );

  async function remove(x) {
    const ok = await confirm(`ยืนยันลบอุปกรณ์ ${x.code}?`, {
      title: "ยืนยันการลบ",
      confirmLabel: "ลบ",
      danger: true,
    });
    if (!ok) return;
    setError("");
    try {
      await apiDelete(`/tools/${x.id}/`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="panel">
      <div className="section-head">
        <h2>จัดการรายการอุปกรณ์เครื่องมือ</h2>
        {auth.can("can_add_tool") && (
          <button className="btn primary" onClick={() => setModal(null)}>
            + เพิ่มอุปกรณ์
          </button>
        )}
      </div>
      <div className="pf-corbel-metrics tools-corbel-metrics" aria-label="สรุปสถานะอุปกรณ์">
        <CorbelMetricCard label="อุปกรณ์ทั้งหมด" value={rows.length.toLocaleString("en-US")} detail="รายการในระบบ" icon="parts" tone="blue" />
        <CorbelMetricCard label="พร้อมใช้งาน" value={availableCount.toLocaleString("en-US")} detail="ไม่ได้อยู่ระหว่างการยืม" icon="safety" tone="mint" />
        <CorbelMetricCard label="กำลังถูกยืม" value={borrowedCount.toLocaleString("en-US")} detail="ยังไม่คืนอุปกรณ์" icon="orders" tone="rose" />
      </div>
      <Alert>{error}</Alert>
      <div className="toolbar">
        <input
          className="search-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ค้นหา Code / ชื่อ / Model / Maker / Warehouse / ที่เก็บ..."
        />
      </div>
      {shown.length === 0 ? (
        <div className="gauge-equipment-empty empty">
          {rows.length === 0 ? "ยังไม่มีรายการอุปกรณ์" : "ไม่พบอุปกรณ์ที่ค้นหา"}
        </div>
      ) : (
        <div className="gauge-equipment-grid">
          {shown.map((x) => (
            <article className="gauge-equipment-card" key={x.id}>
              <div className="gauge-equipment-card-top">
                {x.image_url ? (
                  <button
                    type="button"
                    className="gauge-equipment-photo-button"
                    aria-label={`ขยายรูปภาพ ${x.name}`}
                    title="คลิกเพื่อขยายรูปภาพ"
                    onClick={() => setPreviewImage({ url: x.image_url, name: x.name })}
                  >
                    <span className="gauge-equipment-photo">
                      <img src={x.image_url} alt={x.name} loading="lazy" />
                    </span>
                  </button>
                ) : (
                  <div className="gauge-equipment-photo">
                    <EmptyToolImage className="gauge-equipment-placeholder" />
                  </div>
                )}
                <div className="gauge-equipment-identity">
                  <span className="gauge-equipment-code">{x.code}</span>
                  <span className={`status ${x.status === "BORROWED" ? "warning" : "success"}`}>
                    {x.status_label}
                  </span>
                </div>
              </div>
              <div className="gauge-equipment-card-body">
                <h3>{x.name}</h3>
                <div className="gauge-equipment-meta">
                  <div><span>Model</span><strong>{x.category || "-"}</strong></div>
                  <div><span>Maker</span><strong>{x.maker || "-"}</strong></div>
                  <div><span>Serial Number</span><strong>{x.serial_number || "-"}</strong></div>
                  <div><span>Warehouse</span><strong>{x.warehouse || "-"}</strong></div>
                  <div className="gauge-equipment-location"><span>เก็บไว้ที่</span><strong>{x.location || "-"}</strong></div>
                </div>
              </div>
              <div className="gauge-equipment-card-actions">
                <button type="button" className="mini" onClick={() => setQrTool(x)}>QR</button>
                {(auth.can("can_edit_tool") || auth.can("can_delete_tool")) && (
                  <div className="row-actions">
                    {auth.can("can_edit_tool") && (
                      <button className="mini" onClick={() => setModal(x)}>แก้ไข</button>
                    )}
                    {auth.can("can_delete_tool") && (
                      <button className="mini danger" onClick={() => remove(x)}>ลบ</button>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {previewImage && createPortal(
        <div
          className="gauge-image-preview-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviewImage(null);
          }}
        >
          <section
            className="gauge-image-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`รูปภาพ ${previewImage.name}`}
          >
            <div className="gauge-image-preview-header">
              <h3>{previewImage.name}</h3>
              <button type="button" className="btn ghost" aria-label="ปิดรูปภาพ" onClick={() => setPreviewImage(null)}>
                ปิด ✕
              </button>
            </div>
            <img src={previewImage.url} alt={previewImage.name} />
          </section>
        </div>,
        document.body
      )}
      {modal !== undefined && (
        <ToolModal
          row={modal}
          onClose={() => setModal(undefined)}
          onSaved={() => {
            setModal(undefined);
            load();
          }}
        />
      )}
      {qrTool && <ToolQrModal tool={qrTool} onClose={() => setQrTool(null)} />}
    </section>
  );
}

function HistoryTab() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (outstandingOnly) params.set("outstanding", "true");
    apiGet(`/tools/history/?${params.toString()}`)
      .then((d) => alive && setRows(d.results || []))
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [q, outstandingOnly]);

  return (
    <section className="panel">
      <div className="section-head">
        <h2>ประวัติการเบิก-คืนอุปกรณ์</h2>
      </div>
      <Alert>{error}</Alert>
      <div className="toolbar">
        <input
          className="search-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ค้นหา Code / ชื่ออุปกรณ์ / ผู้เบิก..."
        />
        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={outstandingOnly}
            onChange={(e) => setOutstandingOnly(e.target.checked)}
          />
          แสดงเฉพาะที่ยังไม่คืน
        </label>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>อุปกรณ์</th>
              <th>ผู้เบิก</th>
              <th>วัตถุประสงค์</th>
              <th>วันที่เบิก</th>
              <th>วันที่คืน</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="empty">
                  กำลังโหลด...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty">
                  ไม่มีประวัติ
                </td>
              </tr>
            ) : (
              rows.map((l) => (
                <tr key={l.id}>
                  <td className="mono-cell">{l.tool_code}</td>
                  <td>{l.image_url ? <img src={l.image_url} alt={l.tool_name} loading="lazy" style={{ width: 48, height: 42, objectFit: "contain", verticalAlign: "middle", marginRight: 8 }} /> : null}{l.tool_name}<small style={{ display: "block" }}>{l.maker || "-"}</small></td>
                  <td>{l.borrower_name}</td>
                  <td>{l.purpose || "-"}</td>
                  <td>{formatDMY(l.borrowed_at, true)}</td>
                  <td>{formatDMY(l.returned_at, true)}</td>
                  <td>
                    <span className={`status ${l.is_outstanding ? "warning" : "success"}`}>
                      {l.is_outstanding ? "ยังไม่คืน" : "คืนแล้ว"}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Tools() {
  const auth = useAuth();
  const [tab, setTab] = useState("equipment");
  return (
    <>
      <PageHeader
        title="ยืม-คืนอุปกรณ์เครื่องมือ"
        subtitle="จัดการอุปกรณ์ สร้าง QR Code สำหรับสแกนเบิก/คืน และดูประวัติการเบิก-คืน"
        actions={<><BackupDownloadButton type="gauge" />{auth.can("can_view_parts") && auth.can("can_view_tooling") && auth.can("can_view_tools") && <BackupDownloadButton type="images" />}</>}
      />
      <div className="tab-row page-tabs">
        <button className={`tab ${tab === "equipment" ? "active" : ""}`} onClick={() => setTab("equipment")}>
          จัดการรายการอุปกรณ์
        </button>
        <button className={`tab ${tab === "history" ? "active" : ""}`} onClick={() => setTab("history")}>
          ประวัติการเบิก-คืน
        </button>
      </div>
      {tab === "equipment" ? <EquipmentTab /> : <HistoryTab />}
    </>
  );
}
