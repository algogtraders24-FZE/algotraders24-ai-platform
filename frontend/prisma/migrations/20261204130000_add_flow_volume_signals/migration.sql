-- Crypto Flow volume signals (H1 / H4): recorded signals and their outcomes at three horizons. Additive only (new table, no change to existing ones).
CREATE TABLE IF NOT EXISTS "flow_volume_signals" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dir" INTEGER NOT NULL,
    "barTime" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price" DOUBLE PRECISION NOT NULL,
    "relVolume" DOUBLE PRECISION NOT NULL,
    "deltaShare" DOUBLE PRECISION NOT NULL,
    "xRangePct" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "ret1Pct" DOUBLE PRECISION,
    "ret2Pct" DOUBLE PRECISION,
    "ret3Pct" DOUBLE PRECISION,
    "evaluatedAt" TIMESTAMP(3),

    CONSTRAINT "flow_volume_signals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_volume_signals_symbol_timeframe_kind_barTime_key" ON "flow_volume_signals"("symbol", "timeframe", "kind", "barTime");
CREATE INDEX IF NOT EXISTS "flow_volume_signals_status_barTime_idx" ON "flow_volume_signals"("status", "barTime");
CREATE INDEX IF NOT EXISTS "flow_volume_signals_barTime_idx" ON "flow_volume_signals"("barTime");
