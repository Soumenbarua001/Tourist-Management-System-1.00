import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { TourBooking } from "@/models/TourBooking_m2_f1";
import { TourMessage } from "@/models/TourMessage_m2_f1";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import TourDetailClient_m2_f1 from "@/modules/module02/feature01-tours/components/TourDetailClient_m2_f1";

export const dynamic = "force-dynamic";

export default async function TourDetailPage({ params }) {
  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) notFound();

  const user = await getSessionUser();
  await connectDB();
  await ensureToursSeeded();

  const pkg = await TourPackage.findById(id).lean();
  if (!pkg) notFound();

  const isTourist = user?.role === "tourist";
  const [booking, messages] = await Promise.all([
    isTourist
      ? TourBooking.findOne({ touristId: user.id, packageId: pkg._id }).sort({ createdAt: -1 }).lean()
      : null,
    isTourist
      ? TourMessage.find({ packageId: pkg._id, touristId: user.id }).sort({ createdAt: 1 }).lean()
      : [],
  ]);

  return (
    <TourDetailClient_m2_f1
      currentUser={user}
      pkg={{
        id: String(pkg._id),
        title: pkg.title,
        city: pkg.city,
        priceBdt: pkg.priceBdt,
        summary: pkg.summary,
        itinerary: pkg.itinerary,
        meetupName: pkg.meetupName,
        meetupLat: pkg.meetupLat,
        meetupLng: pkg.meetupLng,
        mapQuery: pkg.mapQuery,
        imageUrl: pkg.imageUrl,
        durationHours: pkg.durationHours,
        operatorName: pkg.operatorName,
        isOwner: user?.role === "guide" && String(pkg.operatorUserId) === user?.id,
      }}
      initialBooking={
        booking
          ? {
              id: String(booking._id),
              status: booking.status,
              paymentStatus: booking.paymentStatus,
              amountBdt: booking.amountBdt,
            }
          : null
      }
      initialMessages={messages.map((m) => ({
        id: String(m._id),
        senderName: m.senderName,
        mine: String(m.senderId) === user?.id,
        body: m.body,
        createdAt: m.createdAt,
      }))}
    />
  );
}