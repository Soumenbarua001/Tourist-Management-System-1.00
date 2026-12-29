"use client";

import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import LocationSelect_m3_f1 from "./LocationSelect_m3_f1";

/** On Web 14: change the location and reload the list for that place (keeps the type filter). */
export default function ResultsLocationPicker_m3_f1({ groups, location }) {
  const router = useRouter();

  function change(next) {
    const params = new URLSearchParams(window.location.search);
    params.set("location", next);
    router.push(`/dashboard/events/results?${params.toString()}`);
  }

  return (
    <div className="flex w-full items-center gap-2 sm:w-72">
      <label htmlFor="results-location" className="flex shrink-0 items-center gap-1 text-sm font-semibold text-slate-700">
        <MapPin className="h-4 w-4 text-[var(--brand)]" />
        Location
      </label>
      <LocationSelect_m3_f1 id="results-location" value={location} onChange={change} groups={groups} />
    </div>
  );
}
