import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import * as XLSX from "xlsx-js-style";
import { apiDelete, apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { Alert, PageHeader, fmt, formatDMY, formatTime } from "../components/Common";
import { useFeedback } from "../feedback";
import MultiMachineOrderInfoModal from "../components/MultiMachineOrderInfoModal";
import NormalPurchaseModal from "../components/NormalPurchaseModal";
import BulkOrderQuotationModal from "../components/BulkOrderQuotationModal";
import OrderRFQComposeModal from "../components/OrderRFQComposeModal";
import OrderJobCCSettingsModal from "../components/OrderJobCCSettingsModal";
import { useOptions } from "../optionsContext";
import { openOrderDetailByNumber } from "../orderDetailEnhancer";

const ORDER_TABS = [
  ["normal", "Order Normal"],
  ["updates", "ต้องอัปเดต"],
  ["confirm", "Wait Confirm"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["deleted", "Deleted"],
];
const MONTHS_TH = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const STATUS = ["New Order","Wait Quotation","Wait Issue P/R","Wait for Item"];
const URGENCY = [
  ["all", "ติดตาม: ทั้งหมด"],
  ["urgent", "งานด่วน"],
  ["urgent_pending", "งานด่วน + ค้าง DATA"],
  ["pending", "งานค้าง DATA"],
  ["normal", "รายการทั่วไป"],
];

const ORDER_EXPORT_HEADERS = [
  "ORDER NUMBER",
  "DATE",
  "FACTORY",
  "MACHINE NAME",
  "JOB",
  "URGENT STATUS",
  "PENDING DATA DATE",
  "PART ID",
  "PART NAME",
  "PART DETAIL",
  "MAKER",
  "AMOUNT",
  "UNIT",
  "REMARK",
  "DRAWING PATH",
  "ORDERED BY",
  "QUOTATION",
  "ORDER QUOTATION",
  "VENDOR ORDER",
  "PO NUMBER",
  "PRICE PER UNIT",
  "PRICE TOTAL",
  "CURRENCY",
  "LEAD TIME",
  "ISSUE PR DATE",
  "DUE DATE",
  "VENDOR CONFIRM DATE",
  "PERSON IN CHARGE OF ORDER",
];

function pad(n){ return String(n).padStart(2,"0"); }
function monthRange(year, month){
  const last = new Date(year, month + 1, 0).getDate();
  return {
    from: `${year}-${pad(month + 1)}-01`,
    to: `${year}-${pad(month + 1)}-${pad(last)}`,
  };
}
function displayStatus(order){
  if(order?.lifecycle_status === "WAIT_CONFIRM") return "Wait Confirm Order";
  if(order?.lifecycle_status === "CANCELLED") return "Cancelled";
  if(order?.lifecycle_status === "COMPLETED") return "Complete Order";
  const status = order?.display_status || order?.status || "New Order";
  return status === "Wait for Item" ? "Wait Part" : status;
}
function statusClass(status){
  if(status === "Complete Order") return "success";
  if(status === "Cancelled") return "danger";
  if(status === "Wait Part") return "warning";
  if(status === "Wait Confirm Order") return "confirm";
  if(status === "Wait Issue P/R" || status === "Wait Quotation") return "info";
  return "muted";
}
function isAdmin(employee){
  return ["admin","administrator"].includes(String(employee?.role || "").trim().toLowerCase());
}
function normalizeHeader(value){
  return String(value || "").replace(/\u00a0/g," ").trim().replace(/\s+/g," ").toUpperCase();
}
function normalizedRow(row){
  const out={}; Object.entries(row||{}).forEach(([k,v])=>{out[normalizeHeader(k)]=v;}); return out;
}
function cell(row,...aliases){
  for(const a of aliases){ const k=normalizeHeader(a); if(row[k]!==undefined && row[k]!==null && row[k]!=="") return row[k]; }
  return "";
}
function excelDate(value){
  if(!value) return "";
  if(typeof value === "number"){
    const d=XLSX.SSF.parse_date_code(value); if(!d) return "";
    return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
  }
  const text=String(value).trim();
  const dmy=text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if(dmy) return `${dmy[3]}-${pad(dmy[2])}-${pad(dmy[1])}`;
  return text.slice(0,10);
}

function CompactOrderTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  onDetail,
  onEdit,
  onPurchase,
  onUpdate,
  tab,
  auth,
  onRestore,
  onPermanentDelete,
}){
  const all=rows.length>0 && rows.every(x=>selected.has(x.id));
  if(!rows.length) return <div className="empty">ไม่พบ Order ในเดือนนี้</div>;
  return <div className="table-wrap order-table-v9-wrap"><table className="order-table-v9">
    <thead><tr>
      <th><input type="checkbox" checked={all} onChange={e=>onToggleAll(rows,e.target.checked)} /></th>
      <th>ORDER</th>
      <th>DATE</th>
      <th>MACHINE CODE</th>
      <th>อะไหล่ที่สั่ง</th>
      <th>จำนวน</th>
      <th>สถานะงานด่วน</th>
      <th>วันที่ค้าง DATA</th>
      <th>สถานะการสั่ง</th>
      <th>หมายเลข PO</th>
      <th>REMARK</th>
      <th></th>
    </tr></thead>
    <tbody>{rows.map(o=>{const s=displayStatus(o); return <tr key={o.id} className={`order-status-row order-row-${String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}${selected.has(o.id) ? " selected" : ""}`}>
      <td><input type="checkbox" checked={selected.has(o.id)} onChange={e=>onToggle(o.id,e.target.checked)} /></td>
      <td><b className="mono-cell">{o.order_number}</b></td>
      <td className="mono-cell">{o.date ? formatDMY(o.date) : "-"}</td>
      <td className="mono-cell">{o.machine_codes || o.machine_code || "-"}</td>
      <td className="part-main-v9">{o.item_type==="TOOLING"&&<span className="badge">Tooling</span>}<b>{o.item_id || (o.item_type==="TOOLING"?"TOOLING":"-")}</b><strong>{o.part_name || "-"}</strong></td>
      <td><b>{fmt(o.amount)} {o.unit || ""}</b></td>
      <td className="urgent-cell-v9">{o.urgent_status ? <span className="urgent-badge-v9">{o.urgent_status}</span> : <span className="muted-text-v9">-</span>}</td>
      <td className="pending-date-v9">{o.pending_data_date ? formatDMY(o.pending_data_date) : "-"}</td>
      <td className="order-status-v11">
        <span className={`status ${statusClass(s)}`}>{s}</span>
      </td>
      <td className="mono-cell">{o.po_number || "-"}</td>
      <td className="stack-sub">
        {o.lifecycle_status==="WAIT_CONFIRM"?(o.wait_confirm_remark||"-")
          :o.lifecycle_status==="CANCELLED"?(o.cancel_reason||"-")
          :(o.remark||"-")}
      </td>
      <td className="order-actions-v9">
        <button className="mini primary" onClick={()=>onDetail(o)}>รายละเอียด</button>
        {tab==="updates"&&auth.can("can_update_edit_data")&&<button className="mini" onClick={()=>onUpdate(o)}>อัปเดตข้อมูล</button>}
        {["normal","confirm"].includes(tab)&&auth.can("can_edit_order_info")&&<button className="mini order-edit-action" onClick={()=>onEdit(o)}>แก้ไข order</button>}
        {["normal","confirm"].includes(tab)&&auth.can("can_edit_purchase_info")&&<button className="mini order-purchase-action" onClick={()=>onPurchase(o)}>Purchase</button>}
        {tab==="deleted"&&auth.can("can_view_deleted_orders")&&<button className="mini" onClick={()=>onRestore(o)}>กู้คืน</button>}
        {tab==="deleted"&&auth.can("can_view_deleted_orders")&&auth.can("can_delete_order")&&<button className="mini danger" onClick={()=>onPermanentDelete(o)}>ลบถาวร</button>}
      </td>
    </tr>;})}</tbody>
  </table></div>;
}

