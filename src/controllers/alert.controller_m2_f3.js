import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { SavedSpot } from "@/models/SavedSpot_m2_f3";
import { Spot } from "@/models/Spot_m1_f1";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { getCityWeather } from "@/services/weather.service_m2_f3";
import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";
import { normalizeCity } from "@/config/cities";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Typical public hours (Asia/Dhaka). closedDays uses 0 = Sunday.
const SCHEDULES = {
  "ahsan-manzil": { open: "10:30", close: "17:30", closedDays: [4], outdoor: false },
  "lalbagh-fort": { open: "10:00", close: "17:00", closedDays: [0], outdoor: true },
  "armenian-church": { open: "09:00", close: "17:00", closedDays: [], outdoor: false },
  "national-parliament": { open: "06:00", close: "20:00", closedDays: [], outdoor: true, note: "Exterior view only" },
  hatirjheel: { alwaysOpen: true, outdoor: true },
  "bangladesh-national-museum": { open: "10:30", close: "17:30", closedDays: [4], outdoor: false },
  "ramna-park": { open: "05:30", close: "20:00", closedDays: [], outdoor: true },
  "patenga-beach": { open: "06:00", close: "19:00", closedDays: [], outdoor: true },
  "foys-lake": { open: "10:00", close: "19:00", closedDays: [], outdoor: true },
  "chandranath-temple": { open: "06:00", close: "18:00", closedDays: [], outdoor: true },
  "ethnological-museum": { open: "10:00", close: "17:00", closedDays: [0], outdoor: false },
  "chittagong-war-cemetery": { open: "08:00", close: "17:00", closedDays: [], outdoor: true },
  "parkir-char": { open: "06:00", close: "18:30", closedDays: [], outdoor: true },
  "dc-hill-park": { open: "06:00", close: "20:00", closedDays: [], outdoor: true },
};
const DEFAULT_SCHEDULE = { open: "09:00", close: "17:00", closedDays: [], outdoor: true };

function dhakaNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Dhaka",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return { day: DAY_NAMES.indexOf(parts.weekday), minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

