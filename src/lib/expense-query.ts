import mongoose from "mongoose";
import Expense from "@/models/Expense";
import type { AuthUser } from "./auth";
import { roundMoney } from "./asset";
import {
  APPROVED_MATCH,
  isApprovedExpr,
  isPendingExpr,
  isRejectedExpr,
  parseApprovalFilter,
  withApproved,
} from "./approval";
import {
  isAdminViewer,
  MAX_EXPENSE_PAGE,
  paidByFilter,
  payerShareExprs,
  payerSpendPipeline,
  visibleToUserFilter,
  wholeExpenseExprs,
} from "./expense";

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDateBoundary(value: string | null, endOfDay: boolean): Date | null {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  if (endOfDay) {
    date.setUTCHours(23, 59, 59, 999);
  } else {
    date.setUTCHours(0, 0, 0, 0);
  }

  return date;
}

function toObjectId(value: string | null): mongoose.Types.ObjectId | null {
  if (!value || !mongoose.isValidObjectId(value)) return null;
  return new mongoose.Types.ObjectId(value);
}

// Collects all valid ObjectIds for a param, supporting both repeated params
// (?category=a&category=b) and comma-separated values (?category=a,b).
function toObjectIds(searchParams: URLSearchParams, key: string): mongoose.Types.ObjectId[] {
  const ids: mongoose.Types.ObjectId[] = [];
  const seen = new Set<string>();

  for (const raw of searchParams.getAll(key)) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed) || !mongoose.isValidObjectId(trimmed)) continue;
      seen.add(trimmed);
      ids.push(new mongoose.Types.ObjectId(trimmed));
    }
  }

  return ids;
}

/**
 * The admin-only `paidBy` param: a person whose credited expenses to list,
 * matching how Spend by User attributes them. Ignored for role `user`.
 */
export function parsePaidByParam(
  searchParams: URLSearchParams,
  user: AuthUser
): mongoose.Types.ObjectId | null {
  if (user.role === "user") return null;
  return toObjectId(searchParams.get("paidBy"));
}

export function buildExpenseFilter(
  searchParams: URLSearchParams,
  user: AuthUser
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  // `$and` keeps these `$or`s apart from each other and from the search `$or` below.
  const and: Record<string, unknown>[] = [];

  if (user.role === "user") {
    // What they submitted, and shared expenses they paid part of.
    and.push(visibleToUserFilter(new mongoose.Types.ObjectId(user._id)));
  } else {
    const requestedCreatedBy = toObjectId(searchParams.get("createdBy"));
    if (requestedCreatedBy) {
      filter.createdBy = requestedCreatedBy;
    }
  }

  const paidBy = parsePaidByParam(searchParams, user);
  if (paidBy) and.push(paidByFilter(paidBy));
  if (and.length > 0) filter.$and = and;

  const departments = toObjectIds(searchParams, "department");
  const categories = toObjectIds(searchParams, "category");
  const search = searchParams.get("search")?.trim();
  const from = parseDateBoundary(searchParams.get("from"), false);
  const to = parseDateBoundary(searchParams.get("to"), true);

  if (departments.length === 1) filter.department = departments[0];
  else if (departments.length > 1) filter.department = { $in: departments };

  if (categories.length === 1) filter.category = categories[0];
  else if (categories.length > 1) filter.category = { $in: categories };

  // `trip=<id>` lists one trip's expenses; `trip=none` those in no trip.
  const tripParam = searchParams.get("trip");
  if (tripParam === "none") {
    filter.trip = null;
  } else {
    const trip = toObjectId(tripParam);
    if (trip) filter.trip = trip;
  }

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    filter.$or = [{ title: regex }, { description: regex }];
  }

  if (from || to) {
    filter.date = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lte: to } : {}),
    };
  }

  // `approval=pending|approved|rejected` narrows the list; absent or `all`
  // lists every status. Approved includes legacy documents without a status.
  const approval = parseApprovalFilter(searchParams.get("approval"));
  if (approval === "approved") {
    filter.approvalStatus = { ...APPROVED_MATCH.approvalStatus };
  } else if (approval) {
    filter.approvalStatus = approval;
  }

  return filter;
}

export interface PayerSpend {
  totalSpend: number;
  pocketSpend: number;
  companySpend: number;
}

/** Accumulator: `$sum` of `value` over the documents where `condition` holds. */
export function sumWhere(condition: unknown, value: unknown) {
  return { $sum: { $cond: [condition, value, 0] } };
}

