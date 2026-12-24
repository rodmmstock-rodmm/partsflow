import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiGet } from "../api";
import { useFeedback } from "../feedback";
import { useAuth } from "../auth";
import { MobilePage } from "./MobileCommon";
import { fmt } from "../components/Common";
import MonthlySpendCard from "../components/MonthlySpendCard";
import DailyWithdrawalChart from "../components/DailyWithdrawalChart";
import CorbelMetricCard from "../components/CorbelMetricCard";

export default function MobileOverviewDashboard() {
  const navigate = useNavigate();
  const auth = useAuth();
  const { showToast } = useFeedback();
  const [kpi, setKpi] = useState({});

  useEffect(() => {
    let active = true;
    apiGet("/dashboard/")
      .then((data) => { if (active) setKpi(data.kpi || {}); })
      .catch((err) => { if (active) showToast(err.message, "error"); });
    return () => { active = false; };
  }, []);

  return (
    <MobilePage title="Overview" subtitle="ภาพรวมสถานะคลังอะไหล่">
      <div className="pf-corbel-metrics mobile" aria-label="สรุปสถานะคลังอะไหล่">
        <CorbelMetricCard label="รายการอะไหล่" value={fmt(kpi.parts)} detail="รายการทั้งหมด" icon="parts" tone="blue" onClick={() => navigate("/stock")} />
        <CorbelMetricCard label="ต่ำกว่า Min" value={fmt(kpi.safety_stock)} detail="รายการที่ต้องติดตาม" icon="safety" tone="rose" onClick={() => navigate("/safety-stock")} />
        {auth.can("can_view_orders") && <CorbelMetricCard label="กำลัง Order" value={fmt(kpi.safety_stock_ordered)} detail="รายการที่อยู่ระหว่างสั่งซื้อ" icon="orders" tone="mint" onClick={() => navigate("/orders")} />}
      </div>
      <div className="pf-corbel-overview-content mobile">
        <MonthlySpendCard amount={kpi.monthly_purchase_spend} />
        <DailyWithdrawalChart />
      </div>
      <section className="dashboard-overview-mobile-links">
        <h2>ทางลัด</h2>
        <button type="button" onClick={() => navigate("/stock")}><span><b>จัดการ Stock</b><small>ค้นหา แก้ไข เบิก รับเข้า และปรับยอด</small></span><strong>›</strong></button>
        <button type="button" onClick={() => navigate("/history")}><span><b>ประวัติรับเข้า–เบิกจ่าย</b><small>ตรวจสอบรายการย้อนหลัง</small></span><strong>›</strong></button>
        <button type="button" onClick={() => navigate("/safety-stock")}><span><b>Safety Stock</b><small>ติดตามรายการที่ต่ำกว่าจุดสั่งซื้อ</small></span><strong>›</strong></button>
        {auth.can("can_view_orders") && <button type="button" onClick={() => navigate("/orders")}><span><b>Order</b><small>ติดตามงานสั่งซื้อ</small></span><strong>›</strong></button>}
      </section>
    </MobilePage>
  );
}
