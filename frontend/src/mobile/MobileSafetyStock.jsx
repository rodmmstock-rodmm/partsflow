import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../api";
import { useAuth } from "../auth";
import { Alert, fmt, formatDMY, stockDisplay } from "../components/Common";
import SafetyOrderModal from "../components/SafetyOrderModal";
import CorbelMetricCard from "../components/CorbelMetricCard";
import { MobileEmpty, MobileLoading, MobilePage, MobileSearch } from "./MobileCommon";

export default function MobileSafetyStock(){
  const auth=useAuth();
  const [rows,setRows]=useState([]),[toolingRows,setToolingRows]=useState([]),[selected,setSelected]=useState(new Set()),[q,setQ]=useState(""),[loading,setLoading]=useState(true),[error,setError]=useState(""),[toolingError,setToolingError]=useState(""),[success,setSuccess]=useState(""),[review,setReview]=useState(false);

  async function load(force=false){
    setLoading(true);setError("");setToolingError("");
    const [partsResult,toolingResult]=await Promise.allSettled([apiGet("/safety-stock/",{forceRefresh:force}),apiGet("/tooling/safety-stock/",{forceRefresh:force})]);
    if(partsResult.status==="fulfilled"){setRows(partsResult.value.results||[]);setSelected(new Set())}else{setError(partsResult.reason?.message||"โหลด Safety Stock อะไหล่ไม่สำเร็จ")}
    if(toolingResult.status==="fulfilled"){setToolingRows((toolingResult.value.results||[]).filter(x=>Number(x.quantity)<Number(x.min_quantity)))}else{setToolingRows([]);setToolingError(toolingResult.reason?.message||"โหลดข้อมูล Tooling ไม่สำเร็จ")}
    setLoading(false);
  }

  useEffect(()=>{load()},[]);
  const startedAt=value=>value?formatDMY(value,true):"ไม่พบประวัติวันที่เริ่มต้น";

  const shown=useMemo(()=>rows.filter(x=>!q||`${x.sku} ${x.name} ${x.description} ${x.maker_name} ${x.last_machine}`.toLowerCase().includes(q.toLowerCase())),[rows,q]);
  const selectedRows=useMemo(()=>rows.filter(x=>selected.has(`PART:${x.id}`)).map(x=>({...x,item_type:"PART"})).concat(toolingRows.filter(x=>selected.has(`TOOLING:${x.id}`)).map(x=>({...x,item_type:"TOOLING",order_qty:x.order_quantity ?? 0}))),[rows,toolingRows,selected]);
  const visibleTooling=toolingRows.filter(x=>!q||`${x.name} ${x.detail} ${x.location || ""} ${x.maker}`.toLowerCase().includes(q.toLowerCase()));
  const allVisibleKeys=[...shown.map(x=>`PART:${x.id}`),...visibleTooling.map(x=>`TOOLING:${x.id}`)];
  const allShownSelected=allVisibleKeys.length>0&&allVisibleKeys.every(key=>selected.has(key));

  function toggle(key){setSelected(s=>{const n=new Set(s);n.has(key)?n.delete(key):n.add(key);return n})}
  function toggleShown(){setSelected(s=>{const n=new Set(s);allVisibleKeys.forEach(key=>allShownSelected?n.delete(key):n.add(key));return n})}
  function openReview(){setError("");setSuccess("");if(!selectedRows.length){setError("กรุณาเลือกรายการที่จะสร้าง Order อย่างน้อย 1 รายการ");return}setReview(true)}

  return <MobilePage title="Safety Stock" subtitle={`${rows.length} รายการที่ต้องสั่ง`} actions={<button className="m-icon-action" onClick={()=>load(true)}>↻</button>}>
    <Alert>{error}</Alert><Alert>{toolingError ? `โหลดข้อมูล Tooling ไม่สำเร็จ: ${toolingError}` : ""}</Alert><Alert type="success">{success}</Alert>
    <div className="pf-corbel-metrics safety-corbel-metrics" aria-label="สรุปรายการต่ำกว่า Min">
      <CorbelMetricCard label="อะไหล่ที่ต้องสั่ง" value={fmt(rows.length)} detail="รายการต่ำกว่า Min" icon="parts" tone="rose" />
      <CorbelMetricCard label="Tooling ต่ำกว่า Min" value={fmt(toolingRows.length)} detail="อุปกรณ์ที่ต้องสั่งเพิ่ม" icon="safety" tone="blue" />
      <CorbelMetricCard label="เลือกสร้าง Order" value={fmt(selectedRows.length)} detail="รายการที่เลือกอยู่" icon="orders" tone="mint" />
    </div>
    <MobileSearch value={q} onChange={setQ} placeholder="ค้นหา Item / Part / Maker / Machine..."/>

    {!loading&&(shown.length>0||visibleTooling.length>0)&&<div className="m-safety-toolbar">
      <button type="button" className="m-safety-select-all" onClick={toggleShown}>{allShownSelected?"ยกเลิกที่แสดง":"เลือกทั้งหมดที่แสดง"}</button>
      {auth.can("can_add_order")&&<button type="button" className="m-safety-order-btn" disabled={!selectedRows.length} onClick={openReview}>🛒 Order ({selectedRows.length})</button>}
    </div>}

    {loading?<MobileLoading/>:shown.length===0&&toolingRows.filter(x=>!q||`${x.name} ${x.detail} ${x.location || ""} ${x.maker}`.toLowerCase().includes(q.toLowerCase())).length===0?<MobileEmpty/>:shown.length>0?<div className="m-card-list">{shown.map(x=><article className={`m-safety-card ${selected.has(`PART:${x.id}`)?"selected":""}`} key={x.id}>
      <label className="m-safety-select"><input type="checkbox" checked={selected.has(`PART:${x.id}`)} onChange={()=>toggle(`PART:${x.id}`)}/><span>เลือกเพื่อสร้าง Order</span></label>
      <div className="m-row-between"><div><b>{x.sku}</b><h3>{x.name}</h3></div><span className="m-danger-pill">ต่ำกว่า Min</span></div>
      <p>{x.description||"-"}</p>
      <div className="m-stock-triplet"><div><span>คงเหลือ</span><b className="text-danger">{stockDisplay(x)}</b></div><div><span>Min</span><b>{fmt(x.min_stock)}</b></div><div><span>ควร Order</span><b>{fmt(x.order_qty)}</b></div></div>
      <div className="m-part-meta"><span>{x.maker_name||"-"}</span><span>ล่าสุด: {x.last_machine||"-"}</span><span>{x.unit_code}</span></div><p className="muted">เริ่มเข้า Safety Stock: <b>{startedAt(x.safety_stock_since)}</b></p>
    </article>)}</div>:null}

    {toolingRows.filter(x=>!q||`${x.name} ${x.detail} ${x.location || ""} ${x.maker}`.toLowerCase().includes(q.toLowerCase())).length>0&&<section className="panel"><h3>Tooling ต่ำกว่า Min</h3><p className="muted">เลือกสร้าง Order ในระบบเดียวกันได้ โดยแยกประเภท Tooling จากอะไหล่</p><div className="m-card-list">{toolingRows.filter(x=>!q||`${x.name} ${x.detail} ${x.location || ""} ${x.maker}`.toLowerCase().includes(q.toLowerCase())).map(x=><article className={`m-safety-card ${selected.has(`TOOLING:${x.id}`)?"selected":""}`} key={x.id}><label className="m-safety-select"><input type="checkbox" checked={selected.has(`TOOLING:${x.id}`)} onChange={()=>toggle(`TOOLING:${x.id}`)}/><span>เลือกเพื่อสร้าง Order · Tooling</span></label><div className="m-row-between"><div><span className="badge">Tooling</span><h3>{x.name}</h3></div><span className="m-danger-pill">ต่ำกว่า Min</span></div><p>Model: {x.detail||"-"}</p><p>Location: {x.location||"-"}</p><div className="m-stock-triplet m-tooling-stock-quad"><div><span>คงเหลือ</span><b className="text-danger">{fmt(x.quantity)}</b></div><div><span>Min</span><b>{fmt(x.min_quantity)}</b></div><div><span>จำนวนที่ต้อง Order</span><b>{fmt(x.order_quantity ?? 0)}</b></div><div><span>หน่วย</span><b>{x.unit||"-"}</b></div></div><div className="m-part-meta"><span>{x.maker||"-"}</span></div><p className="muted">เริ่มเข้า Safety Stock: <b>{startedAt(x.safety_stock_since)}</b></p></article>)}</div></section>}{review&&<SafetyOrderModal rows={selectedRows} employee={auth.employee} onClose={()=>setReview(false)} onSaved={async result=>{setReview(false);setSuccess(`สร้าง Order สำเร็จ ${result.created_count||selectedRows.length} รายการ`);await load(true)}}/>}
  </MobilePage>;
}