/**
 * How `viewer` counts each expense, as `{ total, pocket, company }` aggregation
 * expressions in base currency: the whole expense for an admin, their own
 * share (`payerShareExprs`) for a `user`, so their totals match what Spend by
 * User credits them. Client-side counterpart: `viewerAmounts`. These ignore
 * approval: spend totals must also gate on `isApprovedExpr` / `APPROVED_MATCH`.
 */
export function spendExprs(viewer: Pick<AuthUser, "_id" | "role">) {
  return isAdminViewer(viewer)
    ? wholeExpenseExprs
    : payerShareExprs(new mongoose.Types.ObjectId(viewer._id));
}

/**
 * Pipeline counting the expenses matching `filter` and summing them as
 * `viewer` counts them (`spendExprs`), in one pass. The spend figures count
 * approved expenses only (legacy documents without a status included); what's
 * left out is reported as `pendingCount` / `pendingAmount` (awaiting an admin,
 * summed by the same viewer rule) and `rejectedCount`.
 */
export function expenseSummaryPipeline(
  filter: Record<string, unknown>,
  viewer: Pick<AuthUser, "_id" | "role">
) {
  const amounts = spendExprs(viewer);
  return [
    { $match: filter },
    {
      $group: {
        _id: null,
        totalExpenses: sumWhere(isApprovedExpr, 1),
        totalAmount: sumWhere(isApprovedExpr, amounts.total),
        // Company vs pocket, with the legacy fallbacks every aggregation uses.
        companyAmount: sumWhere(isApprovedExpr, amounts.company),
        pocketAmount: sumWhere(isApprovedExpr, amounts.pocket),
        pendingCount: sumWhere(isPendingExpr, 1),
        pendingAmount: sumWhere(isPendingExpr, amounts.total),
        rejectedCount: sumWhere(isRejectedExpr, 1),
      },
    },
  ];
}

/** One category's slice of the approved spend in a summary (`summary.byCategory`). */
export interface CategorySpend {
  /** `null` for expenses without a category. */
  categoryId: string | null;
  name: string;
  /** The viewer's share in base currency, rounded to the paisa. */
  amount: number;
  /** Approved expenses in the category. */
  count: number;
}

export const UNCATEGORISED_LABEL = "Uncategorised";
/** Name shown for a category id whose Category document no longer exists. */
export const DELETED_CATEGORY_LABEL = "Deleted category";
/** Mongoose's collection for the `Category` model (`src/models/Category.ts`). */
const CATEGORY_COLLECTION = "categories";

/**
 * `filter` without its category condition. The category split describes the spend behind every
 * other filter (dates, department, status, people, search), so picking a category to list doesn't
 * collapse the split to that one category.
 */
export function withoutCategoryFilter(filter: Record<string, unknown>): Record<string, unknown> {
  const { category: _category, ...rest } = filter;
  return rest;
}

/**
 * Pipeline splitting the approved expenses matching `filter` by category,
 * summed as `viewer` counts them (`spendExprs`), with each category's name.
 * `count` counts only expenses the viewer has a share in, so it matches the
 * amount. Rows are `{ _id: categoryId | null, amount, count, name? }`,
 * unrounded and unsorted: `getExpenseSummary` finishes them.
 */
export function expenseCategoryPipeline(
  filter: Record<string, unknown>,
  viewer: Pick<AuthUser, "_id" | "role">
) {
  const amounts = spendExprs(viewer);
  return [
    { $match: withApproved(filter) },
    {
      $group: {
        _id: "$category",
        amount: { $sum: amounts.total },
        count: { $sum: { $cond: [{ $ne: [amounts.total, 0] }, 1, 0] } },
      },
    },
    {
      $lookup: {
        from: CATEGORY_COLLECTION,
        localField: "_id",
        foreignField: "_id",
        as: "categoryDoc",
      },
    },
    { $project: { amount: 1, count: 1, name: { $arrayElemAt: ["$categoryDoc.name", 0] } } },
  ];
}

export interface CategoryRow {
  _id: unknown;
  amount?: number;
  count?: number;
  name?: string | null;
}

/**
 * Finishes rows from `expenseCategoryPipeline`: rounds them to the paisa so they add up exactly to
 * the rounded sum of the same rows, drops empty ones and sorts them largest first. Older documents
 * can hold base amounts finer than a paisa, so rounding each bucket alone could miss that total by a
 * paisa or two; the rounding remainder (never more than half a paisa per category) goes to the
 * largest bucket. The rows are one aggregation, so the split is always one snapshot.
 */
