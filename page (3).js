import { Suspense } from "react";
import TourPaymentCallback_m2_f1 from "@/modules/module02/feature01-tours/components/TourPaymentCallback_m2_f1";

export const dynamic = "force-dynamic";

export default function TourPaymentCallbackPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Loading...</p>}>
      <TourPaymentCallback_m2_f1 />
    </Suspense>
  );
}