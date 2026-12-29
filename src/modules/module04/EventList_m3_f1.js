"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Star,
  Ticket,
  Users,
} from "lucide-react";
import EmptyState from "@/modules/common/ui/EmptyState_ui";
import { eventTypeIcon, formatTaka } from "./eventTypeIcons_m3_f1";

const MAX_TICKETS = 10;

function Stars({ value, size = "h-4 w-4" }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={size} fill={n <= value ? "currentColor" : "none"} strokeWidth={1.8} />
      ))}
    </span>
  );
}

async function postJson(url, body, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function BookingPanel({ event, onBooked, onCancel }) {
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const max = Math.min(MAX_TICKETS, event.seatsLeft);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const { booking } = await postJson("/api/events/bookings", { eventId: event.id, quantity: qty });
      if (booking.paymentStatus !== "unpaid") {
        onBooked(booking);
        return;
      }
      // Paid event: seats are held, now send the traveler to bKash checkout.
      try {
        const { checkout } = await postJson("/api/events/payments/create", { bookingId: booking.id });
        if (checkout?.bkashURL) {
          window.location.assign(checkout.bkashURL);
          return;
        }
        onBooked(booking, "Could not open bKash. Use the Pay button to try again.");
      } catch (payError) {
        onBooked(booking, `${payError.message} Use the Pay button to try again.`);
      }
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-[var(--line)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-700">Tickets</span>
          <button
            type="button"
            aria-label="One fewer ticket"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            disabled={qty <= 1 || busy}
            className="tms-btn-secondary h-11 w-11 p-0"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="min-w-6 text-center text-lg font-bold" aria-live="polite">{qty}</span>
          <button
            type="button"
            aria-label="One more ticket"
            onClick={() => setQty((q) => Math.min(max, q + 1))}
            disabled={qty >= max || busy}
            className="tms-btn-secondary h-11 w-11 p-0"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <p className="text-[15px] text-slate-700">
          Total <strong className="text-slate-900">{formatTaka(event.feeBdt * qty)}</strong>
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="tms-btn-secondary">
            Cancel
          </button>
          <button type="button" onClick={confirm} disabled={busy} className="tms-btn-accent">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {event.feeBdt === 0 ? "Confirm registration" : "Confirm & pay with bKash"}
          </button>
        </div>
      </div>
      {error && <p className="tms-alert tms-alert-error mt-3 text-sm">{error}</p>}
    </div>
  );
}

function EventActions({ event, isOpen, onOpen, onPay, onCancelBooking, busy }) {
  const b = event.myBooking;
  if (b?.status === "confirmed") {
    return (
      <div className="flex flex-col items-end gap-1">
        <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700">
          <Check className="h-4 w-4" />
          {b.quantity} {b.quantity > 1 ? "tickets" : "ticket"} {event.feeBdt === 0 ? "registered" : "booked"}
        </span>
        <span className="text-xs text-slate-500">Ticket code {b.ticketCode}</span>
      </div>
    );
  }
  if (b?.status === "reserved") {
    return (
      <div className="flex flex-col items-end gap-2">
        <span className="tms-badge tms-badge-warning">{b.quantity} reserved · payment pending</span>
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => onCancelBooking(b)} className="tms-btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPay(b)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#e2136e] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c5105f] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            Pay {formatTaka(b.amountBdt)} with bKash
          </button>
        </div>
      </div>
    );
  }
  if (event.ended) return <span className="tms-badge">Event ended</span>;
  if (event.soldOut) {
    return (
      <span className="inline-flex items-center rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600">
        Sold out
      </span>
    );
  }
  if (isOpen) return null;
  return (
    <button type="button" onClick={onOpen} className="tms-btn-primary">
      <Ticket className="h-4 w-4" />
      {event.feeBdt === 0 ? "Register (free)" : "Book ticket"}
    </button>
  );
}

