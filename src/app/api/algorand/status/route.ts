import { NextResponse } from "next/server";
import { probeAlgorand } from "@/lib/algorand";
import { getAlgorandSettings } from "@/lib/config";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({
      settings: {
        network: getAlgorandSettings().network,
        algodServer: getAlgorandSettings().algodServer,
        appId: getAlgorandSettings().appId,
        appAddress: getAlgorandSettings().appAddress,
        configured: getAlgorandSettings().configured,
      },
      probe: await probeAlgorand(),
    });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
