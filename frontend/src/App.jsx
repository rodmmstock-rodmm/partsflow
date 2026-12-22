import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";
import { isMobileClient } from "./api";
import Dashboard from "./pages/Dashboard";
import DashboardOverview from "./pages/DashboardOverview";
import History from "./pages/History";
import SafetyStock from "./pages/SafetyStock";
import SpareSets from "./pages/SpareSets";
import OrderSteps from "./pages/Order Step";
import Order from "./pages/Order";
import OrderStatusDashboard from "./pages/OrderStatusDashboard";
import FastOrders from "./pages/FastOrders";
import Vendors from "./pages/Vendors";
import Machines from "./pages/Machines";
import RoleSettings from "./pages/RoleSettings";
import DiscontinuedParts from "./pages/DiscontinuedParts";
import R2SingleImageTest from "./pages/R2SingleImageTest";
import Tools from "./pages/Tools";
import Tooling from "./pages/Tooling";
import ToolingKeys from "./pages/ToolingKeys";
import QrWithdraw from "./pages/QrWithdraw";
import ClothRolls from "./pages/ClothRolls";
import ClothRollIssueForm from "./pages/ClothRollIssueForm";
import ToolScan from "./pages/ToolScan";
import POBalance from "./pages/POBalance";
import Login from "./pages/Login";
import MobileShell from "./mobile/MobileShell";
import AppRefreshButton from "./components/AppRefreshButton";
import EmployeeProfileAvatar from "./components/EmployeeProfileAvatar";

// Grouped for the desktop sidebar's category headers (Stock / Order /
// Setting). Flattened below into NAV for anything that just needs the full
// list (e.g. nothing currently does, but kept so a future consumer doesn't
// have to re-flatten NAV_GROUPS itself).
const NAV_GROUPS = [
  ["Stock", [
    ["/overview", "Overview", "overview-chart", "can_view_dashboard"],
    ["/spare-sets", "ชุดอะไหล่เครื่องจักร", "gear", "can_view_spare_sets"],
    ["/stock", "Stock", "box", "can_view_parts"],
    ["/discontinued-parts", "Discontinued Part", "box", "can_view_discontinued_parts"],
    ["/history", "History", "clock", "can_view_history"],
    ["/safety-stock", "Safety Stock", "alert", "can_view_safety_stock"],
    ["/qr-withdraw", "เบิก Screw", "screw", "can_view_qr_withdraw"],
    ["/cloth-rolls", "เบิกจ่ายเศษผ้า", "fabric", "can_view_cloth_rolls"],
    ["/tooling", "Tooling รถเครื่องมือ", "wrench", "can_view_tooling"],
    ["/tools", "ยืม-คืน Gauge Control", "gauge", "can_view_tools"],
    ["/tooling-keys", "ยืม-คืนกุญแจไขรถเครื่องมือ", "key", "can_view_tooling_keys"],
  ]],
  ["Order", [
    ["/orders", "Order", "cart", "can_view_orders"],
    ["/order-steps", "Order Step", "steps", "can_view_order_step"],
    ["/fast-orders", "Fast Order", "zap", "can_view_fast_orders"],
    ["/po-balance", "PO Balance", "mail", "can_view_po_balance"],
    ["/order-status", "Dashboard Order", "chart", "can_view_order_status"],
  ]],
  ["Setting", [
    ["/machines", "Machines", "gear", "can_view_machines"],
    ["/vendors", "Vendor", "vendor", "can_view_suppliers"],
    ["/settings/roles", "Role & Permissions", "shield", "can_manage_roles"],
  ]],
];
const NAV = NAV_GROUPS.flatMap(([, items]) => items);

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
    <symbol id="ic-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/></symbol>
    <symbol id="ic-key" viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8 2 2-2 2 2 2-2 2-2-2-3 3"/></symbol>
    <symbol id="ic-gauge" viewBox="0 0 24 24"><path d="M4.2 18.2a9 9 0 1 1 15.6 0"/><path d="M12 13l4.2-4.2"/><circle cx="12" cy="13" r="1.5"/><path d="M3.5 18.5h17"/></symbol>
    <symbol id="ic-wrench" viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.6 2.6-2-2z"/></symbol>
    <symbol id="ic-qrcode" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM19 19h2v2h-2z"/></symbol>
    <symbol id="ic-screw" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 3.2 8.8 7.8 6.1 10.5 1.5 5.9 4.2 3.2Z"/><path d="m3.2 4.2 2.8 2.8"/><path d="m7.8 7.8 10.4 10.4"/><path d="m10.4 10.4-2.2 2.2M12.8 12.8l-2.2 2.2M15.2 15.2 13 17.4M17.6 17.6l-2.2 2.2"/><path d="m18.2 18.2 4.3 4.3-4.3-1.1 1.1-4.3-1.1 1.1Z"/></g></symbol>
    <symbol id="ic-fabric" viewBox="0 0 24 24"><ellipse cx="7" cy="12" rx="3.5" ry="7.5"/><path d="M7 4.5h9a3 3 0 013 3v9a3 3 0 01-3 3H7"/><ellipse cx="16" cy="12" rx="3" ry="7.5"/><ellipse cx="16" cy="12" rx="1" ry="3.5"/></symbol>
  </svg>
);

