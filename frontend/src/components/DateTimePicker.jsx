import DatePicker from "./DatePicker";

function toLocalParts(value) {
  if (!value) return { date: "", time: "00:00" };
  const raw = String(value);
  const localMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(raw);
  if (localMatch && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)) {
    return { date: localMatch[1], time: localMatch[2] };
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { date: "", time: "00:00" };
  const pad = (n) => String(n).padStart(2, "0");
  return {
    date: `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`,
    time: `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`,
  };
}

export default function DateTimePicker({ value = "", onChange, disabled = false, required = false }) {
  const { date, time } = toLocalParts(value);
  const update = (nextDate, nextTime) => {
    onChange?.(nextDate ? `${nextDate}T${nextTime || "00:00"}` : "");
  };

  return (
    <div className="date-time-picker" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 112px", gap: 8, alignItems: "center" }}>
      <DatePicker
        value={date}
        disabled={disabled}
        required={required}
        onChange={(nextDate) => update(nextDate, time)}
        placeholder="วว/ดด/ปปปป"
      />
      <input
        type="time"
        value={date ? time : ""}
        disabled={disabled || !date}
        required={required}
        aria-label="เวลา"
        onChange={(event) => update(date, event.target.value)}
      />
    </div>
  );
}
