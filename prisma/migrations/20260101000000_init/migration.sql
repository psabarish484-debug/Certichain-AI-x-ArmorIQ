-- CreateTable
CREATE TABLE "hold_requests" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "tool" TEXT NOT NULL,
    "mcp" TEXT NOT NULL DEFAULT 'certichain-mcp',
    "args" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "certificateId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "did" TEXT NOT NULL,
    "degree" TEXT NOT NULL,
    "credentialHash" TEXT NOT NULL,
    "documentHash" TEXT,
    "planHash" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "plannerMode" TEXT NOT NULL DEFAULT 'DETERMINISTIC',
    "plannerProvider" TEXT,
    "plannerModel" TEXT,
    "riskFlags" JSONB NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "mint" JSONB,
    "mintError" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "hold_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "holdId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "prevHash" TEXT,
    "hash" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "signatureMode" TEXT NOT NULL,
    "signer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hold_requests_status_createdAt_idx" ON "hold_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "hold_requests_credentialHash_idx" ON "hold_requests"("credentialHash");

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_holdId_sequence_key" ON "audit_events"("holdId", "sequence");

-- CreateIndex
CREATE INDEX "audit_events_holdId_createdAt_idx" ON "audit_events"("holdId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_events_type_idx" ON "audit_events"("type");

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_holdId_fkey" FOREIGN KEY ("holdId") REFERENCES "hold_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
