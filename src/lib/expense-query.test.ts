import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { Aggregator, Query } from "mingo";
import "mingo/init/system";
import type { AuthUser } from "@/lib/auth";

// Mock the Expense model so getExpenseSummary can be tested without a DB.
vi.mock("@/models/Expense", () => ({
  default: { aggregate: vi.fn() },
}));

import {
  afterCursorFilter,
  buildExpenseFilter,
  decodeExpenseCursor,
  encodeExpenseCursor,
  expensePagination,
  getExpenseSummary,
  groupedExpensePagePipeline,
  parseExpensePageParams,
  parsePaidByParam,
  toCategorySpend,
  withoutCategoryFilter,
} from "@/lib/expense-query";
import { MAX_EXPENSE_PAGE, paidByFilter, payerSpendPipeline, visibleToUserFilter } from "@/lib/expense";
import { APPROVED_MATCH, withApproved } from "@/lib/approval";
import Expense from "@/models/Expense";

const USER_ID = "507f1f77bcf86cd799439011";
const OTHER_ID = "507f1f77bcf86cd799439012";
const CAT_A = "507f191e810c19729de860ea";
const CAT_B = "507f191e810c19729de860eb";
const DEP_A = "507f191e810c19729de860ec";
const DEP_B = "507f191e810c19729de860ed";

function makeUser(role: AuthUser["role"], _id = USER_ID): AuthUser {
  return { _id, email: "u@example.com", name: "U", role };
}

const ADMIN = makeUser("admin");

function params(qs: string): URLSearchParams {
  return new URLSearchParams(qs);
}

describe("buildExpenseFilter — role scoping", () => {
  const me = new mongoose.Types.ObjectId(USER_ID);

  it("scopes role 'user' to what they submitted and shared expenses they paid part of", () => {
    const filter = buildExpenseFilter(params(""), makeUser("user"));
    expect(filter).not.toHaveProperty("createdBy");
    expect(filter.$and).toEqual([visibleToUserFilter(me)]);
    expect(filter.$and).toEqual([
      { $or: [{ createdBy: me }, { paymentSource: "multiple", "payments.paidBy": me }] },
    ]);
  });

  it("role 'user' IGNORES any createdBy query param", () => {
    const filter = buildExpenseFilter(params(`createdBy=${OTHER_ID}`), makeUser("user"));
    expect(filter).not.toHaveProperty("createdBy");
    expect(filter.$and).toEqual([visibleToUserFilter(me)]);
  });

  it("role 'admin' honors a valid createdBy param", () => {
    const filter = buildExpenseFilter(params(`createdBy=${OTHER_ID}`), makeUser("admin"));
    expect(filter.createdBy).toBeInstanceOf(mongoose.Types.ObjectId);
    expect((filter.createdBy as mongoose.Types.ObjectId).toString()).toBe(OTHER_ID);
  });

  it("role 'master_admin' honors a valid createdBy param", () => {
    const filter = buildExpenseFilter(params(`createdBy=${OTHER_ID}`), makeUser("master_admin"));
    expect((filter.createdBy as mongoose.Types.ObjectId).toString()).toBe(OTHER_ID);
  });

  it("admin with no createdBy param has no createdBy key", () => {
    const filter = buildExpenseFilter(params(""), makeUser("admin"));
    expect(filter).not.toHaveProperty("createdBy");
  });

  it("admin ignores an invalid createdBy ObjectId", () => {
    const filter = buildExpenseFilter(params("createdBy=not-an-objectid"), makeUser("admin"));
    expect(filter).not.toHaveProperty("createdBy");
  });
});

