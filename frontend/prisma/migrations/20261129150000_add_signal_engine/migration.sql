-- CreateTable (additive only)
CREATE TABLE IF NOT EXISTS "SignalEngineSignal" (
    "id"              TEXT NOT NULL,
    "symbol"          TEXT NOT NULL,
    "rule"            TEXT NOT NULL,
    "dir"             TEXT NOT NULL,
    "signalTime"      TIMESTAMP(3) NOT NULL,
    "entry"           DOUBLE PRECISION NOT NULL,
    "stop"            DOUBLE PRECISION NOT NULL,
    "target"          DOUBLE PRECISION NOT NULL,
    "rr"              DOUBLE PRECISION NOT NULL,
    "atr"             DOUBLE PRECISION NOT NULL,
    "status"          TEXT NOT NULL DEFAULT 'open',
    "filledAt"        TIMESTAMP(3),
    "closedAt"        TIMESTAMP(3),
    "resultR"         DOUBLE PRECISION,
    "resolvedThrough" TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SignalEngineSignal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SignalEngineSignal_symbol_rule_signalTime_key" ON "SignalEngineSignal"("symbol", "rule", "signalTime");
CREATE INDEX IF NOT EXISTS "SignalEngineSignal_status_idx" ON "SignalEngineSignal"("status");
CREATE INDEX IF NOT EXISTS "SignalEngineSignal_signalTime_idx" ON "SignalEngineSignal"("signalTime");

CREATE TABLE IF NOT EXISTS "SignalEngineScan" (
    "symbol"    TEXT NOT NULL,
    "hourKey"   TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SignalEngineScan_pkey" PRIMARY KEY ("symbol")
);
