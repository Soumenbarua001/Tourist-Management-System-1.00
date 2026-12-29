import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { GuideRequest } from "@/models/GuideRequest_m1_f4";
import { createBkashCheckout, executeBkashPayment } from "@/services/bkash.service_m1_f4";
import { ok, fail } from "@/utils/http";
import { requireUser, requireRole } from "@/utils/requireAuth";

export async function createPayment(body, origin) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;
  const requestId = String(body.requestId || "");
  if (!mongoose.Types.ObjectId.isValid(requestId)) return fail("Invalid request.", 400);

  await connectDB();
  const doc = await GuideRequest.findById(requestId);
  if (!doc || String(doc.touristId) !== user.id) return fail("Request not found.", 404);
  if (doc.status !== "accepted" || doc.paymentStatus !== "ready") {
    return fail("Payment unlocks only after the guide accepts your request.", 400);
  }
  if (doc.paymentStatus === "paid") return fail("This booking is already paid.", 409);

  const callbackURL = `${origin}/dashboard/guides/payment/callback?requestId=${doc._id}`;
  const checkout = await createBkashCheckout({
    amount: doc.amountBdt,
    merchantInvoiceNumber: `TMS-${doc._id}`,
    callbackURL,
    payerReference: user.email || user.name,
  });
  doc.bkashPaymentId = checkout.paymentID;
  doc.paymentMode = checkout.mode;
  await doc.save();
  return ok({ checkout });
}

export async function completePayment(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const requestId = String(body.requestId || "");
  const paymentID = String(body.paymentID || "");
  const status = String(body.status || "").toLowerCase();
  const mock = String(body.mock || "0") === "1";

  if (!mongoose.Types.ObjectId.isValid(requestId) || !paymentID) {
    return fail("Missing or invalid payment reference.", 400);
  }
  if (status !== "success") return fail("Payment was not completed.", 400);

  await connectDB();
  const doc = await GuideRequest.findById(requestId);
  if (!doc || String(doc.touristId) !== user.id) return fail("Request not found.", 404);
  if (doc.paymentStatus === "paid") {
    return ok({ request: { id: String(doc._id), paymentStatus: doc.paymentStatus, status: doc.status } });
  }
  if (doc.status !== "accepted" || doc.paymentStatus !== "ready") return fail("This booking is not awaiting payment.", 400);
  if (!doc.bkashPaymentId || doc.bkashPaymentId !== paymentID) return fail("Payment reference does not match this booking.", 400);

  let verified = false;
  let transactionId = "";
  if (doc.paymentMode === "mock" && mock && process.env.BKASH_ALLOW_MOCK_PAYMENTS === "true") {
    verified = paymentID === `mock-TMS-${doc._id}`;
    transactionId = paymentID;
  } else if (doc.paymentMode === "sandbox" && !mock) {
    const result = await executeBkashPayment(paymentID);
    const returnedAmount = Number(result.amount);
    const expectedAmount = Number(doc.amountBdt);
    const invoiceMatches = result.merchantInvoiceNumber === `TMS-${doc._id}`;
    const amountMatches = Number.isFinite(returnedAmount) && returnedAmount.toFixed(2) === expectedAmount.toFixed(2);
    const currencyMatches = String(result.currency || "").toUpperCase() === "BDT";
    const statusMatches = ["completed", "success"].includes(String(result.transactionStatus || "").toLowerCase());
    verified = invoiceMatches && amountMatches && currencyMatches && statusMatches;
    transactionId = String(result.trxID || result.trxId || "");
  }
  if (!verified) return fail("bKash could not verify this payment. Please contact support if money was deducted.", 402);

  doc.paymentStatus = "paid";
  doc.transactionId = transactionId;
  doc.paidAt = new Date();
  await doc.save();

  return ok({ request: { id: String(doc._id), paymentStatus: doc.paymentStatus, status: doc.status } });
}
