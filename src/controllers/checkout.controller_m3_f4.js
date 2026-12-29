import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { TourBooking } from "@/models/TourBooking_m2_f1";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { Payment } from "@/models/Payment_m3_f4";
import { Invoice } from "@/models/Invoice_m3_f4";
import { Ticket } from "@/models/Ticket_m3_f4";
import {
  authorize,
  newTransactionId,
  randomCode,
  signCallback,
  verifyCallbackSignature,
} from "@/services/paymentGateway.service_m3_f4";
import { parseTicketCode, qrDataUrl, ticketQrPayload } from "@/services/qr.service_m3_f4";
import { ok, fail } from "@/utils/http";
import { requireRole, requireUser } from "@/utils/requireAuth";
import { dhakaToday } from "@/utils/dates";

export const ADD_ONS = [
  { key: "pickup", label: "Hotel pickup & drop", unitBdt: 500, perGuest: false },
  { key: "lunch", label: "Local lunch", unitBdt: 350, perGuest: true },
  { key: "photo", label: "Photography package", unitBdt: 800, perGuest: false },
  { key: "insurance", label: "Travel insurance", unitBdt: 150, perGuest: true },
];
export const METHODS = ["bkash", "nagad", "card"];
const FEE_RATE = 0.02;
const MIN_FEE = 20;
const MAX_ADVANCE_DAYS = 180;

const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));

export function priceQuote({ unitPriceBdt, guests, addOnKeys = [] }) {
  const g = Math.min(Math.max(Math.round(Number(guests) || 1), 1), 20);
  const subtotalBdt = unitPriceBdt * g;
  const addOns = ADD_ONS.filter((a) => addOnKeys.includes(a.key)).map((a) => {
    const qty = a.perGuest ? g : 1;
    return { key: a.key, label: a.label, unitBdt: a.unitBdt, qty, totalBdt: a.unitBdt * qty };
  });
  const addOnsBdt = addOns.reduce((s, a) => s + a.totalBdt, 0);
  const feeBdt = Math.max(Math.round((subtotalBdt + addOnsBdt) * FEE_RATE), MIN_FEE);
  return { guests: g, subtotalBdt, addOns, addOnsBdt, feeBdt, totalBdt: subtotalBdt + addOnsBdt + feeBdt };
}

function paymentView(p) {
  return {
    id: String(p._id),
    bookingId: String(p.bookingId),
    packageTitle: p.packageTitle,
    city: p.city,
    meetupName: p.meetupName,
    tourDate: p.tourDate,
    guests: p.guests,
    unitPriceBdt: p.unitPriceBdt,
    subtotalBdt: p.subtotalBdt,
    addOns: p.addOns || [],
    addOnsBdt: p.addOnsBdt,
    feeBdt: p.feeBdt,
    totalBdt: p.totalBdt,
    method: p.method,
    status: p.status,
    transactionId: p.transactionId,
    payerHint: p.payerHint,
    failureReason: p.failureReason,
    paidAt: p.paidAt || null,
    createdAt: p.createdAt,
  };
}

async function loadOwnBooking(user, bookingId) {
  if (!isId(bookingId)) return null;
  await connectDB();
  const booking = await TourBooking.findById(bookingId);
  if (!booking || String(booking.touristId) !== user.id) return null;
  return booking;
}

export async function getCheckoutSummary(bookingId) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;
  const booking = await loadOwnBooking(user, bookingId);
  if (!booking) return fail("Booking not found.", 404);
  const pkg = await TourPackage.findById(booking.packageId).lean();
  if (!pkg) return fail("Tour package not found.", 404);

  const lastPayment = await Payment.findOne({ bookingId: booking._id }).sort({ createdAt: -1 }).lean();
  const paid = lastPayment?.status === "paid" ? lastPayment : null;
  const ticket = paid ? await Ticket.findOne({ paymentId: paid._id }).lean() : null;

  return ok({
    booking: {
      id: String(booking._id),
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      packageTitle: booking.packageTitle,
      unitPriceBdt: booking.amountBdt || pkg.priceBdt,
    },
    pkg: {
      id: String(pkg._id),
      title: pkg.title,
      city: pkg.city,
      imageUrl: pkg.imageUrl || "",
      meetupName: pkg.meetupName,
      durationHours: pkg.durationHours,
      operatorName: pkg.operatorName,
    },
    addOns: ADD_ONS,
    feeRate: FEE_RATE,
    minDate: dhakaToday(),
    maxDate: dhakaToday(MAX_ADVANCE_DAYS),
    lastPayment: lastPayment ? paymentView(lastPayment) : null,
    paidTicketId: ticket ? String(ticket._id) : null,
  });
}

