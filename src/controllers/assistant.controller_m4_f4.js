import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";
import { connectDB } from "@/lib/db";
import { Spot } from "@/models/Spot_m1_f1";
import { Review } from "@/models/Review_m1_f1";
import { SavedSpot } from "@/models/SavedSpot_m2_f3";
import { cityCoords } from "@/config/cities";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { distanceKm } from "@/services/overpass.service_m3_f3";
import { spotStatus } from "@/controllers/alert.controller_m2_f3";

const CATEGORIES = {
  museum: ["museum", "culture"],
  history: ["heritage", "history", "fort", "old-dhaka", "landmark", "architecture"],
  nature: ["park", "nature", "lake", "hills", "viewpoint"],
  beach: ["beach", "sunset"],
  religious: ["temple", "church", "mosque"],
  family: ["family", "park", "lake"],
};
const WORDS = {
  museum: /museum|culture|art|gallery/,
  history: /histor|heritage|old|fort|architect|landmark/,
  nature: /nature|park|lake|green|hill|view/,
  beach: /beach|sea|sunset|coast/,
  religious: /temple|church|mosque|religio/,
  family: /family|kid|child/,
};

// Approximate neighbourhood reference points. These are not live GPS coordinates.
const ORIGIN_AREAS = {
  dhaka: {
    gulshan: { city: "Dhaka", lat: 23.7925, lng: 90.4078 },
    banani: { city: "Dhaka", lat: 23.7937, lng: 90.4066 },
    dhanmondi: { city: "Dhaka", lat: 23.7461, lng: 90.3742 },
    uttara: { city: "Dhaka", lat: 23.8759, lng: 90.3795 },
    mirpur: { city: "Dhaka", lat: 23.8223, lng: 90.3654 },
    motijheel: { city: "Dhaka", lat: 23.7330, lng: 90.4172 },
    farmgate: { city: "Dhaka", lat: 23.7577, lng: 90.3892 },
    shahbagh: { city: "Dhaka", lat: 23.7388, lng: 90.3956 },
    "old dhaka": { city: "Dhaka", lat: 23.7104, lng: 90.4074 },
    bashundhara: { city: "Dhaka", lat: 23.8151, lng: 90.4255 },
  },
  chittagong: {
    agrabad: { city: "Chittagong", lat: 22.3246, lng: 91.8116 },
    "gec circle": { city: "Chittagong", lat: 22.3587, lng: 91.8217 },
    patenga: { city: "Chittagong", lat: 22.2456, lng: 91.7906 },
    nasirabad: { city: "Chittagong", lat: 22.3667, lng: 91.8150 },
    chawkbazar: { city: "Chittagong", lat: 22.3569, lng: 91.8340 },
  },
};

function findOriginArea(text) {
  const t = String(text || "").toLowerCase();
  for (const areas of Object.values(ORIGIN_AREAS)) {
    for (const [name, coords] of Object.entries(areas)) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`\\b(?:from|near|around|commute from)\\s+(?:the\\s+)?${escaped}\\b`, "i");
      if (pattern.test(t)) return { name, ...coords };
    }
  }
  return null;
}

function requestedUnsupportedTypes(text) {
  const t = String(text || "").toLowerCase();
  const requested = [];
  if (/\b(hotel|hotels|accommodation|resort)\b/.test(t)) requested.push("hotels and accommodation");
  if (/\b(restaurant|restaurants|cafe|cafes|food|dining)\b/.test(t)) requested.push("restaurants and cafes");
  if (/pet[ -]?friendly/.test(t)) requested.push("pet-friendly venue attributes");
  if (/\b\d[ -]?star hotels?\b/.test(t)) requested.push("hotel star classifications");
  return [...new Set(requested)];
}

