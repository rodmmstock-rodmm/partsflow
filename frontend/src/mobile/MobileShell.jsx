import { useEffect, useRef } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import MobileDashboard from "./MobileDashboard";
import MobileOverviewDashboard from "./MobileOverviewDashboard";
import MobileHistory from "./MobileHistory";
import MobileSafetyStock from "./MobileSafetyStock";
import MobileSpareSets from "./MobileSpareSets";
import MobileOrders from "./MobileOrders";
import MobileOrderSteps from "./MobileOrderSteps";
import OrderStatusDashboard from "../pages/OrderStatusDashboard";
import MobileFastOrders from "./MobileFastOrders";
import MobileVendors from "./MobileVendors";
import MobileMachines from "./MobileMachines";
import MobileRoles from "./MobileRoles";
import DiscontinuedParts from "../pages/DiscontinuedParts";
import R2SingleImageTest from "../pages/R2SingleImageTest";
import POBalance from "../pages/POBalance";
import Tools from "../pages/Tools";
import Tooling from "../pages/Tooling";
import ToolingKeys from "../pages/ToolingKeys";
import QrWithdraw from "../pages/QrWithdraw";
import ClothRolls from "../pages/ClothRolls";
import AppRefreshButton from "../components/AppRefreshButton";
import EmployeeProfileAvatar from "../components/EmployeeProfileAvatar";

const NAV = [
  ["/overview", "Overview", "overview-chart", "can_view_dashboard"],
  ["/spare-sets", "ชุดอะไหล่เครื่องจักร", "gear", "can_view_spare_sets"],
  ["/stock", "Stock", "box", "can_view_parts"],
  ["/discontinued-parts", "Discontinued", "box", "can_view_discontinued_parts"],
  ["/history", "History", "clock", "can_view_history"],
  ["/safety-stock", "Safety", "alert", "can_view_safety_stock"],
  ["/orders", "Order", "cart", "can_view_orders"],
  ["/order-steps", "Steps", "steps", "can_view_order_step"],
  ["/order-status", "Dashboard", "chart", "can_view_order_status"],
  ["/po-balance", "PO", "mail", "can_view_po_balance"],
  ["/fast-orders", "Fast", "zap", "can_view_fast_orders"],
  ["/vendors", "Vendor", "vendor", "can_view_suppliers"],
  ["/machines", "Machine", "gear", "can_view_machines"],
  ["/tooling", "Tooling รถเครื่องมือ", "wrench", "can_view_tooling"],
  ["/tools", "ยืม-คืน Gauge Control", "gauge", "can_view_tools"],
  ["/tooling-keys", "ยืม-คืนกุญแจรถ", "key", "can_view_tooling_keys"],
  ["/qr-withdraw", "เบิก Screw", "screw", "can_view_qr_withdraw"],
  ["/cloth-rolls", "เศษผ้า", "fabric", "can_view_cloth_rolls"],
  ["/settings/roles", "Roles", "shield", "can_manage_roles"],
];

