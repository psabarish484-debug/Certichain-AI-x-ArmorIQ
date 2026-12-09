import { NextResponse } from "next/server";
import { approveHold, getHoldDetail } from "@/lib/holds";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      actor?: string;
      note?: string;
      recipient?: string;
    };

    const result = await approveHold({
      id: params.id,
      actor: body.actor,
      note: body.note,
      recipient: body.recipient,
    });

    const detail = await getHoldDetail(params.id);
    return NextResponse.json(
      {
        ...detail,
        mintError: result.mintError,
      },
      { status: result.mintError ? 502 : 200 }
    );
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
