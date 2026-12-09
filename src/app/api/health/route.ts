import { NextResponse } from "next/server";
import { getCapabilities } from "@/lib/config";
import { probeAlgorand } from "@/lib/algorand";
import { getQueueStats } from "@/lib/holds";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const deep = url.searchParams.get("deep") === "1";
  const capabilities = getCapabilities();

  let queue: Record<string, number> | null = null;
  let databaseReachable: boolean | null = null;
  let databaseError: string | null = null;
  try {
    queue = await getQueueStats();
    databaseReachable = true;
  } catch (err) {
    databaseReachable = false;
    databaseError = err instanceof Error ? err.message : String(err);
  }

  let algorandProbe: Record<string, unknown> | null = null;
  if (deep) {
    try {
      algorandProbe = await probeAlgorand();
    } catch (err) {
      algorandProbe = {
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return NextResponse.json({
    ok: databaseError === null,
    capabilities,
    database: {
      ...capabilities.database,
      reachable: databaseReachable,
      error: databaseError,
    },
    queue,
    algorandProbe,
  });
}

export async function POST() {
  try {
    return NextResponse.json({ probe: await probeAlgorand() });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