function useIsMobile(){
  // Keep mobile devices on the mobile shell when rotating, but let desktop
  // browsers switch shells when their window crosses the mobile breakpoint.
  const [mobile, setMobile] = useState(() => isMobileClient());

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const updateShell = () => setMobile(isMobileClient());
    const breakpoint = window.matchMedia("(max-width: 767px)");

    if (typeof breakpoint.addEventListener === "function") {
      breakpoint.addEventListener("change", updateShell);
    } else {
      breakpoint.addListener(updateShell);
    }
    window.addEventListener("resize", updateShell);
    updateShell();

    return () => {
      if (typeof breakpoint.removeEventListener === "function") {
        breakpoint.removeEventListener("change", updateShell);
      } else {
        breakpoint.removeListener(updateShell);
      }
      window.removeEventListener("resize", updateShell);
    };
  }, []);

  return mobile;
}
const ACCESS_FALLBACKS = [
  ["/stock", "can_view_parts"],
  ["/discontinued-parts", "can_view_discontinued_parts"],
  ["/overview", "can_view_dashboard"],
  ["/spare-sets", "can_view_spare_sets"],
  ["/history", "can_view_history"],
  ["/safety-stock", "can_view_safety_stock"],
  ["/cloth-rolls", "can_view_cloth_rolls"],
  ["/qr-withdraw", "can_view_qr_withdraw"],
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

function AuthConnectionError({ auth }) {
  return (
    <div className="auth-loading">
      <strong>ยังเชื่อมต่อเพื่อตรวจสอบการเข้าสู่ระบบไม่ได้</strong>
      <p>PartsFlow จะเก็บสถานะการเข้าสู่ระบบไว้ และจะไม่ออกจากระบบเพียงเพราะ Server หรืออินเทอร์เน็ตขัดข้องชั่วคราว</p>
      <button type="button" onClick={auth.retryAuth}>ลองเชื่อมต่ออีกครั้ง</button>
    </div>
  );
}

function Protected({ permission, children }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.loading) return <div className="auth-loading">กำลังตรวจสอบสิทธิ์...</div>;
  if (auth.authCheckFailed) return <AuthConnectionError auth={auth} />;
  if (!auth.authenticated) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  if (permission && !auth.can(permission)) {
    const fallback = ACCESS_FALLBACKS.find(([, required]) => auth.can(required));
    if (fallback) return <Navigate to={fallback[0]} replace />;
    return <div className="auth-loading"><strong>ไม่มีสิทธิ์เข้าใช้งาน</strong><p>บัญชีนี้ยังไม่มีสิทธิ์เข้าถึงหน้าใด กรุณาติดต่อผู้ดูแลระบบ</p></div>;
  }
  return children;
}
function AuthenticatedOnly({ children }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.loading) return <div className="auth-loading">กำลังตรวจสอบการเข้าสู่ระบบ...</div>;
  if (auth.authCheckFailed) return <AuthConnectionError auth={auth} />;
  if (!auth.authenticated) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return children;
}

