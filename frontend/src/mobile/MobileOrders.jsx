import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { apiDelete, apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Alert, fmt, formatDMY } from "../components/Common";
import { useFeedback } from "../feedback";
import MultiMachineOrderInfoModal from "../components/MultiMachineOrderInfoModal";
import NormalPurchaseModal from "../components/NormalPurchaseModal";
import BulkOrderQuotationModal from "../components/BulkOrderQuotationModal";
import OrderRFQComposeModal from "../components/OrderRFQComposeModal";
import OrderJobCCSettingsModal from "../components/OrderJobCCSettingsModal";
import { openOrderDetailByNumber } from "../orderDetailEnhancer";
import { MobileEmpty, MobileLoading, MobilePage, MobileSearch } from "./MobileCommon";

const TABS = [
  ["normal", "Active"],
  ["updates", "Update"],
  ["confirm", "Wait"],
  ["completed", "Complete"],
  ["cancelled", "Cancelled"],
  ["deleted", "Deleted"],
];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function pad(value) {
  return String(value).padStart(2, "0");
}

function monthRange(year, month) {
  const last = new Date(year, month + 1, 0).getDate();
  return {
    from: `${year}-${pad(month + 1)}-01`,
    to: `${year}-${pad(month + 1)}-${pad(last)}`,
  };
}

function orderStatus(order) {
  if (order.lifecycle_status === "WAIT_CONFIRM") return "Wait Confirm Order";
  if (order.lifecycle_status === "CANCELLED") return "Cancelled";
  if (order.lifecycle_status === "COMPLETED") return "Complete Order";
  const status = order.display_status || order.status || "New Order";
  return status === "Wait for Item" ? "Wait Part" : status;
}

function isAdmin(employee) {
  return ["admin", "administrator"].includes(
    String(employee?.role || "").trim().toLowerCase()
  );
}

