"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { eventTypeIcon } from "./eventTypeIcons_m3_f1";
import LocationSelect_m3_f1 from "./LocationSelect_m3_f1";

function resultsHref(location, type, allTypesLabel) {
  const params = new URLSearchParams();
  if (location.trim()) params.set("location", location.trim());
  if (type && type !== allTypesLabel) params.set("type", type);
  const qs = params.toString();
  return `/dashboard/events/results${qs ? `?${qs}` : ""}`;
}

/** Web 13 — search events and festivals by location and type. */
export default function EventSearch_m3_f1({ locationGroups, types, hints, allTypesLabel, initialLocation = "Dhaka" }) {
  const router = useRouter();
  const [location, setLocation] = useState(initialLocation);
  const [type, setType] = useState(allTypesLabel);
  const tileLocation = location.trim() || "Dhaka";
  const tileName = tileLocation.replace(/, .*$/, "");

  function onSubmit(e) {
    e.preventDefault();
    router.push(resultsHref(location, type, allTypesLabel));
  }

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={onSubmit} className="tms-surface rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <div className="flex-1">
            <label htmlFor="event-location" className="tms-label">Location</label>
            <LocationSelect_m3_f1
              id="event-location"
              value={location}
              onChange={setLocation}
              groups={locationGroups}
            />
          </div>
          <div className="flex-1">
            <label htmlFor="event-type" className="tms-label">Event type</label>
            <select id="event-type" value={type} onChange={(e) => setType(e.target.value)} className="tms-input">
              <option value={allTypesLabel}>{allTypesLabel}</option>
              {types.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="tms-btn-primary px-7 py-3">
            <Search className="h-4 w-4" />
            Search
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Pick a whole city, one area of a city, or a tourist spot from Find a Spot. Only events in that place are shown.
        </p>
        {location.trim() && (
          <p className="mt-3 text-sm text-slate-700">
            Searching for <strong>{type}</strong> in <strong>{location.trim()}</strong>
          </p>
        )}
      </form>

      <section>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Browse by type</h2>
        <p className="mt-1 text-sm text-slate-500">Or jump straight to a category in {tileName}.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {types.map((t) => {
            const Icon = eventTypeIcon(t);
            return (
              <Link
                key={t}
                href={resultsHref(tileLocation, t, allTypesLabel)}
                className="tms-surface tms-card-hover group flex flex-col gap-2 rounded-2xl p-4"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="flex items-center gap-1 font-semibold text-slate-900">
                  {t}
                  <ArrowRight className="h-3.5 w-3.5 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                </span>
                <span className="text-sm text-slate-500">{hints[t]}</span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
