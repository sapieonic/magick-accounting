import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { POST } from "./route";
import { verifyAuth } from "@/lib/auth";

vi.mock("@/lib/auth", async () => {
  const { NextResponse } = await import("next/server");
  return {
    verifyAuth: vi.fn(),
    requireAdmin: (user: { role: string }) =>
      user.role === "admin" || user.role === "master_admin"
        ? null
        : NextResponse.json({ error: "Admin access required" }, { status: 403 }),
  };
});

const request = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest;

const validBody = {
  payeeType: "intern",
  payPeriod: "2026-11",
  payDate: "2026-11-30",
  company: { name: "MagickVoice LLP", address: "" },
  payee: { name: "Rahul Verma" },
  earnings: [{ label: "Stipend", amount: 20000 }],
  deductions: [],
};

describe("POST /api/payslips/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(verifyAuth).mockResolvedValue({ _id: "a1", email: "a@example.com", name: "Admin", role: "admin" } as never);
  });

  it("passes on an authentication failure", async () => {
    const { NextResponse } = await import("next/server");
    vi.mocked(verifyAuth).mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    const res = await POST(request(validBody));
    expect(res.status).toBe(401);
  });

  it("is admin only", async () => {
    vi.mocked(verifyAuth).mockResolvedValue({ _id: "u1", email: "u@example.com", name: "User", role: "user" } as never);
    const res = await POST(request(validBody));
    expect(res.status).toBe(403);
  });

  it("returns the parser's message as a 400", async () => {
    const res = await POST(request({ ...validBody, earnings: [] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Add at least one earning with an amount" });
  });

  it("rejects a body that is not JSON and over-long text", async () => {
    const bad = await POST({ json: async () => Promise.reject(new SyntaxError("bad json")) } as unknown as NextRequest);
    expect(bad.status).toBe(400);
    const long = await POST(request({ ...validBody, notes: "x".repeat(200_000) }));
    expect(long.status).toBe(400);
    expect(await long.json()).toEqual({ error: "Notes can be at most 500 characters" });
  });

  it("returns a PDF named after the payee and period", async () => {
    const res = await POST(request(validBody));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="stipend-slip-Rahul-Verma-2026-11.pdf"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});