const ICON_SPRITE = (
  <svg style={{ display: "none" }} aria-hidden="true">
    <symbol id="ic-box" viewBox="0 0 24 24"><path d="M21 8L12 3 3 8v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/></symbol>
    <symbol id="ic-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></symbol>
    <symbol id="ic-alert" viewBox="0 0 24 24"><path d="M10.6 3.9L2.4 18a1.8 1.8 0 001.6 2.7h16a1.8 1.8 0 001.6-2.7L13.4 3.9a1.8 1.8 0 00-2.8 0z"/><path d="M12 9.5v4"/><circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none"/></symbol>
    <symbol id="ic-cart" viewBox="0 0 24 24"><circle cx="9.5" cy="20" r="1.1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="20" r="1.1" fill="currentColor" stroke="none"/><path d="M2.5 3h2l2.3 12a1.8 1.8 0 001.8 1.5h8.4a1.8 1.8 0 001.8-1.4L21 7.5H6.2"/></symbol>
    <symbol id="ic-steps" viewBox="0 0 24 24"><rect x="6" y="3.2" width="12" height="17.6" rx="2"/><path d="M9.3 3.2v-.4a1 1 0 011-1h3.4a1 1 0 011 1v.4"/><path d="M9 9.5h6M9 13h6M9 16.5h3.5"/></symbol>
    <symbol id="ic-chart" viewBox="0 0 24 24"><path d="M12 3a9 9 0 100 18 9 9 0 000-18z"/><path d="M12 3v9l6.4-4.9A9 9 0 0012 3z"/></symbol>
    <symbol id="ic-overview-chart" viewBox="0 0 24 24"><path d="M3 2.5v15.2A3.8 3.8 0 006.8 21.5H21"/><path d="M5.5 9.5l4.2-4.1a2.5 2.5 0 013.5 0l2.1 2.1a2.5 2.5 0 003.5 0L22 4.3"/><path d="M6 13v4M10 10.5V17M14 12v5M18 9.5V17" stroke-width="1.8"/></symbol>
    <symbol id="ic-mail" viewBox="0 0 24 24"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/></symbol>
    <symbol id="ic-vendor" viewBox="0 0 24 24"><rect x="4.5" y="3" width="15" height="18" rx="1.2"/><path d="M9 7.3h.9M14.1 7.3h.9M9 11.3h.9M14.1 11.3h.9M9 15.3h.9M14.1 15.3h.9"/><path d="M10.2 21v-3.4h3.6V21"/></symbol>
    <symbol id="ic-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 13.5c.1.6.1 1.2 0 1.8l1.7 1.3-1.5 2.6-2-.6a7 7 0 01-1.6.9l-.3 2.1H10.3l-.3-2.1a7 7 0 01-1.6-.9l-2 .6-1.5-2.6L6.6 15c-.1-.6-.1-1.2 0-1.8L4.9 11.9l1.5-2.6 2 .6c.5-.4 1-.7 1.6-.9l.3-2.1h3.4l.3 2.1c.6.2 1.1.5 1.6.9l2-.6 1.5 2.6z"/></symbol>
    <symbol id="ic-shield" viewBox="0 0 24 24"><path d="M12 2.5l7.5 3.4v5.3c0 5-3.2 8.6-7.5 10.3-4.3-1.7-7.5-5.3-7.5-10.3V5.9L12 2.5z"/><path d="M9 12l2 2 4-4.2"/></symbol>
    <symbol id="ic-zap" viewBox="0 0 24 24"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></symbol>
    <symbol id="ic-power" viewBox="0 0 24 24"><path d="M12 3v8"/><path d="M6.3 6.3a8 8 0 1011.4 0"/></symbol>
    <symbol id="ic-key" viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8 2 2-2 2 2 2-2 2-2-2-3 3"/></symbol>
    <symbol id="ic-gauge" viewBox="0 0 24 24"><path d="M4.2 18.2a9 9 0 1 1 15.6 0"/><path d="M12 13l4.2-4.2"/><circle cx="12" cy="13" r="1.5"/><path d="M3.5 18.5h17"/></symbol>
    <symbol id="ic-wrench" viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.6 2.6-2-2z"/></symbol>
    <symbol id="ic-qrcode" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM19 19h2v2h-2z"/></symbol>
    <symbol id="ic-screw" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 3.2 8.8 7.8 6.1 10.5 1.5 5.9 4.2 3.2Z"/><path d="m3.2 4.2 2.8 2.8"/><path d="m7.8 7.8 10.4 10.4"/><path d="m10.4 10.4-2.2 2.2M12.8 12.8l-2.2 2.2M15.2 15.2 13 17.4M17.6 17.6l-2.2 2.2"/><path d="m18.2 18.2 4.3 4.3-4.3-1.1 1.1-4.3-1.1 1.1Z"/></g></symbol>
    <symbol id="ic-fabric" viewBox="0 0 24 24"><ellipse cx="7" cy="12" rx="3.5" ry="7.5"/><path d="M7 4.5h9a3 3 0 013 3v9a3 3 0 01-3 3H7"/><ellipse cx="16" cy="12" rx="3" ry="7.5"/><ellipse cx="16" cy="12" rx="1" ry="3.5"/></symbol>
  </svg>
);

const MOBILE_ACCESS_FALLBACKS = [
  ["/stock", "can_view_parts"],
  ["/discontinued-parts", "can_view_discontinued_parts"],
  ["/overview", "can_view_dashboard"],
  ["/spare-sets", "can_view_spare_sets"],
  ["/history", "can_view_history"],
  ["/safety-stock", "can_view_safety_stock"],
  ["/cloth-rolls", "can_view_cloth_rolls"],
  ["/qr-withdraw", "can_view_qr_withdraw"],
  ["/tooling", "can_view_tooling"],
  ["/tools", "can_view_tools"],
  ["/tooling-keys", "can_view_tooling_keys"],
  ["/orders", "can_view_orders"],
  ["/fast-orders", "can_view_fast_orders"],
  ["/order-steps", "can_view_order_step"],
  ["/order-status", "can_view_order_status"],
  ["/po-balance", "can_view_po_balance"],
  ["/vendors", "can_view_suppliers"],
  ["/machines", "can_view_machines"],
  ["/settings/roles", "can_manage_roles"],
];

function Protected({ permission, children }) {
  const auth = useAuth();
  if (permission && !auth.can(permission)) {
    const fallback = MOBILE_ACCESS_FALLBACKS.find(([, required]) => auth.can(required));
    if (fallback) return <Navigate to={fallback[0]} replace />;
    return <div className="auth-loading"><strong>ไม่มีสิทธิ์เข้าใช้งาน</strong><p>บัญชีนี้ยังไม่มีสิทธิ์เข้าถึงหน้าใด กรุณาติดต่อผู้ดูแลระบบ</p></div>;
  }
  return children;
}