describe("buildExpenseFilter — multi-select departments/categories", () => {
  it("single value -> direct equality (ObjectId)", () => {
    const filter = buildExpenseFilter(params(`category=${CAT_A}`), makeUser("admin"));
    expect(filter.category).toBeInstanceOf(mongoose.Types.ObjectId);
    expect((filter.category as mongoose.Types.ObjectId).toString()).toBe(CAT_A);
  });

  it("repeated params -> $in", () => {
    const filter = buildExpenseFilter(
      params(`category=${CAT_A}&category=${CAT_B}`),
      makeUser("admin")
    );
    const inClause = filter.category as { $in: mongoose.Types.ObjectId[] };
    expect(inClause.$in.map((o) => o.toString())).toEqual([CAT_A, CAT_B]);
  });

  it("comma-separated -> $in", () => {
    const filter = buildExpenseFilter(params(`category=${CAT_A},${CAT_B}`), makeUser("admin"));
    const inClause = filter.category as { $in: mongoose.Types.ObjectId[] };
    expect(inClause.$in.map((o) => o.toString())).toEqual([CAT_A, CAT_B]);
  });

  it("mixed repeated + comma -> $in", () => {
    const filter = buildExpenseFilter(
      params(`department=${DEP_A}&department=${DEP_B},${CAT_A}`),
      makeUser("admin")
    );
    const inClause = filter.department as { $in: mongoose.Types.ObjectId[] };
    expect(inClause.$in.map((o) => o.toString())).toEqual([DEP_A, DEP_B, CAT_A]);
  });

  it("dedupes duplicate ids", () => {
    const filter = buildExpenseFilter(
      params(`category=${CAT_A}&category=${CAT_A},${CAT_A}`),
      makeUser("admin")
    );
    // Only one unique id -> direct equality, not $in.
    expect(filter.category).toBeInstanceOf(mongoose.Types.ObjectId);
    expect((filter.category as mongoose.Types.ObjectId).toString()).toBe(CAT_A);
  });

  it("skips invalid ObjectIds within the list", () => {
    const filter = buildExpenseFilter(
      params(`category=bad,${CAT_A}&category=alsobad`),
      makeUser("admin")
    );
    expect(filter.category).toBeInstanceOf(mongoose.Types.ObjectId);
    expect((filter.category as mongoose.Types.ObjectId).toString()).toBe(CAT_A);
  });

  it("empty / all-invalid -> no filter key", () => {
    const filter = buildExpenseFilter(params("category=bad&department="), makeUser("admin"));
    expect(filter).not.toHaveProperty("category");
    expect(filter).not.toHaveProperty("department");
  });

  it("handles departments and categories independently", () => {
    const filter = buildExpenseFilter(
      params(`department=${DEP_A}&category=${CAT_A}&category=${CAT_B}`),
      makeUser("admin")
    );
    expect((filter.department as mongoose.Types.ObjectId).toString()).toBe(DEP_A);
    const cats = filter.category as { $in: mongoose.Types.ObjectId[] };
    expect(cats.$in.map((o) => o.toString())).toEqual([CAT_A, CAT_B]);
  });
});

describe("buildExpenseFilter — search", () => {
  it("builds a case-insensitive $or regex on title and description", () => {
    const filter = buildExpenseFilter(params("search=lunch"), makeUser("admin"));
    const or = filter.$or as Array<{ title?: RegExp; description?: RegExp }>;
    expect(or).toHaveLength(2);
    const title = or[0].title as RegExp;
    const desc = or[1].description as RegExp;
    expect(title).toBeInstanceOf(RegExp);
    expect(title.flags).toContain("i");
    expect(desc).toBeInstanceOf(RegExp);
    expect(title.test("LUNCH meeting")).toBe(true);
  });

  it("escapes regex special characters (literal match)", () => {
    const filter = buildExpenseFilter(params("search=a.b*c"), makeUser("admin"));
    const or = filter.$or as Array<{ title?: RegExp }>;
    const title = or[0].title as RegExp;
    // Special chars must be escaped in the source.
    expect(title.source).toContain("a\\.b\\*c");
    // And must NOT match the regex-interpreted form.
    expect(title.test("axbbbc")).toBe(false);
    // But matches the literal string.
    expect(title.test("a.b*c")).toBe(true);
  });

  it("trims whitespace-only search to no key", () => {
    const filter = buildExpenseFilter(params("search=%20%20"), makeUser("admin"));
    expect(filter).not.toHaveProperty("$or");
  });

  it("no search param -> no $or key", () => {
    const filter = buildExpenseFilter(params(""), makeUser("admin"));
    expect(filter).not.toHaveProperty("$or");
  });
});

describe("buildExpenseFilter — date boundaries", () => {
  it("from and to -> $gte start-of-day and $lte end-of-day (UTC)", () => {
    const filter = buildExpenseFilter(
      params("from=2024-01-15&to=2024-01-20"),
      makeUser("admin")
    );
    const date = filter.date as { $gte: Date; $lte: Date };
    expect(date.$gte.getUTCHours()).toBe(0);
    expect(date.$gte.getUTCMinutes()).toBe(0);
    expect(date.$gte.getUTCSeconds()).toBe(0);
    expect(date.$gte.getUTCMilliseconds()).toBe(0);
    expect(date.$gte.getUTCFullYear()).toBe(2024);
    expect(date.$gte.getUTCMonth()).toBe(0);
    expect(date.$gte.getUTCDate()).toBe(15);

    expect(date.$lte.getUTCHours()).toBe(23);
    expect(date.$lte.getUTCMinutes()).toBe(59);
    expect(date.$lte.getUTCSeconds()).toBe(59);
    expect(date.$lte.getUTCMilliseconds()).toBe(999);
    expect(date.$lte.getUTCDate()).toBe(20);
  });

  it("only from -> date has $gte but no $lte", () => {
    const filter = buildExpenseFilter(params("from=2024-01-15"), makeUser("admin"));
    const date = filter.date as { $gte?: Date; $lte?: Date };
    expect(date.$gte).toBeInstanceOf(Date);
    expect(date.$lte).toBeUndefined();
  });

  it("only to -> date has $lte but no $gte", () => {
    const filter = buildExpenseFilter(params("to=2024-01-20"), makeUser("admin"));
    const date = filter.date as { $gte?: Date; $lte?: Date };
    expect(date.$lte).toBeInstanceOf(Date);
    expect(date.$gte).toBeUndefined();
  });

  it("invalid date strings are ignored", () => {
    const filter = buildExpenseFilter(
      params("from=not-a-date&to=also-bad"),
      makeUser("admin")
    );
    expect(filter).not.toHaveProperty("date");
  });

  it("no date params -> no date key", () => {
    const filter = buildExpenseFilter(params(""), makeUser("admin"));
    expect(filter).not.toHaveProperty("date");
  });

  it("valid from + invalid to -> only $gte present", () => {
    const filter = buildExpenseFilter(
      params("from=2024-01-15&to=garbage"),
      makeUser("admin")
    );
    const date = filter.date as { $gte?: Date; $lte?: Date };
    expect(date.$gte).toBeInstanceOf(Date);
    expect(date.$lte).toBeUndefined();
  });
});

