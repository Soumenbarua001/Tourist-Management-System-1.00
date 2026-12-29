"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, Ticket } from "lucide-react";
import EmptyState from "@/modules/common/ui/EmptyState_ui";
import LocationSelect_m3_f1 from "./LocationSelect_m3_f1";
import EventForm_m3_f1 from "./EventForm_m3_f1";
import { formatTaka } from "./eventTypeIcons_m3_f1";

/** Manage events (admin + guide): search, Add event, Edit. */
export default function ManageEvents_m3_f1({ events, locationGroups, cities, types, location, type, isAdmin }) {
  const router = useRouter();
  const [pickedLocation, setPickedLocation] = useState(location);
  const [pickedType, setPickedType] = useState(type);
  const [editing, setEditing] = useState(null); // null = closed, "new" = add, event = edit
  const [note, setNote] = useState("");
  const groups = [{ label: "All", options: [{ value: "", label: "All locations" }] }, ...locationGroups];

  function search(e) {
    e.preventDefault();
    setNote("");
    const params = new URLSearchParams();
    if (pickedLocation) params.set("location", pickedLocation);
    if (pickedType) params.set("type", pickedType);
    const qs = params.toString();
    router.push(`/dashboard/events/manage${qs ? `?${qs}` : ""}`);
  }

  function saved(event) {
    setEditing(null);
    setNote(`"${event.name}" saved to the database.`);
    // Show the full list so the saved event is visible.
    setPickedLocation("");
    setPickedType("");
    router.push("/dashboard/events/manage");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="tms-eyebrow">{isAdmin ? "Admin · Events" : "Guide · Events"}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Events & festivals</h1>
          <p className="mt-1.5 text-[15px] text-slate-600">
            {isAdmin
              ? "Search by location and type, then add or update events."
              : "Search by location and type. You can add events and edit the ones you added."}
          </p>
        </div>
        <button type="button" onClick={() => { setNote(""); setEditing("new"); }} className="tms-btn-primary">
          <Plus className="h-4 w-4" />
          Add event
        </button>
      </header>

      {note && <p role="status" className="tms-alert tms-alert-success text-sm">{note}</p>}

      <form onSubmit={search} className="tms-surface flex flex-col gap-4 rounded-2xl p-5 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="manage-location" className="tms-label">Location</label>
          <LocationSelect_m3_f1 id="manage-location" value={pickedLocation} onChange={setPickedLocation} groups={groups} />
        </div>
        <div className="flex-1">
          <label htmlFor="manage-type" className="tms-label">Event type</label>
          <select id="manage-type" value={pickedType} onChange={(e) => setPickedType(e.target.value)} className="tms-input">
            <option value="">All event types</option>
            {types.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="tms-btn-primary px-7 py-3">
          <Search className="h-4 w-4" />
          Search
        </button>
      </form>

      <p className="text-sm text-slate-500">{events.length} {events.length === 1 ? "event" : "events"} found</p>

      {events.length === 0 ? (
        <EmptyState icon={Ticket} title="No events match this search" description="Change the search, or use Add event." />
      ) : (
        <div className="flex flex-col gap-3">
          {events.map((e) => (
            <article key={e.id} className="tms-surface flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <span className="tms-badge tms-badge-brand">{e.type}</span>
                <h2 className="mt-2 text-lg font-bold text-slate-900">{e.name}</h2>
                <p className="text-sm text-slate-600">
                  {[e.whenText, e.venue, e.area, e.city].filter(Boolean).join(" · ")}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {e.ticketsSold} of {e.capacity} tickets booked
                </p>
              </div>
              <p className="text-lg font-bold text-amber-700">{formatTaka(e.feeBdt)}</p>
              {e.canEdit && (
                <button type="button" onClick={() => { setNote(""); setEditing(e); }} className="tms-btn-secondary">
                  <Pencil className="h-4 w-4" />
                  Edit
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      {editing && (
        <EventForm_m3_f1
          event={editing === "new" ? null : editing}
          cities={cities}
          types={types}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
