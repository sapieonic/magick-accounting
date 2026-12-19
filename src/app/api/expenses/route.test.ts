import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { Aggregator, Query } from "mingo";
import "mingo/init/system";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { verifyAuth } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import Expense from "@/models/Expense";
import Currency from "@/models/Currency";
import Asset from "@/models/Asset";
import User from "@/models/User";
import Trip from "@/models/Trip";
import { encodeExpenseCursor } from "@/lib/expense-query";
import { createAssetsForExpense } from "@/lib/asset-server";

vi.mock("@/lib/auth", () => ({ verifyAuth: vi.fn() }));
vi.mock("@/lib/mongodb", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/mongodb-transaction", () => ({
  runInTransaction: vi.fn((work) => work(null, true)),
  sessionOptions: vi.fn(() => ({})),
}));
vi.mock("@/lib/asset-server", () => ({
  compensateAssetCreation: vi.fn(),
  createAssetsForExpense: vi.fn(),
  ensureAssetIndexes: vi.fn(),
}));
vi.mock("@/models/Expense", () => ({
  default: {
    create: vi.fn(),
    exists: vi.fn(),
    findById: vi.fn(),
    deleteOne: vi.fn(),
    aggregate: vi.fn(),
    find: vi.fn(),
    countDocuments: vi.fn(),
    updateMany: vi.fn(),
  },
}));
vi.mock("@/models/Currency", () => ({ default: { findById: vi.fn(), findOne: vi.fn() } }));
vi.mock("@/models/Asset", () => ({ default: { find: vi.fn(), aggregate: vi.fn() } }));
vi.mock("@/models/Trip", () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock("@/models/Category", () => ({ default: {} }));
vi.mock("@/models/Department", () => ({ default: {} }));
vi.mock("@/models/User", () => ({ default: { countDocuments: vi.fn() } }));

describe("POST /api/expenses payment split", () => {
  const expenseId = "66c1884c0853f8a76a4da111";

  function chain(result: unknown) {
    const query = {
      populate: vi.fn(() => query),
      sort: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(result),
    };
    return query;
  }

  function post(body: Record<string, unknown>) {
    return POST({
      json: async () => ({
        title: "Client dinner",
        amount: 100,
        currency: "usd-id",
        category: "category-id",
        department: "department-id",
        date: "2026-06-01",
        ...body,
      }),
    } as unknown as NextRequest);
  }

  function createdExpense() {
    return (vi.mocked(Expense.create).mock.calls[0][0] as unknown as Record<string, unknown>[])[0];
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(undefined);
    vi.mocked(verifyAuth).mockResolvedValue({
      _id: "user-id",
      email: "user@example.com",
      name: "User",
      role: "user",
    });
    vi.mocked(Currency.findById).mockReturnValue(chain({ _id: "usd-id", rateToBase: 83 }) as never);
    vi.mocked(Expense.create).mockResolvedValue([{ _id: expenseId }] as never);
    vi.mocked(Asset.find).mockReturnValue(chain([]) as never);
    vi.mocked(Expense.findById).mockReturnValue(chain({ _id: expenseId }) as never);
  });

  it("stores a split with its pocket share in base currency", async () => {
    const response = await post({ paymentSource: "split", pocketAmount: 40 });

    expect(response.status).toBe(201);
    expect(createdExpense()).toEqual(
      expect.objectContaining({
        amountInBaseCurrency: 8300,
        paymentSource: "split",
        pocketAmount: 40,
        pocketAmountInBaseCurrency: 3320,
      })
    );
  });

  it("defaults a missing payment source to pocket for the whole amount", async () => {
    const response = await post({});

    expect(response.status).toBe(201);
    expect(createdExpense()).toEqual(
      expect.objectContaining({
        paymentSource: "pocket",
        pocketAmount: 100,
        pocketAmountInBaseCurrency: 8300,
      })
    );
  });

  it("stores a zero pocket share for company-paid expenses", async () => {
    await post({ paymentSource: "company", pocketAmount: 40 });

    expect(createdExpense()).toEqual(
      expect.objectContaining({
        paymentSource: "company",
        pocketAmount: 0,
        pocketAmountInBaseCurrency: 0,
      })
    );
  });

  it("rejects a split pocket amount that is not less than the total", async () => {
    const response = await post({ paymentSource: "split", pocketAmount: 100 });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Pocket amount must be more than 0 and less than the total amount",
    });
    expect(Expense.create).not.toHaveBeenCalled();
  });

  describe("paid by several people", () => {
    const asha = "66c1884c0853f8a76a4da201";
    const ravi = "66c1884c0853f8a76a4da202";

    it("stores each payer's part with base amounts that add up to the total", async () => {
      vi.mocked(User.countDocuments).mockResolvedValue(2 as never);

      const response = await post({
        amount: 100,
        paymentSource: "multiple",
        payments: [
          { paidBy: asha, amount: 33.33, source: "pocket" },
          { paidBy: ravi, amount: 33.33, source: "company" },
          { paidBy: asha, amount: 33.34, source: "company" },
        ],
      });

      expect(response.status).toBe(201);
      expect(User.countDocuments).toHaveBeenCalledWith({ _id: { $in: [asha, ravi] } });
      expect(createdExpense()).toEqual(
        expect.objectContaining({
          amountInBaseCurrency: 8300,
          paymentSource: "multiple",
          pocketAmount: 33.33,
          pocketAmountInBaseCurrency: 2766.39,
          payments: [
            { paidBy: asha, amount: 33.33, source: "pocket", amountInBaseCurrency: 2766.39 },
            { paidBy: ravi, amount: 33.33, source: "company", amountInBaseCurrency: 2766.39 },
            { paidBy: asha, amount: 33.34, source: "company", amountInBaseCurrency: 2767.22 },
          ],
        })
      );
    });

    it("rejects payments that don't add up to the total", async () => {
      const response = await post({
        amount: 100,
        paymentSource: "multiple",
        payments: [
          { paidBy: asha, amount: 60, source: "pocket" },
          { paidBy: ravi, amount: 30, source: "pocket" },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Payments add up to 90.00 but the total amount is 100.00",
      });
      expect(Expense.create).not.toHaveBeenCalled();
    });

    it("rejects a payer who isn't a user", async () => {
      vi.mocked(User.countDocuments).mockResolvedValue(1 as never);

      const response = await post({
        amount: 100,
        paymentSource: "multiple",
        payments: [
          { paidBy: asha, amount: 50, source: "pocket" },
          { paidBy: ravi, amount: 50, source: "pocket" },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "A payer is not a user of this app" });
      expect(Expense.create).not.toHaveBeenCalled();
    });

    it("stores no payer list for other payment sources", async () => {
      await post({
        paymentSource: "pocket",
        payments: [{ paidBy: asha, amount: 100, source: "company" }],
      });

      expect(createdExpense()).toEqual(expect.objectContaining({ paymentSource: "pocket", payments: [] }));
      expect(User.countDocuments).not.toHaveBeenCalled();
    });
  });
});

