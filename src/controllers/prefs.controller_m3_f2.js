import { requireUser } from "@/utils/requireAuth";
import { ok, fail } from "@/utils/http";
import { getBdtRates } from "@/services/currency.service_m2_f2";
import { translateText } from "@/services/translate.service_m3_f2";

const BANGLA = /[\u0980-\u09FF]/;

export async function translateForUser(body) {
  const { error } = await requireUser();
  if (error) return error;
  const text = String(body?.text || "").trim();
  const to = body?.to === "en" ? "en" : "bn";
  if (!text) return fail("Nothing to translate.", 400);
  if (text.length > 2000) return fail("Text is too long to translate (max 2000 characters).", 400);
  const from = BANGLA.test(text) ? "bn" : "en";
  if (from === to) return ok({ translated: text, from, to });
  try {
    return ok({ translated: await translateText(text, from, to), from, to });
  } catch (e) {
    return fail(e.message || "Translation failed. Try again later.", 502);
  }
}

export async function getCurrencyRates() {
  return ok(await getBdtRates());
}