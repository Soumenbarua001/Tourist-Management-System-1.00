import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";
import { connectDB } from "@/lib/db";
import { Spot } from "@/models/Spot_m1_f1";
import { cityCoords, normalizeCity } from "@/config/cities";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { distanceKm, nearbyAmenities } from "@/services/overpass.service_m3_f3";
import { geocode, getRoutes } from "@/services/routing.service_m4_f3";

// Dhaka traffic makes real trips slower than OSRM's free-flow estimate.
const TRAFFIC = { Dhaka: 1.8, Chittagong: 1.4 };
const CITY_KMH = { Dhaka: 14, Chittagong: 18 };

function modes(km, carMin, footMin, city) {
  const t = TRAFFIC[city] || 1.5;
  carMin = Math.max(carMin, (km / (CITY_KMH[city] || 16)) * 60 / t);
  const r = (n) => Math.round(n);
  const list = [];
  if (km <= 5) list.push({ key: "walk", label: "Walk", minutes: r(footMin ?? km * 12), fareBdt: 0 });
  if (km <= 4) list.push({ key: "rickshaw", label: "Rickshaw", minutes: r((km / 8) * 60), fareBdt: r(30 + km * 25) });
  list.push({ key: "cng", label: "CNG auto-rickshaw", minutes: r(carMin * t * 0.9), fareBdt: r(60 + km * 25) });
  list.push({ key: "ride", label: "Ride-hailing car (Uber/Pathao)", minutes: r(carMin * t), fareBdt: r(90 + km * 32 + carMin * t * 2) });
  if (km >= 2) list.push({ key: "bus", label: "Local bus", minutes: r(carMin * t * 1.4 + 10), fareBdt: r(Math.max(10, km * 2.5)) });
  return list;
}

export async function listCommuteSpots() {
  await connectDB();
  await ensureSpotsSeeded();
  const spots = await Spot.find({}, { name: 1, city: 1 }).sort({ city: 1, name: 1 }).lean();
  return spots.map((s) => ({ id: String(s._id), name: s.name, city: s.city }));
}

export async function planCommute(body) {
  const { error } = await requireUser();
  if (error) return error;
  await connectDB();

  const spot = body?.spotId ? await Spot.findById(body.spotId).lean().catch(() => null) : null;
  if (!spot) return fail("Choose a destination spot.", 400);
  const city = spot.city;
  const to = { lat: spot.lat, lng: spot.lng, name: spot.name };

  let from;
  if (Number.isFinite(body?.lat) && Number.isFinite(body?.lng)) from = { lat: body.lat, lng: body.lng, name: "Your location" };
  else if (body?.fromText?.trim()) from = await geocode(body.fromText.trim(), city);
  if (!from) return fail("Couldn't find the start point. Try a well-known area name.", 400);
  if (distanceKm(from, cityCoords(normalizeCity(city))) > 40) return fail(`Start point should be inside ${city}.`, 400);

  const { car, foot } = await getRoutes(from, to);
  const km = car?.km ?? distanceKm(from, to) * 1.3;
  const carMin = car?.min ?? (km / 25) * 60;

  let food = [];
  try {
    food = (await nearbyAmenities({ lat: to.lat, lng: to.lng, amenities: ["restaurant", "cafe", "fast_food"], radius: 800, limit: 20 }))
      .slice(0, 5)
      .map(({ tags, ...p }) => p);
  } catch {}

  return ok({
    from,
    to,
    city,
    distanceKm: Math.round(km * 10) / 10,
    routed: Boolean(car),
    modes: modes(km, carMin, foot?.min, city),
    food,
    mapsUrl: `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}`,
  });
}