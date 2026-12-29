import { redirect } from "next/navigation";

export default async function TourResultsRedirect({ searchParams }) {
  const params = await searchParams;
  const city = params?.city ? `?city=${encodeURIComponent(params.city)}` : "";
  redirect(`/dashboard/tours${city}`);
}