/** Rule-based natural-language → filter parser for the current tourist-spot catalogue. */
export function parseQuery(text) {
  const t = String(text || "").toLowerCase();
  const f = {};
  if (/dhaka/.test(t)) f.city = "Dhaka";
  if (/chittagong|chattogram|ctg/.test(t)) f.city = "Chittagong";
  const rating = t.match(/(?:rating|rated|stars?|minimum|min)?\s*(?:above|over|at least|>=?|min(?:imum)?)\s*(\d(?:\.\d)?)/) || t.match(/(\d(?:\.\d)?)\s*\+?\s*(?:stars?|rating)/);
  if (rating) f.minRating = Math.min(5, Math.max(1, Number(rating[1])));
  const cats = Object.keys(WORDS).filter((k) => WORDS[k].test(t));
  if (cats.length) f.categories = cats;

  const origin = findOriginArea(t);
  if (origin) {
    f.originArea = origin.name;
    f.city = origin.city;
    f.easyCommute = true;
  } else if (/easy commute|near|close|central|nearby|within\s+\d+(?:\.\d+)?\s*km/.test(t)) {
    f.easyCommute = true;
  }
  const within = t.match(/within\s+(\d+(?:\.\d+)?)\s*km/);
  if (within) f.maxDistanceKm = Math.min(50, Math.max(1, Number(within[1])));
  if (/open now|open today/.test(t)) f.openNow = true;
  if (/indoor|rain/.test(t)) f.indoor = true;
  if (/outdoor/.test(t)) f.outdoor = true;
  return f;
}

function sanitizeFilters(input, message) {
  const raw = input && typeof input === "object" ? input : parseQuery(message);
  const out = {};
  if (["Dhaka", "Chittagong"].includes(raw.city)) out.city = raw.city;
  if (Array.isArray(raw.categories)) out.categories = raw.categories.filter((c) => Object.hasOwn(CATEGORIES, c)).slice(0, 6);
  if (Number.isFinite(Number(raw.minRating))) out.minRating = Math.min(5, Math.max(1, Number(raw.minRating)));
  for (const key of ["easyCommute", "openNow", "indoor", "outdoor"]) out[key] = raw[key] === true;
  if (Number.isFinite(Number(raw.maxDistanceKm))) out.maxDistanceKm = Math.min(50, Math.max(1, Number(raw.maxDistanceKm)));
  if (typeof raw.originArea === "string") {
    const name = raw.originArea.toLowerCase();
    const area = ORIGIN_AREAS.dhaka[name] || ORIGIN_AREAS.chittagong[name];
    if (area) {
      out.originArea = name;
      out.city = area.city;
      out.easyCommute = true;
    }
  }
  return out;
}

function getOrigin(filters) {
  if (filters.originArea) return ORIGIN_AREAS.dhaka[filters.originArea] || ORIGIN_AREAS.chittagong[filters.originArea] || null;
  return cityCoords(filters.city);
}

function describe(f) {
  const parts = [];
  if (f.categories?.length) parts.push(f.categories.join(" / "));
  if (f.city) parts.push(`in ${f.city}`);
  if (f.minRating) parts.push(`rated ${f.minRating}+`);
  if (f.originArea) parts.push(`near ${f.originArea}`);
  else if (f.easyCommute) parts.push("easy commute (within 5 km of city centre)");
  if (f.maxDistanceKm) parts.push(`within ${f.maxDistanceKm} km`);
  if (f.openNow) parts.push("open now");
  if (f.indoor) parts.push("indoor");
  if (f.outdoor) parts.push("outdoor");
  return parts.length ? parts.join(", ") : "any tourist attraction";
}