export default function MobileOrders() {
  const auth = useAuth();
  const location = useLocation();
  const deepLinkPart = new URLSearchParams(location.search).get("part") || "";
  const { confirm, promptText } = useFeedback();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [rows, setRows] = useState([]);
  const [kpi, setKpi] = useState({});
  const [monthlyActiveCounts, setMonthlyActiveCounts] = useState(null);
  const [options, setOptions] = useState({});
  const [q, setQ] = useState(deepLinkPart);
  const [poSearchInput, setPoSearchInput] = useState("");
  const [poSearchResults, setPoSearchResults] = useState([]);
  const [poSearchBusy, setPoSearchBusy] = useState(false);
  const [poSearchError, setPoSearchError] = useState("");
  const [focusAllMonths, setFocusAllMonths] = useState(Boolean(deepLinkPart));
  const [status, setStatus] = useState("");
  const [job, setJob] = useState("");
  const [urgency, setUrgency] = useState("all");
  const [tab, setTab] = useState("normal");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editor, setEditor] = useState(null);
  const [purchase, setPurchase] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [quotationMode, setQuotationMode] = useState(null);
  const [rfqModal, setRfqModal] = useState(false);
  const [jobCCSettings, setJobCCSettings] = useState(false);
  const [emailType, setEmailType] = useState("RFQ");
  const range = useMemo(() => monthRange(year, month), [year, month]);
  const admin = isAdmin(auth.employee);

  async function load(force = false) {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams({
        view: tab,
        q: focusAllMonths ? deepLinkPart : q,
        urgency,
        job,
        status,
        summary_year: String(year),
      });
      if (!focusAllMonths) {
        p.set("date_from", range.from);
        p.set("date_to", range.to);
      }
      const data = await apiGet(`/orders/?${p}`, { forceRefresh: force, cache: false });
      const loadedRows = data.results || [];
      setRows(loadedRows);
      if (focusAllMonths) {
        const firstOrder = loadedRows[0];
        const firstDate = String(firstOrder?.date || "");
        const match = firstDate.match(/^(\d{4})-(\d{2})-/);
        if (match) {
          setYear(Number(match[1]));
          setMonth(Number(match[2]) - 1);
        }
        setFocusAllMonths(false);
      }
      setKpi(data.kpi || {});
      setMonthlyActiveCounts(
        Array.isArray(data.monthly_active_counts) ? data.monthly_active_counts : null
      );
    } catch (err) {
      setRows([]);
      setKpi({});
      setMonthlyActiveCounts(null);
      setError(err.message);
    }

    try {
      const data = await apiGet("/options/", { forceRefresh: force });
      setOptions(data || {});
    } catch {
      setOptions({});
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setMonthlyActiveCounts(null);
  }, [year]);

  useEffect(() => {
    setSelected(new Set());
    load();
  }, [tab, status, job, urgency, range.from, range.to, focusAllMonths]);

  async function searchPoAcrossMonths(event) {
    event?.preventDefault?.();
    const term = poSearchInput.trim();
    if (!term) {
      setPoSearchResults([]);
      setPoSearchError("");
      return;
    }
    setPoSearchBusy(true);
    setPoSearchError("");
    setPoSearchResults([]);
    try {
      const params = new URLSearchParams({
        view: tab,
        q: term,
        summary_year: String(year),
        po_search: "1",
      });
      const data = await apiGet(`/orders/?${params}`, { cache: false });
      const results = (data.results || []).map((row) => ({
        poNumber: row.po_number,
        year: Number(row.year),
        month: Number(row.month) - 1,
        count: Number(row.count || 0),
      }));
      setPoSearchResults(results);
      if (!results.length) {
        setPoSearchError(`ไม่พบ PO “${term}” ในปี ${year}`);
      }
    } catch (err) {
      setPoSearchError(err.message || "ค้นหา PO ไม่สำเร็จ");
    } finally {
      setPoSearchBusy(false);
    }
  }

  function clearPoSearchResults() {
    setPoSearchResults([]);
    setPoSearchError("");
  }

  function selectPoSearchResult(result) {
    setYear(result.year);
    setMonth(result.month);
    setQ(result.poNumber);
    setPoSearchInput(result.poNumber);
    setPoSearchResults([]);
    setPoSearchError("");
  }

  const shown = useMemo(
    () => rows.filter((order) =>
      !q || `${order.order_number} ${order.po_number || ""} ${order.item_id} ${order.part_name} ${order.machine_codes || order.machine_code || ""}`
        .toLowerCase()
        .includes(q.toLowerCase())
    ),
    [rows, q]
  );
  const selectedRows = Array.from(selected).map((id) => shown.find((order) => order.id === id)).filter(Boolean);

  function toggle(id, checked) {
    setSelected((current) => {
      const next = new Set(current);
      checked ? next.add(id) : next.delete(id);
      return next;
    });
  }

  async function act(row, action) {
    if (busy) return;
    let ok = true;
    let reason = "";
    let waitConfirmRemark = "";
    let receiveQuantity = null;
    if (action === "receive") {
      ok = await confirm(`ยืนยันรับของ ${row.order_number}?`, { confirmLabel: "ดำเนินการต่อ" });
      if (ok && row.item_type !== "TOOLING") {
        const remaining = Number(row.remaining_purchase_quantity ?? row.amount ?? 0);
        const entered = await promptText(`จำนวนที่รับครั้งนี้ (ค้างรับ ${remaining} ${row.unit || ""})`, {
          title: "รับของบางส่วน",
          placeholder: String(remaining),
          confirmLabel: "ยืนยันจำนวนรับ",
        });
        if (entered === null) return;
        receiveQuantity = Number(entered);
        if (!Number.isInteger(receiveQuantity) || receiveQuantity <= 0 || receiveQuantity > remaining) {
          setError(`กรุณาระบุจำนวนเต็มระหว่าง 1 ถึง ${remaining}`);
          return;
        }
      }
    }
    if (action === "wait") {
      ok = await confirm(`เปลี่ยน ${row.order_number} เป็น Wait Confirm?`, { confirmLabel: "ยืนยัน" });
      if (ok) {
        const input = await promptText("เพิ่ม Remark สำหรับการเปลี่ยนเป็น Wait Confirm", {
          title: "Wait Confirm Remark",
          placeholder: "ไม่บังคับกรอก",
          maxLength: 1000,
          confirmLabel: "ยืนยัน Wait Confirm",
          defaultValue: row.wait_confirm_remark || "",
        });
        if (input === null) return;
        waitConfirmRemark = input;
      }
    }
    if (action === "cancelwait") ok = await confirm(`ยกเลิก Wait Confirm ${row.order_number}?`, { confirmLabel: "ยกเลิก", danger: true });
    if (action === "cancel") {
      ok = await confirm(`ยกเลิก ${row.order_number}?`, { confirmLabel: "ยกเลิก", danger: true });
      if (ok) {
        const input = await promptText("เหตุผลการยกเลิก Order", {
          title: "ยกเลิก Order",
          placeholder: "ไม่บังคับกรอก",
          confirmLabel: "ยืนยันยกเลิก",
        });
        reason = input || "";
      }
    }
    if (action === "restore") ok = await confirm(`คืนรายการ ${row.order_number}?`, { confirmLabel: "คืนรายการ" });
    if (action === "restore_deleted") ok = await confirm(`กู้คืน ${row.order_number}?`, { confirmLabel: "กู้คืน" });
    if (action === "delete") ok = await confirm(`ลบ ${row.order_number} ถาวร?`, { title: "ยืนยันการลบ", confirmLabel: "ลบ", danger: true });
    if (action === "update") ok = await confirm(`ยืนยันอัปเดตข้อมูล ${row.order_number}?`, { confirmLabel: "อัปเดต" });
    if (!ok) return;

    setBusy(row.id + action);
    setError("");
    try {
      if (action === "receive") await apiPost(`/orders/${row.id}/receive/`, {
        ...(receiveQuantity !== null ? { receive_quantity: receiveQuantity } : {}),
        receipt_key: globalThis.crypto?.randomUUID?.() || (`mobile-rcv-${row.id}-${Date.now()}`),
      });
      if (action === "wait") {
        await apiPost(`/orders/${row.id}/wait-confirm/`, {
          wait_confirm: true,
          wait_confirm_remark: waitConfirmRemark,
        });
      }
      if (action === "cancelwait") await apiPost(`/orders/${row.id}/wait-confirm/`, { wait_confirm: false });
      if (action === "cancel") await apiPost(`/orders/${row.id}/cancel/`, { cancel: true, reason });
      if (action === "restore") await apiPost(`/orders/${row.id}/cancel/`, { cancel: false });
      if (action === "restore_deleted") await apiPost(`/orders/${row.id}/restore/`, {});
      if (action === "delete") await apiDelete(`/orders/${row.id}/delete/`);
      if (action === "update") await apiPost(`/orders/${row.id}/update-data/`, {});
      await load(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function bulkAct(action) {
    if (busy) return;
    const eligible = selectedRows.filter((row) =>
      action === "wait"
        ? row.lifecycle_status === "ACTIVE"
        : row.lifecycle_status === "WAIT_CONFIRM"
    );
    if (!eligible.length) return;

    const isWait = action === "wait";
    const accepted = await confirm(
      isWait
        ? `เปลี่ยน ${eligible.length} รายการเป็น Wait Confirm?`
        : `ยกเลิก Wait Confirm ${eligible.length} รายการ?`,
      { confirmLabel: isWait ? "ยืนยัน" : "ยกเลิก", danger: !isWait }
    );
    if (!accepted) return;

    let waitConfirmRemark = "";
    if (isWait) {
      const input = await promptText("เพิ่ม Remark สำหรับการเปลี่ยนเป็น Wait Confirm", {
        title: "Wait Confirm Remark",
        placeholder: "ไม่บังคับกรอก",
        maxLength: 1000,
        confirmLabel: "ยืนยัน Wait Confirm",
        defaultValue: "",
      });
      if (input === null) return;
      waitConfirmRemark = input;
    }

    setBusy(`bulk-${action}`);
    setError("");
    const results = await Promise.allSettled(
      eligible.map((row) =>
        apiPost(`/orders/${row.id}/wait-confirm/`, {
          wait_confirm: isWait,
          ...(isWait ? { wait_confirm_remark: waitConfirmRemark } : {}),
        })
      )
    );
    const succeeded = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - succeeded;
    await load(true);
    if (failed) {
      setError(`ดำเนินการสำเร็จ ${succeeded}/${results.length} รายการ มี ${failed} รายการที่ไม่สำเร็จ กรุณาตรวจสอบสถานะแล้วลองใหม่เฉพาะรายการที่ยังค้าง`);
    } else {
      setSelected(new Set());
    }
    setBusy("");
  }

  return (
    <MobilePage
      title="Order"
      subtitle={`${MONTHS[month]} ${year} · โหลดเฉพาะเดือนที่เลือก`}
      actions={(
        <div className="m-page-actions">
          {auth.can("can_add_order") && tab === "normal" && (
            <>
              <button className="m-icon-action" onClick={() => setEditor({ order: null })}>＋</button>
              {auth.can("can_edit_purchase_info") && auth.can("can_view_po_balance") && (
                <button className="m-icon-action" onClick={() => setJobCCSettings(true)} title="ตั้งค่า CC">CC</button>
              )}
            </>
          )}
          <button className="m-icon-action" onClick={() => load(true)}>↻</button>
        </div>
      )}
    >
      <Alert>{error}</Alert>

      <div className="m-kpi-row">
        <div><span>Order ที่กำลังสั่ง</span><b>{fmt(kpi.total ?? rows.length)}</b></div>
        <div className="warning"><span>เร่งด่วน</span><b>{fmt(kpi.urgent || 0)}</b></div>
        <div className="danger"><span>ค้าง DATA</span><b>{fmt(kpi.pending || 0)}</b></div>
      </div>

      <div className="m-segment wide">
        {TABS.filter(([key]) =>
          (key !== "updates" || auth.can("can_view_order_updates")) &&
          (key !== "deleted" || auth.can("can_view_deleted_orders"))
        ).map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? "active" : ""}
            onClick={() => {
              setTab(key);
              clearPoSearchResults();
              setQ("");
              setStatus("");
              setUrgency("all");
              setSelected(new Set());
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="m-month-nav-v9">
        <div>
          <button onClick={() => { clearPoSearchResults(); setYear((value) => value - 1); }}>‹</button>
          <b>{year}</b>
          <button onClick={() => { clearPoSearchResults(); setYear((value) => value + 1); }}>›</button>
        </div>
        <div className="m-month-tabs-v9">
          {MONTHS.map((label, index) => (
            <button
              key={label}
              className={month === index ? "active" : ""}
              onClick={() => setMonth(index)}
            >
              {label}
              {Array.isArray(monthlyActiveCounts) && monthlyActiveCounts[index] ? ` ${fmt(monthlyActiveCounts[index])}` : ""}
              {year === now.getFullYear() && index === now.getMonth() && <small>ปัจจุบัน</small>}
            </button>
          ))}
        </div>
      </div>

      <form className="m-po-search" onSubmit={searchPoAcrossMonths}>
        <input
          aria-label="ค้นหา PO ทุกเดือน"
          value={poSearchInput}
          onChange={(event) => {
            setPoSearchInput(event.target.value);
            clearPoSearchResults();
          }}
          placeholder="ค้นหาเลข PO ทุกเดือนในปีที่เลือก..."
        />
        <button type="submit" disabled={poSearchBusy}>
          {poSearchBusy ? "ค้นหา..." : "ค้นหา PO"}
        </button>
      </form>
      {poSearchResults.length > 0 && (
        <div className="m-po-results">
          <b>พบ PO {poSearchResults.length} ช่วงเดือน · เลือกเดือนที่ต้องการ</b>
          {poSearchResults.map((result, index) => (
            <button
              type="button"
              key={`${result.poNumber}-${result.year}-${result.month}`}
              className={index === 0 ? "active" : ""}
              onClick={() => selectPoSearchResult(result)}
            >
              <strong>{result.poNumber}</strong>
              <span>{MONTHS[result.month]} {result.year}</span>
              <small>{result.count} รายการ Order</small>
            </button>
          ))}
        </div>
      )}
      {poSearchError && <p className="m-po-search-error">{poSearchError}</p>}

            <MobileSearch value={q} onChange={setQ} placeholder="Order / PO / Part ID / Part / Machine..." />

      {tab === "normal" && (
        <div className="m-filter-row m-filter-row-wide">
          <select value={urgency} onChange={(event) => setUrgency(event.target.value)}>
            <option value="all">สถานะงานด่วน: ทั้งหมด</option>
            <option value="urgent">งานด่วน</option>
            <option value="urgent_pending">งานด่วน + ค้าง DATA</option>
            <option value="pending">งานค้าง DATA</option>
            <option value="normal">รายการทั่วไป</option>
          </select>
          <select value={job} onChange={(event) => setJob(event.target.value)}>
            <option value="">ทุก JOB</option>
            <option>REPAIR</option><option>MODIFY</option><option>AUTOMATION</option><option>PM</option>
          </select>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">ทุกสถานะ</option>
            <option value="New Order">New Order</option><option value="Wait Quotation">Wait Quotation</option><option value="Wait Issue P/R">Wait Issue P/R</option><option value="Wait for Item">Wait Part</option>
          </select>
        </div>
      )}

      {selectedRows.length > 0 && (
        <div className="m-rfq-selection">
          <b>เลือกแล้ว {selectedRows.length} รายการ</b>
          {auth.can("can_create_rfq") && (
            <select
              className="m-send-email-select"
              aria-label="ส่ง Email"
              defaultValue=""
              disabled={!!busy || !selectedRows.every((row) => ["ACTIVE", "WAIT_CONFIRM"].includes(row.lifecycle_status) && !row.cancel_status && !row.received_at)}
              onChange={(event) => {
                const type = event.target.value;
                event.target.value = "";
                if (type) {
                  setEmailType(type);
                  setRfqModal(true);
                }
              }}
            >
              <option value="">ส่ง Email</option>
              <option value="RFQ">ขอราคา</option>
              <option value="PRICE_UPDATE">อัปเดตราคา</option>
              <option value="DELIVERY_DATE">ตามวันที่จัดส่ง</option>
            </select>
          )}
          {auth.can("can_edit_purchase_info") && (
            <>
              <button
                onClick={() => setQuotationMode("quotation")}
                disabled={!!busy}
              >
                Order Quotation
              </button>
              <button
                onClick={() => setQuotationMode("vendor-order")}
                disabled={!!busy}
              >
                Vendor Order
              </button>
              <button
                onClick={() => bulkAct("wait")}
                disabled={!!busy || !selectedRows.some((row) => row.lifecycle_status === "ACTIVE")}
              >
                รอ Confirm
              </button>
              <button
                onClick={() => bulkAct("cancelwait")}
                disabled={!!busy || !selectedRows.some((row) => row.lifecycle_status === "WAIT_CONFIRM")}
              >
                ยกเลิกรอ Confirm
              </button>
            </>
          )}
          <button onClick={() => setSelected(new Set())} disabled={!!busy}>ล้าง</button>
        </div>
      )}

      {loading ? (
        <MobileLoading text={`กำลังโหลด ${MONTHS[month]} ${year}...`} />
      ) : shown.length === 0 ? (
        <MobileEmpty text="ไม่พบ Order ในเดือนนี้" />
      ) : (
        <div className="m-card-list">
          {shown.map((order) => (
            <article className={`m-order-card m-order-card-v9 order-row-${orderStatus(order).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")} ${selected.has(order.id) ? "selected" : ""}`} key={order.id}>
              {(auth.can("can_edit_purchase_info") || auth.can("can_create_rfq")) && ["ACTIVE", "WAIT_CONFIRM"].includes(order.lifecycle_status) && (
                <label className="m-rfq-check">
                  <input
                    type="checkbox"
                    checked={selected.has(order.id)}
                    onChange={(event) => toggle(order.id, event.target.checked)}
                  />
                  เลือก
                </label>
              )}
              <div className="m-row-between">
                <b>{order.order_number}</b>
                <span className={`m-order-life ${String(order.lifecycle_status || order.status).toLowerCase().replaceAll("_", "-")}`}>
                  {orderStatus(order)}
                </span>
              </div>
              {order.lifecycle_status === "WAIT_CONFIRM" && order.wait_confirm_remark && (
                <p className="m-wait-confirm-remark">
                  <b>Remark</b>
                  <span>{order.wait_confirm_remark}</span>
                </p>
              )}
              <div className="m-info-grid order-v10-mobile-meta">
                <span>DATE<b>{order.date ? formatDMY(order.date) : "-"}</b></span>
                <span>MACHINE<b>{order.machine_codes || order.machine_code || "-"}</b></span>
                <span>PO NUMBER<b>{order.po_number || "-"}</b></span>
              </div>
              <div className="m-order-item">
                {order.item_type==="TOOLING"&&<span className="badge">Tooling</span>}
                <b>{order.item_id || (order.item_type==="TOOLING"?"TOOLING":"-")}</b>
                <h3>{order.part_name || "-"}</h3>
              </div>
              <div className="m-order-main-v9">
                <span>คงเหลือ <b>{fmt(order.remaining_purchase_quantity ?? order.amount)} {order.unit || ""}</b></span>
                <button onClick={() => openOrderDetailByNumber(order.order_number, admin)}>รายละเอียด</button>
              </div>
              <div className="m-order-actions">
                {tab === "updates" && auth.can("can_update_edit_data") && (
                  <button onClick={() => act(order, "update")} disabled={!!busy}>Update Data</button>
                )}
                {auth.can("can_edit_order_info") && ["ACTIVE", "WAIT_CONFIRM"].includes(order.lifecycle_status) && (
                  <button className="order-edit-action" onClick={() => setEditor({ order })}>แก้ไข order</button>
                )}
                {auth.can("can_edit_purchase_info") && ["ACTIVE", "WAIT_CONFIRM"].includes(order.lifecycle_status) && (
                  <button className="order-purchase-action" onClick={() => setPurchase(order)}>Purchase</button>
                )}
                {order.lifecycle_status === "ACTIVE" && auth.can("can_edit_purchase_info") && (
                  <button onClick={() => act(order, "wait")} disabled={!!busy}>Wait Confirm</button>
                )}
                {order.lifecycle_status === "WAIT_CONFIRM" && auth.can("can_edit_purchase_info") && (
                  <button onClick={() => act(order, "cancelwait")} disabled={!!busy}>ยกเลิก Wait</button>
                )}
                {["ACTIVE", "WAIT_CONFIRM"].includes(order.lifecycle_status) && auth.can("can_receive_order") && (
                  <button className="receive" onClick={() => act(order, "receive")} disabled={!!busy}>รับของ</button>
                )}
                {["ACTIVE", "WAIT_CONFIRM"].includes(order.lifecycle_status) && auth.can("can_cancel_order") && (
                  <button className="danger" onClick={() => act(order, "cancel")} disabled={!!busy}>ยกเลิก</button>
                )}
                {order.lifecycle_status === "CANCELLED" && auth.can("can_cancel_order") && (
                  <button onClick={() => act(order, "restore")} disabled={!!busy}>คืนรายการ</button>
                )}
                {tab === "deleted" && auth.can("can_view_deleted_orders") && (
                  <button onClick={() => act(order, "restore_deleted")} disabled={!!busy}>กู้คืน</button>
                )}
                {auth.can("can_delete_order") && tab !== "deleted" && (
                  <button className="danger" onClick={() => act(order, "delete")} disabled={!!busy}>ลบ</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {editor && (
        <MultiMachineOrderInfoModal
          order={editor.order}
          options={options}
          employee={auth.employee}
          canEditOrderDate={auth.can("can_edit_order_date")}
          onClose={() => setEditor(null)}
          onSaved={() => { setEditor(null); load(true); }}
        />
      )}
      {purchase && (
        <NormalPurchaseModal
          order={purchase}
          options={options}
          onClose={() => setPurchase(null)}
          onChanged={(result) => { setPurchase(result); load(true); }}
        />
      )}
      {rfqModal && (
        <OrderRFQComposeModal
          orders={selectedRows}
          options={options}
          emailType={emailType}
          onClose={() => setRfqModal(false)}
        />
      )}
      {jobCCSettings && (
        <OrderJobCCSettingsModal
          jobs={options.jobs || []}
          onClose={() => setJobCCSettings(false)}
        />
      )}
      {quotationMode && (
        <BulkOrderQuotationModal
          mode={quotationMode === "quotation" ? "quotation" : "vendor-order"}
          orders={selectedRows}
          options={options}
          onClose={() => setQuotationMode(null)}
          onSaved={() => { setQuotationMode(null); setSelected(new Set()); load(true); }}
        />
      )}
      <style>{`
        .m-po-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin:10px 0;align-items:stretch}
        .m-po-search input{min-width:0;width:100%;height:42px;border:1px solid #e2e8f0;border-radius:12px;padding:0 11px;font-size:12px;background:#fff;color:#334155}
        .m-po-search button{height:42px;padding:0 13px;border:1px solid #2e6398;border-radius:12px;background:#2e6398;color:#fff;font-size:12px;font-weight:600;white-space:nowrap}
        .m-po-search button:disabled{opacity:.6}
        .m-po-results{display:grid;gap:6px;margin:0 0 10px;padding:10px;border:1px solid #e2e8f0;border-radius:12px;background:#fff}
        .m-po-results>b{font-size:11px;color:#64748b}
        .m-po-results>button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;text-align:left;padding:9px;border:1px solid #e2e8f0;border-radius:9px;background:#fff;color:#334155}
        .m-po-results>button.active{border-color:#93c5fd;background:#eff6ff}
        .m-po-results>button strong{font-size:12px;overflow-wrap:anywhere}
        .m-po-results>button span{font-size:11px;color:#475569}
        .m-po-results>button small{grid-column:1/-1;font-size:10px;color:#94a3b8}
        .m-po-search-error{margin:0 0 10px;font-size:11px;color:#dc2626}
      `}</style>
    </MobilePage>
  );
}