describe("POST /api/expenses approval", () => {
  const expenseId = "66c1884c0853f8a76a4da111";
  const userId = "66c1884c0853f8a76a4da201";
  const adminId = "66c1884c0853f8a76a4da202";

  function chain(result: unknown) {
    const query = {
      populate: vi.fn(() => query),
      sort: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(result),
    };
    return query;
  }

  function post(body: Record<string, unknown> = {}) {
    return POST({
      json: async () => ({
        title: "Office chair",
        amount: 100,
        currency: "inr-id",
        category: "category-id",
        department: "department-id",
        date: "2026-11-01",
        ...body,
      }),
    } as unknown as NextRequest);
  }

  function createdExpense() {
    return (vi.mocked(Expense.create).mock.calls[0][0] as unknown as Record<string, unknown>[])[0];
  }

  function signInAs(role: "user" | "admin" | "master_admin") {
    vi.mocked(verifyAuth).mockResolvedValue({
      _id: role === "user" ? userId : adminId,
      email: `${role}@example.com`,
      name: role,
      role,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(undefined);
    vi.mocked(Currency.findById).mockReturnValue(chain({ _id: "inr-id", rateToBase: 1 }) as never);
    vi.mocked(Expense.create).mockResolvedValue([{ _id: expenseId }] as never);
    vi.mocked(Asset.find).mockReturnValue(chain([]) as never);
    vi.mocked(Expense.findById).mockReturnValue(chain({ _id: expenseId }) as never);
  });

  it("submits a user's expense for approval", async () => {
    signInAs("user");

    const response = await post();

    expect(response.status).toBe(201);
    expect(createdExpense()).toEqual(
      expect.objectContaining({
        createdBy: userId,
        source: "portal",
        approvalStatus: "pending",
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: null,
        approvalHistory: [{ action: "submitted", by: userId, at: expect.any(Date), note: null }],
      })
    );
  });

  it("approves an admin's own expense on creation", async () => {
    for (const role of ["admin", "master_admin"] as const) {
      vi.mocked(Expense.create).mockClear();
      signInAs(role);

      expect((await post()).status).toBe(201);
      const created = createdExpense();
      expect(created).toEqual(
        expect.objectContaining({
          approvalStatus: "approved",
          reviewedBy: adminId,
          reviewedAt: expect.any(Date),
          approvalHistory: [{ action: "auto_approved", by: adminId, at: created.reviewedAt, note: null }],
        })
      );
    }
  });

  it("refuses assets on a user's expense before writing anything", async () => {
    signInAs("user");

    const response = await post({ assets: [{ name: "Chair", allocatedAmount: 100 }] });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Assets can be registered once an admin approves this expense.",
    });
    expect(Expense.exists).not.toHaveBeenCalled();
    expect(Expense.create).not.toHaveBeenCalled();
    expect(createAssetsForExpense).not.toHaveBeenCalled();
  });

  it("lets a user send an empty asset list, and never creates assets for them", async () => {
    signInAs("user");

    expect((await post({ assets: [] })).status).toBe(201);
    expect(createAssetsForExpense).toHaveBeenCalledWith(expect.objectContaining({ rawAssets: [] }));
  });

  it("still creates an admin's assets with the expense", async () => {
    signInAs("admin");
    const assets = [{ name: "Chair", allocatedAmount: 100 }];

    expect((await post({ assets })).status).toBe(201);
    expect(createAssetsForExpense).toHaveBeenCalledWith(expect.objectContaining({ rawAssets: assets }));
  });
});

