-- Hot-path composite indexes for the queries that run on every dashboard,
-- backtest, rate-limit and live-results request.
--
-- ADDITIVE ONLY. Creates six indexes. No column, row, existing index or
-- constraint changes. The app behaves the same before and after this runs;
-- it only gets faster. Index names follow Prisma's default naming so
-- `prisma migrate diff` stays clean.
--
--   RequestLog (userId, type, createdAt)   chart/backtest quota counts, AI + checkout rate limits
--   RequestLog (type, createdAt)           global AI rate-limit guard, admin totals
--   AnalyticsEvent (userId, type, createdAt) first-seen lookups
--   AnalyticsEvent (type, createdAt)       "active users in the last N days"
--   AlgoTestRun (userId, strategyId)       strategy library run counts
--   live_sync_deals (accountId, timeMsc)   live results page deal history
--
-- Note: plain CREATE INDEX briefly blocks writes to each table while it
-- builds (seconds at current table sizes). Run in a quiet window.
--
-- ROLLBACK (manual, safe at any time, nothing reads these by name):
--   DROP INDEX IF EXISTS "RequestLog_userId_type_createdAt_idx";
--   DROP INDEX IF EXISTS "RequestLog_type_createdAt_idx";
--   DROP INDEX IF EXISTS "AnalyticsEvent_userId_type_createdAt_idx";
--   DROP INDEX IF EXISTS "AnalyticsEvent_type_createdAt_idx";
--   DROP INDEX IF EXISTS "AlgoTestRun_userId_strategyId_idx";
--   DROP INDEX IF EXISTS "live_sync_deals_accountId_timeMsc_idx";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261204130000_add_hot_path_indexes';

CREATE INDEX IF NOT EXISTS "RequestLog_userId_type_createdAt_idx" ON "RequestLog"("userId", "type", "createdAt");
CREATE INDEX IF NOT EXISTS "RequestLog_type_createdAt_idx" ON "RequestLog"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_userId_type_createdAt_idx" ON "AnalyticsEvent"("userId", "type", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_type_createdAt_idx" ON "AnalyticsEvent"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "AlgoTestRun_userId_strategyId_idx" ON "AlgoTestRun"("userId", "strategyId");
CREATE INDEX IF NOT EXISTS "live_sync_deals_accountId_timeMsc_idx" ON "live_sync_deals"("accountId", "timeMsc");