export async function initiatePayment(body) {
  const { user, error } = await requireRole("tourist");
  if (error) return error;

  const booking = await loadOwnBooking(user, body.bookingId);
  if (!booking) return fail("Booking not found.", 404);
  if (booking.status !== "accepted") return fail("Payment opens after the operator accepts your booking.", 400);
  if (booking.paymentStatus === "paid") return fail("This booking is already paid.", 409);

  const method = String(body.method || "");
  if (!METHODS.includes(method)) return fail("Choose a payment method.", 400);
  if (body.acceptTerms !== true) return fail("Please accept the payment terms.", 400);

  const tourDate = String(body.tourDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tourDate) || tourDate < dhakaToday() || tourDate > dhakaToday(MAX_ADVANCE_DAYS)) {
    return fail("Choose a tour date between today and the next 6 months.", 400);
  }

  const pkg = await TourPackage.findById(booking.packageId).lean();
  const unitPriceBdt = booking.amountBdt || pkg?.priceBdt || 0;
  const addOnKeys = Array.isArray(body.addOns) ? body.addOns.map(String) : [];
  const quote = priceQuote({ unitPriceBdt, guests: body.guests, addOnKeys });

  await Payment.updateMany({ bookingId: booking._id, status: "pending" }, { $set: { status: "cancelled", failureReason: "Superseded by a new checkout." } });

  const payment = await Payment.create({
    bookingId: booking._id,
    touristId: user.id,
    touristName: user.name,
    touristEmail: user.email || "",
    operatorUserId: booking.operatorUserId,
    packageId: booking.packageId,
    packageTitle: booking.packageTitle,
    city: pkg?.city || "",
    meetupName: pkg?.meetupName || "",
    tourDate,
    unitPriceBdt,
    method,
    transactionId: newTransactionId(),
    ...quote,
  });

  return ok({ payment: paymentView(payment), gatewayUrl: `/dashboard/checkout/gateway/${payment._id}` });
}

async function loadOwnPayment(user, paymentId) {
  if (!isId(paymentId)) return null;
  await connectDB();
  const payment = await Payment.findById(paymentId);
  if (!payment || String(payment.touristId) !== user.id) return null;
  return payment;
}

export async function getPayment(paymentId) {
  const { user, error } = await requireUser();
  if (error) return error;
  const payment = await loadOwnPayment(user, paymentId);
  if (!payment) return fail("Payment not found.", 404);
  const [invoice, ticket] = await Promise.all([
    Invoice.findOne({ paymentId: payment._id }).lean(),
    Ticket.findOne({ paymentId: payment._id }).lean(),
  ]);
  return ok({
    payment: paymentView(payment),
    invoiceId: invoice ? String(invoice._id) : null,
    ticketId: ticket ? String(ticket._id) : null,
  });
}

export async function processGateway(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const payment = await loadOwnPayment(user, body.paymentId);
  if (!payment) return fail("Payment not found.", 404);
  if (payment.status !== "pending") return fail("This checkout session has already been completed.", 409);

  let status;
  if (body.action === "cancel") {
    status = "cancelled";
  } else {
    const result = authorize(payment.method, body.details || {});
    if (result.hint) payment.payerHint = result.hint;
    if (!result.ok && /valid|expired|Enter/.test(result.reason)) {
      await payment.save();
      return fail(result.reason, 400);
    }
    status = result.ok ? "success" : "failed";
    payment.gatewayRef = result.gatewayRef || "";
    if (!result.ok) payment.failureReason = result.reason;
    await payment.save();
  }

  const params = {
    paymentId: String(payment._id),
    transactionId: payment.transactionId,
    status,
    amount: payment.totalBdt,
  };
  const query = new URLSearchParams({
    paymentId: params.paymentId,
    tran_id: params.transactionId,
    status,
    amount: String(params.amount),
    sig: signCallback(params),
  });
  return ok({ redirectUrl: `/dashboard/checkout/verify?${query.toString()}` });
}

