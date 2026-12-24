const ICONS = {
  parts: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v9" /></>,
  safety: <><path d="m12 3 9 16H3L12 3Z" /><path d="M12 9v4M12 16h.01" /></>,
  orders: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
};

export default function CorbelMetricCard({ label, value, detail, icon, tone = "blue", onClick, className = "" }) {
  const content = (
    <>
      <span className="pf-corbel-metric-copy">
        <span className="pf-corbel-metric-label">{label}</span>
        <strong className="pf-corbel-metric-value">{value}</strong>
        {detail && <small className="pf-corbel-metric-detail">{detail}</small>}
      </span>
      <span className="pf-corbel-metric-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          {ICONS[icon] || ICONS.parts}
        </svg>
      </span>
    </>
  );

  if (onClick) {
    return <button type="button" className={`pf-corbel-metric ${tone} ${className}`} onClick={onClick}>{content}</button>;
  }
  return <article className={`pf-corbel-metric ${tone} ${className}`}>{content}</article>;
}
