import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { verifyAuth, requireAdmin } from "@/lib/auth";
import { PayslipDocument } from "@/components/payslip/PayslipDocument";
import { parsePayslip, payslipFilename } from "@/lib/payslip";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const authResult = await verifyAuth(req);
  if (authResult instanceof NextResponse) return authResult;

  const adminCheck = requireAdmin(authResult);
  if (adminCheck) return adminCheck;

  try {
    const body = await req.json().catch(() => null);
    const parsed = parsePayslip(body);
    if (typeof parsed === "string") {
      return NextResponse.json({ error: parsed }, { status: 400 });
    }

    const buffer = await renderToBuffer(<PayslipDocument data={parsed} />);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${payslipFilename(parsed)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Payslip generation error:", err);
    const message = err instanceof Error ? err.message : "Failed to generate payslip";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
