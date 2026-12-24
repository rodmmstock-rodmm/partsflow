// Browser-only demo API. This module intentionally has no fetch/network access.
// All records are synthetic and live only in this tab's memory.
const demoPermissions = Object.fromEntries([
  "can_view_dashboard","can_view_parts","can_add_parts","can_edit_parts","can_delete_parts",
  "can_view_history","can_edit_history","can_view_safety_stock","can_view_orders",
  "can_add_order","can_edit_order_info","can_edit_purchase_info","can_receive_order",
  "can_cancel_order","can_delete_order","can_view_deleted_orders","can_view_order_step",
  "can_view_order_status","can_view_fast_orders","can_view_po_balance","can_view_spare_sets",
  "can_view_qr_withdraw","can_view_cloth_rolls","can_view_tooling","can_view_tools",
  "can_view_tooling_keys","can_view_machines","can_view_suppliers","can_manage_roles",
  "can_create_rfq","can_update_edit_data","can_add_tool","can_edit_tool","can_delete_tool",
  "can_borrow_tool","can_return_tool","can_add_order_step","can_edit_order_step"
].map((key) => [key, true]));

const demoEmployee = {
  id: "demo-admin",
  employee_code: "DEMO",
  code: "DEMO",
  name: "Demo Admin",
  full_name: "Demo Admin",
  nickname: "Demo",
  role: "admin",
  role_name: "Demo Admin",
  department: "Preview",
  permissions: demoPermissions,
};

