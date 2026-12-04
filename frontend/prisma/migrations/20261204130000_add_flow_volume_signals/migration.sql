-- Crypto Flow volume signals: recorded signals and their 1 h / 4 h / 24 h outcomes. Additive only (new table, no change to existing ones).
CREATE TABLE IF NOT EXISTS "flow_volume_signals" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dir" INTEGER NOT NULL,
    "barTime" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price" DOUBLE PRECISION NOT NULL,
    "relVolume" DOUBLE PRECISION NOT NULL,
    "deltaShare" DOUBLE PRECISION NOT NULL,
    "xRangePct" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "ret1hPct" DOUBLE PRECISION,
    "ret4hPct" DOUBLE PRECISION,
    "ret24hPct" DOUBLE PRECISION,
    "evaluatedAt" TIMESTAMP(3),

    CONSTRAINT "flow_volume_signals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_volume_signals_symbol_kind_barTime_key" ON "flow_volume_signals"("symbol", "kind", "barTime");
CREATE INDEX IF NOT EXISTS "flow_volume_signals_status_barTime_idx" ON "flow_volume_signals"("status", "barTime");
CREATE INDEX IF NOT EXISTS "flow_volume_signals_barTime_idx" ON "flow_volume_signals"("barTime");