async function issueDocuments(payment) {
  const existingInvoice = await Invoice.findOne({ paymentId: payment._id });
  const invoice =
    existingInvoice ||
    (await Invoice.create({
      invoiceNumber: `INV-${dhakaToday().replace(/-/g, "")}-${randomCode(3)}`,
      paymentId: payment._id,
      bookingId: payment.bookingId,
      touristId: payment.touristId,
      operatorUserId: payment.operatorUserId,
      customerName: payment.touristName,
      customerEmail: payment.touristEmail,
      packageTitle: payment.packageTitle,
      tourDate: payment.tourDate,
      lines: [
        { label: payment.packageTitle, qty: payment.guests, unitBdt: payment.unitPriceBdt, totalBdt: payment.subtotalBdt },
        ...payment.addOns.map((a) => ({ label: a.label, qty: a.qty, unitBdt: a.unitBdt, totalBdt: a.totalBdt })),
      ],
      feeBdt: payment.feeBdt,
      totalBdt: payment.totalBdt,
      method: payment.method,
      transactionId: payment.transactionId,
      issuedAt: payment.paidAt || new Date(),
    }));

  const existingTicket = await Ticket.findOne({ paymentId: payment._id });
  const ticket =
    existingTicket ||
    (await Ticket.create({
      ticketNumber: `TKT-${randomCode(4)}`,
      secret: randomCode(8),
      paymentId: payment._id,
      invoiceId: invoice._id,
      bookingId: payment.bookingId,
      touristId: payment.touristId,
      touristName: payment.touristName,
      operatorUserId: payment.operatorUserId,
      packageTitle: payment.packageTitle,
      city: payment.city,
      meetupName: payment.meetupName,
      tourDate: payment.tourDate,
      guests: payment.guests,
    }));
  return { invoice, ticket };
}

export async function verifyPayment(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const payment = await loadOwnPayment(user, body.paymentId);
  if (!payment) return fail("Payment not found.", 404);

  const status = String(body.status || "");
  const params = {
    paymentId: String(payment._id),
    transactionId: String(body.tranId || ""),
    status,
    amount: Number(body.amount),
  };
  if (
    params.transactionId !== payment.transactionId ||
    params.amount !== payment.totalBdt ||
    !verifyCallbackSignature(params, body.sig)
  ) {
    return fail("Payment verification failed: the gateway response could not be trusted.", 400);
  }

  if (payment.status === "paid") {
    const { invoice, ticket } = await issueDocuments(payment);
    return ok({ result: "paid", duplicate: true, paymentId: String(payment._id), invoiceId: String(invoice._id), ticketId: String(ticket._id) });
  }
  if (payment.status !== "pending") {
    return ok({ result: payment.status, duplicate: true, paymentId: String(payment._id) });
  }

  if (status === "success") {
    const booking = await TourBooking.findById(payment.bookingId);
    if (!booking || booking.paymentStatus === "paid") {
      payment.status = "failed";
      payment.failureReason = "Booking is no longer payable.";
      await payment.save();
      return ok({ result: "failed", paymentId: String(payment._id) });
    }
    payment.status = "paid";
    payment.paidAt = new Date();
    await payment.save();
    booking.paymentStatus = "paid";
    await booking.save();
    const { invoice, ticket } = await issueDocuments(payment);
    return ok({ result: "paid", paymentId: String(payment._id), invoiceId: String(invoice._id), ticketId: String(ticket._id) });
  }

  payment.status = status === "cancelled" ? "cancelled" : "failed";
  if (payment.status === "cancelled") payment.failureReason = "Checkout cancelled by tourist.";
  await payment.save();
  return ok({ result: payment.status, paymentId: String(payment._id) });
}

function canView(user, doc) {
  return String(doc.touristId) === user.id || String(doc.operatorUserId) === user.id;
}

export async function getInvoice(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!isId(id)) return fail("Invoice not found.", 404);
  await connectDB();
  const invoice = await Invoice.findById(id).lean();
  if (!invoice || !canView(user, invoice)) return fail("Invoice not found.", 404);
  const ticket = await Ticket.findOne({ paymentId: invoice.paymentId }).lean();
  return ok({
    invoice: {
      id: String(invoice._id),
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      customerEmail: invoice.customerEmail,
      packageTitle: invoice.packageTitle,
      tourDate: invoice.tourDate,
      lines: invoice.lines,
      feeBdt: invoice.feeBdt,
      totalBdt: invoice.totalBdt,
      method: invoice.method,
      transactionId: invoice.transactionId,
      issuedAt: invoice.issuedAt,
      bookingId: String(invoice.bookingId),
    },
    ticketId: ticket ? String(ticket._id) : null,
  });
}

