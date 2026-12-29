import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { GuideProfile } from "@/models/GuideProfile_m1_f4";
import { GuideRequest } from "@/models/GuideRequest_m1_f4";
import { GuideReview } from "@/models/GuideReview_m1_f4";
import { Message } from "@/models/Message_m1_f4";
import { Spot } from "@/models/Spot_m1_f1";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { ok, fail } from "@/utils/http";
import { requireUser, requireRole } from "@/utils/requireAuth";

function isDateOnOrAfter(value, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= today;
}

export async function getGuideProfile() {
  const { user, error } = await requireRole("guide");
  if (error) return error;

  await connectDB();
  await ensureSpotsSeeded();
  const profile = await GuideProfile.findOne({ userId: user.id }).lean();
  const spots = await Spot.find({}).sort({ city: 1, name: 1 }).lean();

  return ok({
    profile: profile
      ? {
          id: String(profile._id),
          bio: profile.bio,
          rateBdt: profile.rateBdt,
          availableDates: profile.availableDates || [],
          unavailableDates: profile.unavailableDates || [],
          languages: profile.languages || [],
          experienceYears: profile.experienceYears || 0,
          appliedSpotIds: (profile.appliedSpotIds || []).map(String),
        }
      : null,
    spots: spots.map((s) => ({
      id: String(s._id),
      name: s.name,
      city: s.city,
    })),
  });
}

export async function saveGuideProfile(body) {
  const { user, error } = await requireRole("guide");
  if (error) return error;

  const bio = String(body.bio || "").trim().slice(0, 500);
  const rateBdt = Number(body.rateBdt) || 2500;
  const appliedSpotIds = Array.isArray(body.appliedSpotIds)
    ? body.appliedSpotIds
    : [];
  const today = new Date().toISOString().slice(0, 10);
  const unavailableDates = [...new Set((Array.isArray(body.unavailableDates) ? body.unavailableDates : [])
    .map((value) => String(value).trim())
    .filter((value) => isDateOnOrAfter(value, today)))].sort();
  const availableDates = [...new Set((Array.isArray(body.availableDates) ? body.availableDates : [])
    .map((value) => String(value).trim())
    .filter((value) => isDateOnOrAfter(value, today) && !unavailableDates.includes(value)))].sort();
  const languages = [...new Set((Array.isArray(body.languages) ? body.languages : [])
    .map((value) => String(value).trim().slice(0, 40)).filter(Boolean))].slice(0, 8);
  const experienceYears = Number(body.experienceYears ?? 0);

  if (!Number.isFinite(rateBdt) || rateBdt < 500 || rateBdt > 1000000) {
    return fail("Guide fee must be between ৳500 and ৳1,000,000.", 400);
  }
  if (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 60) {
    return fail("Experience must be a whole number from 0 to 60.", 400);
  }
  if (appliedSpotIds.some((id) => !mongoose.Types.ObjectId.isValid(String(id)))) {
    return fail("One or more selected spots are invalid.", 400);
  }

  await connectDB();
  await ensureSpotsSeeded();

  await GuideProfile.findOneAndUpdate(
    { userId: user.id },
    {
      userId: user.id,
      name: user.name,
      bio,
      rateBdt,
      availableDates,
      unavailableDates,
      languages,
      experienceYears,
      appliedSpotIds,
    },
    { upsert: true, setDefaultsOnInsert: true }
  );

  const profile = await GuideProfile.findOne({ userId: user.id }).lean();
  return ok({
    profile: {
      id: String(profile._id),
      bio: profile.bio,
      rateBdt: profile.rateBdt,
      availableDates: profile.availableDates || [],
      unavailableDates: profile.unavailableDates || [],
      languages: profile.languages || [],
      experienceYears: profile.experienceYears || 0,
      appliedSpotIds: (profile.appliedSpotIds || []).map(String),
    },
  });
}

export async function listGuideRequests() {
  const { user, error } = await requireUser();
  if (error) return error;

  await connectDB();

  if (user.role === "guide") {
    const requests = await GuideRequest.find({ guideUserId: user.id })
      .sort({ createdAt: -1 })
      .lean();
    return ok({
      requests: requests.map((r) => ({
        id: String(r._id),
        touristName: r.touristName,
        spotName: r.spotName,
        serviceDate: r.serviceDate,
        groupSize: r.groupSize,
        meetingPoint: r.meetingPoint,
        status: r.status,
        paymentStatus: r.paymentStatus,
        amountBdt: r.amountBdt,
      })),
    });
  }

  const requests = await GuideRequest.find({ touristId: user.id })
    .sort({ createdAt: -1 })
    .lean();
  return ok({
    requests: requests.map((r) => ({
      id: String(r._id),
      spotName: r.spotName,
      serviceDate: r.serviceDate,
      groupSize: r.groupSize,
      meetingPoint: r.meetingPoint,
      status: r.status,
      paymentStatus: r.paymentStatus,
      amountBdt: r.amountBdt,
      guideProfileId: String(r.guideProfileId),
    })),
  });
}