describe("buildExpenseFilter — combined", () => {
  it("merges role, multi-select, search and date into one filter", () => {
    const filter = buildExpenseFilter(
      params(`category=${CAT_A}&category=${CAT_B}&search=taxi&from=2024-02-01&to=2024-02-28`),
      makeUser("user")
    );
    expect(filter.$and).toEqual([visibleToUserFilter(new mongoose.Types.ObjectId(USER_ID))]);
    expect((filter.category as { $in: mongoose.Types.ObjectId[] }).$in).toHaveLength(2);
    expect(filter.$or).toBeDefined();
    expect(filter.date).toBeDefined();
  });
});

describe("getExpenseSummary", () => {
  beforeEach(() => {
    vi.mocked(Expense.aggregate).mockReset();
  });

  it("returns totals from the aggregate result", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([
      {
        _id: null,
        totalExpenses: 7,
        totalAmount: 1234.5,
        companyAmount: 1000,
        pocketAmount: 234.5,
        pendingCount: 2,
        pendingAmount: 300,
        rejectedCount: 1,
      },
    ] as never);
    const result = await getExpenseSummary({ foo: "bar" }, ADMIN);
    expect(result).toEqual({
      totalExpenses: 7,
      totalAmount: 1234.5,
      companyAmount: 1000,
      pocketAmount: 234.5,
      pendingCount: 2,
      pendingAmount: 300,
      rejectedCount: 1,
    });
  });

  it("passes the filter into the $match stage", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([
      { totalExpenses: 1, totalAmount: 10 },
    ] as never);
    const filter = { createdBy: "abc" };
    await getExpenseSummary(filter, ADMIN);
    const pipeline = vi.mocked(Expense.aggregate).mock.calls[0][0] as unknown as Array<Record<string, unknown>>;
    expect(pipeline[0]).toEqual({ $match: filter });
  });

  const ZERO_SUMMARY = {
    totalExpenses: 0,
    totalAmount: 0,
    companyAmount: 0,
    pocketAmount: 0,
    pendingCount: 0,
    pendingAmount: 0,
    rejectedCount: 0,
  };

  it("falls back to zeros when aggregate returns []", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([] as never);
    const result = await getExpenseSummary({}, ADMIN);
    expect(result).toEqual(ZERO_SUMMARY);
  });

  it("falls back to 0 for missing fields in the summary doc", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([{ _id: null }] as never);
    const result = await getExpenseSummary({}, ADMIN);
    expect(result).toEqual(ZERO_SUMMARY);
  });

  it("rounds the sums to the paisa (no floating-point residue)", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([
      {
        totalExpenses: 3,
        totalAmount: 0.1 + 0.2,
        companyAmount: 0.30000000000000004,
        pocketAmount: 1e-17,
        pendingCount: 1,
        pendingAmount: 0.7 + 0.1,
        rejectedCount: 0,
      },
    ] as never);
    expect(await getExpenseSummary({}, ADMIN)).toEqual({
      totalExpenses: 3,
      totalAmount: 0.3,
      companyAmount: 0.3,
      pocketAmount: 0,
      pendingCount: 1,
      pendingAmount: 0.8,
      rejectedCount: 0,
    });
  });

  it("splits the total into company and pocket, legacy documents included", async () => {
    const docs = [
      // Current documents carry the pocket share.
      { amount: 1000, amountInBaseCurrency: 1000, paymentSource: "split", pocketAmountInBaseCurrency: 400 },
      { amount: 10, amountInBaseCurrency: 900, paymentSource: "company", pocketAmountInBaseCurrency: 0 },
      // Legacy documents without it: company counts as company, anything else as pocket.
      { amount: 300, paymentSource: "company" },
      { amount: 200, amountInBaseCurrency: 200, paymentSource: "pocket" },
    ];
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) => Promise.resolve(new Aggregator(pipeline).run(docs))) as never
    );

    const result = await getExpenseSummary({}, ADMIN);

    expect(result).toEqual({ ...ZERO_SUMMARY, totalExpenses: 4, totalAmount: 2400, companyAmount: 1800, pocketAmount: 600 });
  });

  it("counts approved spend only and reports pending and rejected separately", async () => {
    const docs = [
      // Legacy (no status) and explicitly approved expenses are spend.
      { amount: 1000, amountInBaseCurrency: 1000, paymentSource: "pocket", pocketAmountInBaseCurrency: 1000 },
      { amount: 500, amountInBaseCurrency: 500, paymentSource: "company", pocketAmountInBaseCurrency: 0, approvalStatus: "approved" },
      { amount: 70, approvalStatus: null },
      // Awaiting an admin: reported apart, never in the totals.
      { amount: 200, amountInBaseCurrency: 200, paymentSource: "pocket", pocketAmountInBaseCurrency: 200, approvalStatus: "pending" },
      { amount: 1, amountInBaseCurrency: 90.5, paymentSource: "company", pocketAmountInBaseCurrency: 0, approvalStatus: "pending" },
      // Rejected: only counted.
      { amount: 4000, amountInBaseCurrency: 4000, paymentSource: "company", approvalStatus: "rejected" },
    ];
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) => Promise.resolve(new Aggregator(pipeline).run(docs))) as never
    );

    const result = await getExpenseSummary({}, ADMIN);

    expect(result).toEqual({
      totalExpenses: 3,
      totalAmount: 1570,
      companyAmount: 500,
      pocketAmount: 1070,
      pendingCount: 2,
      pendingAmount: 290.5,
      rejectedCount: 1,
    });
  });

  it("reports only what the approval filter keeps", async () => {
    const createdBy = new mongoose.Types.ObjectId(USER_ID);
    const docs = [
      { createdBy, amount: 100, amountInBaseCurrency: 100 },
      { createdBy, amount: 40, amountInBaseCurrency: 40, approvalStatus: "pending" },
      { createdBy, amount: 25, amountInBaseCurrency: 25, approvalStatus: "rejected" },
    ];
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) => Promise.resolve(new Aggregator(pipeline).run(docs))) as never
    );

    const pending = await getExpenseSummary(buildExpenseFilter(params("approval=pending"), makeUser("user")), makeUser("user"));
    expect(pending).toEqual({ ...ZERO_SUMMARY, pendingCount: 1, pendingAmount: 40 });

    const rejected = await getExpenseSummary(buildExpenseFilter(params("approval=rejected"), makeUser("user")), makeUser("user"));
    expect(rejected).toEqual({ ...ZERO_SUMMARY, rejectedCount: 1 });
  });
});

