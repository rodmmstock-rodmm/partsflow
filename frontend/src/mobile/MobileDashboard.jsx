import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiDelete, apiGet } from "../api";
import { useAuth } from "../auth";
import {
  Alert,
  PartImage,
  Pagination,
  SkeletonCards,
  fmt,
  stockDisplay,
} from "../components/Common";
import { useFeedback } from "../feedback";
import PartDetailModal from "../components/PartDetailModal";
import BackupDownloadButton from "../components/BackupDownloadButton";
import StockFastOrderActions, { StockFastOrderCheckbox } from "../components/StockFastOrderActions";
import BarcodeScannerModal from "../components/BarcodeScannerModal";
import QrCode01Icon from "../components/QrCode01Icon";
import { useOptions } from "../optionsContext";
import { PartModal } from "../pages/Dashboard";
import {
  MobileAdjustModal,
  MobileEmpty,
  MobilePage,
  MobileSearch,
  MobileStockModal,
  StockBadge,
} from "./MobileCommon";

function StockKpiIcon({ type }) {
  const shapes = {
    parts: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v9" /></>,
    safety: <><path d="m12 3 9 16H3L12 3Z" /><path d="M12 9v4M12 16h.01" /></>,
    orders: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
  };
  return <span className={`overview-icon overview-icon-${type}`} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{shapes[type]}</svg></span>;
}

