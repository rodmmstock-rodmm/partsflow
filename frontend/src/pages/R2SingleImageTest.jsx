import { useState } from "react";
import { apiPost } from "../api";
import { useAuth } from "../auth";

export default function R2SingleImageTest() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const role = String(auth.employee?.role || "").trim().toLowerCase();
  const isAdmin = role === "admin" || role === "administrator";
  const canRun = isAdmin && auth.can("can_edit_parts");

  async function runTest() {
    if (!canRun || busy) return;
    const approved = window.confirm(
      "ยืนยันย้ายรูปทดสอบ GMNP00049 ไป Cloudflare R2? ระบบจะอ่านรูปต้นฉบับจาก Supabase ขนาดไม่เกิน 1 MiB และจะไม่ลบรูปต้นฉบับ"
    );
    if (!approved) return;

    setBusy(true);
    setError("");
    setResult(null);
    try {
      const data = await apiPost("/admin/images/migrate-r2-test/", { sku: "GMNP00049" });
      setResult(data);
    } catch (err) {
      setError(err?.message || "ทดสอบย้ายรูปไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  if (!canRun) {
    return (
      <section className="page">
        <h1>ทดสอบย้ายรูปไป R2</h1>
        <p role="alert">หน้านี้อนุญาตเฉพาะบัญชี ADMIN ที่มีสิทธิ์แก้ไขอะไหล่เท่านั้น</p>
      </section>
    );
  }

  return (
    <section className="page" style={{ maxWidth: 760, margin: "0 auto", padding: 20 }}>
      <h1>ทดสอบย้ายรูปไป Cloudflare R2</h1>
      <p>ทดสอบเพียง 1 รายการ: <strong>GMNP00049</strong></p>
      <ul>
        <li>จำกัดการอ่านรูปต้นฉบับจาก Supabase ไม่เกิน 1 MiB</li>
        <li>ตรวจสอบขนาดไฟล์, Content-Type และ SHA-256 หลังคัดลอกไป R2</li>
        <li>เปลี่ยนแหล่งรูปของรายการนี้เป็น R2 เมื่อการตรวจสอบผ่านเท่านั้น</li>
        <li>ไม่ลบหรือแก้ไขไฟล์ต้นฉบับใน Supabase</li>
      </ul>
      <button type="button" onClick={runTest} disabled={busy} style={{ padding: "12px 18px", borderRadius: 8, border: 0, background: "#2563eb", color: "#fff", fontWeight: 600, opacity: busy ? 0.65 : 1 }}>
        {busy ? "กำลังทดสอบ..." : "เริ่มทดสอบย้ายรูป GMNP00049"}
      </button>
      {error && <p role="alert" style={{ color: "#b91c1c", marginTop: 16 }}>{error}</p>}
      {result && (
        <div role="status" style={{ marginTop: 20, padding: 16, border: "1px solid #cbd5e1", borderRadius: 10, background: "#f8fafc", overflowWrap: "anywhere" }}>
          <h2 style={{ marginTop: 0 }}>{result.already_migrated ? "รูปนี้อยู่บน R2 อยู่แล้ว" : result.success ? "ย้ายรูปและตรวจสอบสำเร็จ" : "ผลการทดสอบ"}</h2>
          <p>Part ID: <strong>{result.sku || "GMNP00049"}</strong></p>
          <p>แหล่งรูป: <strong>{result.provider || (result.already_migrated ? "r2" : "-")}</strong></p>
          {result.size_bytes != null && <p>ขนาดไฟล์: {Number(result.size_bytes).toLocaleString()} bytes</p>}
          {result.sha256_match != null && <p>SHA-256 ตรงกับต้นฉบับ: <strong>{result.sha256_match ? "ใช่" : "ไม่ใช่"}</strong></p>}
          <p>ต้นฉบับ Supabase: <strong>{result.supabase_original_preserved === true || result.already_migrated ? "ยังคงเก็บไว้" : "ไม่ได้ยืนยัน"}</strong></p>
          {result.object_path && <small>R2 object: {result.object_path}</small>}
          {result.already_migrated && <p>ระบบแจ้งว่ารายการนี้ถูกเปลี่ยนไปใช้ R2 แล้ว จึงไม่ได้คัดลอกซ้ำ</p>}
        </div>
      )}
    </section>
  );
}