describe("buildExpenseFilter — paidBy", () => {
  it("lets an admin list the expenses credited to a payer", () => {
    const filter = buildExpenseFilter(params(`paidBy=${OTHER_ID}`), makeUser("admin"));
    expect(filter.$and).toEqual([paidByFilter(new mongoose.Types.ObjectId(OTHER_ID))]);
    expect(parsePaidByParam(params(`paidBy=${OTHER_ID}`), makeUser("master_admin"))?.toString()).toBe(OTHER_ID);
  });

  it("keeps the search $or alongside the payer filter", () => {
    const filter = buildExpenseFilter(params(`paidBy=${OTHER_ID}&search=lunch`), makeUser("admin"));
    expect(filter.$and).toHaveLength(1);
    expect(filter.$or).toEqual([{ title: /lunch/i }, { description: /lunch/i }]);
  });

  it("ignores paidBy for role user and for an invalid id", () => {
    // A user's own visibility is the only `$and` clause: no payer filter is added.
    expect(buildExpenseFilter(params(`paidBy=${OTHER_ID}`), makeUser("user")).$and).toEqual([
      visibleToUserFilter(new mongoose.Types.ObjectId(USER_ID)),
    ]);
    expect(parsePaidByParam(params(`paidBy=${OTHER_ID}`), makeUser("user"))).toBeNull();
    expect(buildExpenseFilter(params("paidBy=nope"), makeUser("admin"))).not.toHaveProperty("$and");
  });
});

