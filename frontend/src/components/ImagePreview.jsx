import { useEffect, useState } from "react";

/** Clickable image thumbnail with a responsive full-size lightbox. */
export default function ImagePreview({ src, alt = "", children, className = "", style }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!src) return children || null;

  return (
    <>
      <button
        type="button"
        className={`image-preview-trigger ${className}`}
        style={style}
        onClick={() => setOpen(true)}
        aria-label={`ขยายรูปภาพ ${alt}`}
        title="กดเพื่อขยายรูปภาพ"
      >
        {children || <img src={src} alt={alt} loading="lazy" />}
      </button>
      {open && (
        <div
          className="image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`รูปภาพขนาดใหญ่ ${alt}`}
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="image-lightbox-close"
            aria-label="ปิดรูปภาพ"
            onClick={(event) => { event.stopPropagation(); setOpen(false); }}
          >
            ✕
          </button>
          <div className="image-lightbox-content" onClick={(event) => event.stopPropagation()}>
            <img src={src} alt={alt} />
          </div>
        </div>
      )}
    </>
  );
}
