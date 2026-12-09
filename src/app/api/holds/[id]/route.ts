import { NextResponse } from "next/server";
import { getHoldDetail } from "@/lib/holds";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const detail = await getHoldDetail(params.id);
    return NextResponse.json(detail);
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
