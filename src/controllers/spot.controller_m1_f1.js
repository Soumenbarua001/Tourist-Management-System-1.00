import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { Spot } from "@/models/Spot_m1_f1";
import { Review } from "@/models/Review_m1_f1";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";

function normalizeCity(raw) {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "dhaka") return "Dhaka";
  if (value === "chittagong") return "Chittagong";
  return "";
}

export async function listSpots(cityParam) {
  const { error } = await requireUser();
  if (error) return error;

  const city = normalizeCity(cityParam);
  if (!city) {
    return fail("Please choose a supported destination city.", 400);
  }

  await connectDB();
  await ensureSpotsSeeded();
  const spots = await Spot.find({ city }).sort({ name: 1 }).lean();

  return ok({
    city,
    spots: spots.map((spot) => ({
      id: String(spot._id),
      slug: spot.slug,
      name: spot.name,
      city: spot.city,
      shortDescription: spot.shortDescription,
      imageUrl: spot.imageUrl,
      tags: spot.tags || [],
    })),
  });
}

export async function getSpotById(id) {
  const { error } = await requireUser();
  if (error) return error;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return fail("Spot not found.", 404);
  }

  await connectDB();
  await ensureSpotsSeeded();

  const spot = await Spot.findById(id).lean();
  if (!spot) return fail("Spot not found.", 404);

  const reviews = await Review.find({ spotId: spot._id })
    .sort({ createdAt: -1 })
    .lean();

  return ok({
    spot: {
      id: String(spot._id),
      slug: spot.slug,
      name: spot.name,
      city: spot.city,
      shortDescription: spot.shortDescription,
      description: spot.description,
      imageUrl: spot.imageUrl,
      address: spot.address,
      lat: spot.lat,
      lng: spot.lng,
      mapQuery: spot.mapQuery,
      tags: spot.tags || [],
    },
    reviews: reviews.map((review) => ({
      id: String(review._id),
      authorName: review.authorName,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
    })),
  });
}
export async function addSpotReview(id, body) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Spot not found.", 404);

  const rating = Math.round(Number(body.rating));
  const comment = String(body.comment || "").trim();
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return fail("Rating must be between 1 and 5.", 400);
  }
  if (comment.length < 3) return fail("Write a short comment (at least 3 characters).", 400);
  if (comment.length > 400) return fail("Comment is too long (max 400 characters).", 400);

  await connectDB();
  const spot = await Spot.findById(id).lean();
  if (!spot) return fail("Spot not found.", 404);

  const existing = await Review.findOne({ spotId: spot._id, userId: user.id });
  if (existing) {
    existing.rating = rating;
    existing.comment = comment;
    await existing.save();
    return ok({ updated: true, review: { id: String(existing._id), rating, comment } });
  }

  const review = await Review.create({
    spotId: spot._id,
    userId: user.id,
    authorName: user.name,
    rating,
    comment,
  });
  return ok({ updated: false, review: { id: String(review._id), rating, comment } });
}