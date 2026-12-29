import Link from "next/link";
import { ArrowDownUp, ClipboardList, LayoutDashboard, Map, Ticket } from "lucide-react";
import { connectDB } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { normalizeCity } from "@/config/cities";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { TourBooking } from "@/models/TourBooking_m2_f1";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import PageHeader from "@/modules/common/ui/PageHeader_ui";
import CityTabs from "@/modules/common/ui/CityTabs_ui";
import EmptyState from "@/modules/common/ui/EmptyState_ui";
import StatusBadge from "@/modules/common/ui/StatusBadge_ui";
import TourCard from "@/modules/module02/feature01-tours/components/TourCard_m2_f1";

export const dynamic = "force-dynamic";

const SORTS = {
  recommended: { label: "Recommended", sort: { title: 1 } },
  "price-asc": { label: "Price: low to high", sort: { priceBdt: 1 } },
  "price-desc": { label: "Price: high to low", sort: { priceBdt: -1 } },
  duration: { label: "Shortest first", sort: { durationHours: 1 } },
};

export default async function ToursPage({ searchParams }) {
  const params = await searchParams;
  const city = normalizeCity(params?.city) || "Dhaka";
  const sortKey = SORTS[params?.sort] ? params.sort : "recommended";
  const user = await getSessionUser();

  await connectDB();
  await ensureToursSeeded();

  const [packages, bookings] = await Promise.all([
    TourPackage.find({ city }).sort(SORTS[sortKey].sort).lean(),
    user?.role === "tourist"
      ? TourBooking.find({ touristId: user.id }).sort({ createdAt: -1 }).limit(5).lean()
      : [],
  ]);

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        icon={Map}
        eyebrow="Tours"
        title="Tour packages"
        description="Compare guided packages, message the operator, and pay with bKash once accepted."
        actions={
          user?.role === "guide" && (
            <Link href="/dashboard/tours/operator" className="tms-btn-primary">
              <LayoutDashboard className="h-4 w-4" />
              Operator dashboard
            </Link>
          )
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CityTabs basePath="/dashboard/tours" current={city} extraParams={sortKey !== "recommended" ? { sort: sortKey } : {}} />
        <div className="tms-scroll-hide flex items-center gap-2 overflow-x-auto">
          <ArrowDownUp className="h-4 w-4 shrink-0 text-slate-400" />
          {Object.entries(SORTS).map(([key, { label }]) => (
            <Link
              key={key}
              href={`/dashboard/tours?city=${city}${key === "recommended" ? "" : `&sort=${key}`}`}
              className="tms-chip shrink-0"
              data-active={sortKey === key}
            >
              {label}
            </Link>
          ))}
        </div>
      </div>

      <div className={`grid gap-6 ${bookings.length ? "xl:grid-cols-[1fr_300px]" : ""}`}>
        <section>
          <p className="mb-4 text-sm text-slate-500">
            {packages.length} package{packages.length === 1 ? "" : "s"} in {city}
          </p>
          {packages.length === 0 ? (
            <EmptyState icon={Ticket} title={`No tours in ${city} yet`} description="Try the other city." />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              {packages.map((pkg) => (
                <TourCard
                  key={String(pkg._id)}
                  pkg={{
                    id: String(pkg._id),
                    title: pkg.title,
                    summary: pkg.summary,
                    priceBdt: pkg.priceBdt,
                    imageUrl: pkg.imageUrl,
                    durationHours: pkg.durationHours,
                    meetupName: pkg.meetupName,
                    operatorName: pkg.operatorName,
                  }}
                />
              ))}
            </div>
          )}
        </section>

        {bookings.length > 0 && (
          <aside className="tms-surface h-fit rounded-2xl p-5 xl:sticky xl:top-8">
            <h2 className="flex items-center gap-2 font-semibold text-slate-900">
              <ClipboardList className="h-4 w-4 text-[var(--brand)]" />
              My bookings
            </h2>
            <ul className="mt-4 space-y-3">
              {bookings.map((b) => (
                <li key={String(b._id)}>
                  <Link
                    href={`/dashboard/tours/${b.packageId}`}
                    className="block rounded-xl border border-[var(--line)] p-3 transition hover:border-[var(--line-strong)] hover:bg-slate-50"
                  >
                    <p className="text-sm font-semibold text-slate-900">{b.packageTitle}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={b.status} />
                      {b.paymentStatus !== "locked" && <StatusBadge status={b.paymentStatus} />}
                      <span className="ml-auto text-xs font-semibold text-slate-600">৳{b.amountBdt}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}