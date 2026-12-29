import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { TourBooking } from "@/models/TourBooking_m2_f1";
import { TourMessage } from "@/models/TourMessage_m2_f1";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import { createBkashCheckout } from "@/services/bkash.service_m1_f4";
import { ok, fail } from "@/utils/http";
import { requireUser, requireRole } from "@/utils/requireAuth";
import { normalizeCity } from "@/config/cities";

function mapPackage(doc) {
  return {
    id: String(doc._id),
    slug: doc.slug,
    title: doc.title,
    city: doc.city,
    priceBdt: doc.priceBdt,
    summary: doc.summary,
    itinerary: doc.itinerary,
    meetupName: doc.meetupName,
    meetupLat: doc.meetupLat,
    meetupLng: doc.meetupLng,
    mapQuery: doc.mapQuery,
    imageUrl: doc.imageUrl,
    durationHours: doc.durationHours,
    operatorUserId: String(doc.operatorUserId),
    operatorName: doc.operatorName,
  };
}

export async function listTours(cityParam) {
  const { error } = await requireUser();
  if (error) return error;
  const city = normalizeCity(cityParam);
  if (!city) return fail("Please choose a supported destination city.", 400);

  await connectDB();
  await ensureToursSeeded();
  const packages = await TourPackage.find({ city }).sort({ title: 1 }).lean();
  return ok({ city, packages: packages.map(mapPackage) });
}

export async function getTourDetail(id, query = {}) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Tour not found.", 404);

  await connectDB();
  await ensureToursSeeded();
  const doc = await TourPackage.findById(id).lean();
  if (!doc) return fail("Tour not found.", 404);

  let booking = null;
  if (user.role === "tourist") {
    booking = await TourBooking.findOne({
      touristId: user.id,
      packageId: doc._id,
    })
      .sort({ createdAt: -1 })
      .lean();
  }

  let thread = [];
  if (user.role === "tourist") {
    thread = await TourMessage.find({
      packageId: doc._id,
      touristId: user.id,
    })
      .sort({ createdAt: 1 })
      .lean();
  } else if (user.role === "guide") {
    const touristId = query.touristId;
    if (touristId && mongoose.Types.ObjectId.isValid(touristId)) {
      thread = await TourMessage.find({
        packageId: doc._id,
        touristId,
      })
        .sort({ createdAt: 1 })
        .lean();
    }
  }

  return ok({
    package: mapPackage(doc),
    booking: booking
      ? {
          id: String(booking._id),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          amountBdt: booking.amountBdt,
        }
      : null,
    messages: thread.map((m) => ({
      id: String(m._id),
      senderId: String(m.senderId),
      senderName: m.senderName,
      body: m.body,
      createdAt: m.createdAt,
    })),
  });
}

export async function createBooking(packageId) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(packageId)) {
    return fail("Invalid tour package.", 400);
  }

  await connectDB();
  await ensureToursSeeded();
  const pkg = await TourPackage.findById(packageId);
  if (!pkg) return fail("Tour not found.", 404);

  const existing = await TourBooking.findOne({
    touristId: user.id,
    packageId: pkg._id,
    status: { $in: ["pending", "accepted"] },
  });
  if (existing) {
    return fail("You already have an active booking for this tour.", 409);
  }

  const doc = await TourBooking.create({
    touristId: user.id,
    touristName: user.name,
    packageId: pkg._id,
    packageTitle: pkg.title,
    operatorUserId: pkg.operatorUserId,
    status: "pending",
    paymentStatus: "locked",
    amountBdt: pkg.priceBdt,
  });

  return ok({
    booking: {
      id: String(doc._id),
      status: doc.status,
      paymentStatus: doc.paymentStatus,
      amountBdt: doc.amountBdt,
    },
  });
}

