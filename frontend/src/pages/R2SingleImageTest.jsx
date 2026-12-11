import { useRef, useState } from "react";
import { apiPost } from "../api";
import { useAuth } from "../auth";

const APPROVED_BYTES = 759001251;

export default function R2SingleImageTest() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);

  const role = String(auth.employee?.role || "").trim().toLowerCase();
  const isAdmin = role === "admin" || role === "administrator";
  const canRun = isAdmin && auth.can("can_edit_parts");

  async function runBatchMigration() {
    if (!canRun || busy) return;
    const approved = window.confirm(
      "ยืนยันเริ่มย้ายรูปที่อ้างอิงอยู่จริงไป Cloudflare R2?\n" +
      "วงเงิน Supabase Egress สูงสุด 723.84 MiB (759,001,251 bytes)\n" +
      "ระบบจะย้ายเป็นชุด ตรวจสอบ SHA-256 และเก็บต้นฉบับ Supabase ไว้"
    );
    if (!approved) return;

    stopRef.current = false;
    setStopping(false);
    setBusy(true);
    setError("");
    setResult(null);
    try {
      let latest = null;
      do {
        latest = await apiPost("/admin/images/migrate-r2-batch/", {});
        setResult(latest);
        if (latest.budget_stopped || latest.complete) break;
      } while (!stopRef.current);
    } catch (err) {
      setError(err?.message || "ย้ายรูปเป็นชุดไม่สำเร็จ สามารถกดดำเนินการต่อได้");
    } finally {
      setBusy(false);
      setStopping(false);
    }
  }

  function stopAfterCurrentBatch() {
    stopRef.current = true;
    setStopping(true);
  }

  if (!canRun) {
    return (
      <section className="page">
        <h1>ย้ายรูปไป R2</h1>
        <p role="alert">หน้านี้อนุญาตเฉพาะบัญชี ADMIN ที่มีสิทธิ์แก้ไขอะไหล่เท่านั้น</p>
      </section>
    );
  }

  const usedBytes = Number(result?.bytes_reserved || 0);
  const percent = Math.min(100, (usedBytes / APPROVED_BYTES) * 100);

  return (
    <section className="page" style={{ maxWidth: 760, margin: "0 auto", padding: 20 }}>
      <h1>ย้ายรูปไป Cloudflare R2</h1>
      <p>ย้ายเฉพาะรูปที่ยังถูกอ้างอิงจาก Stock, Tooling, Gauge Control และ Employee</p>
      <ul>
        <li>ย้ายครั้งละไม่เกิน 32 MiB และทำงานต่อได้แม้ปิดหน้าแล้วเปิดใหม่</li>
        <li>ตรวจสอบขนาด, Content-Type และ SHA-256 ก่อนเปลี่ยนแหล่งรูปเป็น R2</li>
        <li>รูปต้นฉบับใน Supabase จะไม่ถูกลบหรือแก้ไข</li>
        <li>ไฟล์ที่ไม่ตรงกับรายการปัจจุบันจะไม่ถูกย้าย</li>
        <li>มีเพดาน Egress ฝั่ง Backend รวม 759,001,251 bytes (723.84 MiB)</li>
      </ul>
      <button type="button" onClick={runBatchMigration} disabled={busy || result?.complete || result?.budget_stopped} style={{ padding: "12px 18px", borderRadius: 8, border: 0, background: "#2563eb", color: "#fff", fontWeight: 600, opacity: busy || result?.complete || result?.budget_stopped ? 0.65 : 1 }}>
        {busy ? "กำลังย้ายรูปเป็นชุด..." : result?.complete ? "ย้ายครบแล้ว" : result?.budget_stopped ? "หยุดแล้ว — ถึงเพดาน Egress" : result ? "ดำเนินการย้ายต่อ" : "เริ่มย้ายรูปทั้งหมด"}
      </button>
      {busy && (
        <button type="button" onClick={stopAfterCurrentBatch} disabled={stopping} style={{ marginLeft: 10, padding: "12px 18px", borderRadius: 8 }}>
          {stopping ? "กำลังหยุดหลังจบชุดนี้..." : "หยุดหลังจบชุดนี้"}
        </button>
      )}
      {error && <p role="alert" style={{ color: "#b91c1c", marginTop: 16 }}>{error}</p>}
      {result && (
        <div role="status" style={{ marginTop: 20, padding: 16, border: "1px solid #cbd5e1", borderRadius: 10, background: "#f8fafc", overflowWrap: "anywhere" }}>
          <h2 style={{ marginTop: 0 }}>{result.complete ? "ย้ายรูปครบตามรายการแล้ว" : result.budget_stopped ? "หยุดเพราะถึงเพดาน Egress" : "ความคืบหน้าการย้ายรูป"}</h2>
          <p>ตรวจสอบและย้ายสำเร็จ: <strong>{Number(result.objects_verified || 0).toLocaleString()}</strong> / {Number(result.total_objects || 0).toLocaleString()} ไฟล์</p>
          <p>รายการที่มีปัญหา: <strong>{Number(result.objects_failed || 0).toLocaleString()}</strong></p>
          <p>Supabase Egress ที่กันวงเงินไว้: <strong>{usedBytes.toLocaleString()} bytes</strong> / {APPROVED_BYTES.toLocaleString()} bytes ({(usedBytes / 1048576).toFixed(2)} MiB)</p>
          <div style={{ height: 10, borderRadius: 8, background: "#e2e8f0", overflow: "hidden" }}>
            <div style={{ width: percent + "%", height: "100%", background: "#2563eb" }} />
          </div>
          <p>ความคืบหน้ารายการ: {Number(result.cursor || 0).toLocaleString()} / {Number(result.total_objects || 0).toLocaleString()}</p>
          {result.results?.length > 0 && (
            <details>
              <summary>รายละเอียดชุดล่าสุด ({result.results.length} รายการ)</summary>
              <ul>{result.results.map((item, index) => (
                <li key={item.object_path || index}>
                  {item.status}: {item.object_path}
                  {item.size_bytes != null ? " (" + Number(item.size_bytes).toLocaleString() + " bytes)" : ""}
                  {item.detail ? " — " + item.detail : ""}
                </li>
              ))}</ul>
            </details>
          )}
          <p>ต้นฉบับ Supabase ยังคงเก็บไว้ทั้งหมด</p>
        </div>
      )}
    </section>
  );
}