describe("POST /api/expenses trip", () => {
  const userId = "66c1884c0853f8a76a4da201";
  const tripId = "66c1884c0853f8a76a4da301";

  function chain(result: unknown) {
    const query = {
      populate: vi.fn(() => query),
      select: vi.fn(() => query),
      sort: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(result),
    };
    return query;
  }

  function post(body: Record<string, unknown>) {
    return POST({
      json: async () => ({
        title: "Flight to Goa",
        amount: 100,
        category: "category-id",
        department: "department-id",
        date: "2026-10-01",
        ...body,
      }),
    } as unknown as NextRequest);
  }

  function createdExpense() {
    return (vi.mocked(Expense.create).mock.calls[0][0] as unknown as Record<string, unknown>[])[0];
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(undefined as never);
    vi.mocked(verifyAuth).mockResolvedValue({
      _id: userId,
      email: "asha@example.com",
      name: "Asha",
      role: "user",
    });
    vi.mocked(Currency.findOne).mockReturnValue(chain({ _id: "inr-id", rateToBase: 1 }) as never);
    vi.mocked(Expense.create).mockResolvedValue([{ _id: "66c1884c0853f8a76a4da111" }] as never);
    vi.mocked(Asset.find).mockReturnValue(chain([]) as never);
    vi.mocked(Expense.findById).mockReturnValue(chain({ _id: "66c1884c0853f8a76a4da111" }) as never);
  });

  it("stores the trip and travel type for a traveler, and populates the trip name", async () => {
    vi.mocked(Trip.findById).mockReturnValue(
      chain({ travelers: [new mongoose.Types.ObjectId(userId)], createdBy: "someone" }) as never
    );

    const response = await post({ trip: tripId, travelType: "flight" });

    expect(response.status).toBe(201);
    expect(createdExpense()).toEqual(
      expect.objectContaining({ trip: new mongoose.Types.ObjectId(tripId), travelType: "flight" })
    );
    const populated = vi.mocked(Expense.findById).mock.results[0].value;
    expect(populated.populate).toHaveBeenCalledWith("trip", "name");
  });

  it("drops the travel type when the expense is in no trip", async () => {
    const response = await post({ trip: "", travelType: "cab" });

    expect(response.status).toBe(201);
    expect(createdExpense()).toEqual(expect.objectContaining({ trip: null, travelType: null }));
    expect(Trip.findById).not.toHaveBeenCalled();
  });

  it("defaults to no trip when none is sent", async () => {
    await post({});
    expect(createdExpense()).toEqual(expect.objectContaining({ trip: null, travelType: null }));
  });

  it("rejects a trip the user isn't on", async () => {
    vi.mocked(Trip.findById).mockReturnValue(
      chain({ travelers: [new mongoose.Types.ObjectId()], createdBy: new mongoose.Types.ObjectId() }) as never
    );

    const response = await post({ trip: tripId, travelType: "flight" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "You can only add expenses to trips you are on" });
    expect(Expense.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown travel type or trip", async () => {
    const badType = await post({ trip: tripId, travelType: "yacht" });
    expect(badType.status).toBe(400);
    expect(await badType.json()).toEqual({ error: "Travel type is invalid" });

    vi.mocked(Trip.findById).mockReturnValue(chain(null) as never);
    const missingTrip = await post({ trip: tripId });
    expect(await missingTrip.json()).toEqual({ error: "Trip is invalid" });
    expect(Expense.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/expenses", () => {
  const oid = () => new mongoose.Types.ObjectId();
  const goa = oid();
  const deletedTrip = oid();
  const asha = oid();

  function chain(result: unknown) {
    const query = {
      populate: vi.fn(() => query),
      select: vi.fn(() => query),
      sort: vi.fn(() => query),
      skip: vi.fn(() => query),
      limit: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(result),
    };
    return query;
  }

  function expense(title: string, day: string, trip: mongoose.Types.ObjectId | null, createdAt = "10:00") {
    return {
      _id: oid(),
      title,
      date: new Date(`${day}T00:00:00.000Z`),
      createdAt: new Date(`${day}T${createdAt}:00.000Z`),
      createdBy: asha,
      amount: 100,
      trip,
    };
  }

  // Goa's latest expense (5 Oct) puts the trip between the 6 Oct and 4 Oct singles.
  const hotel = expense("Hotel", "2026-10-05", goa);
  const flight = expense("Flight", "2026-09-01", goa);
  const cab = expense("Cab", "2026-10-05", goa, "08:00");
  const lunch = expense("Lunch", "2026-10-06", null);
  const books = expense("Books", "2026-10-04", null);
  const orphan = expense("Orphan", "2026-10-03", deletedTrip);
  const docs = [hotel, flight, cab, lunch, books, orphan];

  /** `Expense.find` over `source`, honouring sort and limit; unsorted, shuffled (as `$in` gives no order). */
  function findChain(filter: Record<string, unknown>, source = docs) {
    let cursor = new Query(filter).find(source);
    let sorted = false;
    const query = {
      populate: vi.fn(() => query),
      sort: vi.fn((spec: Record<string, 1 | -1>) => {
        cursor = cursor.sort(spec);
        sorted = true;
        return query;
      }),
      limit: vi.fn((n: number) => {
        cursor = cursor.limit(n);
        return query;
      }),
      lean: vi.fn(() => {
        const found = cursor.all();
        return Promise.resolve(sorted ? found : found.reverse());
      }),
    };
    return query;
  }

  function aggregateOver(source: Record<string, unknown>[]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((pipeline: any[]) =>
      Promise.resolve(new Aggregator(pipeline, { collectionResolver: () => [] }).run(source))) as never;
  }

  const titles = (body: { expenses: { title: string }[] }) => body.expenses.map((e) => e.title);

  function get(query: string) {
    return GET({ url: `http://localhost/api/expenses${query}` } as NextRequest);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(undefined as never);
    vi.mocked(verifyAuth).mockResolvedValue({
      _id: "66c1884c0853f8a76a4da203",
      email: "admin@example.com",
      name: "Admin",
      role: "admin",
    });
    vi.mocked(Expense.aggregate).mockImplementation(aggregateOver(docs));
    vi.mocked(Expense.find).mockImplementation(((filter: Record<string, unknown>) => findChain(filter)) as never);
    vi.mocked(Asset.aggregate).mockResolvedValue([{ _id: lunch._id, count: 1 }] as never);
    vi.mocked(Trip.find).mockReturnValue(
      chain([
        {
          _id: goa,
          name: "Goa offsite",
          destinations: ["Goa"],
          startDate: new Date("2026-10-04T00:00:00.000Z"),
          endDate: new Date("2026-10-06T00:00:00.000Z"),
          travelers: [{ _id: asha, name: "Asha", email: "asha@example.com" }],
        },
      ]) as never
    );
  });

  it("groups each trip into one item, oldest expense first inside it", async () => {
    const response = await get("?groupTrips=true&limit=3");
    const body = await response.json();

    expect(body.expenses.map((e: { title: string }) => e.title)).toEqual([
      "Lunch",
      "Flight",
      "Cab",
      "Hotel",
      "Books",
    ]);
    // Continues after Books, the third item.
    expect(body.pagination).toEqual({ total: 4, hasMore: true, nextCursor: encodeExpenseCursor(books) });
    expect(Object.keys(body.trips)).toEqual([String(goa)]);
    expect(body.trips[String(goa)]).toEqual(
      expect.objectContaining({
        name: "Goa offsite",
        startDate: "2026-10-04T00:00:00.000Z",
        travelers: [{ _id: String(asha), name: "Asha", email: "asha@example.com" }],
      })
    );
    expect(["upcoming", "ongoing", "completed"]).toContain(body.trips[String(goa)].status);
    expect(body.expenses[0].linkedAssetCount).toBe(1);
    expect(body.expenses[1].linkedAssetCount).toBe(0);
    const query = vi.mocked(Expense.find).mock.results[0].value;
    expect(query.populate).toHaveBeenCalledWith("trip", "name");
    expect(query.populate).toHaveBeenCalledWith("payments.paidBy", "name email");
    expect(Expense.countDocuments).not.toHaveBeenCalled();
  });

  it("shows a user the trips they're on, and others' trips only as plain rows", async () => {
    vi.mocked(verifyAuth).mockResolvedValue({
      _id: String(asha),
      email: "asha@example.com",
      name: "Asha",
      role: "user",
    });

    const onTrip = await (await get("?groupTrips=true&limit=3")).json();
    expect(Object.keys(onTrip.trips)).toEqual([String(goa)]);

    // Taken off the travelers (and not the creator): the cluster would link to
    // a trip page that refuses them, so the expenses come back as singles.
    vi.mocked(Trip.find).mockReturnValue(
      chain([
        {
          _id: goa,
          name: "Goa offsite",
          destinations: ["Goa"],
          startDate: new Date("2026-10-04T00:00:00.000Z"),
          endDate: new Date("2026-10-06T00:00:00.000Z"),
          travelers: [],
          createdBy: oid(),
        },
      ]) as never
    );
    const offTrip = await (await get("?groupTrips=true&limit=2")).json();
    expect(offTrip.trips).toEqual({});
    // Still one item, paged whole: two items are Lunch and all of Goa's rows.
    expect(titles(offTrip)).toEqual(["Lunch", "Flight", "Cab", "Hotel"]);
    expect(offTrip.pagination).toEqual({
      total: 4,
      hasMore: true,
      nextCursor: encodeExpenseCursor({ date: hotel.date, createdAt: hotel.createdAt, _id: goa }),
    });
    // The trip still exists, so its expenses are not unlinked.
    expect(Expense.updateMany).not.toHaveBeenCalled();
  });

  it("leaves a trip whose document is gone out of the trips map", async () => {
    vi.mocked(Trip.find).mockReturnValue(chain([]) as never);

    const body = await (await get(`?groupTrips=true&limit=3&cursor=${encodeExpenseCursor(books)}`)).json();

    expect(body.expenses.map((e: { title: string }) => e.title)).toEqual(["Orphan"]);
    expect(body.trips).toEqual({});
    expect((vi.mocked(Trip.find).mock.calls[0] as unknown[])[0]).toEqual({ _id: { $in: [deletedTrip] } });
    // Finishes the interrupted trip delete so the orphan stops being a trip item.
    expect(Expense.updateMany).toHaveBeenCalledWith(
      { trip: { $in: [deletedTrip] } },
      { $set: { trip: null, travelType: null } }
    );
  });

  it("continues a grouped page after the cursor, even once earlier items are deleted", async () => {
    const first = await (await get("?groupTrips=true&limit=2")).json();
    expect(titles(first)).toEqual(["Lunch", "Flight", "Cab", "Hotel"]);
    expect(first.pagination.hasMore).toBe(true);

    // Lunch and Goa's flight are deleted before the next page is asked for.
    vi.mocked(Expense.aggregate).mockImplementation(aggregateOver(docs.filter((d) => d !== lunch && d !== flight)));
    const next = await (await get(`?groupTrips=true&limit=2&cursor=${first.pagination.nextCursor}`)).json();

    expect(titles(next)).toEqual(["Books", "Orphan"]);
    // Only the first page counts the items; later pages don't recount them.
    expect(next.pagination).toEqual({ total: null, hasMore: false, nextCursor: null });
    const pipeline = vi.mocked(Expense.aggregate).mock.calls[1][0] as unknown as Record<string, unknown>[];
    const facet = pipeline.find((stage) => "$facet" in stage) as { $facet: Record<string, unknown> };
    expect(Object.keys(facet.$facet)).toEqual(["items"]);
  });

  it("continues a flat page after the cursor, even once earlier rows are deleted", async () => {
    vi.mocked(Expense.countDocuments).mockResolvedValue(6 as never);

    const first = await (await get("?limit=2")).json();
    expect(titles(first)).toEqual(["Lunch", "Hotel"]);
    expect(first.pagination).toEqual({ total: 6, hasMore: true, nextCursor: encodeExpenseCursor(hotel) });
    const query = vi.mocked(Expense.find).mock.results[0].value;
    expect(query.sort).toHaveBeenCalledWith({ date: -1, createdAt: -1, _id: -1 });
    expect(query.limit).toHaveBeenCalledWith(3);

    // Hotel is deleted: Cab (same day, entered earlier) still comes next.
    vi.mocked(Expense.find).mockImplementation(((filter: Record<string, unknown>) =>
      findChain(filter, docs.filter((d) => d !== hotel))) as never);
    const next = await (await get(`?limit=2&cursor=${first.pagination.nextCursor}`)).json();
    expect(titles(next)).toEqual(["Cab", "Books"]);
    // Only the first page counts; pages after a cursor don't recount.
    expect(next.pagination).toEqual({ total: null, hasMore: true, nextCursor: encodeExpenseCursor(books) });

    const last = await (await get(`?limit=2&cursor=${next.pagination.nextCursor}`)).json();
    expect(titles(last)).toEqual(["Orphan", "Flight"]);
    expect(last.pagination).toEqual({ total: null, hasMore: false, nextCursor: null });
    expect(Expense.countDocuments).toHaveBeenCalledTimes(1);
  });

  it("caps an oversized limit at the largest page", async () => {
    vi.mocked(Expense.countDocuments).mockResolvedValue(6 as never);

    await get("?limit=1000000");

    const query = vi.mocked(Expense.find).mock.results[0].value;
    expect(query.limit).toHaveBeenCalledWith(10001);
  });

  it("refuses a malformed cursor", async () => {
    const response = await get("?cursor=not-a-cursor");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Page cursor is invalid" });
    expect(Expense.find).not.toHaveBeenCalled();
  });

  it("handles a page with no matches", async () => {
    vi.mocked(Expense.aggregate).mockResolvedValue([{ items: [], total: [] }] as never);

    const body = await (await get("?groupTrips=true")).json();

    expect(body).toEqual({
      expenses: [],
      trips: {},
      pagination: { total: 0, hasMore: false, nextCursor: null },
    });
    expect(Expense.find).not.toHaveBeenCalled();
    expect(Trip.find).not.toHaveBeenCalled();
  });

  it("returns the company and pocket split with the summary", async () => {
    vi.mocked(Expense.countDocuments).mockResolvedValue(6 as never);
    // Hotel went on the company card and lunch was split; the rest (no pocket
    // fields, like legacy documents) count wholly as pocket.
    Object.assign(hotel, { paymentSource: "company", amountInBaseCurrency: 100, pocketAmountInBaseCurrency: 0 });
    Object.assign(lunch, { paymentSource: "split", amountInBaseCurrency: 100, pocketAmountInBaseCurrency: 30 });

    try {
      const flat = await (await get("?limit=20&includeSummary=true")).json();
      // Every document here predates approvals, so all of it is approved spend.
      expect(flat.summary).toEqual({
        totalExpenses: 6,
        totalAmount: 600,
        companyAmount: 170,
        pocketAmount: 430,
        pendingCount: 0,
        pendingAmount: 0,
        rejectedCount: 0,
        // None of these has a category.
        byCategory: [{ categoryId: null, name: "Uncategorised", amount: 600, count: 6 }],
      });

      const grouped = await (await get("?groupTrips=true&limit=3&includeSummary=true")).json();
      expect(grouped.summary).toEqual(flat.summary);
    } finally {
      for (const doc of [hotel, lunch]) {
        for (const key of ["paymentSource", "amountInBaseCurrency", "pocketAmountInBaseCurrency"]) {
          delete (doc as Record<string, unknown>)[key];
        }
      }
    }
  });

  it("keeps the flat list (now with the trip populated) by default", async () => {
    vi.mocked(Expense.countDocuments).mockResolvedValue(6 as never);

    const body = await (await get("?limit=20")).json();

    expect(body.expenses).toHaveLength(6);
    expect(body).not.toHaveProperty("trips");
    expect(body.pagination).toEqual({ total: 6, hasMore: false, nextCursor: null });
    const query = vi.mocked(Expense.find).mock.results[0].value;
    expect(query.sort).toHaveBeenCalledWith({ date: -1, createdAt: -1, _id: -1 });
    expect(query.populate).toHaveBeenCalledWith("trip", "name");
    expect(Expense.aggregate).not.toHaveBeenCalled();
  });
});

describe("GET /api/expenses with shared expenses", () => {
  const id = (hex: string) => new mongoose.Types.ObjectId(hex);
  const ASHA = "66c1884c0853f8a76a4da201";
  const RAVI = "66c1884c0853f8a76a4da202";
  const ADMIN = "66c1884c0853f8a76a4da203";
  const goa = id("66c1884c0853f8a76a4da301");

  let counter = 0;
  function stored(
    title: string,
    day: string,
    createdBy: string,
    base: number,
    paymentSource: "pocket" | "company" | "split" | "multiple",
    pocketBase: number,
    payments: { paidBy: string; amountInBaseCurrency: number; source: "pocket" | "company" }[] = [],
    trip: mongoose.Types.ObjectId | null = null
  ) {
    counter += 1;
    return {
      _id: id(`66c1884c0853f8a76a4d${(0x900 + counter).toString(16).padStart(4, "0")}`),
      title,
      date: new Date(`${day}T00:00:00.000Z`),
      createdAt: new Date(`${day}T10:00:00.000Z`),
      createdBy: id(createdBy),
      amount: base,
      amountInBaseCurrency: base,
      paymentSource,
      pocketAmountInBaseCurrency: pocketBase,
      payments: payments.map((entry) => ({ ...entry, paidBy: id(entry.paidBy), amount: entry.amountInBaseCurrency })),
      trip,
    };
  }

  // Asha's ₹10,000 bill: she paid ₹2,000, Ravi ₹8,000.
  const sharedBill = stored("Offsite venue", "2026-10-10", ASHA, 10000, "multiple", 10000, [
    { paidBy: ASHA, amountInBaseCurrency: 2000, source: "pocket" },
    { paidBy: RAVI, amountInBaseCurrency: 8000, source: "pocket" },
  ]);
  const ravisLicense = stored("Licence", "2026-10-11", RAVI, 500, "company", 0);
  // Split: ₹100.10 from her pocket, ₹150.15 on the company card.
  const ashasBooks = stored("Books", "2026-10-09", ASHA, 250.25, "split", 100.1);
  // In Goa, Asha's ₹3,000 dinner: she paid ₹1,000.50 on the company card, Ravi ₹1,999.50.
  const goaDinner = stored(
    "Goa dinner",
    "2026-10-05",
    ASHA,
    3000,
    "multiple",
    1999.5,
    [
      { paidBy: ASHA, amountInBaseCurrency: 1000.5, source: "company" },
      { paidBy: RAVI, amountInBaseCurrency: 1999.5, source: "pocket" },
    ],
    goa
  );
  const goaCab = stored("Goa cab", "2026-10-06", RAVI, 300.3, "pocket", 300.3, [], goa);
  const docs = [sharedBill, ravisLicense, ashasBooks, goaDinner, goaCab];

  // The venue and licence are Office, the Goa expenses Travel; Asha's books have no category.
  const OFFICE = id("66c1884c0853f8a76a4da401");
  const TRAVEL = id("66c1884c0853f8a76a4da402");
  const categories = [
    { _id: OFFICE, name: "Office" },
    { _id: TRAVEL, name: "Travel" },
  ];
  Object.assign(sharedBill, { category: OFFICE });
  Object.assign(ravisLicense, { category: OFFICE });
  Object.assign(goaDinner, { category: TRAVEL });
  Object.assign(goaCab, { category: TRAVEL });
  const resolveCollection = (name: string) => (name === "categories" ? categories : []);

  function chain(result: unknown) {
    const query = {
      populate: vi.fn(() => query),
      select: vi.fn(() => query),
      sort: vi.fn(() => query),
      limit: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(result),
    };
    return query;
  }

  function findChain(filter: Record<string, unknown>) {
    let cursor = new Query(filter).find(docs);
    const query = {
      populate: vi.fn(() => query),
      sort: vi.fn((spec: Record<string, 1 | -1>) => {
        cursor = cursor.sort(spec);
        return query;
      }),
      limit: vi.fn((n: number) => {
        cursor = cursor.limit(n);
        return query;
      }),
      lean: vi.fn(() => Promise.resolve(cursor.all())),
    };
    return query;
  }

  function signIn(_id: string, role: "admin" | "user") {
    vi.mocked(verifyAuth).mockResolvedValue({ _id, email: "x@example.com", name: "X", role });
  }

  async function get(query: string) {
    return (await GET({ url: `http://localhost/api/expenses${query}` } as NextRequest)).json();
  }

  const titles = (body: { expenses: { title: string }[] }) => body.expenses.map((e) => e.title);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(undefined as never);
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) =>
        Promise.resolve(new Aggregator(pipeline, { collectionResolver: resolveCollection }).run(docs))) as never
    );
    vi.mocked(Expense.find).mockImplementation(((filter: Record<string, unknown>) => findChain(filter)) as never);
    vi.mocked(Expense.countDocuments).mockImplementation(((filter: Record<string, unknown>) =>
      Promise.resolve(new Query(filter).find(docs).count())) as never);
    vi.mocked(Asset.aggregate).mockResolvedValue([] as never);
    vi.mocked(Trip.find).mockReturnValue(
      chain([
        {
          _id: goa,
          name: "Goa offsite",
          destinations: ["Goa"],
          startDate: new Date("2026-10-04T00:00:00.000Z"),
          endDate: new Date("2026-10-06T00:00:00.000Z"),
          travelers: [
            { _id: id(ASHA), name: "Asha", email: "asha@example.com" },
            { _id: id(RAVI), name: "Ravi", email: "ravi@example.com" },
          ],
          createdBy: id(ASHA),
        },
      ]) as never
    );
  });

  // All approved (legacy, no status): nothing awaits approval or was rejected.
  const NOTHING_PENDING = { pendingCount: 0, pendingAmount: 0, rejectedCount: 0 };

  // Ravi: ₹8,000 of Asha's bill + his ₹500 licence + ₹1,999.50 of the dinner + his ₹300.30 cab.
  const ravisSummary = {
    totalExpenses: 4,
    totalAmount: 10799.8,
    pocketAmount: 10299.8,
    companyAmount: 500,
    ...NOTHING_PENDING,
    // ₹8,000 + ₹500 Office; ₹1,999.50 + ₹300.30 Travel.
    byCategory: [
      { categoryId: String(OFFICE), name: "Office", amount: 8500, count: 2 },
      { categoryId: String(TRAVEL), name: "Travel", amount: 2299.8, count: 2 },
    ],
  };

  it("lists a payer the shared bills others submitted, and sums only their share", async () => {
    signIn(RAVI, "user");

    const flat = await get("?limit=20&includeSummary=true");
    expect(titles(flat)).toEqual(["Licence", "Offsite venue", "Goa cab", "Goa dinner"]);
    expect(flat.pagination).toEqual({ total: 4, hasMore: false, nextCursor: null });
    expect(flat.summary).toEqual(ravisSummary);

    const grouped = await get("?groupTrips=true&limit=20&includeSummary=true");
    // The trip is one item, its expenses oldest first.
    expect(titles(grouped)).toEqual(["Licence", "Offsite venue", "Goa dinner", "Goa cab"]);
    expect(Object.keys(grouped.trips)).toEqual([String(goa)]);
    expect(grouped.pagination).toEqual({ total: 3, hasMore: false, nextCursor: null });
    expect(grouped.summary).toEqual(ravisSummary);
  });

  it("gives the submitter of a shared bill only the part they paid", async () => {
    signIn(ASHA, "user");
    // ₹2,000 of her bill + her ₹250.25 books (₹100.10 pocket) + her ₹1,000.50 (company) of the dinner.
    const summary = {
      totalExpenses: 3,
      totalAmount: 3250.75,
      pocketAmount: 2100.1,
      companyAmount: 1150.65,
      ...NOTHING_PENDING,
      byCategory: [
        { categoryId: String(OFFICE), name: "Office", amount: 2000, count: 1 },
        { categoryId: String(TRAVEL), name: "Travel", amount: 1000.5, count: 1 },
        { categoryId: null, name: "Uncategorised", amount: 250.25, count: 1 },
      ],
    };

    const flat = await get("?limit=20&includeSummary=true");
    expect(titles(flat)).toEqual(["Offsite venue", "Books", "Goa dinner"]);
    expect(flat.summary).toEqual(summary);

    const grouped = await get("?groupTrips=true&limit=20&includeSummary=true");
    expect(titles(grouped)).toEqual(["Offsite venue", "Books", "Goa dinner"]);
    expect(grouped.summary).toEqual(summary);
  });

  it("ignores a user's paidBy, so they can't read someone else's share", async () => {
    signIn(RAVI, "user");

    const body = await get(`?limit=20&includeSummary=true&paidBy=${ASHA}`);

    expect(titles(body)).toEqual(["Licence", "Offsite venue", "Goa cab", "Goa dinner"]);
    expect(body.summary).toEqual(ravisSummary);
    expect(body.summary).not.toHaveProperty("payerSpend");
  });

  it("gives an admin whole expenses, and with paidBy the payer's own share too", async () => {
    signIn(ADMIN, "admin");

    const all = await get("?limit=20&includeSummary=true");
    expect(all.summary).toEqual({
      totalExpenses: 5,
      totalAmount: 14050.55,
      pocketAmount: 12399.9,
      companyAmount: 1650.65,
      ...NOTHING_PENDING,
      byCategory: [
        { categoryId: String(OFFICE), name: "Office", amount: 10500, count: 2 },
        { categoryId: String(TRAVEL), name: "Travel", amount: 3300.3, count: 2 },
        { categoryId: null, name: "Uncategorised", amount: 250.25, count: 1 },
      ],
    });

    // Ravi's credited expenses, whole, with his share as Spend by User counts it.
    const payerSummary = {
      totalExpenses: 4,
      totalAmount: 13800.3,
      pocketAmount: 12299.8,
      companyAmount: 1500.5,
      ...NOTHING_PENDING,
      // Whole expenses credited to Ravi; Asha's books aren't among them.
      byCategory: [
        { categoryId: String(OFFICE), name: "Office", amount: 10500, count: 2 },
        { categoryId: String(TRAVEL), name: "Travel", amount: 3300.3, count: 2 },
      ],
      payerSpend: { totalSpend: 10799.8, pocketSpend: 10299.8, companySpend: 500 },
    };
    const flat = await get(`?limit=20&includeSummary=true&paidBy=${RAVI}`);
    expect(titles(flat)).toEqual(["Licence", "Offsite venue", "Goa cab", "Goa dinner"]);
    expect(flat.summary).toEqual(payerSummary);

    const grouped = await get(`?groupTrips=true&limit=20&includeSummary=true&paidBy=${RAVI}`);
    expect(titles(grouped)).toEqual(["Licence", "Offsite venue", "Goa dinner", "Goa cab"]);
    expect(grouped.summary).toEqual(payerSummary);
  });

  it("skips the category split for lists that can hold no approved spend", async () => {
    signIn(ADMIN, "admin");

    // The approvals queue and the pending/rejected status filters: no split, not an empty one.
    expect((await get("?limit=20&includeSummary=true&approval=pending")).summary).not.toHaveProperty("byCategory");
    expect((await get("?limit=20&includeSummary=true&approval=rejected")).summary).not.toHaveProperty("byCategory");
    // Approved (or no status filter) keeps it.
    const approved = await get("?limit=20&includeSummary=true&approval=approved");
    expect(approved.summary.byCategory.map((row: { name: string }) => row.name)).toEqual(["Office", "Travel", "Uncategorised"]);
  });

  it("leaves a user's share of a shared bill awaiting approval out of their total, and reports it as pending", async () => {
    // Asha's ₹1,200.40 taxi, submitted for approval: Ravi paid ₹700.25 of it from pocket.
    const pendingTaxi = {
      ...stored("Airport taxi", "2026-10-12", ASHA, 1200.4, "multiple", 1200.4, [
        { paidBy: ASHA, amountInBaseCurrency: 500.15, source: "pocket" },
        { paidBy: RAVI, amountInBaseCurrency: 700.25, source: "pocket" },
      ]),
      approvalStatus: "pending",
      category: OFFICE,
    };
    // A rejected shared bill: counted, never summed.
    const rejectedLunch = {
      ...stored("Team lunch", "2026-10-13", ASHA, 900, "multiple", 900, [
        { paidBy: ASHA, amountInBaseCurrency: 450, source: "pocket" },
        { paidBy: RAVI, amountInBaseCurrency: 450, source: "pocket" },
      ]),
      approvalStatus: "rejected",
      category: OFFICE,
    };
    const withPending = [...docs, pendingTaxi, rejectedLunch];
    vi.mocked(Expense.aggregate).mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((pipeline: any[]) =>
        Promise.resolve(new Aggregator(pipeline, { collectionResolver: resolveCollection }).run(withPending))) as never
    );

    signIn(RAVI, "user");
    const ravi = await get("?groupTrips=true&limit=20&includeSummary=true");
    // His approved total is unchanged; his ₹700.25 share waits apart.
    expect(ravi.summary).toEqual({ ...ravisSummary, pendingCount: 1, pendingAmount: 700.25, rejectedCount: 1 });

    signIn(ASHA, "user");
    const asha = await get("?groupTrips=true&limit=20&includeSummary=true");
    expect(asha.summary).toEqual(
      expect.objectContaining({ totalAmount: 3250.75, pendingCount: 1, pendingAmount: 500.15, rejectedCount: 1 })
    );

    // An admin sees the whole bill awaiting approval.
    signIn(ADMIN, "admin");
    const admin = await get("?groupTrips=true&limit=20&includeSummary=true");
    expect(admin.summary).toEqual(
      expect.objectContaining({ totalAmount: 14050.55, pendingCount: 1, pendingAmount: 1200.4, rejectedCount: 1 })
    );
    // Neither the pending taxi nor the rejected lunch lands in Office.
    expect(admin.summary.byCategory[0]).toEqual({ categoryId: String(OFFICE), name: "Office", amount: 10500, count: 2 });
  });
});
