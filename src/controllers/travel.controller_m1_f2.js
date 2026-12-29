import { normalizeCity } from "@/config/cities";
import { getHotelsForCity, getEmergencyForCity } from "@/services/places.service_m1_f2";
import { FLIGHTS_SEED } from "@/modules/module01/feature02-hotels-flights/data/travel.seed_m1_f2";
import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";

export async function listHotels(cityParam) {
  const { error } = await requireUser();
  if (error) return error;

  const city = normalizeCity(cityParam);
  if (!city) return fail("Please choose a supported destination city.", 400);

  const hotels = await getHotelsForCity(city);
  return ok({ city, hotels });
}

export async function listFlights(cityParam, dateParam) {
  const { error } = await requireUser();
  if (error) return error;

  const city = normalizeCity(cityParam);
  const date = String(dateParam || "");
  if (!city) return fail("Please choose a supported destination city.", 400);

  const flights = FLIGHTS_SEED.filter((flight) => flight.toCity === city).map(
    (flight, index) => ({
      id: `flight-${index}-${flight.code}`,
      ...flight,
      date: date || null,
    })
  );

  return ok({ city, date, flights });
}

export async function listEmergency(cityParam) {
  const { error } = await requireUser();
  if (error) return error;

  const city = normalizeCity(cityParam);
  if (!city) return fail("Please choose a supported destination city.", 400);

  const places = await getEmergencyForCity(city);
  return ok({ city, places });
}