function BulkBar({ rows, auth, busy, onRun, onClear, onOrderQuotation, onVendorOrder, onEmail }){
  const [emailType, setEmailType] = useState("");
  if(!rows.length) return null;
  const canPurchase=rows.some(x=>["ACTIVE","WAIT_CONFIRM"].includes(x.lifecycle_status));
  const canWait=rows.some(x=>x.lifecycle_status==="ACTIVE");
  const canCancelWait=rows.some(x=>x.lifecycle_status==="WAIT_CONFIRM");
  const canAct=rows.some(x=>["ACTIVE","WAIT_CONFIRM"].includes(x.lifecycle_status));
  const canRestore=rows.some(x=>x.lifecycle_status==="CANCELLED");
  const canRfq=rows.every(x=>["ACTIVE","WAIT_CONFIRM"].includes(x.lifecycle_status) && !x.cancel_status && !x.received_at);
  return <div className="bulk-v9"><b>เลือกแล้ว {rows.length} รายการ</b>
    {auth.can("can_create_rfq")&&<select className="btn primary" aria-label="ส่ง Email" value={emailType} disabled={busy||!canRfq} onChange={event=>{const value=event.target.value;setEmailType("");if(value)onEmail(value);}}>
      <option value="">ส่ง Email</option>
      <option value="RFQ">ขอราคา</option>
      <option value="PRICE_UPDATE">อัปเดตราคา</option>
      <option value="DELIVERY_DATE">ตามวันที่จัดส่ง</option>
    </select>}
    {auth.can("can_edit_purchase_info")&&<>
      <button className="btn primary" disabled={busy||!canPurchase} onClick={onOrderQuotation}>Order Quotation</button>
      <button className="btn ghost" disabled={busy||!canPurchase} onClick={onVendorOrder}>Vendor Order</button>
      <button className="btn warning" disabled={busy||!canWait} onClick={()=>onRun("wait_confirm")}>รอ Confirm</button>
      <button className="btn ghost" disabled={busy||!canCancelWait} onClick={()=>onRun("cancel_wait_confirm")}>ยกเลิก Wait</button>
    </>}
    {auth.can("can_receive_order")&&<button className="btn success" disabled={busy||!canAct} onClick={()=>onRun("receive")}>รับของ</button>}
    {auth.can("can_cancel_order")&&<>
      <button className="btn warning" disabled={busy||!canAct} onClick={()=>onRun("cancel")}>ยกเลิก Order</button>
      {canRestore&&<button className="btn ghost" disabled={busy} onClick={()=>onRun("restore")}>คืนรายการ</button>}
    </>}
    {auth.can("can_delete_order")&&<button className="btn danger" disabled={busy} onClick={()=>onRun("delete")}>ลบ</button>}
    <button className="btn ghost" disabled={busy} onClick={onClear}>ล้างการเลือก</button>
  </div>;
}

