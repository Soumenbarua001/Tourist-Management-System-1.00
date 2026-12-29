"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

/** Stored time → value for <input type="datetime-local"> in Bangladesh time (+06:00). */
function toLocalInput(iso) {
  return iso ? new Date(new Date(iso).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 16) : "";
}

function initialForm(event, cities, types) {
  if (!event) {
    return {
      name: "", type: types[0] || "", city: cities[0]?.city || "", area: "", venue: "",
      startsAt: "", endsAt: "", whenText: "", feeBdt: "0", capacity: "100", details: "",
    };
  }
  return {
    name: event.name,
    type: event.type,
    city: event.city,
    area: event.area,
    venue: event.venue,
    startsAt: toLocalInput(event.startsAt),
    endsAt: toLocalInput(event.endsAt),
    whenText: event.whenText,
    feeBdt: String(event.feeBdt),
    capacity: String(event.capacity),
    details: event.details,
  };
}

/** Add / edit dialog. Saves to MongoDB through /api/events. */
export default function EventForm_m3_f1({ event, cities, types, onClose, onSaved }) {
  const [form, setForm] = useState(() => initialForm(event, cities, types));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const areas = cities.find((c) => c.city === form.city)?.areas || [];

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const zoned = (v) => (v ? `${v}:00+06:00` : "");
    // If the dates changed but the date text did not, let the server write a new one.
    const datesChanged =
      event && (form.startsAt !== toLocalInput(event.startsAt) || form.endsAt !== toLocalInput(event.endsAt));
    try {
      const res = await fetch(event ? `/api/events/${event.id}` : "/api/events", {
        method: event ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          whenText: datesChanged && form.whenText === event.whenText ? "" : form.whenText,
          area: form.area || areas[0] || "",
          startsAt: zoned(form.startsAt),
          endsAt: zoned(form.endsAt || form.startsAt),
          feeBdt: Number(form.feeBdt),
          capacity: Number(form.capacity),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save the event.");
      onSaved(data.event);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/55 p-4 sm:p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="event-form-title" className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
        <h2 id="event-form-title" className="text-xl font-bold text-slate-900">
          {event ? "Edit event" : "Add event"}
        </h2>
        {!cities.length ? (
          <>
            <p className="tms-alert mt-4 text-sm">
              There are no cities in the database yet. Run npm run import:events first.
            </p>
            <button type="button" onClick={onClose} className="tms-btn-secondary mt-4">Close</button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="ev-name" className="tms-label">Event name</label>
              <input id="ev-name" required autoFocus maxLength={120} value={form.name} onChange={set("name")} className="tms-input" />
            </div>
            <div>
              <label htmlFor="ev-type" className="tms-label">Event type</label>
              <select id="ev-type" value={form.type} onChange={set("type")} className="tms-input">
                {types.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ev-venue" className="tms-label">Venue</label>
              <input id="ev-venue" required maxLength={160} value={form.venue} onChange={set("venue")} placeholder="e.g. Bangla Academy" className="tms-input" />
            </div>
            <div>
              <label htmlFor="ev-city" className="tms-label">City</label>
              <select
                id="ev-city"
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value, area: "" }))}
                className="tms-input"
              >
                {cities.map((c) => (
                  <option key={c.city} value={c.city}>{c.city}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ev-area" className="tms-label">Area</label>
              <select id="ev-area" value={form.area || areas[0] || ""} onChange={set("area")} className="tms-input">
                {areas.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ev-start" className="tms-label">Starts</label>
              <input id="ev-start" type="datetime-local" required value={form.startsAt} onChange={set("startsAt")} className="tms-input" />
            </div>
            <div>
              <label htmlFor="ev-end" className="tms-label">Ends</label>
              <input id="ev-end" type="datetime-local" value={form.endsAt} min={form.startsAt} onChange={set("endsAt")} className="tms-input" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ev-when" className="tms-label">Date text shown to travelers (optional)</label>
              <input id="ev-when" maxLength={80} value={form.whenText} onChange={set("whenText")} placeholder="e.g. 1 to 28 Feb 2027, 3 pm to 9 pm" className="tms-input" />
            </div>
            <div>
              <label htmlFor="ev-fee" className="tms-label">Entry fee (৳, 0 = free)</label>
              <input id="ev-fee" type="number" min="0" step="1" required value={form.feeBdt} onChange={set("feeBdt")} className="tms-input" />
            </div>
            <div>
              <label htmlFor="ev-cap" className="tms-label">Capacity (tickets)</label>
              <input id="ev-cap" type="number" min="1" step="1" required value={form.capacity} onChange={set("capacity")} className="tms-input" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ev-details" className="tms-label">Details</label>
              <textarea id="ev-details" required rows={3} maxLength={800} value={form.details} onChange={set("details")} className="tms-input resize-y" />
            </div>
            {error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p>}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={onClose} disabled={busy} className="tms-btn-secondary">Cancel</button>
              <button type="submit" disabled={busy} className="tms-btn-primary">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Save
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