export function toCategorySpend(rows: CategoryRow[]): CategorySpend[] {
  const spend = rows.map((row) => ({
    categoryId: row._id == null ? null : String(row._id),
    name: row._id == null ? UNCATEGORISED_LABEL : row.name || DELETED_CATEGORY_LABEL,
    cents: Math.round(((row.amount ?? 0) + Number.EPSILON) * 100),
    raw: row.amount ?? 0,
    count: row.count ?? 0,
  }));
  const total = rows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const remainder = Math.round((total + Number.EPSILON) * 100) - spend.reduce((sum, row) => sum + row.cents, 0);
  if (remainder !== 0 && spend.length > 0) {
    const largest = spend.reduce((top, row) => (Math.abs(row.raw) > Math.abs(top.raw) ? row : top));
    largest.cents += remainder;
  }
  return spend
    .map(({ categoryId, name, cents, count }) => ({ categoryId, name, amount: cents / 100 + 0, count }))
    .filter((row) => row.amount !== 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

export interface ExpenseSummaryOptions {
  /** Also split the approved spend by category (`byCategory`), ignoring the category filter. */
  byCategory?: boolean;
}

/**
 * Count and totals of the expenses matching `filter`, in base currency and
 * rounded to the paisa. An admin gets whole expenses; a `user` their own share
 * of each (what Spend by User credits them). Spend counts approved expenses
 * only; pending ones are reported as `pendingCount` / `pendingAmount` (by the
 * same rule) and rejected ones as `rejectedCount`. With `paidBy` (admins),
 * also that person's approved share as `payerSpend`. With `byCategory`, also
 * the approved spend per category by the same viewer rule (`byCategory`,
 * largest first, categories that come to nothing for the viewer left out),
 * over every filter except the category one (`withoutCategoryFilter`), so it
 * adds up to `totalAmount` when no category is picked and still shows every
 * category when one is.
 */
export async function getExpenseSummary(
  filter: Record<string, unknown>,
  viewer: Pick<AuthUser, "_id" | "role">,
  paidBy: mongoose.Types.ObjectId | null = null,
  options: ExpenseSummaryOptions = {}
) {
  const [[summary], payerRows, categoryRows] = await Promise.all([
    Expense.aggregate(expenseSummaryPipeline(filter, viewer)),
    paidBy
      ? Expense.aggregate(payerSpendPipeline(withApproved(filter), paidBy))
      : Promise.resolve(null),
    options.byCategory
      ? (Expense.aggregate(expenseCategoryPipeline(withoutCategoryFilter(filter), viewer)) as Promise<CategoryRow[]>)
      : Promise.resolve(null),
  ]);

  const payerSpend: PayerSpend | null = payerRows
    ? {
        totalSpend: roundMoney(payerRows[0]?.totalSpend ?? 0),
        pocketSpend: roundMoney(payerRows[0]?.pocketSpend ?? 0),
        companySpend: roundMoney(payerRows[0]?.companySpend ?? 0),
      }
    : null;

  const totalAmount = roundMoney(summary?.totalAmount ?? 0);
  return {
    totalExpenses: summary?.totalExpenses ?? 0,
    totalAmount,
    companyAmount: roundMoney(summary?.companyAmount ?? 0),
    pocketAmount: roundMoney(summary?.pocketAmount ?? 0),
    pendingCount: summary?.pendingCount ?? 0,
    pendingAmount: roundMoney(summary?.pendingAmount ?? 0),
    rejectedCount: summary?.rejectedCount ?? 0,
    // With a payer filter: that person's own share, as Spend by User counts it.
    ...(payerSpend ? { payerSpend } : {}),
    ...(categoryRows ? { byCategory: toCategorySpend(categoryRows) } : {}),
  };
}

/**
 * Where a page of the expense list continues: the sort key of the last item
 * already sent. Both lists sort newest first by date, then entry time, then
 * id, which orders every item exactly; the next page starts strictly after
 * this key, so deleting loaded rows never makes it skip one.
 */
export interface ExpenseCursor {
  date: Date;
  /** `null` for documents without an entry time (they sort last within their day). */
  createdAt: Date | null;
  id: mongoose.Types.ObjectId;
}

/** The sort shared by the flat list (on expenses) and the grouped one (on items). */
export const EXPENSE_LIST_SORT = { date: -1, createdAt: -1, _id: -1 } as const;

/** The fields of an expense (or grouped item) its cursor is made from. */
interface CursorKey {
  /** Required on expenses; optional here only because lean query results don't type it. */
  date?: unknown;
  createdAt?: unknown;
  _id: unknown;
}

const OBJECT_ID = /^[0-9a-f]{24}$/i;

export function encodeExpenseCursor(key: CursorKey): string {
  const createdAt = key.createdAt ? new Date(key.createdAt as string | Date).toISOString() : null;
  const payload = [new Date(key.date as string | Date).toISOString(), createdAt, String(key._id)];
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

/** The cursor a client sent back, or `null` when it isn't one this API made. */
export function decodeExpenseCursor(value: string): ExpenseCursor | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) return null;
  const [date, createdAt, id] = parsed;
  if (typeof date !== "string" || (createdAt !== null && typeof createdAt !== "string")) return null;
  if (typeof id !== "string" || !OBJECT_ID.test(id)) return null;
  const cursor: ExpenseCursor = {
    date: new Date(date),
    createdAt: createdAt === null ? null : new Date(createdAt),
    id: new mongoose.Types.ObjectId(id),
  };
  const invalid = (d: Date | null) => d !== null && Number.isNaN(d.getTime());
  return invalid(cursor.date) || invalid(cursor.createdAt) ? null : cursor;
}

/**
 * Query for the expenses (or grouped items) sorting after `cursor` in
 * `EXPENSE_LIST_SORT` order. A missing entry time sorts lowest, and query
 * comparisons don't match across types, so it is matched explicitly.
 */
export function afterCursorFilter({ date, createdAt, id }: ExpenseCursor): Record<string, unknown> {
  return {
    $or: [
      { date: { $lt: date } },
      ...(createdAt ? [{ date, createdAt: { $lt: createdAt } }, { date, createdAt: null }] : []),
      { date, createdAt, _id: { $lt: id } },
    ],
  };
}

export interface ExpensePageParams {
  limit: number;
  /** Continue after this item; `null` for the first page. */
  cursor: ExpenseCursor | null;
}

/** A whole number of at least `min` from a query param, else null. */
function intParam(value: string | null, min: number): number | null {
  const parsed = value === null || value.trim() === "" ? NaN : Number(value);
  return Number.isInteger(parsed) && parsed >= min ? parsed : null;
}

/**
 * `limit` (default 20, at most `MAX_EXPENSE_PAGE`) and `cursor` of the expense
 * list. `null` when a cursor is given but malformed, so the caller can refuse
 * it rather than restart.
 */
export function parseExpensePageParams(searchParams: URLSearchParams): ExpensePageParams | null {
  const limit = Math.min(intParam(searchParams.get("limit"), 1) ?? 20, MAX_EXPENSE_PAGE);
  const rawCursor = searchParams.get("cursor");
  if (!rawCursor) return { limit, cursor: null };
  const cursor = decodeExpenseCursor(rawCursor);
  return cursor ? { limit, cursor } : null;
}

/**
 * The `pagination` block of the expense list. Pages are fetched one row over
 * `limit`, so `rows` may hold one more than is sent: that extra row only says
 * there is a next page. `nextCursor` (sent back as `cursor`) continues after
 * the last row sent. `total` counts items (a trip is one in the grouped list);
 * only the first page counts them, so it is `null` on pages after a cursor.
 */
export function expensePagination<T extends CursorKey>(rows: T[], limit: number, total: number | null) {
  const page = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = page[page.length - 1];
  return {
    page,
    pagination: {
      total,
      hasMore,
      nextCursor: hasMore && last ? encodeExpenseCursor(last) : null,
    },
  };
}

/**
 * Pipeline paginating the expenses matching `filter` as list *items*: every
 * trip's matching expenses form one item, every other expense is its own.
 * Items are ordered like the flat list (`EXPENSE_LIST_SORT`) by their latest
 * expense. Returns one document `{ items: [{ _id, ids, date, createdAt }],
 * total: [{ count }] }`: up to `limit + 1` items after `cursor` (the extra
 * one says there is a next page), and, on the first page only (no `cursor`),
 * the count of all items. `ids` are the
 * item's expense ids; a trip item's `_id` is the trip id, any other item's
 * the expense id, so a trip's expenses always share a page.
 */
export function groupedExpensePagePipeline(
  filter: Record<string, unknown>,
  cursor: ExpenseCursor | null,
  limit: number
) {
  return [
    { $match: filter },
    {
      $group: {
        // Missing or null `trip` falls back to the expense's own id.
        _id: { $ifNull: ["$trip", "$_id"] },
        date: { $max: "$date" },
        createdAt: { $max: "$createdAt" },
        ids: { $push: "$_id" },
      },
    },
    { $sort: EXPENSE_LIST_SORT },
    {
      $facet: {
        items: [
          ...(cursor ? [{ $match: afterCursorFilter(cursor) }] : []),
          { $limit: limit + 1 },
        ],
        // Only the first page reports a total, so later pages skip counting.
        ...(cursor ? {} : { total: [{ $count: "count" }] }),
      },
    },
  ];
}