function DesktopShell() {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation();
  const currentPage = NAV.find(([to]) => location.pathname === to || location.pathname.startsWith(to + "/"));
  const currentPageLabel = currentPage?.[1] || "Workspace";
  const visibleGroups = NAV_GROUPS
    .map(([group, items]) => [group, items.filter(([, , , permission]) => auth.can(permission))])
    .filter(([, items]) => items.length > 0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  async function logout() { await auth.logout(); navigate("/login", { replace: true }); }
  return <div className="app-shell">
    {ICON_SPRITE}
    {!sidebarOpen && <button className="hamburger-btn" onClick={() => setSidebarOpen(true)} aria-label="เปิดเมนู">☰</button>}
    {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
    <aside className={sidebarOpen ? "sidebar open" : "sidebar"}>
      <div className="brand">
        <img className="brand-logo-image" src="/apple-touch-icon.png" alt="PartsFlow" />
        <div><strong>PartsFlow</strong><span>Spare Parts & Purchasing</span></div>
        <button className="icon-btn sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="ปิดเมนู">✕</button>
      </div>
      <nav className="nav-list">{visibleGroups.map(([group,items])=><div className="nav-group" key={group}><div className="nav-group-label">{group}</div>{items.map(([to,label,icon])=><NavLink key={to} to={to} end={to==="/"} onClick={()=>setSidebarOpen(false)} className={({isActive})=>isActive?"nav-link active":"nav-link"}><svg className="nav-icon"><use href={`#ic-${icon}`}/></svg><span>{label}</span></NavLink>)}</div>)}</nav>
            {/* Employee profile and logout are shown only in the top-right bar. */}
    </aside>
    <main className="main-content">
      <header className="modernize-topbar">
        <div className="modernize-breadcrumbs">
          <span>PartsFlow</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          <strong>{currentPageLabel}</strong>
        </div>
        <div className="modernize-profile">
          <AppRefreshButton />
          <EmployeeProfileAvatar showName />
          <button className="modernize-logout" onClick={logout} aria-label="ออกจากระบบ" title="ออกจากระบบ">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>
          </button>
        </div>
      </header>
      <div className="modernize-page-content"><Routes><Route path="/" element={<Navigate to="/stock" replace />}/><Route path="/stock" element={<Protected permission="can_view_parts"><Dashboard/></Protected>}/><Route path="/discontinued-parts" element={<Protected permission="can_view_discontinued_parts"><DiscontinuedParts/></Protected>}/><Route path="/overview" element={<Protected permission="can_view_dashboard"><DashboardOverview/></Protected>}/><Route path="/spare-sets" element={<Protected permission="can_view_spare_sets"><SpareSets/></Protected>}/><Route path="/history" element={<Protected permission="can_view_history"><History/></Protected>}/><Route path="/safety-stock" element={<Protected permission="can_view_safety_stock"><SafetyStock/></Protected>}/><Route path="/orders" element={<Protected permission="can_view_orders"><div className="orders-workspace"><Order/></div></Protected>}/><Route path="/po-balance" element={<Protected permission="can_view_po_balance"><POBalance/></Protected>}/><Route path="/order-steps" element={<Protected permission="can_view_order_step"><div className="order-step-workspace"><OrderSteps mode="steps"/></div></Protected>}/><Route path="/order-status" element={<Protected permission="can_view_order_status"><OrderStatusDashboard/></Protected>}/><Route path="/fast-orders" element={<Protected permission="can_view_fast_orders"><FastOrders/></Protected>}/><Route path="/vendors" element={<Protected permission="can_view_suppliers"><Vendors/></Protected>}/><Route path="/machines" element={<Protected permission="can_view_machines"><Machines/></Protected>}/><Route path="/tooling" element={<Protected permission="can_view_tooling"><Tooling/></Protected>}/><Route path="/tools" element={<Protected permission="can_view_tools"><Tools/></Protected>}/><Route path="/tooling-keys" element={<Protected permission="can_view_tooling_keys"><ToolingKeys/></Protected>}/><Route path="/qr-withdraw" element={<Protected permission="can_view_qr_withdraw"><QrWithdraw/></Protected>}/><Route path="/cloth-rolls/scan/:token" element={<AuthenticatedOnly><ClothRolls/></AuthenticatedOnly>}/><Route path="/cloth-rolls/:phase?" element={<Protected permission="can_view_cloth_rolls"><ClothRolls/></Protected>}/><Route path="/settings/roles" element={<Protected permission="can_manage_roles"><RoleSettings/></Protected>}/><Route path="/admin/r2-test-migration" element={<Protected permission="can_edit_parts"><R2SingleImageTest/></Protected>}/></Routes></div>
    </main>
  </div>;
}
function ResponsiveShell(){return useIsMobile()?<MobileShell/>:<DesktopShell/>}
export default function App(){return <Routes><Route path="/login" element={<Login/>}/><Route path="/cloth-issue" element={<AuthenticatedOnly><ClothRollIssueForm /></AuthenticatedOnly>}/><Route path="/tool-scan/:code" element={<ToolScan/>}/><Route path="/*" element={<Protected><ResponsiveShell/></Protected>}/></Routes>}