function ReviewsSection({ events, reviews, setReviews }) {
  const [eventId, setEventId] = useState(events[0]?.id || "");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const { review } = await postJson("/api/events/reviews", { eventId, rating, comment });
      setReviews((list) => [review, ...list.filter((r) => r.id !== review.id)]);
      setComment("");
      setNote({ type: "success", text: "Thanks! Your review is posted." });
    } catch (err) {
      setNote({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tms-surface rounded-2xl p-5 sm:p-6">
      <h2 className="text-xl font-bold tracking-tight text-slate-900">Reviews</h2>
      <p className="mt-1 text-sm text-slate-500">Tell other travelers how an event was.</p>

      {events.length > 0 && (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <div>
            <label htmlFor="review-event" className="tms-label">Event</label>
            <select id="review-event" value={eventId} onChange={(e) => setEventId(e.target.value)} className="tms-input">
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.name}</option>
              ))}
            </select>
          </div>
          <div role="group" aria-label="Rating" className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                aria-pressed={n === rating}
                onClick={() => setRating(n)}
                className={`rounded-lg p-1.5 transition ${n <= rating ? "text-amber-500" : "text-slate-300 hover:text-slate-400"}`}
              >
                <Star className="h-7 w-7" fill={n <= rating ? "currentColor" : "none"} strokeWidth={1.6} />
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="review-text" className="tms-label">Your review</label>
            <textarea
              id="review-text"
              rows={3}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="What did you enjoy? Any tips for the next visitor?"
              className="tms-input resize-y"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || !comment.trim()} className="tms-btn-primary">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Post review
            </button>
            {note && (
              <p className={`text-sm ${note.type === "error" ? "text-red-600" : "text-emerald-700"}`}>{note.text}</p>
            )}
          </div>
        </form>
      )}

      <div className="mt-5 flex flex-col gap-3">
        {reviews.length === 0 ? (
          <p className="text-sm text-slate-500">No reviews yet. Be the first to share how it was.</p>
        ) : (
          reviews.map((r) => (
            <article key={r.id} className="rounded-xl border border-[var(--line)] bg-slate-50/70 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">
                  {r.authorName}
                  {r.mine && " (you)"}{" "}
                  <span className="text-sm font-normal text-slate-500">on {r.eventName}</span>
                </p>
                <Stars value={r.rating} />
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{r.comment}</p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

/** Web 14 — event list with details, fees, ticket booking and reviews. */
export default function EventList_m3_f1({ initialEvents, initialReviews, types, allTypesLabel, initialType, location, city }) {
  const [events, setEvents] = useState(initialEvents);
  const [reviews, setReviews] = useState(initialReviews);
  const [filter, setFilter] = useState(initialType || allTypesLabel);
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const visible = useMemo(
    () => events.filter((e) => filter === allTypesLabel || e.type === filter),
    [events, filter, allTypesLabel]
  );

  function pickFilter(t) {
    setFilter(t);
    setOpenId(null);
    const url = new URL(window.location.href);
    if (t === allTypesLabel) url.searchParams.delete("type");
    else url.searchParams.set("type", t);
    window.history.replaceState(null, "", url.toString());
  }

  function updateEvent(id, patch) {
    setEvents((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }

  async function pay(event, booking) {
    setBusyId(event.id);
    setError("");
    try {
      const { checkout } = await postJson("/api/events/payments/create", { bookingId: booking.id });
      if (checkout?.bkashURL) window.location.assign(checkout.bkashURL);
    } catch (e) {
      setError(e.message);
      setBusyId(null);
    }
  }

  async function cancel(event, booking) {
    setBusyId(event.id);
    setError("");
    try {
      await postJson(`/api/events/bookings/${booking.id}`, null, "DELETE");
      updateEvent(event.id, { myBooking: null, seatsLeft: event.seatsLeft + booking.quantity, soldOut: false });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  }

  const countText = `${visible.length} ${visible.length === 1 ? "event" : "events"}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Filter by event type" className="flex flex-wrap gap-2">
          {[allTypesLabel, ...types].map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={filter === t}
              data-active={filter === t}
              onClick={() => pickFilter(t)}
              className="tms-chip"
            >
              {t === allTypesLabel ? "All" : t}
            </button>
          ))}
        </div>
        <p className="shrink-0 text-sm text-slate-500">{countText}</p>
      </div>

      {error && <p className="tms-alert tms-alert-error text-sm">{error}</p>}

      <div className="flex flex-col gap-4">
        {visible.length === 0 ? (
          <EmptyState
            icon={Ticket}
            title={`No ${filter === allTypesLabel ? "" : `${filter.toLowerCase()} `}events${location ? ` in ${location}` : ""} right now`}
            description="Try another type, or pick a different city, area or spot."
            action={
              city && city !== location ? (
                <Link href={`/dashboard/events/results?location=${encodeURIComponent(city)}`} className="tms-btn-secondary">
                  See all events in {city}
                </Link>
              ) : null
            }
          />
        ) : (
          visible.map((event) => {
            const Icon = eventTypeIcon(event.type);
            const isOpen = openId === event.id;
            return (
              <article key={event.id} className="tms-surface rounded-2xl p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tms-badge tms-badge-brand">
                        <Icon className="h-3.5 w-3.5" />
                        {event.type}
                      </span>
                      {event.atMatchedSpot && <span className="tms-badge tms-badge-info">At this spot</span>}
                      {event.rating && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                          <Star className="h-3.5 w-3.5 text-amber-500" fill="currentColor" />
                          {event.rating.avg} ({event.rating.count})
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-bold text-slate-900">{event.name}</h2>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" />{event.whenText}</span>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.mapQuery)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 hover:text-[var(--brand)] hover:underline"
                      >
                        <MapPin className="h-4 w-4" />
                        {[event.venue, event.area, event.city].filter(Boolean).join(", ")}
                      </a>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">{event.details}</p>
                    {!event.soldOut && !event.ended && (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Users className="h-3.5 w-3.5" />
                        {event.seatsLeft.toLocaleString("en-US")} seats left
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                    <p className="text-xs text-slate-500">Entry fee</p>
                    <p className="text-xl font-bold text-amber-700">{formatTaka(event.feeBdt)}</p>
                    <EventActions
                      event={event}
                      isOpen={isOpen}
                      busy={busyId === event.id}
                      onOpen={() => setOpenId(event.id)}
                      onPay={(b) => pay(event, b)}
                      onCancelBooking={(b) => cancel(event, b)}
                    />
                  </div>
                </div>
                {isOpen && !event.myBooking && (
                  <BookingPanel
                    event={event}
                    onCancel={() => setOpenId(null)}
                    onBooked={(booking, payError) => {
                      setOpenId(null);
                      setError(payError || "");
                      updateEvent(event.id, {
                        myBooking: booking,
                        seatsLeft: event.seatsLeft - booking.quantity,
                        soldOut: event.seatsLeft - booking.quantity <= 0,
                      });
                    }}
                  />
                )}
              </article>
            );
          })
        )}
      </div>

      <ReviewsSection events={events} reviews={reviews} setReviews={setReviews} />
    </div>
  );
}