export default function MobileShell() {
  const auth = useAuth();
  const navigate = useNavigate();
  const visible = NAV.filter(([, , , p]) => auth.can(p));
  const navDrag = useRef({ active: false, moved: false, pointerId: null, startX: 0, startScrollLeft: 0 });

  useEffect(() => {
    function handlePointerMove(event) {
      const drag = navDrag.current;
      if (!drag.active || event.pointerId !== drag.pointerId) return;
      const deltaX = event.clientX - drag.startX;
      if (Math.abs(deltaX) > 4) drag.moved = true;
      if (drag.moved) {
        const nav = document.querySelector(".m-bottom-nav");
        if (nav) nav.scrollLeft = drag.startScrollLeft - deltaX;
        event.preventDefault();
      }
    }
    function stopDragging(event) {
      const drag = navDrag.current;
      if (drag.pointerId !== null && event.pointerId !== drag.pointerId) return;
      drag.active = false;
      drag.pointerId = null;
    }
    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("pointercancel", stopDragging);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
    };
  }, []);

  async function logout() {
    await auth.logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="mobile-app-shell">
      {ICON_SPRITE}
      <header className="m-topbar">
        <div className="m-brand">
          <img className="brand-logo-image small" src="/apple-touch-icon.png" alt="PartsFlow" />
          <div>
            <strong>PartsFlow</strong>
            <span>{auth.employee?.name} · {auth.employee?.role}</span>
          </div>
        </div>
        <div className="m-topbar-actions">
          <EmployeeProfileAvatar showName />
          <AppRefreshButton />
          <button onClick={logout} aria-label="ออกจากระบบ">
            <svg className="nav-icon"><use href="#ic-power" /></svg>
          </button>
        </div>
      </header>

      <main className="m-main">
        <Routes>
          <Route path="/" element={<Navigate to="/stock" replace />} />
          <Route path="/stock" element={<Protected permission="can_view_parts"><MobileDashboard /></Protected>} />
          <Route path="/discontinued-parts" element={<Protected permission="can_view_discontinued_parts"><DiscontinuedParts /></Protected>} />
          <Route path="/overview" element={<Protected permission="can_view_dashboard"><MobileOverviewDashboard /></Protected>} />
          <Route path="/spare-sets" element={<Protected permission="can_view_spare_sets"><MobileSpareSets /></Protected>} />
          <Route path="/history" element={<Protected permission="can_view_history"><MobileHistory /></Protected>} />
          <Route path="/safety-stock" element={<Protected permission="can_view_safety_stock"><MobileSafetyStock /></Protected>} />
          <Route path="/orders" element={<Protected permission="can_view_orders"><MobileOrders /></Protected>} />
          <Route path="/po-balance" element={<Protected permission="can_view_po_balance"><POBalance /></Protected>} />
          <Route path="/order-steps" element={<Protected permission="can_view_order_step"><MobileOrderSteps /></Protected>} />
          <Route path="/order-status" element={<Protected permission="can_view_order_status"><OrderStatusDashboard /></Protected>} />
          <Route path="/fast-orders" element={<Protected permission="can_view_fast_orders"><MobileFastOrders /></Protected>} />
          <Route path="/vendors" element={<Protected permission="can_view_suppliers"><MobileVendors /></Protected>} />
          <Route path="/machines" element={<Protected permission="can_view_machines"><MobileMachines /></Protected>} />
          <Route path="/tooling" element={<Protected permission="can_view_tooling"><Tooling /></Protected>} />
          <Route path="/tools" element={<Protected permission="can_view_tools"><Tools /></Protected>} />
          <Route path="/tooling-keys" element={<Protected permission="can_view_tooling_keys"><ToolingKeys /></Protected>} />
          <Route path="/qr-withdraw" element={<Protected permission="can_view_qr_withdraw"><QrWithdraw /></Protected>} />
          <Route path="/cloth-rolls/scan/:token" element={<ClothRolls />} />
          <Route path="/cloth-rolls/:phase?" element={<Protected permission="can_view_cloth_rolls"><ClothRolls /></Protected>} />
          <Route path="/settings/roles" element={<Protected permission="can_manage_roles"><MobileRoles /></Protected>} />
          <Route path="/admin/r2-test-migration" element={<Protected permission="can_edit_parts"><R2SingleImageTest /></Protected>} />
        </Routes>
      </main>

            <nav
        className="m-bottom-nav"
        aria-label="เมนูหลัก"
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse" || event.button !== 0) return;
          navDrag.current = {
            active: true,
            moved: false,
            pointerId: event.pointerId,
            startX: event.clientX,
            startScrollLeft: event.currentTarget.scrollLeft,
          };
        }}
        onClickCapture={(event) => {
          if (navDrag.current.moved) {
            event.preventDefault();
            event.stopPropagation();
            navDrag.current.moved = false;
          }
        }}
      >
        {visible.map(([to, label, icon]) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}>
            <svg className="m-nav-icon"><use href={`#ic-${icon}`} /></svg>
            <small>{label}</small>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