describe("getExpenseSummary — payer share", () => {
  beforeEach(() => {
    vi.mocked(Expense.aggregate).mockReset();
  });

  it("adds the payer's own share when a payer is given", async () => {
    const payer = new mongoose.Types.ObjectId(OTHER_ID);
    vi.mocked(Expense.aggregate)
      .mockResolvedValueOnce([{ totalExpenses: 3, totalAmount: 900 }] as never)
      .mockResolvedValueOnce([{ _id: null, totalSpend: 250, pocketSpend: 200, companySpend: 50 }] as never);

    const filter = { $and: [paidByFilter(payer)] };
    const result = await getExpenseSummary(filter, ADMIN, payer);

    // The share is approved spend only, like the totals.
    expect(vi.mocked(Expense.aggregate).mock.calls[1][0]).toEqual(payerSpendPipeline(withApproved(filter), payer));
    expect(result).toEqual({
      totalExpenses: 3,
      totalAmount: 900,
      companyAmount: 0,
      pocketAmount: 0,
      pendingCount: 0,
      pendingAmount: 0,
      rejectedCount: 0,
      payerSpend: { totalSpend: 250, pocketSpend: 200, companySpend: 50 },
    });
  });

  it("leaves expenses awaiting approval or rejected out of the payer's share", async () => {
    const payer = new mongoose.Types.ObjectId(OTHER_ID);
    const submitter = new mongoose.Types.ObjectId(USER_ID);
    const shared = (approvalStatus?: string) => ({
      createdBy: submitter,
      amount: 300,
      amountInBaseCurrency: 300,
      paymentSource: "multiple",
      pocketAmountInBaseCurrency: 100,
      payments: [
        { paidBy: payer, amount: 100, amountInBaseCurrency: 100, source: "pocket" },
        { paidBy: submitter, amount: 200, amountInBaseCurrency: 200, source: "company" },
      ],
      ...(approvalStatus ? { approvalStatus } : {}),
    });
    const docs = [
      shared(), // legacy: counts
      { ...shared("approved") },
      { createdBy: payer, amount: 50, amountInBaseCurrency: 50, paymentSource: "company", pocketAmountInBaseCurrency: 0, approvalStatus: "approved" },
      shared("pending"),
      shared("rejected"),
      { createdBy: payer, amount: 999, amountInBaseCurrency: 999, approvalStatus: "pending" },
    ];
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) => Promise.resolve(new Aggregator(pipeline).run(docs))) as never
    );

    const result = await getExpenseSummary(buildExpenseFilter(params(`paidBy=${OTHER_ID}`), makeUser("admin")), ADMIN, payer);

    expect(result.payerSpend).toEqual({ totalSpend: 250, pocketSpend: 200, companySpend: 50 });
    expect(result).toEqual(
      expect.objectContaining({ totalExpenses: 3, totalAmount: 650, pendingCount: 2, pendingAmount: 1299, rejectedCount: 1 })
    );
  });

  it("reports a zero share when nothing is credited to the payer", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValueOnce([] as never).mockResolvedValueOnce([] as never);
    const result = await getExpenseSummary({}, ADMIN, new mongoose.Types.ObjectId(OTHER_ID));
    expect(result.payerSpend).toEqual({ totalSpend: 0, pocketSpend: 0, companySpend: 0 });
  });
});

describe("buildExpenseFilter — approval", () => {
  const legacy = { _id: "legacy", createdBy: new mongoose.Types.ObjectId(USER_ID) };
  const docs = [
    legacy,
    { _id: "approved", createdBy: new mongoose.Types.ObjectId(USER_ID), approvalStatus: "approved" },
    { _id: "pending", createdBy: new mongoose.Types.ObjectId(USER_ID), approvalStatus: "pending" },
    { _id: "rejected", createdBy: new mongoose.Types.ObjectId(USER_ID), approvalStatus: "rejected" },
    { _id: "others-pending", createdBy: new mongoose.Types.ObjectId(OTHER_ID), approvalStatus: "pending" },
  ];
  const listed = (qs: string, user: AuthUser) =>
    new Query(buildExpenseFilter(params(qs), user)).find(docs).all().map((doc) => doc._id);

  it("lists every status without the param, or with approval=all or an unknown value", () => {
    for (const qs of ["", "approval=all", "approval=bogus"]) {
      expect(buildExpenseFilter(params(qs), makeUser("admin"))).not.toHaveProperty("approvalStatus");
    }
    expect(listed("", makeUser("admin"))).toEqual(["legacy", "approved", "pending", "rejected", "others-pending"]);
  });

  it("approval=approved includes legacy expenses without a status", () => {
    const filter = buildExpenseFilter(params("approval=approved"), makeUser("admin"));
    expect(filter.approvalStatus).toEqual(APPROVED_MATCH.approvalStatus);
    expect(listed("approval=approved", makeUser("admin"))).toEqual(["legacy", "approved"]);
  });

  it("approval=pending and approval=rejected match that status only", () => {
    expect(buildExpenseFilter(params("approval=pending"), makeUser("admin")).approvalStatus).toBe("pending");
    expect(listed("approval=pending", makeUser("admin"))).toEqual(["pending", "others-pending"]);
    expect(listed("approval=rejected", makeUser("master_admin"))).toEqual(["rejected"]);
  });

  it("keeps a user to their own expenses whatever the status asked for", () => {
    expect(listed("approval=pending", makeUser("user"))).toEqual(["pending"]);
    expect(listed("", makeUser("user", OTHER_ID))).toEqual(["others-pending"]);
    expect(listed("approval=approved", makeUser("user", OTHER_ID))).toEqual([]);
  });
});