export async function askAssistant(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const message = String(body?.message || "").trim().slice(0, 500);
  if (!message && !body?.filters) return fail("Tell me what you're looking for.", 400);

  const filters = sanitizeFilters(body?.filters, message);
  const unsupported = requestedUnsupportedTypes(message);

  await connectDB();
  await ensureSpotsSeeded();
  const [spots, ratings, saved] = await Promise.all([
    Spot.find(filters.city ? { city: filters.city } : {}).lean(),
    Review.aggregate([{ $group: { _id: "$spotId", avg: { $avg: "$rating" }, count: { $sum: 1 } } }]),
    SavedSpot.find({ userId: user.id }, { spotId: 1 }).lean(),
  ]);
  const rMap = Object.fromEntries(ratings.map((r) => [String(r._id), r]));
  const savedIds = new Set(saved.map((s) => String(s.spotId)));
  const origin = getOrigin(filters);
  const maxDistance = filters.maxDistanceKm || 5;

  const results = [];
  // Do not return tourist-spot matches as if they were hotels/restaurants.
  if (!unsupported.length) {
    for (const s of spots) {
      const id = String(s._id);
      const r = rMap[id];
      const rating = r ? Math.round(r.avg * 10) / 10 : null;
      const km = origin ? Math.round(distanceKm(origin, s) * 10) / 10 : null;
      const status = spotStatus(s.slug);
      const why = [];
      let score = 0;

      if (filters.categories?.length) {
        const hit = filters.categories.find((c) => CATEGORIES[c].some((tag) => s.tags?.includes(tag)));
        if (!hit) continue;
        why.push(`Matches ${hit}`);
        score += 3;
      }
      if (filters.minRating) {
        if (rating == null || rating < filters.minRating) continue;
        why.push(`Rated ${rating}★ from ${r.count} review${r.count === 1 ? "" : "s"}`);
      }
      if (filters.easyCommute && km != null) {
        if (km > maxDistance) continue;
        why.push(`${km} km from ${filters.originArea || `${s.city} centre`}`);
      }
      if (filters.openNow && !["open", "closing-soon"].includes(status.status)) continue;
      if (filters.indoor && status.outdoor) continue;
      if (filters.outdoor && !status.outdoor) continue;
      if (filters.openNow) why.push(status.label);
      if (filters.indoor) why.push("Indoor visit");
      if (filters.outdoor) why.push("Outdoor visit");
      if (filters.city) why.push(`In ${s.city}`);

      score += (rating || 3.5) + (km == null ? 0 : Math.max(0, maxDistance - km) * 0.2);
      results.push({
        id,
        name: s.name,
        city: s.city,
        imageUrl: s.imageUrl,
        shortDescription: s.shortDescription,
        rating,
        reviews: r?.count || 0,
        distanceKm: km,
        status: status.label,
        lat: s.lat,
        lng: s.lng,
        saved: savedIds.has(id),
        why: why.length ? why : ["Popular tourist attraction"],
        score,
      });
    }
  }
  results.sort((a, b) => b.score - a.score);

  const relax = [];
  if (!results.length && !unsupported.length) {
    if (filters.minRating) relax.push({ label: `Drop rating ${filters.minRating}+`, filters: { ...filters, minRating: undefined } });
    if (filters.easyCommute) relax.push({ label: "Allow farther spots", filters: { ...filters, easyCommute: false, originArea: undefined } });
    if (filters.openNow) relax.push({ label: "Include closed now", filters: { ...filters, openNow: false } });
    if (filters.categories?.length) relax.push({ label: "Any category", filters: { ...filters, categories: undefined } });
    if (filters.city) relax.push({ label: "Both cities", filters: { ...filters, city: undefined } });
  }

  const note = unsupported.length
    ? `This project currently searches tourist attractions only. It does not yet have connected ${unsupported.join(", ")} data, so no misleading attraction matches are shown.`
    : `Results use TourSync tourist-spot records and TourSync review averages. ${filters.originArea ? "Neighbourhood distances use approximate area reference coordinates, not live traffic or GPS routing." : "Commute distance is a straight-line estimate from the city centre."} Opening status uses the project's published-hours schedule.`;

  return ok({
    filters,
    understood: describe(filters),
    requestedUnsupported: unsupported,
    results: results.slice(0, 6),
    relax,
    note,
  });
}