const clone = (value) => JSON.parse(JSON.stringify(value));
let nextId = 100;
const state = {
  parts: [
    { id: 1, sku: "DEMO00001", name: "Bearing 6204", description: "Deep groove ball bearing", maker_name: "SKF", unit_code: "PCS", quantity: 24, stock: 24, min_stock: 10, reorder_qty: 20, warehouse: "MM-4", location_code: "A-01", active: true, last_purchase_price: 125 },
    { id: 2, sku: "DEMO00002", name: "Pneumatic fitting", description: "Straight fitting 8 mm", maker_name: "SMC", unit_code: "PCS", quantity: 6, stock: 6, min_stock: 10, reorder_qty: 20, warehouse: "MM-4", location_code: "A-02", active: true, last_purchase_price: 42 },
    { id: 3, sku: "DEMO00003", name: "Timing belt", description: "Industrial timing belt", maker_name: "Mitsuboshi", unit_code: "PCS", quantity: 3, stock: 3, min_stock: 5, reorder_qty: 10, warehouse: "MM-11", location_code: "B-03", active: true, last_purchase_price: 380 },
    { id: 4, sku: "DEMO00004", name: "Hydraulic seal", description: "Oil seal 25 × 40 × 7", maker_name: "NOK", unit_code: "PCS", quantity: 42, stock: 42, min_stock: 10, reorder_qty: 20, warehouse: "MM-4", location_code: "C-01", active: true, last_purchase_price: 68 },
    { id: 5, sku: "DEMO00005", name: "Cloth roll", description: "Cleaning cloth roll", maker_name: "Local", unit_code: "ROL", quantity: 2, stock: 2, min_stock: 3, reorder_qty: 5, warehouse: "MM-4", location_code: "D-01", active: true, last_purchase_price: 220 }
  ],
  history: [
    { id: 1, date: new Date().toISOString().slice(0,10), type: "WITHDRAW", transaction_type: "WITHDRAW", sku: "DEMO00001", part_sku: "DEMO00001", part_name: "Bearing 6204", quantity: 2, unit: "PCS", machine: "MC-01", requester: "Demo User", recorder: "Demo Admin", remark: "Demo record" },
    { id: 2, date: new Date().toISOString().slice(0,10), type: "RECEIVE", transaction_type: "RECEIVE", sku: "DEMO00004", part_sku: "DEMO00004", part_name: "Hydraulic seal", quantity: 10, unit: "PCS", machine: "", requester: "Demo User", recorder: "Demo Admin", remark: "Demo receipt" }
  ],
  orders: [
    { id: 1, order_number: "D-261224-0001", date: new Date().toISOString().slice(0,10), item_id: "DEMO00002", part_name: "Pneumatic fitting", amount: 20, remaining_purchase_quantity: 20, unit: "PCS", status: "Wait Quotation", display_status: "Wait Quotation", lifecycle_status: "ACTIVE", po_number: "", remark: "Demo order", machine_code: "MC-01" },
    { id: 2, order_number: "D-261224-0002", date: new Date().toISOString().slice(0,10), item_id: "DEMO00003", part_name: "Timing belt", amount: 10, remaining_purchase_quantity: 10, unit: "PCS", status: "New Order", display_status: "New Order", lifecycle_status: "ACTIVE", po_number: "DEMO-PO-001", remark: "", machine_code: "MC-02" }
  ],
  tooling: [
    { id: 1, code: "M-DEMO-01", name: "Torque wrench", category: "TW-200", maker: "TONE", warehouse: "Phase4", location: "Tool cabinet A", quantity: 2, min_quantity: 1, unit: "PCS", status: "AVAILABLE", active: true },
    { id: 2, code: "M-DEMO-02", name: "Digital caliper", category: "150 mm", maker: "Mitutoyo", warehouse: "Phase11", location: "Tool cabinet B", quantity: 1, min_quantity: 2, unit: "PCS", status: "AVAILABLE", active: true }
  ],
  tools: [
    { id: 1, code: "GC-DEMO-01", name: "Gauge Block Set", category: "GB-Grade 0", maker: "Mitutoyo", serial_number: "DEMO-001", warehouse: "Phase4", location: "Gauge room", status: "AVAILABLE", active: true },
    { id: 2, code: "GC-DEMO-02", name: "Digital Micrometer", category: "0-25 mm", maker: "Mitutoyo", serial_number: "DEMO-002", warehouse: "Phase11", location: "Gauge room", status: "BORROWED", active: true, borrower_name: "Demo User" }
  ],
  machines: [{ id: 1, code: "MC-01", name: "Assembly Machine 01" }, { id: 2, code: "MC-02", name: "Press Machine 02" }],
  vendors: [{ id: 1, name: "Demo Industrial Supply", code: "V-DEMO", email: "demo@example.invalid" }],
  employees: [{ id: 1, code: "DEMO", name: "Demo Admin", active: true }],
  units: [{ id: 1, code: "PCS", name: "Pieces" }, { id: 2, code: "ROL", name: "Roll" }, { id: 3, code: "PAK", name: "Pack" }, { id: 4, code: "TIN", name: "Tin" }],
  locations: [{ id: 1, code: "A-01", warehouse: "MM-4" }, { id: 2, code: "A-02", warehouse: "MM-4" }, { id: 3, code: "B-03", warehouse: "MM-11" }],
  jobs: [{ id: 1, code: "PM", name: "Preventive Maintenance" }],
  warehouses: [{ id: 1, code: "MM-4", name: "MM-4" }, { id: 2, code: "MM-11", name: "MM-11" }]
};

function paged(rows, url) {
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const pageSize = Math.max(1, Number(url.searchParams.get("page_size") || url.searchParams.get("limit") || 100));
  const start = (page - 1) * pageSize;
  return { count: rows.length, page, page_size: pageSize, total_pages: Math.max(1, Math.ceil(rows.length / pageSize)), has_next: start + pageSize < rows.length, has_previous: page > 1, results: clone(rows.slice(start, start + pageSize)) };
}
function list(rows, url) { return paged(rows, url); }
function matches(row, q) { return !q || JSON.stringify(row).toLowerCase().includes(q.toLowerCase()); }
function ok(data) { return clone(data); }
function emptyList() { return { count: 0, page: 1, page_size: 100, total_pages: 1, has_next: false, has_previous: false, results: [] }; }
function options() {
  return { employees: clone(state.employees), machines: clone(state.machines), vendors: clone(state.vendors), suppliers: clone(state.vendors), parts: clone(state.parts), locations: clone(state.locations), units: clone(state.units), jobs: clone(state.jobs), warehouses: clone(state.warehouses), roles: [{ id: 1, name: "Demo Admin" }] };
}
function dashboard() {
  const low = state.parts.filter((p) => Number(p.quantity ?? p.stock) < Number(p.min_stock || 0));
  return { kpi: { parts: state.parts.length, safety_stock: low.length, safety_stock_ordered: state.orders.length, monthly_purchase_spend: 48500 }, parts: state.parts.length, safety_stock: low.length };
}
function collectionFor(path) {
  if (path.startsWith("/parts")) return state.parts;
  if (path.startsWith("/history")) return state.history;
  if (path.startsWith("/orders") || path.startsWith("/order/")) return state.orders;
  if (path.startsWith("/tooling")) return state.tooling;
  if (path.startsWith("/tools")) return state.tools;
  if (path.startsWith("/machines")) return state.machines;
  if (path.startsWith("/suppliers") || path.startsWith("/vendors")) return state.vendors;
  if (path.startsWith("/employees")) return state.employees;
  return null;
}
function normalizePath(path) { return String(path || "").split("?")[0].replace(/\/$/, "") || "/"; }