describe("buildExpenseFilter — trip", () => {
  const TRIP_ID = "507f191e810c19729de860ee";

  it("trip=<id> lists that trip's expenses (as an ObjectId)", () => {
    const filter = buildExpenseFilter(params(`trip=${TRIP_ID}`), makeUser("admin"));
    expect(filter.trip).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(String(filter.trip)).toBe(TRIP_ID);
  });

  it("trip=none lists expenses in no trip (null also matches legacy docs without the field)", () => {
    expect(buildExpenseFilter(params("trip=none"), makeUser("admin")).trip).toBeNull();
  });

  it("ignores an invalid trip id", () => {
    expect(buildExpenseFilter(params("trip=nope"), makeUser("admin"))).not.toHaveProperty("trip");
  });

  it("keeps a user to their own expenses (and shared ones they paid part of) inside a trip", () => {
    const filter = buildExpenseFilter(params(`trip=${TRIP_ID}`), makeUser("user"));
    expect(filter.$and).toEqual([visibleToUserFilter(new mongoose.Types.ObjectId(USER_ID))]);
    expect(String(filter.trip)).toBe(TRIP_ID);
  });
});

function runPipeline(pipeline: unknown[], docs: Record<string, unknown>[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Aggregator(pipeline as any[]).run(docs) as any[];
}

describe("groupedExpensePagePipeline", () => {
  const oid = () => new mongoose.Types.ObjectId();
  const goa = oid();
  const pune = oid();
  // Copies of the id, as distinct instances the way documents carry them.
  const same = (id: mongoose.Types.ObjectId) => new mongoose.Types.ObjectId(id.toString());

  function expense(day: string, trip: mongoose.Types.ObjectId | null | undefined, createdAt = day) {
    return {
      _id: oid(),
      date: new Date(`${day}T00:00:00.000Z`),
      createdAt: new Date(`${createdAt}T10:00:00.000Z`),
      createdBy: new mongoose.Types.ObjectId(USER_ID),
      ...(trip === undefined ? {} : { trip }),
    };
  }

  const goaFlight = expense("2026-01-01", goa);
  const goaHotel = expense("2026-01-05", same(goa));
  const puneCab = expense("2026-01-03", pune);
  const lunch = expense("2026-01-04", null);
  const taxi = expense("2026-01-02", null);
  const legacy = expense("2026-01-06", undefined);
  const docs = [goaFlight, goaHotel, puneCab, lunch, taxi, legacy];

  const ids = (item: { ids: unknown[] }) => item.ids.map(String).sort();

  it("collapses each trip's expenses into one item keyed by the trip id", () => {
    const [{ items, total }] = runPipeline(groupedExpensePagePipeline({}, null, 20), docs);

    expect(total).toEqual([{ count: 5 }]);
    const goaItem = items.find((item: { _id: unknown }) => String(item._id) === goa.toString());
    expect(ids(goaItem)).toEqual([goaFlight._id, goaHotel._id].map(String).sort());
    // Expenses in no trip (incl. legacy docs without the field) stay single items keyed by their own id.
    for (const single of [lunch, taxi, legacy]) {
      const item = items.find((entry: { _id: unknown }) => String(entry._id) === String(single._id));
      expect(item.ids.map(String)).toEqual([String(single._id)]);
    }
  });

  it("orders items by their latest expense date, newest first", () => {
    const [{ items }] = runPipeline(groupedExpensePagePipeline({}, null, 20), docs);

    expect(items.map((item: { _id: unknown }) => String(item._id))).toEqual(
      [legacy._id, goa, lunch._id, pune, taxi._id].map(String)
    );
  });

  it("breaks a date tie by the latest entry time", () => {
    const early = expense("2026-02-01", null, "2026-02-01");
    const late = expense("2026-02-01", oid(), "2026-02-03");
    const [{ items }] = runPipeline(groupedExpensePagePipeline({}, null, 20), [early, late]);

    expect(items.map((item: { ids: unknown[] }) => String(item.ids[0]))).toEqual(
      [late._id, early._id].map(String)
    );
  });

  it("fetches one item over the limit and counts all items", () => {
    const [{ items, total }] = runPipeline(groupedExpensePagePipeline({}, null, 2), docs);

    expect(items.map((item: { _id: unknown }) => String(item._id))).toEqual(
      [legacy._id, goa, lunch._id].map(String)
    );
    expect(total).toEqual([{ count: 5 }]);
  });

  it("continues strictly after the cursor item, without recounting all items", () => {
    // After the second item (Goa, whose latest expense is the 5 Jan hotel).
    const cursor = decodeExpenseCursor(encodeExpenseCursor({ ...goaHotel, _id: goa }))!;
    const pipeline = groupedExpensePagePipeline({}, cursor, 2);
    const [result] = runPipeline(pipeline, docs);

    expect(result.items.map((item: { _id: unknown }) => String(item._id))).toEqual(
      [lunch._id, pune, taxi._id].map(String)
    );
    // Only the first page reports a total, so later pages don't count.
    const facet = pipeline.find((stage) => "$facet" in stage) as { $facet: Record<string, unknown> };
    expect(Object.keys(facet.$facet)).toEqual(["items"]);
    expect(result).not.toHaveProperty("total");
  });

  it("doesn't skip an item when the one before the cursor was deleted", () => {
    const cursor = decodeExpenseCursor(encodeExpenseCursor({ ...goaHotel, _id: goa }))!;
    const remaining = docs.filter((doc) => doc !== legacy && doc !== goaFlight && doc !== goaHotel);
    const [{ items }] = runPipeline(groupedExpensePagePipeline({}, cursor, 20), remaining);

    expect(items.map((item: { _id: unknown }) => String(item._id))).toEqual(
      [lunch._id, pune, taxi._id].map(String)
    );
  });

  it("applies the filter before grouping", () => {
    const filter = buildExpenseFilter(params("trip=none"), makeUser("admin"));
    const [{ items, total }] = runPipeline(groupedExpensePagePipeline(filter, null, 20), docs);

    expect(items.map((item: { _id: unknown }) => String(item._id))).toEqual(
      [legacy._id, lunch._id, taxi._id].map(String)
    );
    expect(total).toEqual([{ count: 3 }]);
  });

  it("returns one document with no items when nothing matches", () => {
    const filter = buildExpenseFilter(params(""), makeUser("user", OTHER_ID));
    const result = runPipeline(groupedExpensePagePipeline(filter, null, 20), docs);

    expect(result).toHaveLength(1);
    expect(result[0].items).toEqual([]);
    // MongoDB's $count emits nothing for no input (mingo emits 0); readers treat both as 0.
    expect(result[0].total[0]?.count ?? 0).toBe(0);
  });
});

describe("expense cursors", () => {
  const id = new mongoose.Types.ObjectId();
  const date = new Date("2026-03-02T00:00:00.000Z");
  const createdAt = new Date("2026-03-02T09:30:00.000Z");

  it("round-trips the sort key of the last row as an opaque string", () => {
    const encoded = encodeExpenseCursor({ date, createdAt, _id: id });
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeExpenseCursor(encoded)).toEqual({ date, createdAt, id });
    expect(decodeExpenseCursor(encodeExpenseCursor({ date, _id: id }))).toEqual({ date, createdAt: null, id });
  });

  it("rejects anything this API didn't make", () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    expect(decodeExpenseCursor("not a cursor")).toBeNull();
    expect(decodeExpenseCursor(encode({ date }))).toBeNull();
    expect(decodeExpenseCursor(encode(["yesterday", null, String(id)]))).toBeNull();
    expect(decodeExpenseCursor(encode([date.toISOString(), 5, String(id)]))).toBeNull();
    expect(decodeExpenseCursor(encode([date.toISOString(), null, "abc"]))).toBeNull();
  });

  it("matches what sorts after the cursor: older days, earlier entries, then lower ids", () => {
    const cursor = { date, createdAt, id };
    const doc = (day: string, entered: string | null, docId = new mongoose.Types.ObjectId()) => ({
      _id: docId,
      date: new Date(`${day}T00:00:00.000Z`),
      ...(entered ? { createdAt: new Date(`${day}T${entered}:00.000Z`) } : {}),
    });
    const lowerId = new mongoose.Types.ObjectId("000000000000000000000001");
    const higherId = new mongoose.Types.ObjectId("ffffffffffffffffffffffff");
    const after = [doc("2026-03-01", "23:00"), doc("2026-03-02", "08:00"), doc("2026-03-02", null), doc("2026-03-02", "09:30", lowerId)];
    const before = [doc("2026-03-03", "01:00"), doc("2026-03-02", "10:00"), doc("2026-03-02", "09:30", higherId)];

    const matched = new Query(afterCursorFilter(cursor)).find([...after, ...before]).all();
    expect(matched.map((d) => String(d._id))).toEqual(after.map((d) => String(d._id)));
  });

  it("puts only lower ids of the same day after a cursor without an entry time", () => {
    const cursor = { date, createdAt: null, id };
    const lowerId = new mongoose.Types.ObjectId("000000000000000000000001");
    const docs = [
      { _id: lowerId, date },
      { _id: new mongoose.Types.ObjectId("ffffffffffffffffffffffff"), date },
      { _id: new mongoose.Types.ObjectId(), date, createdAt: new Date("2026-03-02T01:00:00.000Z") },
    ];

    const matched = new Query(afterCursorFilter(cursor)).find(docs).all();
    expect(matched.map((d) => String(d._id))).toEqual([String(lowerId)]);
  });
});

