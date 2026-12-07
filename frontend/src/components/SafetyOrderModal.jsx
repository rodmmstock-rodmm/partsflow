import { useEffect, useMemo, useRef, useState } from "react";
import { apiPost } from "../api";
import { Alert, Modal, SearchableSelect, fmt } from "./Common";
import { useOptions } from "../optionsContext";

function suggestedQty(row) {
  if (row.item_type === "TOOLING") return row.order_qty == null || row.order_qty === "" ? "" : Number(row.order_qty);
  const preset = Number(row.order_qty || 0);
  if (preset > 0) return Math.max(1, Math.ceil(preset));
  const gap = Number(row.min_stock || 0) - Number(row.stock_qty || 0);
  return Math.max(1, Math.ceil(gap > 0 ? gap : 1));
}

function unitsMatch(a, b) {
  return String(a || "").trim().toUpperCase() === String(b || "").trim().toUpperCase();
}

export default function SafetyOrderModal({ rows, employee, onClose, onSaved }) {
  const { options, loading } = useOptions();
  const [job, setJob] = useState("SPARE");
  const [orderedById, setOrderedById] = useState(employee?.id || "");
  const [remark, setRemark] = useState("Safety Stock");
  const [items, setItems] = useState(() => rows.map(row => {
    const stockUnit = row.unit || row.unit_code || "";
    return {
      item_type: row.item_type === "TOOLING" ? "TOOLING" : "PART",
      part_id: row.item_type === "TOOLING" ? "" : row.id,
      tooling_item_id: row.item_type === "TOOLING" ? row.id : "",
      sku: row.sku || "TOOLING",
      name: row.name,
      detail: row.detail || row.description || "",
      maker: row.maker || row.maker_name || "",
      unit_code: stockUnit,
      purchase_unit: row.default_purchase_unit || stockUnit,
      conversion: row.default_purchase_unit_conversion ?? 1,
      stock_qty: row.quantity ?? row.stock_qty ?? 0,
      min_stock: row.min_quantity ?? row.min_stock ?? 0,
      amount: suggestedQty(row),
      machine_id: row.last_machine_id || "",
      factory: row.warehouse === "MM-11" ? "MM-11" : "MM-4",
    };
  }));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const appliedDefaultsRef = useRef(false);

  useEffect(() => {
    if (loading || appliedDefaultsRef.current) return;
    appliedDefaultsRef.current = true;
    if (!orderedById && employee?.id) setOrderedById(employee.id);
    const common = (options.machines || []).find(x => String(x.code || "").trim().toUpperCase() === "COMMON");
    if (common) setItems(xs => xs.map(i => i.machine_id ? i : { ...i, machine_id: common.id }));
  }, [loading, options]);

  const invalid = useMemo(() => items.some(x =>
    !x.machine_id ||
    !Number.isInteger(Number(x.amount)) ||
    Number(x.amount) <= 0 ||
    (x.item_type !== "TOOLING" && (
      !String(x.purchase_unit || "").trim() ||
      (!unitsMatch(x.purchase_unit, x.unit_code) &&
        (!Number.isInteger(Number(x.conversion)) || Number(x.conversion) <= 0))
    ))
  ), [items]);
  const update = (i, p) => setItems(xs => xs.map((x, n) => n === i ? { ...x, ...p } : x));

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!orderedById) return setError("กรุณาเลือกชื่อผู้สั่ง");
    if (!job) return setError("กรุณาเลือก JOB");
    if (invalid) return setError("กรุณาเลือก Machine และใส่จำนวน Order และจำนวนหน่วย Stock ต่อหน่วยซื้อเป็นเลขจำนวนเต็มมากกว่า 0 ให้ครบทุกแถว");
    setBusy(true);
    try {
      const result = await apiPost("/orders/batch/", {
        job, ordered_by_id: orderedById, remark,
        items: items.map(x => {
          const sameUnit = unitsMatch(x.purchase_unit, x.unit_code);
          return {
            ...(x.item_type === "TOOLING"
              ? { tooling_item_id: x.tooling_item_id, item_type: "TOOLING" }
              : { part_id: x.part_id, item_type: "PART" }),
            part_name: x.name,
            part_detail: x.detail,
            maker: x.maker,
            unit: x.item_type === "TOOLING" ? x.unit_code : x.purchase_unit,
            stock_unit_conversion: x.item_type === "TOOLING" || sameUnit ? 1 : Number(x.conversion),
            amount: Number(x.amount),
            machine_id: x.machine_id,
            factory: x.factory,
          };
        }),
      });
      onSaved(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Review ก่อนสร้าง Order · ${rows.length} รายการ`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="alert success">สร้างผ่านระบบ Order เดิม โดยแยกประเภท Spare Parts / Tooling ชัดเจน และยังไม่ Receive Stock จนกว่าจะผ่าน workflow รับของตามปกติ</div>
        <div className="form-grid three safety-order-shared">
          <label className="field"><span>JOB *</span><select value={job} onChange={e => setJob(e.target.value)} disabled={loading}><option value="SPARE">SPARE</option>{(options.jobs || []).filter(x => x !== "SPARE").map(x => <option key={x} value={x}>{x}</option>)}</select></label>
          <label className="field"><span>ชื่อผู้สั่ง *</span><SearchableSelect required value={orderedById} options={options.employees || []} onChange={setOrderedById} disabled={loading} getLabel={x => x.name} getSearchText={x => `${x.employee_code || ""} ${x.name || ""} ${x.department || ""}`} placeholder="พิมพ์ชื่อพนักงาน" /></label>
          <label className="field"><span>ผู้บันทึก</span><input readOnly value={employee?.name || ""} /></label>
          <label className="field span3"><span>Remark</span><input value={remark} onChange={e => setRemark(e.target.value)} /></label>
        </div>
        <div className="safety-order-review-list">
          {items.map((item, index) => {
            const sameUnit = unitsMatch(item.purchase_unit, item.unit_code);
            return (
              <div className="safety-order-review-row" key={item.item_type === "TOOLING" ? item.tooling_item_id : item.part_id}>
                <div className="safety-order-review-part">
                  <b>{item.item_type === "TOOLING" ? "TOOLING" : item.sku}</b>
                  <strong>{item.name}</strong>
                  <small><span className="badge">{item.item_type === "TOOLING" ? "Tooling" : "Spare Parts"}</span> Stock {fmt(item.stock_qty)} · Min {fmt(item.min_stock)} {item.unit_code}</small>
                </div>
                <label className="field"><span>Factory</span><select value={item.factory} onChange={e => update(index, { factory: e.target.value })}><option value="MM-4">Phase4</option><option value="MM-11">Phase11</option></select></label>
                <label className="field safety-machine-field"><span>Machine *</span><SearchableSelect required value={item.machine_id} options={options.machines || []} onChange={value => update(index, { machine_id: value })} disabled={loading} getLabel={x => x.code} getSearchText={x => `${x.code || ""} ${x.location || ""}`} placeholder="พิมพ์รหัส Machine" /></label>
                <label className="field"><span>จำนวน Order *</span><input type="number" min="1" step="1" value={item.amount} onChange={e => update(index, { amount: e.target.value })} /></label>
                {item.item_type !== "TOOLING" && <>
                  <label className="field">
                    <span>หน่วยจัดซื้อ *</span>
                    <select value={item.purchase_unit} onChange={e => update(index, {
                      purchase_unit: e.target.value,
                      conversion: unitsMatch(e.target.value, item.unit_code) ? 1 : item.conversion,
                    })}>
                      {Array.from(new Set([...(options.units || []).map(unit => unit.code), item.purchase_unit, item.unit_code].filter(Boolean))).map(unit => (
                        <option key={unit} value={unit}>{unit}</option>
                      ))}
                    </select>
                  </label>
                  {!sameUnit && <label className="field">
                    <span>{item.unit_code || "หน่วย Stock"} ต่อหน่วยซื้อ *</span>
                    <input type="number" min="1" step="1" value={item.conversion} onChange={e => update(index, { conversion: e.target.value })} />
                    <small>รับเข้า Stock {fmt(Number(item.amount) * Number(item.conversion || 0))} {item.unit_code}</small>
                  </label>}
                  {sameUnit && <div className="field"><span>การแปลงหน่วย</span><small>หน่วยซื้อและหน่วย Stock ตรงกัน ({item.unit_code}) จึงไม่ต้องแปลงหน่วย · 1:1</small></div>}
                </>}
              </div>
            );
          })}
        </div>
        <Alert>{error}</Alert>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button><button className="btn primary" disabled={busy || loading}>{busy ? "กำลังสร้าง Order..." : `สร้าง Order ${items.length} รายการ`}</button></div>
      </form>
    </Modal>
  );
}
