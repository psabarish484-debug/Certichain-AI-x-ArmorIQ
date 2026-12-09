import { NextResponse } from "next/server";
import { getQueueStats, listHolds } from "@/lib/holds";
import { getCapabilities } from "@/lib/config";
import { errorResponse } from "@/lib/errors";
import type { HoldStatus } from "@/lib/store/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES: Array<HoldStatus | "ALL"> = [
  "ALL",
  "PENDING",
  "APPROVED",
  "MINTED",
  "REJECTED",
  "FAILED",
];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const statusParam = (url.searchParams.get("status") ?? "ALL").toUpperCase();
    const status = STATUSES.includes(statusParam as HoldStatus | "ALL")
      ? (statusParam as HoldStatus | "ALL")
      : "ALL";
    const limit = Math.min(
      Math.max(Number(url.searchParams.get("limit") ?? 100), 1),
      250
    );
    const offset = Math.max(Number(url.searchParams.get("offset") ?? 0), 0);

    const [holds, stats] = await Promise.all([
      listHolds({ status, limit, offset }),
      getQueueStats(),
    ]);

    return NextResponse.json({
      holds: holds.map((hold) => ({
        ...hold,
        // Do not echo the full untrusted document/prompt in list views.
        prompt: hold.prompt.slice(0, 400),
      })),
      stats,
      store: getCapabilities().database,
      filter: { status, limit, offset },
    });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