export function demoLogin(employeeCode) {
  const code = String(employeeCode || "").trim().toUpperCase();
  if (!["DEMO", "DEMOADMIN", "ADMIN-DEMO"].includes(code)) throw new Error("รหัสทดสอบไม่ถูกต้อง ใช้ DEMO");
  return { token: "partsflow-browser-demo-session", remember_mobile: false, employee: ok(demoEmployee) };
}
export function demoAuthMe(token) {
  if (token !== "partsflow-browser-demo-session") {
    const error = new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
    error.status = 401;
    throw error;
  }
  return { employee: ok(demoEmployee), token, remember_mobile: false };
}

export function demoApiRequest(path, { method = "GET", body } = {}) {
  const url = new URL(String(path || "/"), "https://partsflow-demo.invalid");
  const route = normalizePath(url.pathname);
  const verb = String(method || "GET").toUpperCase();
  if (route === "/auth/me") return demoAuthMe("partsflow-browser-demo-session");
  if (route === "/auth/logout") return { ok: true };
  if (/\\/image$/.test(route)) return { ok: true, image_url: "demo-local-image" };
  if (route === "/options") return options();
  if (route === "/dashboard") return dashboard();
  if (route === "/history/withdrawal-summary") {
    const days = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
    return { results: Array.from({ length: days }, (_, i) => ({ day: i + 1, quantity: i % 6 === 0 ? 4 : i % 4 === 0 ? 2 : 0, amount: i % 6 === 0 ? 500 : i % 4 === 0 ? 180 : 0 })) };
  }
  if (route === "/parts/safety-stock" || route === "/safety-stock") {
    return list(state.parts.filter((p) => Number(p.quantity) < Number(p.min_stock || 0)).map((p) => ({ ...p, order_qty: p.reorder_qty || 0, safety_stock_since: new Date().toISOString().slice(0,10) })), url);
  }
  if (route === "/tooling/safety-stock") return list(state.tooling.filter((p) => Number(p.quantity) < Number(p.min_quantity || 0)).map((p) => ({ ...p, order_quantity: 5, safety_stock_since: new Date().toISOString().slice(0,10) })), url);
  if (route === "/parts" || route === "/history" || route === "/orders" || route === "/tooling" || route === "/tools" || route === "/machines" || route === "/suppliers" || route === "/vendors" || route === "/employees") {
    const rows = collectionFor(route) || [];
    return list(rows.filter((row) => matches(row, url.searchParams.get("q") || url.searchParams.get("search") || "")), url);
  }
  if (route.startsWith("/")) {
    const collection = collectionFor(route);
    const idMatch = route.match(/\/(\d+)$/);
    if (collection && idMatch) {
      const id = Number(idMatch[1]);
      const index = collection.findIndex((row) => Number(row.id) === id);
      if (verb === "GET") return index >= 0 ? ok(collection[index]) : {};
      if (verb === "DELETE") { if (index >= 0) collection.splice(index, 1); return { ok: true }; }
      if (verb === "PATCH" || verb === "PUT") { if (index >= 0) collection[index] = { ...collection[index], ...(body || {}) }; return ok(collection[index] || body || {}); }
    }
    if (collection && ["POST"].includes(verb)) {
      const row = { id: nextId++, ...(body || {}) };
      collection.unshift(row);
      return ok(row);
    }
    if (verb === "POST" || verb === "PATCH" || verb === "PUT" || verb === "DELETE") return { ok: true, ...(body || {}) };
  }
  return emptyList();
}