describe("parseExpensePageParams", () => {
  it("reads the limit and the cursor", () => {
    const cursor = encodeExpenseCursor({ date: new Date("2026-03-02"), _id: new mongoose.Types.ObjectId() });
    expect(parseExpensePageParams(params(`limit=25&cursor=${cursor}`))).toEqual({
      limit: 25,
      cursor: decodeExpenseCursor(cursor),
    });
  });

  it("falls back to the first page of 20 for a missing or invalid limit", () => {
    expect(parseExpensePageParams(params(""))).toEqual({ limit: 20, cursor: null });
    expect(parseExpensePageParams(params("limit=-3&cursor="))).toEqual({ limit: 20, cursor: null });
    expect(parseExpensePageParams(params("limit=2.5"))).toEqual({ limit: 20, cursor: null });
  });

  it("caps the limit at the largest page (the CSV export's)", () => {
    expect(MAX_EXPENSE_PAGE).toBe(10000);
    expect(parseExpensePageParams(params("limit=10000"))).toEqual({ limit: 10000, cursor: null });
    expect(parseExpensePageParams(params("limit=10001"))).toEqual({ limit: 10000, cursor: null });
    expect(parseExpensePageParams(params("limit=999999999"))).toEqual({ limit: 10000, cursor: null });
  });

  it("refuses a malformed cursor rather than starting over", () => {
    expect(parseExpensePageParams(params("cursor=nope"))).toBeNull();
  });
});

