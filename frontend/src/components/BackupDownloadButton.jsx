import { useState } from "react";
import { apiDownload } from "../api";
import { useFeedback } from "../feedback";

const BACKUP_PATHS = {
  stock: ["/backup/stock.xlsx", "partsflow_stock_backup.xlsx"],
  tooling: ["/backup/tooling.xlsx", "partsflow_tooling_backup.xlsx"],
  gauge: ["/backup/gauge-control.xlsx", "partsflow_gauge_control_backup.xlsx"],
  images: ["/backup/images.zip/", "partsflow_images_backup.zip"],
};

export default function BackupDownloadButton({ type, mobile = false, selectedIds = [] }) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useFeedback();
  const config = BACKUP_PATHS[type];

  if (!config) return null;

  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const path = config[0].endsWith("/") ? config[0] : `${config[0]}/`;
      if (type === "stock") {
        await apiDownload(path, config[1], {
          method: "POST",
          body: JSON.stringify({ ids: selectedIds }),
        });
      } else {
        await apiDownload(path, config[1]);
      }
      showToast(type === "images" ? "ดาวน์โหลด Backup รูปภาพสำเร็จ" : "ดาวน์โหลดไฟล์ Backup สำเร็จ", "success");
    } catch (error) {
      showToast(error.message || "ดาวน์โหลดไฟล์ Backup ไม่สำเร็จ", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={mobile ? "m-icon-action backup-download-btn" : "btn ghost backup-download-btn"}
      onClick={download}
      disabled={busy || (type === "stock" && selectedIds.length === 0)}
      title={type === "images" ? "ดาวน์โหลดรูปภาพ Stock, Tooling และ Gauge Control เป็น ZIP" : type === "stock" ? `Backup Excel เฉพาะ ${selectedIds.length} รายการที่เลือก` : "ดาวน์โหลดข้อมูล Backup เป็น Excel"}
    >
      {busy ? "กำลังเตรียมไฟล์..." : type === "images" ? "⬇ Backup รูปภาพ" : type === "stock" ? `⬇ Backup Excel (${selectedIds.length})` : "⬇ Backup Excel"}
    </button>
  );
}