export default function MobileDashboard() {
  const auth = useAuth(),
    navigate = useNavigate(),
    { showToast, confirm } = useFeedback(),
    { options, loading: optionsLoading } = useOptions();
  const [kpi, setKpi] = useState({}),
    [parts, setParts] = useState([]),
    [q, setQ] = useState(""),
    [dq, setDq] = useState(""),
    [warehouse, setWarehouse] = useState(""),
    [view, setView] = useState("active"),
    [page, setPage] = useState(1),
    [meta, setMeta] = useState({}),
    [loading, setLoading] = useState(true),
    [stock, setStock] = useState(null),
    [adjust, setAdjust] = useState(null),
    [edit, setEdit] = useState(null),
    [detail, setDetail] = useState(null),
    [scannerOpen, setScannerOpen] = useState(false),
    [selectedFastOrderParts, setSelectedFastOrderParts] = useState({}),
    timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setPage(1);
      setDq(q.trim());
    }, 300);
    return () => clearTimeout(timer.current);
  }, [q]);
  async function load(force = false) {
    setLoading(true);
    try {
      const p = new URLSearchParams({
        page: String(page),
        page_size: "20",
        active: view === "active" ? "true" : "false",
      });
      if (dq) p.set("q", dq);
      if (warehouse) p.set("warehouse", warehouse);
      // Stock access is independent of dashboard access. Load the parts list
      // even when this role is not allowed to view the overview KPIs.
      const partsRequest = apiGet(`/parts/?${p}`, { forceRefresh: force });
      const dashboardRequest = auth.can("can_view_dashboard")
        ? apiGet("/dashboard/", { forceRefresh: force })
        : Promise.resolve(null);
      const [r, d] = await Promise.all([
        partsRequest,
        dashboardRequest.catch((error) => {
          // A dashboard-only failure must not hide a successfully loaded stock list.
          console.warn("Dashboard KPIs could not be loaded:", error);
          return null;
        }),
      ]);
      if (d) setKpi(d.kpi || {});
      else setKpi({});
      setParts(r.results || []);
      setMeta(r || {});
    } catch (e) {
      showToast(e.message, "error");
    } finally {
      setLoading(false);
    }
  }
  const [selectedBackupParts, setSelectedBackupParts] = useState({});
  const selectedBackupIds = Object.keys(selectedBackupParts);
  const toggleBackupPart = (part, checked) => setSelectedBackupParts((current) => {
    const next = { ...current };
    if (checked) next[part.id] = true;
    else delete next[part.id];
    return next;
  });
  const toggleVisibleBackupParts = (checked) => setSelectedBackupParts((current) => {
    const next = { ...current };
    parts.forEach((part) => {
      if (checked) next[part.id] = true;
      else delete next[part.id];
    });
    return next;
  });
  const selectedFastOrderRows = Object.values(selectedFastOrderParts);
  const toggleFastOrderPart = (part, checked) => setSelectedFastOrderParts((current) => {
    const next = { ...current };
    if (checked) next[part.id] = part;
    else delete next[part.id];
    return next;
  });
  async function deletePart(p) {
    const ok = await confirm(
      `ลบอะไหล่ ${p.sku} · ${p.name} ถาวร? การลบนี้ย้อนกลับไม่ได้`,
      { title: "ยืนยันการลบ", confirmLabel: "ลบ", danger: true },
    );
    if (!ok) return;
    try {
      await apiDelete(`/parts/${p.id}/`);
      showToast(`ลบ ${p.sku} สำเร็จ`, "success");
      await load(true);
    } catch (e) {
      showToast(e.message, "error");
    }
  }
  useEffect(() => {
    load();
  }, [page, dq, warehouse, view]);
  return (
    <MobilePage
      title="Stock"
      subtitle="ค้นหา · เบิก · รับเข้า · ปรับยอด แบบมือถือ"
      actions={
        <>
          <BackupDownloadButton type="stock" mobile selectedIds={selectedBackupIds} />
          {auth.can("can_view_parts") && auth.can("can_view_tooling") && auth.can("can_view_tools") && <BackupDownloadButton type="images" mobile />}
          {auth.can("can_edit_parts") && (
            <button
              type="button"
              className="m-icon-action m-add-part"
              onClick={() => setEdit({})}
              disabled={optionsLoading}
              aria-label="เพิ่มรายการอะไหล่"
            >
              {optionsLoading ? "กำลังโหลด..." : "＋ เพิ่มอะไหล่"}
            </button>
          )}
        </>
      }
    >

      {auth.can("can_view_dashboard") && (
        <div className="m-kpi-row dashboard-overview-kpi-mobile stock-summary-kpis-mobile">
          <button type="button" className="m-kpi-link" onClick={() => navigate("/stock")}>
            <span>รายการอะไหล่</span><StockKpiIcon type="parts" /><b>{fmt(kpi.parts)}</b>
          </button>
          <button type="button" className="m-kpi-link danger" onClick={() => navigate("/safety-stock")}>
            <span>ต่ำกว่า Min</span><StockKpiIcon type="safety" /><b>{fmt(kpi.safety_stock)}</b>
          </button>
          <button type="button" className="m-kpi-link warning" onClick={() => navigate("/orders")}>
            <span>กำลัง Order</span><StockKpiIcon type="orders" /><b>{fmt(kpi.safety_stock_ordered)}</b>
          </button>
        </div>
      )}

      {auth.can("can_view_spare_sets") && <button
        className="m-dashboard-spare-set"
        onClick={() => navigate("/spare-sets")}
      >
        <span>⚙</span>
        <div>
          <b>ชุดอะไหล่เครื่องจักร</b>
          <small>Machine Spare Sets</small>
        </div>
        <strong>›</strong>
      </button>}
      <div className="m-search-scan-row">
        <MobileSearch
          value={q}
          onChange={setQ}
          placeholder="Part ID / Part / Detail / Location..."
        />
        <button
          type="button"
          className="m-icon-action m-scan-btn"
          title="สแกน Barcode / QR Code"
          aria-label="สแกน Barcode หรือ QR Code"
          onClick={() => setScannerOpen(true)}
        >
          <QrCode01Icon size={22} aria-hidden="true" />
        </button>
      </div>
      <div className="m-backup-select-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "4px 2px", fontSize: 13 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <input
            type="checkbox"
            checked={parts.length > 0 && parts.every((part) => !!selectedBackupParts[part.id])}
            onChange={(event) => toggleVisibleBackupParts(event.target.checked)}
          />
          เลือกทั้งหมดในหน้านี้เพื่อ Backup
        </label>
        <span>{selectedBackupIds.length} รายการ</span>
      </div>
      <div className="m-filter-row">
        <select
          value={warehouse}
          onChange={(e) => {
            setWarehouse(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทุกคลัง</option>
          <option value="MM-4">Phase4</option>
          <option value="MM-11">Phase11</option>
        </select>
        <div className="m-segment">
          <button
            className={view === "active" ? "active" : ""}
            onClick={() => {
              setView("active");
              setPage(1);
            }}
          >
            Active
          </button>
          <button
            className={view === "inactive" ? "active" : ""}
            onClick={() => {
              setView("inactive");
              setPage(1);
            }}
          >
            Inactive
          </button>
        </div>
      </div>
      {auth.can("can_add_fast_order_from_stock") && view === "active" && (
        <StockFastOrderActions
          parts={selectedFastOrderRows}
          defaultFactory={warehouse || "MM-4"}
          onClear={() => setSelectedFastOrderParts({})}
          onComplete={(result) => {
            if (result.error) showToast(result.error, "error");
            else showToast(`Fast Order: เพิ่มใหม่ ${result.added} · คืนรายการ ${result.restored} · มีอยู่แล้ว ${result.skipped}`, "success");
          }}
        />
      )}
      {loading ? (
        <SkeletonCards count={4} />
      ) : parts.length === 0 ? (
        <MobileEmpty />
      ) : (
        <div className="m-card-list">
          {parts.map((p) => (
            <article
              className="m-part-card"
              key={p.id}
              onClick={() => setDetail(p)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setDetail(p);
                }
              }}
              role="button"
              tabIndex={0}
              title="แตะเพื่อดูรายละเอียด"
              style={{ cursor: "pointer" }}
            >
              <div className={`m-part-card-top${(auth.can("can_add_fast_order_from_stock") && view === "active") || true ? " has-fast-order-select" : ""}`}>
                <input
                  type="checkbox"
                  aria-label={`เลือก ${p.sku} เพื่อ Backup`}
                  checked={!!selectedBackupParts[p.id]}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => toggleBackupPart(p, event.target.checked)}
                />
                {auth.can("can_add_fast_order_from_stock") && view === "active" && (
                  <StockFastOrderCheckbox
                    part={p}
                    checked={!!selectedFastOrderParts[p.id]}
                    onChange={(checked) => toggleFastOrderPart(p, checked)}
                  />
                )}
                <div className="m-card-thumb">
                  <PartImage
                    src={p.image_url || p.image_path}
                    fallbackSrc={p.image_fallback_url}
                    alt={p.name}
                  />
                </div>
                <div className="m-card-main">
                  <div className="m-card-code">{p.sku}</div>
                  <h3>{p.name}</h3>
                  <p>{p.description || "-"}</p>
                </div>
                <div style={{ display: "grid", justifyItems: "end", gap: 7 }}>
                  {view === "inactive" ? (
                    <span className="status muted">Inactive</span>
                  ) : (
                    p.stock_status === "ordering_now" && auth.can("can_view_orders") ? (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/orders?part=${encodeURIComponent(p.sku)}`);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            event.stopPropagation();
                            navigate(`/orders?part=${encodeURIComponent(p.sku)}`);
                          }
                        }}
                        aria-label={`ดู Order ของอะไหล่ ${p.sku}`}
                      >
                        <StockBadge row={p} />
                      </span>
                    ) : (
                      <StockBadge row={p} />
                    )
                  )}
                  {auth.can("can_edit_parts") && (
                    <button
                      type="button"
                      className="m-action edit"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEdit(p);
                      }}
                      style={{
                        height: 32,
                        padding: "0 9px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ✎ แก้ไข
                    </button>
                  )}
                  {view === "inactive" && auth.can("can_delete_parts") && (
                    <button
                      type="button"
                      className="m-action issue"
                      onClick={(e) => {
                        e.stopPropagation();
                        deletePart(p);
                      }}
                      style={{
                        height: 32,
                        padding: "0 9px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      🗑 ลบ
                    </button>
                  )}
                </div>
              </div>
              <div className="m-part-meta">
                <span>📍 {p.location_code || "-"}</span>
                <span>{p.warehouse_label || "-"}</span>
                <span>{p.maker_name || "-"}</span>
              </div>
              <div className="m-stock-line">
                <span>คงเหลือ</span>
                <strong>
                  {stockDisplay(p)} <small>{p.unit_code}</small>
                </strong>
                <span>Min {fmt(p.min_stock)}</span>
              </div>
              {view === "active" &&
                (auth.can("can_issue_stock") ||
                  auth.can("can_receive_stock") ||
                  auth.can("can_adjust_stock")) && (
                  <div
                    className="m-action-grid"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {auth.can("can_issue_stock") && (
                      <button
                        className="m-action issue"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStock({ mode: "issue", part: p });
                        }}
                      >
                        − เบิก
                      </button>
                    )}
                    {auth.can("can_receive_stock") && (
                      <button
                        className="m-action receive"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStock({ mode: "receive", part: p });
                        }}
                      >
                        ＋ รับเข้า
                      </button>
                    )}
                    {auth.can("can_adjust_stock") && (
                      <button
                        type="button"
                        className="m-action adjust"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAdjust(p);
                        }}
                      >
                        ± ปรับยอด
                      </button>
                    )}
                  </div>
                )}
            </article>
          ))}
        </div>
      )}
      <Pagination
        page={meta.page || 1}
        totalPages={meta.total_pages || 1}
        onChange={setPage}
        disabled={loading}
        mobileNumbers
      />
      {scannerOpen && (
        <BarcodeScannerModal
          onClose={() => setScannerOpen(false)}
          onDetected={(value) => {
            setQ(value);
            setDq(value);
            setPage(1);
            setScannerOpen(false);
          }}
        />
      )}
      {stock && (
        <MobileStockModal
          {...stock}
          canSelectRequester={auth.can("can_select_issue_requester")}
          onClose={() => setStock(null)}
          onSaved={async () => {
            const mode = stock.mode;
            setStock(null);
            showToast(
              mode === "issue" ? "เบิกของสำเร็จ" : "รับของเข้าสำเร็จ",
              "success",
            );
            await load(true);
          }}
        />
      )}
      {adjust && (
        <MobileAdjustModal
          part={adjust}
          onClose={() => setAdjust(null)}
          onSaved={async () => {
            setAdjust(null);
            showToast("ปรับยอดสต็อกสำเร็จ", "success");
            await load(true);
          }}
        />
      )}
      {edit && (
        <PartModal
          part={edit.id ? edit : null}
          options={options || {}}
          onClose={() => setEdit(null)}
          onSaved={async () => {
            const wasEdit = !!edit.id,
              jump = !wasEdit && (view !== "active" || page !== 1);
            setEdit(null);
            setDetail(null);
            showToast(
              wasEdit ? "บันทึกการแก้ไขสำเร็จ" : "เพิ่มอะไหล่สำเร็จ",
              "success",
            );
            if (jump) {
              setView("active");
              setPage(1);
            } else await load(true);
          }}
        />
      )}
      {detail && (
        <PartDetailModal part={detail} onClose={() => setDetail(null)} />
      )}
    </MobilePage>
  );
}