export async function createGuideRequest(body) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;

  const guideProfileId = String(body.guideProfileId || "");
  const spotId = String(body.spotId || "");
  const serviceDate = String(body.serviceDate || "");
  const groupSize = Number(body.groupSize);
  const meetingPoint = String(body.meetingPoint || "").trim();

  if (
    !mongoose.Types.ObjectId.isValid(guideProfileId) ||
    !mongoose.Types.ObjectId.isValid(spotId)
  ) {
    return fail("Invalid guide or spot.", 400);
  }

  const today = new Date().toISOString().slice(0, 10);
  if (!isDateOnOrAfter(serviceDate, today)) {
    return fail("Choose a valid future service date.", 400);
  }
  if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > 20) {
    return fail("Group size must be between 1 and 20.", 400);
  }
  if (meetingPoint.length < 3 || meetingPoint.length > 160) {
    return fail("Meeting point must be 3 to 160 characters.", 400);
  }

  await connectDB();
  const [guide, spot] = await Promise.all([
    GuideProfile.findById(guideProfileId),
    Spot.findById(spotId),
  ]);
  if (!guide || !spot) return fail("Guide or spot not found.", 404);
  if ((guide.unavailableDates || []).includes(serviceDate)) {
    return fail("This guide is unavailable on that date.", 409);
  }
  if (!(guide.availableDates || []).includes(serviceDate)) {
    return fail("This guide has not marked that date as available.", 409);
  }

  const existing = await GuideRequest.findOne({
    touristId: user.id,
    guideProfileId: guide._id,
    serviceDate,
    status: { $in: ["pending", "accepted"] },
  });
  if (existing) {
    return fail(
      "You already have an active request with this guide for this spot.",
      409
    );
  }

  let doc;
  try {
    doc = await GuideRequest.create({
    touristId: user.id,
    touristName: user.name,
    guideUserId: guide.userId,
    guideProfileId: guide._id,
    spotId: spot._id,
    spotName: spot.name,
    serviceDate,
    groupSize,
    meetingPoint,
    status: "pending",
    paymentStatus: "locked",
    amountBdt: guide.rateBdt || 2500,
    });
  } catch (error) {
    if (error?.code === 11000) return fail("This guide already has a booking request for that date.", 409);
    throw error;
  }

  return ok({
    request: {
      id: String(doc._id),
      status: doc.status,
      paymentStatus: doc.paymentStatus,
    },
  });
}

export async function updateGuideRequest(id, body) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Request not found.", 404);

  const action = String(body.action || "");
  await connectDB();
  const doc = await GuideRequest.findById(id);
  if (!doc) return fail("Request not found.", 404);

  if (action === "accept" || action === "reject") {
    if (user.role !== "guide" || String(doc.guideUserId) !== user.id) {
      return fail("Only the guide can respond.", 403);
    }
    if (doc.status !== "pending") return fail("Request already handled.", 400);
    doc.status = action === "accept" ? "accepted" : "rejected";
    doc.paymentStatus = action === "accept" ? "ready" : "locked";
    await doc.save();
    return ok({
      request: {
        id: String(doc._id),
        status: doc.status,
        paymentStatus: doc.paymentStatus,
      },
    });
  }

  if (action === "cancel") {
    if (user.role !== "tourist" || String(doc.touristId) !== user.id) {
      return fail("Only the tourist can cancel.", 403);
    }
    if (doc.paymentStatus === "paid") {
      return fail("Paid booking cannot be cancelled here.", 400);
    }
    doc.status = "rejected";
    doc.paymentStatus = "locked";
    await doc.save();
    return ok({
      request: {
        id: String(doc._id),
        status: doc.status,
        paymentStatus: doc.paymentStatus,
      },
    });
  }

  if (action === "complete") {
    if (user.role !== "guide" || String(doc.guideUserId) !== user.id) {
      return fail("Only the assigned guide can complete this booking.", 403);
    }
    if (doc.status !== "accepted" || doc.paymentStatus !== "paid") {
      return fail("Only an accepted and paid booking can be completed.", 400);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (doc.serviceDate > today) return fail("This booking date has not arrived yet.", 400);
    doc.status = "completed";
    await doc.save();
    return ok({ request: { id: String(doc._id), status: doc.status, paymentStatus: doc.paymentStatus } });
  }

  return fail("Unknown action.", 400);
}

export async function listGuidesBySpot(spotId) {
  const { error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(spotId)) return fail("Spot not found.", 404);

  await connectDB();
  await ensureSpotsSeeded();
  const spot = await Spot.findById(spotId).lean();
  if (!spot) return fail("Spot not found.", 404);

  const guides = await GuideProfile.find({ appliedSpotIds: spot._id }).lean();
  const withRatings = await Promise.all(
    guides.map(async (guide) => {
      const reviews = await GuideReview.find({ guideUserId: guide.userId }).lean();
      const avg =
        reviews.length === 0
          ? 0
          : reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
      return {
        id: String(guide._id),
        userId: String(guide.userId),
        name: guide.name,
        bio: guide.bio,
        rateBdt: guide.rateBdt,
        availableDates: guide.availableDates || [],
        unavailableDates: guide.unavailableDates || [],
        languages: guide.languages || [],
        experienceYears: guide.experienceYears || 0,
        ratingAvg: Number(avg.toFixed(1)),
        reviewCount: reviews.length,
      };
    })
  );

  return ok({
    spot: { id: String(spot._id), name: spot.name, city: spot.city },
    guides: withRatings,
  });
}

