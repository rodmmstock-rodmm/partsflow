import { useEffect, useState } from "react";

const PALETTES = [
  { id: "pastel", label: "Pastel", swatches: ["#648fbd", "#e8f4ee", "#faedf1", "#fbf4df"] },
  { id: "mono", label: "Mono", swatches: ["#718096", "#edf2ef", "#f3eff0", "#f4f1e8"] },
  { id: "ocean", label: "Ocean", swatches: ["#5d9db8", "#e4f3ee", "#edf1f8", "#f5f4e8"] },
  { id: "sage", label: "Sage", swatches: ["#789b88", "#e4f1e8", "#f4edef", "#f5f2e3"] },
];

function readPreference(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value || fallback;
  } catch {
    return fallback;
  }
}

export default function ThemeSettings() {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(() => readPreference("partsflow.palette", "pastel"));
  const [appearance, setAppearance] = useState(() => readPreference("partsflow.appearance", "light"));

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.pfPalette = palette;
    root.dataset.pfAppearance = appearance;
    try {
      window.localStorage.setItem("partsflow.palette", palette);
      window.localStorage.setItem("partsflow.appearance", appearance);
    } catch {
      // Keep the selected theme for this session if storage is unavailable.
    }
  }, [palette, appearance]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  return (
    <div className="pf-theme-settings">
      <button
        type="button"
        className="pf-theme-trigger"
        aria-label="ตั้งค่าหน้าตา"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
        title="ตั้งค่าหน้าตา"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9h-4.2a2 2 0 0 1-2-2V8a5 5 0 0 0-2.8-5Z"/><circle cx="7.5" cy="10" r="1"/><circle cx="10" cy="6.5" r="1"/><circle cx="15.5" cy="7" r="1"/></svg>
      </button>
      {open && (
        <>
          <button className="pf-theme-dismiss" type="button" aria-label="ปิดการตั้งค่า" onClick={() => setOpen(false)} />
          <section className="pf-theme-popover" role="dialog" aria-label="ตั้งค่าหน้าตา PartsFlow">
            <div className="pf-theme-heading">
              <div><strong>Appearance</strong><span>ปรับรูปแบบหน้าตา PartsFlow</span></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="ปิด">×</button>
            </div>
            <div className="pf-theme-section">
              <span className="pf-theme-label">Color palette</span>
              <div className="pf-palette-list">
                {PALETTES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={palette === item.id ? "pf-palette-option selected" : "pf-palette-option"}
                    aria-pressed={palette === item.id}
                    onClick={() => setPalette(item.id)}
                  >
                    <span className="pf-palette-swatches">{item.swatches.map((color) => <i key={color} style={{ background: color }} />)}</span>
                    <span>{item.label}</span>
                    {palette === item.id && <b aria-hidden="true">✓</b>}
                  </button>
                ))}
              </div>
            </div>
            <div className="pf-theme-section">
              <span className="pf-theme-label">Appearance mode</span>
              <div className="pf-mode-options">
                <button type="button" className={appearance === "light" ? "selected" : ""} aria-pressed={appearance === "light"} onClick={() => setAppearance("light")}>☀ Light</button>
                <button type="button" className={appearance === "dark" ? "selected" : ""} aria-pressed={appearance === "dark"} onClick={() => setAppearance("dark")}>☾ Dark</button>
              </div>
            </div>
            <p className="pf-theme-note">การตั้งค่าจะบันทึกไว้ในอุปกรณ์นี้ และใช้ร่วมกันทุกหน้า</p>
          </section>
        </>
      )}
    </div>
  );
}
