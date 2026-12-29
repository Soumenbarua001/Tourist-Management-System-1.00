import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { TripBudget } from "@/models/TripBudget_m2_f2";
import { Expense } from "@/models/Expense_m2_f2";
import { BudgetMember } from "@/models/BudgetMember_m2_f2";
import { TourPackage } from "@/models/TourPackage_m2_f1";
import { Spot } from "@/models/Spot_m1_f1";
import { ensureToursSeeded } from "@/modules/module02/feature01-tours/data/ensureSeed_m2_f1";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { getBdtRates } from "@/services/currency.service_m2_f2";
import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";
import { normalizeCity } from "@/config/cities";

const CATEGORIES = ["food", "transport", "stay", "tickets", "shopping", "other"];
const COSTS = {
  foodPerPersonDay: 900,
  transportPerPersonDay: 500,
  stayPerRoomNight: 2800,
  spotEntryPerPerson: 200,
  spotsPerDay: 3,
};

const round2 = (n) => Math.round(n * 100) / 100;

function settle(members, expenses) {
  if (members.length < 2) return [];
  const total = expenses.reduce((s, e) => s + e.amountBdt, 0);
  const share = total / members.length;
  const balances = members.map((m) => ({
    id: String(m._id),
    name: m.name,
    balance:
      expenses.filter((e) => String(e.paidByMemberId) === String(m._id)).reduce((s, e) => s + e.amountBdt, 0) - share,
  }));

  const debtors = balances.filter((b) => b.balance < -0.5).map((b) => ({ ...b, balance: -b.balance }));
  const creditors = balances.filter((b) => b.balance > 0.5);
  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].balance, creditors[j].balance);
    transfers.push({ from: debtors[i].name, to: creditors[j].name, amountBdt: Math.round(amount) });
    debtors[i].balance -= amount;
    creditors[j].balance -= amount;
    if (debtors[i].balance < 0.5) i += 1;
    if (creditors[j].balance < 0.5) j += 1;
  }
  return transfers;
}

async function summarizeBudget(budget) {
  const [expenses, members] = await Promise.all([
    Expense.find({ budgetId: budget._id }).sort({ spentOn: -1, createdAt: -1 }).lean(),
    BudgetMember.find({ budgetId: budget._id }).sort({ createdAt: 1 }).lean(),
  ]);
  const memberMap = Object.fromEntries(members.map((m) => [String(m._id), m.name]));
  const spent = expenses.reduce((sum, e) => sum + (e.amountBdt || 0), 0);
  const memberCount = Math.max(members.length, 1);
  const byCategory = CATEGORIES.map((c) => ({
    category: c,
    amountBdt: expenses.filter((e) => (CATEGORIES.includes(e.category) ? e.category : "other") === c).reduce((s, e) => s + e.amountBdt, 0),
  })).filter((c) => c.amountBdt > 0);

  return {
    budget: {
      id: String(budget._id),
      title: budget.title,
      totalBudgetBdt: budget.totalBudgetBdt,
      city: budget.city || "",
      days: budget.days || 1,
      estimatedBdt: budget.estimatedBdt || 0,
      estimateBreakdown: (budget.estimateBreakdown || []).map((b) => ({ label: b.label, amountBdt: b.amountBdt, detail: b.detail })),
    },
    expenses: expenses.map((e) => ({
      id: String(e._id),
      amountBdt: e.amountBdt,
      category: e.category,
      note: e.note,
      paidBy: e.paidByMemberId ? memberMap[String(e.paidByMemberId)] || null : null,
      spentOn: e.spentOn,
    })),
    members: members.map((m) => ({ id: String(m._id), name: m.name })),
    summary: {
      spentBdt: spent,
      remainingBdt: budget.totalBudgetBdt - spent,
      percentUsed: budget.totalBudgetBdt > 0 ? Math.round((spent / budget.totalBudgetBdt) * 100) : 0,
      dailyAllowanceBdt: Math.round(Math.max(budget.totalBudgetBdt - spent, 0) / Math.max(budget.days || 1, 1)),
      equalShareBdt: round2(spent / memberCount),
      memberCount,
      byCategory,
      settlements: settle(members, expenses),
    },
  };
}