export async function getTicket(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!isId(id)) return fail("Ticket not found.", 404);
  await connectDB();
  const ticket = await Ticket.findById(id).lean();
  if (!ticket || !canView(user, ticket)) return fail("Ticket not found.", 404);
  const isOwner = String(ticket.touristId) === user.id;
  return ok({
    ticket: {
      id: String(ticket._id),
      ticketNumber: ticket.ticketNumber,
      touristName: ticket.touristName,
      packageTitle: ticket.packageTitle,
      city: ticket.city,
      meetupName: ticket.meetupName,
      tourDate: ticket.tourDate,
      guests: ticket.guests,
      status: ticket.status,
      checkedInAt: ticket.checkedInAt || null,
      invoiceId: ticket.invoiceId ? String(ticket.invoiceId) : null,
      bookingId: String(ticket.bookingId),
    },
    qr: isOwner ? await qrDataUrl(ticketQrPayload(ticket)) : null,
  });
}

export async function listMyTravelDocs() {
  const { user, error } = await requireUser();
  if (error) return error;
  await connectDB();
  const filter = user.role === "guide" ? { operatorUserId: user.id } : { touristId: user.id };
  const [tickets, invoices, payments] = await Promise.all([
    Ticket.find(filter).sort({ tourDate: -1, createdAt: -1 }).limit(100).lean(),
    Invoice.find(filter).sort({ issuedAt: -1 }).limit(100).lean(),
    user.role === "guide" ? [] : Payment.find({ touristId: user.id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  return ok({
    role: user.role,
    tickets: tickets.map((t) => ({
      id: String(t._id),
      ticketNumber: t.ticketNumber,
      packageTitle: t.packageTitle,
      touristName: t.touristName,
      tourDate: t.tourDate,
      guests: t.guests,
      status: t.status,
      checkedInAt: t.checkedInAt || null,
      invoiceId: t.invoiceId ? String(t.invoiceId) : null,
    })),
    invoices: invoices.map((i) => ({
      id: String(i._id),
      invoiceNumber: i.invoiceNumber,
      packageTitle: i.packageTitle,
      customerName: i.customerName,
      totalBdt: i.totalBdt,
      issuedAt: i.issuedAt,
    })),
    payments: payments.map(paymentView),
  });
}

export async function checkInTicket(body) {
  const { user, error } = await requireRole("guide");
  if (error) return error;

  const parsed = parseTicketCode(body.code);
  if (!parsed) return ok({ result: "INVALID", reason: "Not a TourSync ticket code." });

  await connectDB();
  const ticket = await Ticket.findOne({ ticketNumber: parsed.ticketNumber });
  if (!ticket) return ok({ result: "INVALID", reason: "Ticket does not exist." });
  if (parsed.secret && parsed.secret !== ticket.secret) {
    return ok({ result: "INVALID", reason: "QR signature does not match this ticket." });
  }
  if (String(ticket.operatorUserId) !== user.id) {
    return ok({ result: "INVALID", reason: "This ticket belongs to another operator's tour." });
  }

  const payment = await Payment.findById(ticket.paymentId).lean();
  const summary = {
    ticketNumber: ticket.ticketNumber,
    touristName: ticket.touristName,
    packageTitle: ticket.packageTitle,
    tourDate: ticket.tourDate,
    guests: ticket.guests,
  };
  if (!payment || payment.status !== "paid") {
    return ok({ result: "INVALID", reason: "Payment for this ticket is not confirmed.", ticket: summary });
  }
  if (ticket.status === "used") {
    return ok({ result: "USED", reason: `Already checked in at ${ticket.checkedInAt?.toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}.`, ticket: summary });
  }
  const today = dhakaToday();
  if (ticket.tourDate !== today) {
    return ok({
      result: "INVALID",
      reason: ticket.tourDate < today ? `Ticket expired — tour date was ${ticket.tourDate}.` : `Ticket is valid on ${ticket.tourDate}, not today.`,
      ticket: summary,
    });
  }

  const updated = await Ticket.findOneAndUpdate(
    { _id: ticket._id, status: "active" },
    { $set: { status: "used", checkedInAt: new Date(), checkedInBy: user.name } },
    { new: true }
  );
  if (!updated) return ok({ result: "USED", reason: "Ticket was just checked in.", ticket: summary });
  return ok({ result: "VALID", reason: `Welcome ${ticket.touristName} · ${ticket.guests} guest${ticket.guests === 1 ? "" : "s"}.`, ticket: summary });
}