import { useEffect, useState } from "react";
import { apiGet, apiPatch, apiPost } from "../api";

function presetKey(factory, partId, machineId = "") {
  return `${factory}:${machineId || ""}:${partId}`;
}

export function StockFastOrderCheckbox({ part, checked, onChange }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={`เลือก ${part.sku || "อะไหล่"} สำหรับ Backup Excel และ Fast Order`}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        event.stopPropagation();
        onChange(event.target.checked);
      }}
    />
  );
}

export default function StockFastOrderActions({
  parts,
  onClear,
  onComplete,
  defaultFactory = "MM-4",
}) {
  const [factory, setFactory] = useState(defaultFactory);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (defaultFactory === "MM-4" || defaultFactory === "MM-11") {
      setFactory(defaultFactory);
    }
  }, [defaultFactory]);

  if (!parts.length) return null;

  async function addSelected() {
    setBusy(true);
    try {
      const [activeResponse, inactiveResponse] = await Promise.all([
        apiGet("/fast-orders/?active=true"),
        apiGet("/fast-orders/?active=false"),
      ]);
      const active = activeResponse.results || [];
      const inactive = inactiveResponse.results || [];
      const activeKeys = new Set(
        active.map((row) => presetKey(row.factory, row.part_id, row.machine_id))
      );
      const inactiveByKey = new Map(
        inactive.map((row) => [presetKey(row.factory, row.part_id, row.machine_id), row])
      );

      let added = 0;
      let restored = 0;
      let skipped = 0;
      for (const part of parts) {
        const key = presetKey(factory, part.id, "");
        if (activeKeys.has(key)) {
          skipped += 1;
          continue;
        }
        const oldPreset = inactiveByKey.get(key);
        if (oldPreset) {
          await apiPatch(`/fast-orders/${oldPreset.id}/`, { active: true });
          restored += 1;
          activeKeys.add(key);
          continue;
        }
        const suggested = Math.ceil(Number(part.reorder_qty) || 0);
        await apiPost("/fast-orders/", {
          part_id: part.id,
          factory,
          machine_id: "",
          amount: suggested > 0 ? suggested : 1,
          remark: "",
        });
        added += 1;
        activeKeys.add(key);
      }
      onComplete?.({ added, restored, skipped });
      onClear?.();
    } catch (error) {
      onComplete?.({ error: error.message || "เพิ่มรายการไปยัง Fast Order ไม่สำเร็จ" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stock-fast-order-actions" style={{
      display: "flex",
      alignItems: "center",
      gap: 10,
      flexWrap: "wrap",
      padding: "10px 12px",
      margin: "8px 0 12px",
      background: "#eef6fd",
      border: "1px solid #cfe2f5",
      borderRadius: 10,
    }}>
      <strong>เลือกแล้ว {parts.length} รายการ</strong>
      <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span>Factory</span>
        <select value={factory} onChange={(event) => setFactory(event.target.value)} disabled={busy}>
          <option value="MM-4">Phase4</option>
          <option value="MM-11">Phase11</option>
        </select>
      </label>
      <button type="button" className="btn primary" onClick={addSelected} disabled={busy}>
        {busy ? "กำลังเพิ่ม..." : "เพิ่มไปยัง Fast Order"}
      </button>
      <button type="button" className="btn ghost" onClick={onClear} disabled={busy}>
        ยกเลิกการเลือก
      </button>
    </div>
  );
}