async function loadOwnedBudget(userId, budgetId) {
  if (!mongoose.Types.ObjectId.isValid(budgetId)) return null;
  await connectDB();
  return TripBudget.findOne({ _id: budgetId, userId });
}

export async function listBudgets() {
  const { user, error } = await requireUser();
  if (error) return error;
  await connectDB();
  const budgets = await TripBudget.find({ userId: user.id }).sort({ updatedAt: -1 }).lean();
  return ok({
    budgets: budgets.map((b) => ({
      id: String(b._id),
      title: b.title,
      totalBudgetBdt: b.totalBudgetBdt,
      city: b.city || "",
      days: b.days || 1,
      estimatedBdt: b.estimatedBdt || 0,
    })),
  });
}

export async function createBudget(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const title = String(body.title || "").trim().slice(0, 80) || "My trip budget";
  const totalBudgetBdt = Number(body.totalBudgetBdt);
  const days = Math.round(Number(body.days) || 2);
  const city = normalizeCity(body.city) || "";

  if (!Number.isFinite(totalBudgetBdt) || totalBudgetBdt <= 0) return fail("Enter a total budget greater than 0.", 400);
  if (days < 1 || days > 60) return fail("Trip length must be between 1 and 60 days.", 400);

  await connectDB();
  const budget = await TripBudget.create({ userId: user.id, title, totalBudgetBdt, city, days, estimatedBdt: 0 });
  await BudgetMember.create({ budgetId: budget._id, name: user.name });
  return ok(await summarizeBudget(budget));
}

export async function getBudget(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  const budget = await loadOwnedBudget(user.id, id);
  if (!budget) return fail("Budget not found.", 404);
  return ok(await summarizeBudget(budget));
}

export async function updateBudget(id, body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const budget = await loadOwnedBudget(user.id, id);
  if (!budget) return fail("Budget not found.", 404);

  if (body.title !== undefined) budget.title = String(body.title).trim().slice(0, 80) || budget.title;
  if (body.totalBudgetBdt !== undefined) {
    const total = Number(body.totalBudgetBdt);
    if (!Number.isFinite(total) || total <= 0) return fail("Enter a total budget greater than 0.", 400);
    budget.totalBudgetBdt = total;
  }
  if (body.days !== undefined) {
    const days = Math.round(Number(body.days));
    if (!days || days < 1 || days > 60) return fail("Trip length must be between 1 and 60 days.", 400);
    budget.days = days;
  }
  if (body.city !== undefined) budget.city = normalizeCity(body.city) || "";
  await budget.save();
  return ok(await summarizeBudget(budget));
}

export async function deleteBudget(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  const budget = await loadOwnedBudget(user.id, id);
  if (!budget) return fail("Budget not found.", 404);
  await Promise.all([
    Expense.deleteMany({ budgetId: budget._id }),
    BudgetMember.deleteMany({ budgetId: budget._id }),
    budget.deleteOne(),
  ]);
  return ok({ deleted: true });
}

export async function addExpense(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const amountBdt = Number(body.amountBdt);
  const category = CATEGORIES.includes(body.category) ? body.category : "other";
  const note = String(body.note || "").trim().slice(0, 120);
  if (!Number.isFinite(amountBdt) || amountBdt <= 0) return fail("Enter a valid expense amount.", 400);

  const budget = await loadOwnedBudget(user.id, String(body.budgetId || ""));
  if (!budget) return fail("Budget not found.", 404);

  let paidByMemberId = null;
  if (body.paidByMemberId && mongoose.Types.ObjectId.isValid(body.paidByMemberId)) {
    const member = await BudgetMember.findOne({ _id: body.paidByMemberId, budgetId: budget._id }).lean();
    if (member) paidByMemberId = member._id;
  }

  const spentOn = body.spentOn ? new Date(body.spentOn) : new Date();
  await Expense.create({
    budgetId: budget._id,
    amountBdt,
    category,
    note,
    paidByMemberId,
    spentOn: Number.isNaN(spentOn.getTime()) ? new Date() : spentOn,
  });
  budget.markModified("updatedAt");
  await budget.save();
  return ok(await summarizeBudget(budget));
}

