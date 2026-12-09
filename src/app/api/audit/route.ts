import { NextResponse } from "next/server";
import { verifyAllChains, verifyAuditChain } from "@/lib/audit";
import { getStore } from "@/lib/store";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const holdId = url.searchParams.get("holdId");
    const store = getStore();

    if (holdId) {
      const events = await store.listAuditEvents(holdId);
      return NextResponse.json({
        holdId,
        events,
        verification: verifyAuditChain(holdId, events),
        store: store.kind,
      });
    }

    const overview = await verifyAllChains(store);
    return NextResponse.json({
      ...overview,
      store: store.kind,
    });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
