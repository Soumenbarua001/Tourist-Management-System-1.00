import { connectDB } from "@/lib/db";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { Complaint } from "@/models/Complaint_m4_f2";
import { cityCoords, normalizeCity } from "@/config/cities";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import { ok, fail } from "@/utils/http";
import { requireRole, requireUser } from "@/utils/requireAuth";

const DEFAULT_IMG = "https://images.unsplash.com/photo-1583422409516-2895a77efded?auto=format&fit=crop&w=1200&q=80";

function pkgView(p) {
  return {
    id: String(p._id),
    title: p.title,
    city: p.city,
    priceBdt: p.priceBdt,
    durationHours: p.durationHours || 4,
    maxCapacity: p.maxCapacity || 12,
    assignedGuideName: p.assignedGuideName || "",
    meetupName: p.meetupName,
    itinerary: p.itinerary,
    summary: p.summary,
    imageUrl: p.imageUrl || DEFAULT_IMG,
  };
}

export async function listMyPackages() {
  const { user, error } = await requireRole("guide");
  if (error) return error;
  await connectDB();
  await ensureToursSeeded();
  const list = await TourPackage.find({ operatorUserId: user.id }).sort({ createdAt: -1 }).lean();
  return ok({ packages: list.map(pkgView) });
}

export async function saveMyPackage(body, id = null) {
  const { user, error } = await requireRole("guide");
  if (error) return error;
  await connectDB();

  const title = String(body?.title || "").trim();
  const city = normalizeCity(body?.city);
  const priceBdt = Math.round(Number(body?.priceBdt));
  const meetupName = String(body?.meetupName || "").trim();
  const summary = String(body?.summary || "").trim();
  const itinerary = String(body?.itinerary || "").trim() || meetupName;
  if (!title || !city || !meetupName || !summary || !(priceBdt >= 100)) {
    return fail("Provide title, city (Dhaka/Chittagong), meetup, summary, and price ≥ ৳100.", 400);
  }
  const coords = cityCoords(city);
  const fields = {
    title,
    city,
    priceBdt,
    meetupName,
    mapQuery: `${meetupName}, ${city}`,
    meetupLat: coords.lat,
    meetupLng: coords.lng,
    summary,
    itinerary,
    imageUrl: String(body?.imageUrl || "").trim() || DEFAULT_IMG,
    durationHours: Math.max(1, Math.min(24, Number(body?.durationHours) || 4)),
    maxCapacity: Math.max(1, Math.min(50, Number(body?.maxCapacity) || 12)),
    assignedGuideName: String(body?.assignedGuideName || "").trim(),
  };

  if (id) {
    const doc = await TourPackage.findOneAndUpdate({ _id: id, operatorUserId: user.id }, fields, { new: true }).lean();
    if (!doc) return fail("Package not found.", 404);
    return ok({ pkg: pkgView(doc) });
  }
  const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tour"}-${Date.now().toString(36)}`;
  const doc = await TourPackage.create({ ...fields, slug, operatorUserId: user.id, operatorName: user.name });
  return ok({ pkg: pkgView(doc) }, 201);
}

export async function deleteMyPackage(id) {
  const { user, error } = await requireRole("guide");
  if (error) return error;
  await connectDB();
  const res = await TourPackage.deleteOne({ _id: id, operatorUserId: user.id });
  if (!res.deletedCount) return fail("Package not found.", 404);
  return ok({ deleted: true });
}

export async function listMyComplaints() {
  const { user, error } = await requireUser();
  if (error) return error;
  await connectDB();
  const items = await Complaint.find({ userId: user.id }).sort({ createdAt: -1 }).limit(20).lean();
  return ok({
    items: items.map((c) => ({
      id: String(c._id),
      category: c.category,
      subject: c.subject,
      message: c.message,
      status: c.status,
      createdAt: c.createdAt,
    })),
  });
}

export async function submitComplaint(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const subject = String(body?.subject || "").trim();
  const message = String(body?.message || "").trim();
  const category = ["complaint", "feedback", "dispute"].includes(body?.category) ? body.category : "complaint";
  if (subject.length < 3 || message.length < 5) return fail("Enter a short subject and message.", 400);
  await connectDB();
  const c = await Complaint.create({ userId: user.id, userName: user.name, userEmail: user.email, category, subject, message });
  return ok({
    item: { id: String(c._id), category: c.category, subject: c.subject, message: c.message, status: c.status, createdAt: c.createdAt },
  }, 201);
}