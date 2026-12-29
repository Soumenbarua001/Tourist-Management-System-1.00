import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { signToken, setAuthCookie, clearAuthCookie, getSessionUser } from "@/lib/auth";
import { User } from "@/models/User_model";
import { ok, fail } from "@/utils/http";

function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export async function loginUser(body) {
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return fail("Email and password are required.", 400);
  }

  await connectDB();
  const user = await User.findOne({ email });
  if (!user) return fail("Invalid email or password.", 401);

  const matched = await bcrypt.compare(password, user.passwordHash);
  if (!matched) return fail("Invalid email or password.", 401);

  const token = await signToken({
    sub: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  });
  await setAuthCookie(token);
  return ok({ user: publicUser(user) });
}

export async function registerUser(body) {
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const role = body.role === "guide" ? "guide" : "tourist";

  if (!name || !email || password.length < 6) {
    return fail("Name, email, and password (min 6 chars) are required.", 400);
  }

  await connectDB();
  const existing = await User.findOne({ email });
  if (existing) return fail("An account with this email already exists.", 409);

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, passwordHash, role });

  const token = await signToken({
    sub: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  });
  await setAuthCookie(token);
  return ok({ user: publicUser(user) });
}

export async function logoutUser() {
  await clearAuthCookie();
  return ok({ ok: true });
}

export async function currentUser() {
  const user = await getSessionUser();
  if (!user) return fail("Unauthorized", 401);
  return ok({ user });
}