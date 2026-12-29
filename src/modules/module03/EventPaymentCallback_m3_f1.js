"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import PaymentResult from "@/modules/common/ui/PaymentResult_ui";

export default function EventPaymentCallback_m3_f1() {
  const params = useSearchParams();
  const bookingId = params.get("bookingId");
  const payload = useMemo(() => ({ bookingId }), [bookingId]);
  return (
    <PaymentResult
      endpoint="/api/events/payments/complete"
      payload={payload}
      status={params.get("status") || "success"}
      successText="Your tickets are confirmed. Show your ticket code at the gate."
      backHref="/dashboard/events"
      backLabel="Back to Events & festivals"
    />
  );
}