export default function OrdersV2(){
  const auth=useAuth();
  const location=useLocation();
  const deepLinkPart=new URLSearchParams(location.search).get("part") || "";
  const {confirm,promptText}=useFeedback();
  const {options}=useOptions();
  const now=new Date();
  const [tab,setTab]=useState("normal");
  const [year,setYear]=useState(now.getFullYear());
  const [month,setMonth]=useState(now.getMonth());
  const [rows,setRows]=useState([]);
  const [kpi,setKpi]=useState({});
  const [monthlyActiveCounts,setMonthlyActiveCounts]=useState(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [qInput,setQInput]=useState(deepLinkPart);
  const [q,setQ]=useState(deepLinkPart);
  const [focusAllMonths,setFocusAllMonths]=useState(Boolean(deepLinkPart));
  const [poSearchInput,setPoSearchInput]=useState("");
  const [poSearchResults,setPoSearchResults]=useState([]);
  const [poSearchBusy,setPoSearchBusy]=useState(false);
  const [poSearchError,setPoSearchError]=useState("");
  const [urgency,setUrgency]=useState("all");
  const [job,setJob]=useState("");
  const [status,setStatus]=useState("");
  const [lastLoadedAt,setLastLoadedAt]=useState(null);
  const [selected,setSelected]=useState(()=>new Set());
  const [bulkBusy,setBulkBusy]=useState(false);
  const [editor,setEditor]=useState(null);
  const [purchase,setPurchase]=useState(null);
  const [bulkPurchaseMode,setBulkPurchaseMode]=useState(null);
  const [rfqModal,setRfqModal]=useState(false);
  const [emailType,setEmailType]=useState("RFQ");
  const [jobCCSettings,setJobCCSettings]=useState(false);
  const [importBusy,setImportBusy]=useState(false);
  const [exportBusy,setExportBusy]=useState(false);
  const fileRef=useRef(null);
  const admin=isAdmin(auth.employee);
  const range=useMemo(()=>monthRange(year,month),[year,month]);
  const selectedRows=useMemo(()=>Array.from(selected).map(id=>rows.find(x=>x.id===id)).filter(Boolean),[rows,selected]);
  const selectedQuotationRows=useMemo(()=>selectedRows.filter(x=>["ACTIVE","WAIT_CONFIRM"].includes(x.lifecycle_status)),[selectedRows]);

  useEffect(()=>{const t=setTimeout(()=>setQ(qInput.trim()),350);return()=>clearTimeout(t);},[qInput]);

  async function load(force=false){
    setLoading(true); setError("");
    try{
      const p=new URLSearchParams({view:tab,q:focusAllMonths?deepLinkPart:q,urgency,job,status,summary_year:String(year)});
      if(!focusAllMonths){p.set("date_from",range.from);p.set("date_to",range.to);}
      const data=await apiGet(`/orders/?${p}`,{forceRefresh:force,cache:false});
      const loadedRows=data.results||[];
      setRows(loadedRows);
      if(focusAllMonths){
        const firstOrder=loadedRows[0];
        const firstDate=String(firstOrder?.date||"");
        const match=firstDate.match(/^(\d{4})-(\d{2})-/);
        if(match){setYear(Number(match[1]));setMonth(Number(match[2])-1);}
        setFocusAllMonths(false);
      }
      setKpi(data.kpi||{});
      setMonthlyActiveCounts(Array.isArray(data.monthly_active_counts)?data.monthly_active_counts:null);
      setLastLoadedAt(new Date());
    }catch(e){setError(e.message);setRows([]);setKpi({});setMonthlyActiveCounts(null);}
    finally{setLoading(false);}
  }
  useEffect(()=>{setMonthlyActiveCounts(null);},[year]);
  useEffect(()=>{setSelected(new Set());load();},[tab,q,urgency,job,status,range.from,range.to,focusAllMonths]);

  async function searchPoAcrossMonths(event){
    event?.preventDefault?.();
    const term=poSearchInput.trim();
    if(!term){setPoSearchResults([]);setPoSearchError("");return;}
    setPoSearchBusy(true);setPoSearchError("");setPoSearchResults([]);
    try{
      // No date range is sent: the existing server-side Order search spans all months.
      const params=new URLSearchParams({view:tab,q:term,summary_year:String(year)});
      const data=await apiGet(`/orders/?${params}`,{cache:false});
      const needle=term.toLocaleLowerCase();
      const matches=(data.results||[]).filter(row=>String(row.po_number||"").toLocaleLowerCase().includes(needle));
      const grouped=new Map();
      matches.forEach(row=>{
        const date=String(row.date||"");
        const match=date.match(/^(\\d{4})-(\\d{2})-/);
        if(!match)return;
        const key=`${row.po_number}|${match[1]}-${match[2]}`;
        if(!grouped.has(key))grouped.set(key,{poNumber:row.po_number,year:Number(match[1]),month:Number(match[2])-1,count:0,orderNumbers:[]});
        const group=grouped.get(key);group.count+=1;
        if(row.order_number&&!group.orderNumbers.includes(row.order_number))group.orderNumbers.push(row.order_number);
      });
      const results=Array.from(grouped.values()).sort((a,b)=>b.year-a.year||b.month-a.month||String(a.poNumber).localeCompare(String(b.poNumber)));
      setPoSearchResults(results);
      if(results.length){
        const latest=results[0];
        setYear(latest.year);setMonth(latest.month);
        setQInput(latest.poNumber);setQ(latest.poNumber);
      }else{
        setPoSearchError(`ไม่พบ PO “${term}” ในทุกเดือนของแท็บนี้`);
      }
    }catch(error){setPoSearchError(error.message||"ค้นหา PO ไม่สำเร็จ");}
    finally{setPoSearchBusy(false);}
  }
  function selectPoSearchResult(result){
    setYear(result.year);setMonth(result.month);
    setQInput(result.poNumber);setQ(result.poNumber);
    setPoSearchInput(result.poNumber);setPoSearchResults([]);
    setPoSearchError("");
  }

  function toggle(id,checked){setSelected(cur=>{const next=new Set(cur);checked?next.add(id):next.delete(id);return next;});}
  function toggleAll(tableRows,checked){setSelected(cur=>{const next=new Set(cur);tableRows.forEach(r=>checked?next.add(r.id):next.delete(r.id));return next;});}

  function targets(action){
    if(action==="wait_confirm") return selectedRows.filter(x=>x.lifecycle_status==="ACTIVE");
    if(action==="cancel_wait_confirm") return selectedRows.filter(x=>x.lifecycle_status==="WAIT_CONFIRM");
    if(action==="receive"||action==="cancel") return selectedRows.filter(x=>["ACTIVE","WAIT_CONFIRM"].includes(x.lifecycle_status));
    if(action==="restore") return selectedRows.filter(x=>x.lifecycle_status==="CANCELLED");
    return selectedRows;
  }
  async function runBulk(action){
    const list=targets(action); if(!list.length){setError("รายการที่เลือกไม่มีรายการที่รองรับ Action นี้");return;}
    const labels={wait_confirm:"เปลี่ยนเป็น Wait Confirm",cancel_wait_confirm:"ยกเลิก Wait Confirm",receive:"รับของ",cancel:"ยกเลิก Order",restore:"คืนรายการ",delete:"ลบ"};
    const bulkOk=await confirm(`ยืนยัน ${labels[action]} ${list.length} รายการ?`,{confirmLabel:labels[action],danger:action==="cancel"||action==="delete"});
    if(!bulkOk) return;
    let waitConfirmRemark="";
    if(action==="wait_confirm"){
      const input=await promptText(`เพิ่ม Remark สำหรับการเปลี่ยนเป็น Wait Confirm ${list.length} รายการ`,{title:"Wait Confirm Remark",placeholder:"ไม่บังคับกรอก",maxLength:1000,confirmLabel:"ยืนยัน Wait Confirm"});
      if(input===null) return;
      waitConfirmRemark=input;
    }
    let reason="";
    if(action==="cancel"){
      const input=await promptText("เหตุผลการยกเลิก Order",{title:"ยกเลิก Order",placeholder:"ไม่บังคับกรอก",confirmLabel:"ยืนยันยกเลิก"});
      reason=input??"";
    }
    let receiveQuantity=null;
    if(action==="receive"&&list.length===1&&list[0].item_type!=="TOOLING"){
      const row=list[0];
      const remaining=Number(row.remaining_purchase_quantity??row.amount??0);
      const entered=await promptText("จำนวนที่รับครั้งนี้ (ค้างรับ "+remaining+" "+(row.unit||"")+")",{title:"รับของบางส่วน",placeholder:String(remaining),confirmLabel:"ยืนยันจำนวนรับ"});
      if(entered===null)return;
      receiveQuantity=Number(entered);
      if(!Number.isInteger(receiveQuantity)||receiveQuantity<=0||receiveQuantity>remaining){setError("กรุณาระบุจำนวนเต็มระหว่าง 1 ถึง "+remaining);return;}
    }
    setBulkBusy(true); setError(""); const fail=[];
    for(const o of list){try{
      if(action==="wait_confirm") await apiPost(`/orders/${o.id}/wait-confirm/`,{wait_confirm:true,wait_confirm_remark:waitConfirmRemark});
      if(action==="cancel_wait_confirm") await apiPost(`/orders/${o.id}/wait-confirm/`,{wait_confirm:false});
      if(action==="receive") await apiPost(`/orders/${o.id}/receive/`,{...(receiveQuantity!==null?{receive_quantity:receiveQuantity}:{}),receipt_key:(globalThis.crypto?.randomUUID?.()||("rcv-"+o.id+"-"+Date.now()+"-"+Math.random()))});
      if(action==="cancel") await apiPost(`/orders/${o.id}/cancel/`,{cancel:true,reason});
      if(action==="restore") await apiPost(`/orders/${o.id}/cancel/`,{cancel:false});
      if(action==="delete") await apiDelete(`/orders/${o.id}/delete/`);
    }catch(e){fail.push(`${o.order_number}: ${e.message}`);}}
    if(fail.length) setError(`ไม่สำเร็จ ${fail.length} รายการ · ${fail.slice(0,3).join(" | ")}`);
    setBulkBusy(false); setSelected(new Set()); await load(true);
  }
  async function restoreOrder(order){
    const ok=await confirm(`กู้คืน Order ${order.order_number}?`,{confirmLabel:"กู้คืน"});
    if(!ok) return;
    try{await apiPost(`/orders/${order.id}/restore/`,{});await load(true);}catch(e){setError(e.message);}
  }
  async function permanentDeleteOrder(order){
    const ok=await confirm(`ลบ Order ${order.order_number} ออกจากฐานข้อมูลถาวร?\n\nการกระทำนี้ไม่สามารถกู้คืนได้`,{title:"ยืนยันการลบถาวร",confirmLabel:"ลบถาวร",danger:true});
    if(!ok) return;
    const typed=window.prompt(`เพื่อยืนยันอีกครั้ง กรุณาพิมพ์ Order Number\n${order.order_number}`,"");
    if(typed===null) return;
    if(String(typed).trim()!==String(order.order_number||"").trim()){
      setError("Order Number ที่พิมพ์ไม่ตรง ยกเลิกการลบถาวร");
      return;
    }
    try{
      await apiDelete(`/orders/${order.id}/permanent-delete/`);
      setSelected(cur=>{const next=new Set(cur);next.delete(order.id);return next;});
      await load(true);
    }catch(e){setError(e.message);}
  }
  async function updateData(order){
    const ok=await confirm(`ยืนยันอัปเดตข้อมูล ${order.order_number}?`,{confirmLabel:"อัปเดต"});
    if(!ok) return;
    try{await apiPost(`/orders/${order.id}/update-data/`,{});await load(true);}catch(e){setError(e.message);}
  }

  async function exportSelectedOrders(){
    if(!selectedRows.length){setError("กรุณาเลือกรายการ Order ที่ต้องการ Export");return;}
    setExportBusy(true); setError("");
    try{
      const details = await Promise.all(selectedRows.map(async (o) => {
        try {
          return await apiGet(`/orders/${o.id}/vendors/`, { forceRefresh: true, cache: false });
        } catch {
          return null;
        }
      }));
      const exportRows=selectedRows.map((o,index)=>{
        const vendor=String(o.vendor_name||"").trim();
        const quotationVendors = Array.isArray(details[index]?.results) ? details[index].results : [];
        const orderQuotation = quotationVendors.map((v) => {
          const name = String(v.vendor_name || "").trim();
          const addedDate = v.added_at ? String(v.added_at).slice(0, 10) : "";
          return name ? name + (addedDate ? " (" + addedDate + ")" : "") : "";
        }).filter(Boolean).join("\n");
        return {
          "ORDER NUMBER":o.order_number||"",
          DATE:o.date||"",
          FACTORY:o.factory||"",
          "MACHINE CODE":o.machine_codes||o.machine_code||"",
          JOB:o.job||"",
          "URGENT STATUS":o.urgent_status||"",
          "PENDING DATA DATE":o.pending_data_date||"",
          "PART ID":o.item_id||"",
          "PART NAME":o.part_name||"",
          "PART DETAIL":o.part_detail||"",
          MAKER:o.maker||"",
          AMOUNT:o.amount??"",
          UNIT:o.unit||"",
          REMARK:o.remark||"",
          "DRAWING PATH":o.drawing_path||"",
          "ORDERED BY":o.ordered_by||"",
          QUOTATION:o.quotation||"",
          "ORDER QUOTATION":orderQuotation,
          "VENDOR ORDER":vendor,
          "PO NUMBER":o.po_number||"",
          "PRICE PER UNIT":o.price_per_unit??"",
          "PRICE TOTAL":o.price_total??(Number(o.amount||0)*Number(o.price_per_unit||0)),
          CURRENCY:o.currency||"THB",
          "LEAD TIME":o.lead_time_days??"",
          "ISSUE PR DATE":o.issue_pr_date||"",
          "DUE DATE":o.due_date||"",
          "VENDOR CONFIRM DATE":o.vendor_confirm_date||"",
          "PERSON IN CHARGE OF ORDER":o.person_in_charge||"",
        };
      });
      const ws=XLSX.utils.json_to_sheet(exportRows,{header:ORDER_EXPORT_HEADERS});
      ws["!cols"]=ORDER_EXPORT_HEADERS.map(header=>({wch: header === "ORDER QUOTATION" ? 36 : Math.min(Math.max(header.length+2,14),34)}));
      const border = {
        top: { style: "thin", color: { rgb: "B7C9D6" } },
        bottom: { style: "thin", color: { rgb: "B7C9D6" } },
        left: { style: "thin", color: { rgb: "B7C9D6" } },
        right: { style: "thin", color: { rgb: "B7C9D6" } },
      };
      const range = XLSX.utils.decode_range(ws["!ref"] || "A1:A1");
      for (let row = range.s.r; row <= range.e.r; row++) {
        for (let col = range.s.c; col <= range.e.c; col++) {
          const address = XLSX.utils.encode_cell({ r: row, c: col });
          if (!ws[address]) ws[address] = { t: "s", v: "" };
          ws[address].s = { border, ...(row === 0 ? { font: { bold: true } } : {}), alignment: { vertical: "top", wrapText: true } };
        }
      }
      const wb=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb,ws,"Orders");
      const stamp=new Date();
      const filename=`orders_export_${stamp.getFullYear()}${pad(stamp.getMonth()+1)}${pad(stamp.getDate())}_${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}.xlsx`;
      XLSX.writeFile(wb,filename);
    }catch(e){
      setError(`Export ไม่สำเร็จ: ${e.message}`);
    }finally{
      setExportBusy(false);
    }
  }

  function downloadTemplate(){
    const example={"ORDER NUMBER":"",DATE:range.from,FACTORY:"Phase4","MACHINE NAME":"",JOB:"REPAIR","URGENT STATUS":"","PENDING DATA DATE":"","PART ID":"","PART NAME":"","PART DETAIL":"",MAKER:"",AMOUNT:1,UNIT:"EA",REMARK:"","ORDERED BY":auth.employee?.name||"",QUOTATION:"","PO NUMBER":"","PRICE PER UNIT":"","CURRENCY":"THB","VENDOR ORDER":"","LEAD TIME":"","ISSUE PR DATE":"","DUE DATE":"","VENDOR CONFIRM DATE":"","PERSON IN CHARGE OF ORDER":""};
    const ws=XLSX.utils.json_to_sheet([example]); const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,"Import Template"); XLSX.writeFile(wb,"orders_import_template.xlsx");
  }
  async function importExcel(file){
    if(!file)return; setImportBusy(true);setError("");
    try{
      const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:false});
      const raw=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:""});
      const normalized=raw.map(normalizedRow).map(r=>({
        order_number:cell(r,"ORDER NUMBER","ORDER NO"),date:excelDate(cell(r,"DATE","ORDER DATE")),factory:String(cell(r,"FACTORY","WAREHOUSE")||"Phase4").toLowerCase().includes("11")?"MM-11":"MM-4",machine:cell(r,"MACHINE NAME","MACHINE","M/C"),job:cell(r,"JOB"),urgent_status:cell(r,"URGENT STATUS","สถานะงานด่วน"),pending_data_date:excelDate(cell(r,"PENDING DATA DATE","วันที่งานค้าง")),item_id:cell(r,"PART ID","ITEM ID","ITEM","PART NO"),part_name:cell(r,"PART NAME"),part_detail:cell(r,"PART DETAIL","DESCRIPTION"),maker:cell(r,"MAKER","MANUFACTURER"),amount:cell(r,"AMOUNT","QTY","QUANTITY")||0,unit:cell(r,"UNIT"),remark:cell(r,"REMARK","NOTE"),ordered_by:cell(r,"ORDERED BY","ORDER BY"),quotation:cell(r,"QUOTATION","QUOTE"),po_number:cell(r,"PO NUMBER","PO NO","PO"),price_per_unit:cell(r,"PRICE PER UNIT","UNIT PRICE"),currency:cell(r,"CURRENCY")||"THB",vendor_order:cell(r,"VENDOR ORDER","VENDOR","SUPPLIER"),lead_time_days:cell(r,"LEAD TIME","LEAD TIME DAYS"),issue_pr_date:excelDate(cell(r,"ISSUE PR DATE","PR DATE")),due_date:excelDate(cell(r,"DUE DATE")),vendor_confirm_date:excelDate(cell(r,"VENDOR CONFIRM DATE","CONFIRM DATE")),person_in_charge:cell(r,"PERSON IN CHARGE OF ORDER","PERSON IN CHARGE","PIC")
      })).filter(r=>Object.values(r).some(v=>String(v||"").trim()!==""));
      if(!normalized.length) throw new Error("ไม่มีข้อมูลสำหรับ Import");
      const ok=await confirm(`พบ ${normalized.length} แถว ยืนยัน Import?`,{confirmLabel:"Import"});
      if(!ok) return;
      const result=await apiPost("/orders/import/",{filename:file.name,rows:normalized});
      setError(`Import สำเร็จ ${result.created||0} · แทนที่ ${result.replaced||0}${result.errors?.length?` · ข้าม ${result.errors.length}`:""}`);
      await load(true);
    }catch(e){setError(e.message);}finally{setImportBusy(false);if(fileRef.current)fileRef.current.value="";}
  }

  return <>
    <PageHeader
      title="Order"
      subtitle={`แสดงข้อมูล ${MONTHS_TH[month]} ${year} · โหลดเฉพาะเดือนที่เลือก`}
      actions={tab==="normal"&&auth.can("can_add_order")?<>
        <button className="btn primary" onClick={()=>setEditor({order:null})}>+ เพิ่ม Order</button>
        {auth.can("can_delete_order")&&<button className="btn ghost" disabled={importBusy} onClick={()=>fileRef.current?.click()}>{importBusy?"กำลัง Import...":"⬆ Import Excel"}</button>}
        {auth.can("can_edit_purchase_info")&&auth.can("can_view_po_balance")&&<button className="btn ghost" onClick={()=>setJobCCSettings(true)}>ตั้งค่า CC</button>}
        <input hidden ref={fileRef} type="file" accept=".xlsx,.xls" onChange={e=>importExcel(e.target.files?.[0])}/>
      </>:null}
    />
    <Alert>{error}</Alert>

    {tab!=="deleted"&&<div className="kpi-grid five order-kpi-v9">
      <div className="kpi-card"><span>Order ที่กำลังสั่ง</span><strong>{fmt(kpi.total)}</strong></div>
      <div className="kpi-card danger"><span>ด่วนเครื่องหยุด</span><strong>{fmt(kpi.urgent_stop)}</strong></div>
      <div className="kpi-card warning"><span>ด่วนเครื่องไม่หยุด</span><strong>{fmt(kpi.urgent_no_stop)}</strong></div>
      <div className="kpi-card info"><span>งานค้าง DATA</span><strong>{fmt(kpi.pending)}</strong></div>
      <div className="kpi-card"><span>Wait Confirm</span><strong>{fmt(kpi.wait_confirm)}</strong></div>
    </div>}

    <div className="order-nav-v9">
      <div className="order-status-tabs-v9">{ORDER_TABS.filter(([key])=>(key!=="updates"||auth.can("can_view_order_updates"))&&(key!=="deleted"||auth.can("can_view_deleted_orders"))).map(([key,label])=><button key={key} className={tab===key?"active":""} onClick={()=>{setTab(key);setQInput("");setQ("");setSelected(new Set());}}>{label}</button>)}</div>
      <div className="order-month-head-v9">
        <div className="order-month-year-v9"><button onClick={()=>setYear(y=>y-1)}>‹</button><b>{year}</b><button onClick={()=>setYear(y=>y+1)}>›</button><span>เลือกเดือนเพื่อโหลดข้อมูล</span></div>
        <form className="order-po-search-v9" onSubmit={searchPoAcrossMonths}>
          <input aria-label="ค้นหา PO ทุกเดือน" value={poSearchInput} onChange={e=>{setPoSearchInput(e.target.value);setPoSearchError("");}} placeholder="ค้นหาเลข PO ทุกเดือน..." />
          <button className="btn primary" type="submit" disabled={poSearchBusy}>{poSearchBusy?"ค้นหา...":"ค้นหา PO"}</button>
          {poSearchResults.length>0&&<div className="order-po-results-v9">
            <div className="order-po-results-title">พบ PO {poSearchResults.length} ช่วงเดือน · เลือกเพื่อไปยังเดือน/ปี</div>
            {poSearchResults.map((result,index)=><button type="button" key={`${result.poNumber}-${result.year}-${result.month}`} className={index===0?"active":""} onClick={()=>selectPoSearchResult(result)}>
              <b>{result.poNumber}</b><span>{MONTHS_TH[result.month]} {result.year}</span><small>{result.count} รายการ Order</small>
            </button>)}
          </div>}
          {poSearchError&&<div className="order-po-search-error-v9">{poSearchError}</div>}
        </form>
      </div>
      <div className="order-month-tabs-v9">{MONTHS_TH.map((label,i)=><button key={label} className={month===i?"active":""} onClick={()=>setMonth(i)}><span>{label}{Array.isArray(monthlyActiveCounts) && monthlyActiveCounts[i] ? ` ${fmt(monthlyActiveCounts[i])}` : ""}</span>{year===now.getFullYear()&&i===now.getMonth()&&<small>ปัจจุบัน</small>}</button>)}</div>
    </div>

    <section className="panel order-panel-v9">
      <div className="order-filter-v9">
        <input className="search-input" value={qInput} onChange={e=>setQInput(e.target.value)} placeholder="ค้นหา Order / PO / Part ID / Part / Machine / ผู้สั่ง..." />
        {tab==="normal"&&<>
          <select value={urgency} onChange={e=>setUrgency(e.target.value)}>{URGENCY.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
          <select value={job} onChange={e=>setJob(e.target.value)}><option value="">JOB: ทั้งหมด</option><option>REPAIR</option><option>MODIFY</option><option>AUTOMATION</option><option>PM</option></select>
          <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">STATUS: ทั้งหมด</option>{STATUS.map(x=><option key={x} value={x}>{x === "Wait for Item" ? "Wait Part" : x}</option>)}</select>
        </>}
        <button className="btn ghost" onClick={()=>load(true)}>↻ รีเฟรช</button>
        {tab==="normal"&&auth.can("can_add_order")&&auth.can("can_delete_order")&&<button className="btn ghost" onClick={downloadTemplate}>⬇ Template</button>}
        <button className="btn ghost" disabled={!selectedRows.length||exportBusy} onClick={exportSelectedOrders}>{exportBusy?"กำลัง Export...":`⬇ Export Order${selectedRows.length?` (${selectedRows.length})`:""}`}</button>
        {lastLoadedAt&&<span>อัปเดต {formatTime(lastLoadedAt)}</span>}
      </div>

      {tab!=="deleted"&&<BulkBar rows={selectedRows} auth={auth} busy={bulkBusy} onRun={runBulk} onOrderQuotation={()=>setBulkPurchaseMode("quotation")} onVendorOrder={()=>setBulkPurchaseMode("vendor")} onEmail={type=>{setEmailType(type);setRfqModal(true);}} onClear={()=>setSelected(new Set())}/>}      
      {loading?<div className="empty">กำลังโหลด {MONTHS_TH[month]} {year}...</div>:<CompactOrderTable
        rows={rows}
        selected={selected}
        onToggle={toggle}
        onToggleAll={toggleAll}
        onDetail={o=>openOrderDetailByNumber(o.order_number,admin)}
        onEdit={o=>setEditor({order:o})}
        onPurchase={o=>setPurchase(o)}
        onUpdate={updateData}
        tab={tab}
        auth={auth}
        onRestore={restoreOrder}
        onPermanentDelete={permanentDeleteOrder}
      />}
    </section>

    {editor&&<MultiMachineOrderInfoModal order={editor.order} options={options} employee={auth.employee} canEditOrderDate={auth.can("can_edit_order_date")} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);load(true);}}/>}
    {purchase&&<NormalPurchaseModal order={purchase} options={options} onClose={()=>setPurchase(null)} onChanged={r=>{setPurchase(r);load(true);}}/>}
    {bulkPurchaseMode&&selectedQuotationRows.length>0&&<BulkOrderQuotationModal mode={bulkPurchaseMode} orders={selectedQuotationRows} options={options} onClose={()=>setBulkPurchaseMode(null)} onSaved={()=>{setBulkPurchaseMode(null);setSelected(new Set());load(true);}}/>}
    {rfqModal&&<OrderRFQComposeModal orders={selectedRows} options={options} emailType={emailType} onClose={()=>setRfqModal(false)} onOpened={()=>{}}/>}
    {jobCCSettings&&<OrderJobCCSettingsModal jobs={options.jobs||[]} onClose={()=>setJobCCSettings(false)}/>}
  </>;
}

