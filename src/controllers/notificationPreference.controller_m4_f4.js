import { connectDB } from "@/lib/db";
import { NotificationPreference } from "@/models/NotificationPreference_m4_f4";
import { requireUser } from "@/utils/requireAuth";
import { fail, ok } from "@/utils/http";

const DEFAULTS = {
  city: "Dhaka",
  enabled: true,
  weather: true,
  closure: true,
  browserNotifications: false,
};

function serialize(doc) {
  return {
    city: doc.city,
    enabled: doc.enabled,
    weather: doc.weather,
    closure: doc.closure,
    browserNotifications: doc.browserNotifications,
  };
}

export async function getNotificationPreferences() {
  const { user, error } = await requireUser();
  if (error) return error;

  await connectDB();
  const pref = await NotificationPreference.findOneAndUpdate(
    { userId: user.id },
    { $setOnInsert: { userId: user.id, ...DEFAULTS } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return ok({ preferences: serialize(pref) });
}

export async function updateNotificationPreferences(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const allowed = ["city", "enabled", "weather", "closure", "browserNotifications"];
  const update = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(body || {}, key)) update[key] = body[key];
  }
  if (!Object.keys(update).length) return fail("No notification preference changes were provided.", 400);

  if (Object.prototype.hasOwnProperty.call(update, "city") && !["Dhaka", "Chittagong"].includes(update.city)) {
    return fail("Choose Dhaka or Chittagong.", 400);
  }
  for (const key of ["enabled", "weather", "closure", "browserNotifications"]) {
    if (Object.prototype.hasOwnProperty.call(update, key) && typeof update[key] !== "boolean") {
      return fail(`${key} must be true or false.`, 400);
    }
  }

  await connectDB();
  const pref = await NotificationPreference.findOneAndUpdate(
    { userId: user.id },
    { $set: update, $setOnInsert: { userId: user.id, ...DEFAULTS } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();

  return ok({ preferences: serialize(pref) });
}
