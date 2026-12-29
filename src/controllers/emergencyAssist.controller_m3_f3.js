import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";
import { cityCoords, normalizeCity } from "@/config/cities";
import { nearbyAmenities } from "@/services/overpass.service_m3_f3";
import { SAFETY_CONTACTS_SEED } from "@/modules/module02/feature04-sos/data/safety.seed_m2_f4";

export const SITUATIONS = {
  medical: { label: "Medical emergency", amenities: ["hospital", "clinic", "pharmacy"], hospital: true, police: false },
  accident: { label: "Road accident", amenities: ["hospital", "clinic", "police"], hospital: true, police: true },
  theft: { label: "Theft / robbery", amenities: ["police"], hospital: false, police: true },
  harassment: { label: "Harassment / threat", amenities: ["police"], hospital: false, police: true },
  fire: { label: "Fire / disaster", amenities: ["hospital", "police", "fire_station"], hospital: true, police: true },
};

const SEVERITY = ["low", "moderate", "critical"];

function plan(type, severity, city) {
  const s = SITUATIONS[type];
  const contacts = [];
  if (severity === "critical") contacts.push({ label: "National emergency (police · fire · ambulance)", phone: "999" });
  if (s.police) {
    const tp = SAFETY_CONTACTS_SEED.touristPolice.find((c) => c.city === city);
    if (tp) contacts.push({ label: tp.name, phone: tp.phone });
  }
  if (type === "fire") {
    const f = SAFETY_CONTACTS_SEED.fire.find((c) => c.city === city);
    if (f) contacts.push({ label: f.name, phone: f.phone });
  }
  if (type === "harassment") contacts.push({ label: "Women & child violence helpline", phone: "109" });
  if (s.hospital && severity !== "critical") contacts.push({ label: "Health helpline (Shastho Batayon)", phone: "16263" });
  if (severity !== "critical" && !contacts.some((c) => c.phone === "999")) contacts.push({ label: "National emergency", phone: "999" });

  const advice = {
    low: "Not urgent: visit the nearest facility below or call the helpline for advice.",
    moderate: "Go to the nearest facility now. Share your live location with someone you trust.",
    critical: "Call 999 immediately. Stay where you are safe and keep your phone on.",
  }[severity];

  return { label: s.label, severity, autoCall: severity === "critical", contacts, advice };
}

export async function assessEmergency(body) {
  const { error } = await requireUser();
  if (error) return error;
  const type = body?.type;
  const severity = body?.severity;
  if (!SITUATIONS[type]) return fail("Choose what happened.", 400);
  if (!SEVERITY.includes(severity)) return fail("Choose how serious it is.", 400);

  const city = normalizeCity(body?.city) || "Dhaka";
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  const origin = Number.isFinite(lat) && Number.isFinite(lng) && lat && lng ? { lat, lng, source: "gps" } : { ...cityCoords(city), source: "city" };

  let nearby = [];
  let nearbyError = null;
  try {
    const all = await nearbyAmenities({ lat: origin.lat, lng: origin.lng, amenities: SITUATIONS[type].amenities });
    const perKind = {};
    nearby = all.filter((p) => (perKind[p.kind] = (perKind[p.kind] || 0) + 1) <= 4).map(({ tags, ...p }) => p);
  } catch {
    nearbyError = "Couldn't load nearby places right now. Use the phone numbers above.";
  }

  return ok({ plan: plan(type, severity, city), origin, nearby, nearbyError });
}