export async function deleteExpense(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Expense not found.", 404);
  await connectDB();
  const expense = await Expense.findById(id);
  if (!expense) return fail("Expense not found.", 404);
  const budget = await loadOwnedBudget(user.id, String(expense.budgetId));
  if (!budget) return fail("Expense not found.", 404);
  await expense.deleteOne();
  return ok(await summarizeBudget(budget));
}

export async function addMember(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const name = String(body.name || "").trim().slice(0, 40);
  if (!name) return fail("Member name is required.", 400);

  const budget = await loadOwnedBudget(user.id, String(body.budgetId || ""));
  if (!budget) return fail("Budget not found.", 404);
  const count = await BudgetMember.countDocuments({ budgetId: budget._id });
  if (count >= 20) return fail("A budget can have up to 20 members.", 400);

  await BudgetMember.create({ budgetId: budget._id, name });
  return ok(await summarizeBudget(budget));
}

export async function deleteMember(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Member not found.", 404);
  await connectDB();
  const member = await BudgetMember.findById(id);
  if (!member) return fail("Member not found.", 404);
  const budget = await loadOwnedBudget(user.id, String(member.budgetId));
  if (!budget) return fail("Member not found.", 404);
  const count = await BudgetMember.countDocuments({ budgetId: budget._id });
  if (count <= 1) return fail("A budget needs at least one member.", 400);
  await Expense.updateMany({ paidByMemberId: member._id }, { $set: { paidByMemberId: null } });
  await member.deleteOne();
  return ok(await summarizeBudget(budget));
}

export async function estimateBudget(body) {
  const { user, error } = await requireUser();
  if (error) return error;
  const budget = await loadOwnedBudget(user.id, String(body.budgetId || ""));
  if (!budget) return fail("Budget not found.", 404);

  await ensureSpotsSeeded();
  await ensureToursSeeded();

  const travelers = Math.max(await BudgetMember.countDocuments({ budgetId: budget._id }), 1);
  const days = budget.days || 1;
  const nights = Math.max(days - 1, 0);
  const rooms = Math.ceil(travelers / 2);
  const city = normalizeCity(budget.city);

  const spotCount = city ? await Spot.countDocuments({ city }) : 6;
  const visits = Math.min(spotCount, days * COSTS.spotsPerDay);
  const tours = city ? await TourPackage.find({ city }).lean() : [];
  const avgTour = tours.length ? Math.round(tours.reduce((s, t) => s + (t.priceBdt || 0), 0) / tours.length) : 2500;

  const breakdown = [
    { label: "Food", amountBdt: COSTS.foodPerPersonDay * travelers * days, detail: `৳${COSTS.foodPerPersonDay}/person/day` },
    { label: "Local transport", amountBdt: COSTS.transportPerPersonDay * travelers * days, detail: `৳${COSTS.transportPerPersonDay}/person/day` },
    { label: "Accommodation", amountBdt: COSTS.stayPerRoomNight * rooms * nights, detail: `${rooms} room × ${nights} night${nights === 1 ? "" : "s"}` },
    { label: "Spot entry fees", amountBdt: COSTS.spotEntryPerPerson * visits * travelers, detail: `${visits} spot${visits === 1 ? "" : "s"} × ${travelers}` },
    { label: "One guided tour", amountBdt: avgTour * travelers, detail: `Avg ${city || "city"} tour ৳${avgTour}` },
  ].filter((b) => b.amountBdt > 0);

  budget.estimateBreakdown = breakdown;
  budget.estimatedBdt = breakdown.reduce((s, b) => s + b.amountBdt, 0);
  await budget.save();
  return ok(await summarizeBudget(budget));
}

export async function getRates() {
  const { error } = await requireUser();
  if (error) return error;
  return ok(await getBdtRates());
}