export async function listOperatorBookings() {
  const { user, error } = await requireRole("guide");
  if (error) return error;

  await connectDB();
  await ensureToursSeeded();
  const bookings = await TourBooking.find({ operatorUserId: user.id })
    .sort({ createdAt: -1 })
    .lean();

  return ok({
    bookings: bookings.map((b) => ({
      id: String(b._id),
      touristName: b.touristName,
      packageTitle: b.packageTitle,
      status: b.status,
      paymentStatus: b.paymentStatus,
      amountBdt: b.amountBdt,
    })),
  });
}

export async function updateBooking(id, body) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Booking not found.", 404);

  const action = String(body.action || "");
  await connectDB();
  const doc = await TourBooking.findById(id);
  if (!doc) return fail("Booking not found.", 404);

  if (action === "accept" || action === "reject") {
    if (user.role !== "guide" || String(doc.operatorUserId) !== user.id) {
      return fail("Only the tour operator can respond.", 403);
    }
    if (doc.status !== "pending") return fail("Booking already handled.", 400);
    doc.status = action === "accept" ? "accepted" : "rejected";
    doc.paymentStatus = action === "accept" ? "ready" : "locked";
    await doc.save();
    return ok({
      booking: {
        id: String(doc._id),
        status: doc.status,
        paymentStatus: doc.paymentStatus,
      },
    });
  }

  return fail("Unknown action.", 400);
}

export async function sendTourMessage(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const packageId = String(body.packageId || "");
  const text = String(body.body || "").trim();
  if (!text || text.length > 500) {
    return fail("Message required (max 500 chars).", 400);
  }
  if (!mongoose.Types.ObjectId.isValid(packageId)) {
    return fail("Invalid tour.", 400);
  }

  await connectDB();
  const pkg = await TourPackage.findById(packageId);
  if (!pkg) return fail("Tour not found.", 404);

  let touristId = user.id;
  if (user.role === "guide") {
    if (String(pkg.operatorUserId) !== user.id) {
      return fail("Not your package.", 403);
    }
    const touristIdInput = String(body.touristId || "");
    if (!mongoose.Types.ObjectId.isValid(touristIdInput)) {
      return fail("touristId required.", 400);
    }
    touristId = touristIdInput;
  }

  const message = await TourMessage.create({
    packageId: pkg._id,
    touristId,
    operatorUserId: pkg.operatorUserId,
    senderId: user.id,
    senderName: user.name,
    body: text,
  });

  return ok({
    message: {
      id: String(message._id),
      senderId: String(message.senderId),
      senderName: message.senderName,
      body: message.body,
      createdAt: message.createdAt,
    },
  });
}

export async function createTourPayment(body, origin) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;

  const bookingId = body.bookingId;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    return fail("Invalid booking.", 400);
  }

  await connectDB();
  const doc = await TourBooking.findById(bookingId);
  if (!doc || String(doc.touristId) !== user.id) {
    return fail("Booking not found.", 404);
  }
  if (doc.status !== "accepted" || doc.paymentStatus !== "ready") {
    return fail("Payment unlocks only after the operator accepts.", 400);
  }

  const callbackURL = `${origin}/dashboard/tours/payment/callback?bookingId=${doc._id}`;
  const checkout = await createBkashCheckout({
    amount: doc.amountBdt,
    merchantInvoiceNumber: `TOUR-${doc._id}`,
    callbackURL,
    payerReference: user.email || user.name,
  });

  return ok({ checkout });
}

export async function completeTourPayment(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const bookingId = String(body.bookingId || "");
  const status = String(body.status || "");
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    return fail("Invalid booking.", 400);
  }

  await connectDB();
  const doc = await TourBooking.findById(bookingId);
  if (!doc || String(doc.touristId) !== user.id) {
    return fail("Booking not found.", 404);
  }

  if (status === "success") {
    doc.paymentStatus = "paid";
    await doc.save();
  }

  return ok({
    booking: {
      id: String(doc._id),
      paymentStatus: doc.paymentStatus,
      status: doc.status,
    },
  });
}