describe("expensePagination", () => {
  const row = (day: number) => ({
    _id: new mongoose.Types.ObjectId(),
    date: new Date(Date.UTC(2026, 0, day)),
    createdAt: new Date(Date.UTC(2026, 0, day, 9)),
  });

  it("drops the extra row and continues after the last row sent", () => {
    const rows = [row(5), row(4), row(3), row(2)];
    const { page, pagination } = expensePagination(rows, 3, 7);

    expect(page).toEqual(rows.slice(0, 3));
    expect(pagination).toEqual({ total: 7, hasMore: true, nextCursor: encodeExpenseCursor(rows[2]) });
  });

  it("has no next page when the rows fit the limit", () => {
    const rows = [row(5), row(4)];
    expect(expensePagination(rows, 3, 2)).toEqual({
      page: rows,
      pagination: { total: 2, hasMore: false, nextCursor: null },
    });
    expect(expensePagination([], 3, 0).pagination).toEqual({ total: 0, hasMore: false, nextCursor: null });
  });

  it("passes on a missing total (pages after a cursor aren't counted)", () => {
    const rows = [row(5), row(4)];
    expect(expensePagination(rows, 1, null).pagination).toEqual({
      total: null,
      hasMore: true,
      nextCursor: encodeExpenseCursor(rows[0]),
    });
  });
});

describe("withoutCategoryFilter", () => {
  it("drops only the category condition", () => {
    const filter = buildExpenseFilter(
      new URLSearchParams("category=507f1f77bcf86cd799439011&department=507f1f77bcf86cd799439012&search=cab"),
      { _id: new mongoose.Types.ObjectId(), role: "admin" } as AuthUser
    );
    expect(filter).toHaveProperty("category");
    const rest = withoutCategoryFilter(filter);
    expect(rest).not.toHaveProperty("category");
    const { category: _c, ...expected } = filter;
    expect(rest).toEqual(expected);
  });
});

describe("toCategorySpend", () => {
  it("adds up exactly to its own rounded total when stored amounts are finer than a paisa", () => {
    // Two older foreign-currency expenses stored unrounded: ₹833.333 each.
    const rows = [
      { _id: new mongoose.Types.ObjectId(), name: "Travel", amount: 833.333, count: 1 },
      { _id: new mongoose.Types.ObjectId(), name: "Meals", amount: 833.333, count: 1 },
    ];
    const spend = toCategorySpend(rows);
    expect(spend.map((row) => row.amount).reduce((a, b) => a + b, 0)).toBeCloseTo(1666.67, 10);
    expect(spend.map((row) => row.amount).sort()).toEqual([833.33, 833.34]);
  });

  it("leaves paisa-exact rows as they are, drops empty ones and sorts largest first", () => {
    const spend = toCategorySpend(
      [
        { _id: null, amount: 250.25, count: 1 },
        { _id: new mongoose.Types.ObjectId(), name: "Office", amount: 8500, count: 2 },
        { _id: new mongoose.Types.ObjectId(), name: "Empty", amount: 0, count: 1 },
        { _id: new mongoose.Types.ObjectId(), name: null, amount: 10, count: 1 },
      ]
    );
    expect(spend.map(({ name, amount }) => [name, amount])).toEqual([
      ["Office", 8500],
      ["Uncategorised", 250.25],
      ["Deleted category", 10],
    ]);
  });
});