export async function getGuideDetail(id, query = {}) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Guide not found.", 404);

  const spotId = query.spotId;
  await connectDB();
  const guide = await GuideProfile.findById(id).lean();
  if (!guide) return fail("Guide not found.", 404);

  const reviews = await GuideReview.find({ guideUserId: guide.userId })
    .sort({ createdAt: -1 })
    .lean();

  let requestDoc = null;
  if (user.role === "tourist") {
    const filter = { touristId: user.id, guideProfileId: guide._id };
    if (spotId && mongoose.Types.ObjectId.isValid(spotId)) {
      filter.spotId = spotId;
    }
    requestDoc = await GuideRequest.findOne(filter).sort({ createdAt: -1 }).lean();
  }

  let thread = [];
  if (user.role === "guide" && String(guide.userId) === user.id) {
    const touristId = query.touristId;
    if (touristId && mongoose.Types.ObjectId.isValid(touristId)) {
      thread = await Message.find({
        guideUserId: guide.userId,
        touristId,
      })
        .sort({ createdAt: 1 })
        .lean();
    }
  } else if (user.role === "tourist") {
    thread = await Message.find({
      guideUserId: guide.userId,
      touristId: user.id,
    })
      .sort({ createdAt: 1 })
      .lean();
  }

  const spots = await Spot.find({ _id: { $in: guide.appliedSpotIds || [] } })
    .select("name city")
    .lean();

  return ok({
    guide: {
      id: String(guide._id),
      userId: String(guide.userId),
      name: guide.name,
      bio: guide.bio,
      rateBdt: guide.rateBdt,
      availableDates: guide.availableDates || [],
      unavailableDates: guide.unavailableDates || [],
      languages: guide.languages || [],
      experienceYears: guide.experienceYears || 0,
      spots: spots.map((s) => ({
        id: String(s._id),
        name: s.name,
        city: s.city,
      })),
    },
    reviews: reviews.map((r) => ({
      id: String(r._id),
      authorName: r.authorName,
      rating: r.rating,
      comment: r.comment,
    })),
    request: requestDoc
      ? {
          id: String(requestDoc._id),
          status: requestDoc.status,
          paymentStatus: requestDoc.paymentStatus,
          spotName: requestDoc.spotName,
          amountBdt: requestDoc.amountBdt,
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

export async function sendGuideMessage(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const guideProfileId = String(body.guideProfileId || "");
  const text = String(body.body || "").trim();
  const touristIdInput = String(body.touristId || "");

  if (!text || text.length > 500) {
    return fail("Message required (max 500 chars).", 400);
  }
  if (!mongoose.Types.ObjectId.isValid(guideProfileId)) {
    return fail("Invalid guide.", 400);
  }

  await connectDB();
  const guide = await GuideProfile.findById(guideProfileId);
  if (!guide) return fail("Guide not found.", 404);

  let touristId = user.id;
  if (user.role === "guide") {
    if (String(guide.userId) !== user.id) return fail("Not your profile.", 403);
    if (!mongoose.Types.ObjectId.isValid(touristIdInput)) {
      return fail("touristId required.", 400);
    }
    touristId = touristIdInput;
  }

  const message = await Message.create({
    guideUserId: guide.userId,
    touristId,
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

export async function createGuideReview(body) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;

  const guideProfileId = String(body.guideProfileId || "");
  const requestId = String(body.requestId || "");
  const rating = Number(body.rating);
  const comment = String(body.comment || "").trim();

  if (!mongoose.Types.ObjectId.isValid(guideProfileId) || !mongoose.Types.ObjectId.isValid(requestId)) {
    return fail("A valid guide and booking reference are required.", 400);
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !comment || comment.length > 300) {
    return fail("Rating 1-5 and comment (max 300) required.", 400);
  }

  await connectDB();
  const [guide, booking, existing] = await Promise.all([
    GuideProfile.findById(guideProfileId),
    GuideRequest.findOne({ _id: requestId, touristId: user.id, guideProfileId, status: "completed", paymentStatus: "paid" }),
    GuideReview.findOne({ requestId, authorId: user.id }),
  ]);
  if (!guide) return fail("Guide not found.", 404);
  if (!booking) return fail("You can review this guide only after a paid booking has been completed.", 403);
  if (existing) return fail("You have already reviewed this booking.", 409);

  const review = await GuideReview.create({
    guideUserId: guide.userId,
    authorId: user.id,
    authorName: user.name,
    requestId: booking._id,
    rating,
    comment,
  });

  return ok({
    review: {
      id: String(review._id),
      authorName: review.authorName,
      rating: review.rating,
      comment: review.comment,
    },
  });
}