function to12h(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function scheduleText(s) {
  if (s.alwaysOpen) return "Open 24 hours";
  const hours = `${to12h(s.open)} – ${to12h(s.close)}`;
  return s.closedDays.length ? `${hours} · closed ${s.closedDays.map((d) => DAY_NAMES[d]).join(", ")}` : `${hours} · daily`;
}

export function spotStatus(slug, now = dhakaNow()) {
  const s = SCHEDULES[slug] || DEFAULT_SCHEDULE;
  const base = { hours: scheduleText(s), outdoor: s.outdoor, note: s.note || "" };
  if (s.alwaysOpen) return { ...base, status: "open", label: "Open now" };
  if (s.closedDays.includes(now.day)) {
    return { ...base, status: "closed-today", label: `Closed today (${DAY_NAMES[now.day]})` };
  }
  const open = toMinutes(s.open);
  const close = toMinutes(s.close);
  if (now.minutes < open) return { ...base, status: "opens-later", label: `Opens at ${to12h(s.open)}` };
  if (now.minutes >= close) return { ...base, status: "closed-now", label: `Closed for today · opened ${to12h(s.open)}` };
  if (close - now.minutes <= 60) return { ...base, status: "closing-soon", label: `Closes soon · ${to12h(s.close)}` };
  return { ...base, status: "open", label: `Open until ${to12h(s.close)}` };
}

export async function getAlerts(cityParam) {
  const { user, error } = await requireUser();
  if (error) return error;

  await connectDB();
  await ensureSpotsSeeded();

  const city = normalizeCity(cityParam) || "Dhaka";
  const now = dhakaNow();
  const [weather, saved, catalog] = await Promise.all([
    getCityWeather(city),
    SavedSpot.find({ userId: user.id }).sort({ createdAt: -1 }).lean(),
    Spot.find({ city }).sort({ name: 1 }).lean(),
  ]);
  const spots = await Spot.find({ _id: { $in: saved.map((s) => s.spotId) } }).lean();
  const spotMap = Object.fromEntries(spots.map((s) => [String(s._id), s]));

  const alerts = [];
  const today = weather.daily?.[0];
  const tomorrow = weather.daily?.[1];

  if (!weather.suitability.ideal) {
    alerts.push({
      id: `weather-now-${city}`,
      type: "weather",
      severity: weather.suitability.level === "danger" ? "danger" : "warning",
      title: `${city}: outdoor caution right now`,
      body: weather.suitability.reason,
    });
  }
  if (today && today.rainChance >= 60) {
    alerts.push({
      id: `rain-today-${city}`,
      type: "rain",
      severity: "warning",
      title: `${today.rainChance}% chance of rain today`,
      body: "Carry an umbrella and favour indoor spots such as museums.",
    });
  }
  if (today && today.maxC >= 35) {
    alerts.push({
      id: `heat-${city}`,
      type: "heat",
      severity: "warning",
      title: `Heat advisory · up to ${today.maxC}°C`,
      body: "Stay hydrated and plan outdoor visits for early morning or late afternoon.",
    });
  }
  if (tomorrow && tomorrow.rainChance >= 60) {
    alerts.push({
      id: `rain-tomorrow-${city}`,
      type: "rain",
      severity: "info",
      title: `Rain likely tomorrow (${tomorrow.rainChance}%)`,
      body: "Consider moving outdoor plans to today or swapping in an indoor visit.",
    });
  }

  const savedSpots = [];
  for (const row of saved) {
    const spot = spotMap[String(row.spotId)];
    if (!spot) continue;
    const status = spotStatus(spot.slug, now);
    savedSpots.push({
      id: String(row._id),
      spotId: String(spot._id),
      name: spot.name,
      city: spot.city,
      imageUrl: spot.imageUrl || "",
      ...status,
    });
    if (spot.city !== city) continue;

    if (status.status === "closed-today") {
      alerts.push({
        id: `closed-${row._id}`,
        type: "closure",
        severity: "warning",
        title: `${spot.name} is closed today`,
        body: `Hours: ${status.hours}. Plan it for another day.`,
        spotId: String(spot._id),
      });
    } else if (status.status === "closing-soon") {
      alerts.push({
        id: `closing-${row._id}`,
        type: "closure",
        severity: "info",
        title: `${spot.name} closes within the hour`,
        body: status.label,
        spotId: String(spot._id),
      });
    } else if (status.outdoor && today && today.rainChance >= 60) {
      alerts.push({
        id: `outdoor-${row._id}`,
        type: "rain",
        severity: "info",
        title: `${spot.name} is outdoors`,
        body: `Rain chance is ${today.rainChance}% today, so expect wet paths.`,
        spotId: String(spot._id),
      });
    }
  }

  if (alerts.length === 0) {
    alerts.push({
      id: `all-clear-${city}`,
      type: "clear",
      severity: "success",
      title: "All clear",
      body: `Good conditions in ${city}. ${weather.suitability.reason}`,
    });
  }

  const savedIds = new Set(savedSpots.map((s) => s.spotId));
  return ok({
    city,
    weather,
    alerts,
    savedSpots,
    catalog: catalog
      .filter((s) => !savedIds.has(String(s._id)))
      .map((s) => ({ id: String(s._id), name: s.name, city: s.city, ...spotStatus(s.slug, now) })),
  });
}

export async function saveSpotAlert(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const spotId = String(body.spotId || "").trim();
  if (!mongoose.Types.ObjectId.isValid(spotId)) return fail("Choose a valid spot.", 400);

  await connectDB();
  await ensureSpotsSeeded();
  const spot = await Spot.findById(spotId).lean();
  if (!spot) return fail("Spot not found.", 404);

  const status = spotStatus(spot.slug);
  const saved = await SavedSpot.findOneAndUpdate(
    { userId: user.id, spotId: spot._id },
    { $set: { openHours: status.hours, isClosedToday: status.status === "closed-today" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return ok({ saved: { id: String(saved._id), spotId: String(spot._id), name: spot.name, city: spot.city, ...status } });
}

export async function removeSpotAlert(spotId) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(spotId)) return fail("Choose a valid spot.", 400);
  await connectDB();
  await SavedSpot.deleteOne({ userId: user.id, spotId });
  return ok({ removed: true });
}