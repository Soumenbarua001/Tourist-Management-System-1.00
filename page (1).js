import { redirect } from "next/navigation";
import { connectDB } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { TourBooking } from "@/models/TourBooking_m2_f1";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import TourOperatorBoard_m2_f1 from "@/modules/module02/feature01-tours/components/TourOperatorBoard_m2_f1";

export const dynamic = "force-dynamic";

export default async function TourOperatorPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "guide") redirect("/dashboard/tours");

  await connectDB();
  await ensureToursSeeded();
  const bookings = await TourBooking.find({ operatorUserId: user.id }).sort({ createdAt: -1 }).lean();

  return (
    <TourOperatorBoard_m2_f1
      currentUserId={user.id}
      initialBookings={bookings.map((b) => ({
        id: String(b._id),
        packageId: String(b.packageId),
        touristId: String(b.touristId),
        touristName: b.touristName,
        packageTitle: b.packageTitle,
        status: b.status,
        paymentStatus: b.paymentStatus,
        amountBdt: b.amountBdt,
        createdAt: b.createdAt?.toISOString?.() || null,
      }))}
    />
  );
}