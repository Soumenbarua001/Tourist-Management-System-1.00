"use client";

/** Location dropdown: cities, areas grouped by city, and Find-a-Spot places. */
export default function LocationSelect_m3_f1({ id, value, onChange, groups, className = "tms-input" }) {
  const known = groups.some((g) => g.options.some((o) => o.value === value));
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      {!known && <option value={value}>{value || "All locations"}</option>}
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
