import { NextResponse } from "next/server";
import { getHoldDetail, rejectHold } from "@/lib/holds";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      actor?: string;
      note?: string;
    };
    await rejectHold({ id: params.id, actor: body.actor, note: body.note });
    return NextResponse.json(await getHoldDetail(params.id));
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
