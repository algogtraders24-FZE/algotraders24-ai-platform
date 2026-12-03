//+------------------------------------------------------------------+
//|                                                Gold Trinity EA   |
//|          Breakout Expert Advisor for gold (XAUUSD), MetaTrader 5 |
//+------------------------------------------------------------------+
#property copyright "Algotraders24 AI"
#property version   "1.01"
#property strict
#property description "Gold Trinity EA - three breakout modules with a higher timeframe trend filter for XAUUSD."
#property description "Daily profit and loss targets with automatic cooldown, break-even, trailing stop, spread and weekend shields."
#property description "No martingale, no grid, no DLL. Chart dashboard included. Not financial advice."

#define AT24_PRODUCT_ID "AT24-GOLD-TRINITY"
#include "AT24_LicenseGate.mqh"
#include <Trade\Trade.mqh>

input string InpLicenseKey = "";   // Licence key from your AT24 purchase page (Dashboard > Purchases)
#include <Trade\PositionInfo.mqh>

CTrade         trade;
CPositionInfo  posInfo;

//--- COLORS
color clrBG         = clrBlack;
color clrGoldColor  = clrOrange;
color clrText       = clrWhite;
color clrTextGreen  = clrLime;
color clrTextRed    = clrRed;
color clrPanelBG    = clrBlue;
color clrGrayBox    = clrGray;

//--- INPUTS
input group "=== LOT SIZE ==="
input int    InpSizingMode           = 0;
input double InpFixedLot             = 0.01;
input double InpRiskPercent          = 2.0;
input double InpMaxLot               = 0.0;
input bool   InpAutoLotGrowth        = false;
input double InpAutoLotBaseBalance   = 1000.0;
input double InpAutoLotBalanceStep   = 500.0;
input double InpAutoLotStepSize      = 0.01;

input group "=== TRADE MANAGEMENT (100 points = $1.00) ==="
input bool   InpMoonLockEnabled      = true;
input double InpMoonLockStart        = 1.0;
input double InpMoonLockPercent      = 50.0;
input double InpStopLossPoints       = 500.0;  // $5.00 SL
input double InpTakeProfitPoints     = 1500.0; // $15.00 TP
input bool   InpAutoBreakeven        = true;
input double InpBE_TriggerPoints     = 200.0;  // $2.00 trigger
input double InpBE_LockPoints        = 50.0;   // $0.50 lock
input bool   InpTimeStopEnabled      = true;
input int    InpTimeStopMinutes      = 60;
input bool   InpSmartTrailing        = true;
input double InpTrailStartPoints     = 300.0;  // $3.00 trail start
input double InpTrailStepPoints      = 100.0;  // $1.00 trail step

input group "=== MODULES (NOVA / ZENITH / ECLIPSE) ==="
input bool   InpEnableNova           = true;
input bool   InpEnableZenith         = true;
input bool   InpEnableEclipse        = true;

input group "=== MTF TREND ==="
input bool   InpUseMTFTrend          = true;
input ENUM_TIMEFRAMES InpMTF_Timeframe = PERIOD_H1;
input int    InpFastEMA              = 50;
input int    InpSlowEMA              = 200;

input group "=== MANUAL DAILY TARGETS + COOLDOWN ==="
input bool   InpUseDailyTargets      = true;    // Feature ON/OFF
input double InpDailyMaxProfitUSD    = 100.0;   // Daily profit target -> ALL CLOSE + cooldown
input double InpDailyMaxLossUSD      = 50.0;    // Daily max loss limit -> ALL CLOSE + cooldown
input int    InpCooldownHours        = 3;       // Cooldown duration after target hit (hours)

input group "=== SHIELDS ==="
input bool   InpWeekendShield        = true;
input int    InpFridayPauseHour      = 20;
input int    InpMondayResumeHour     = 5;
input bool   InpSpreadShieldEnabled  = true;
input int    InpMaxSpreadPoints      = 50;   // $0.50 max spread

input group "=== PROP FIRM ==="
input bool   InpPropFirmMode         = false;
input double InpPropFirmMaxDrawdown  = 10.0;
input double InpPropFirmProfitTarget = 8.0;
input bool   InpDailyLossLimitEnabled= false;
input double InpMaxDailyLossPercent  = 5.0;

input group "=== GENERAL ==="
input ENUM_TIMEFRAMES InpTF          = PERIOD_M15;
input int    InpMagicNumber          = 55501;
input int    InpMaxTradesPerDay      = 5;
input double InpBreakoutBufferPoints = 30.0;  // $0.30 buffer
input bool   InpShowDashboard        = true;
input bool   InpDashInTester         = false; // Show the dashboard in the Strategy Tester (off = faster tests)

//--- GLOBALS
int      handle_atr = INVALID_HANDLE, handle_fractals = INVALID_HANDLE;
int      handle_ema_fast = INVALID_HANDLE, handle_ema_slow = INVALID_HANDLE;
datetime g_lastBarTime = 0;
int      g_tradesToday = 0;
datetime g_todayStart = 0;
double   g_dailyStartEquity = 0.0;
double   g_peakEquity = 0.0;
bool     g_isPaused = false;
double   g_totalProfit = 0;
int      g_totalWins = 0;
int      g_totalLosses = 0;
double   g_point = 0.0;     // Effective point (auto 2/3-digit adjust)
datetime g_cooldownUntil = 0;  // Cooldown end time (0 = no cooldown)

struct MoonLockData { ulong ticket; double peakProfit; bool active; bool isBE; };
MoonLockData g_locks[];
string g_prefix = "XAU_";

//+------------------------------------------------------------------+
//| Effective Point: Auto-adjusts for 2-digit & 3-digit Gold brokers |
//+------------------------------------------------------------------+
double EffPoint() {
   if(g_point > 0) return g_point;
   double rawPoint = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   long digits_long = SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   int digits = (int)digits_long;
   g_point = (digits == 3 || digits == 5) ? rawPoint * 10.0 : rawPoint;
   return g_point;
}

//+------------------------------------------------------------------+
int EffSpread() {
   double rawPoint = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int spreadRaw = (int)SymbolInfoInteger(_Symbol, SYMBOL_SPREAD);
   return (int)MathRound(spreadRaw * rawPoint / EffPoint());
}

//+------------------------------------------------------------------+
//| AUTO FILLING MODE: broker jo support kare wahi use karo          |
//+------------------------------------------------------------------+
void SetFillingMode() {
   long filling = SymbolInfoInteger(_Symbol, SYMBOL_FILLING_MODE);
   if((filling & SYMBOL_FILLING_IOC) != 0)      trade.SetTypeFilling(ORDER_FILLING_IOC);
   else if((filling & SYMBOL_FILLING_FOK) != 0) trade.SetTypeFilling(ORDER_FILLING_FOK);
   else                                          trade.SetTypeFilling(ORDER_FILLING_RETURN);
   Print("Filling flags: ", filling, " -> IOC/FOK/RETURN auto-selected");
}

//+------------------------------------------------------------------+
//| Last valid fractal (EMPTY_VALUE = DBL_MAX skip karta hai)        |
//+------------------------------------------------------------------+
double GetLastFractal(int handle, int buffer, int maxLookback = 100) {
   double buf[];
   ArraySetAsSeries(buf, true);
   int copied = CopyBuffer(handle, buffer, 2, maxLookback, buf);
   if(copied <= 0) return 0.0;
   for(int i = 0; i < copied; i++) {
      double v = buf[i];
      if(MathIsValidNumber(v) && v != EMPTY_VALUE && v > 0.0) return v;
   }
   return 0.0;
}

//+------------------------------------------------------------------+
//| Broker limits: lot step, volume limit, market session, margin    |
//+------------------------------------------------------------------+
double NormalizeLot(double lot) {
   double mn = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double mx = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double st = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(st > 0) lot = MathFloor(lot / st + 1e-7) * st;
   if(lot < mn || lot <= 0) lot = (st > 0) ? MathCeil(MathMax(mn, st) / st - 1e-7) * st : mn;   // smallest volume that is a whole step
   if(mx > 0 && lot > mx) lot = mx;
   return NormalizeDouble(lot, 8);
}

bool MarketOpen() {
   long mode = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_MODE);
   if(mode == SYMBOL_TRADE_MODE_DISABLED || mode == SYMBOL_TRADE_MODE_CLOSEONLY) return false;
   datetime now = TimeCurrent();
   MqlDateTime dt; TimeToStruct(now, dt);
   uint sec = (uint)(dt.hour * 3600 + dt.min * 60 + dt.sec);
   datetime from, to;
   bool any = false;
   for(uint i = 0; SymbolInfoSessionTrade(_Symbol, (ENUM_DAY_OF_WEEK)dt.day_of_week, i, from, to); i++) {
      any = true;
      if(sec >= (uint)from && sec < (uint)to) return true;
   }
   return !any;
}

bool VolumeWithinLimit(double lot, bool buy) {
   double limit = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_LIMIT);
   if(limit <= 0) return true;
   double used = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(PositionGetSymbol(i) == _Symbol && (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) == buy)
         used += PositionGetDouble(POSITION_VOLUME);
   for(int i = OrdersTotal() - 1; i >= 0; i--) {
      if(OrderGetTicket(i) == 0 || OrderGetString(ORDER_SYMBOL) != _Symbol) continue;
      long t = OrderGetInteger(ORDER_TYPE);
      bool isBuy = (t == ORDER_TYPE_BUY || t == ORDER_TYPE_BUY_STOP || t == ORDER_TYPE_BUY_LIMIT || t == ORDER_TYPE_BUY_STOP_LIMIT);
      if(isBuy == buy) used += OrderGetDouble(ORDER_VOLUME_CURRENT);
   }
   return (used + lot <= limit + 1e-8);
}

void SkipNote(const string why, const double lot) {
   static int shown = 0;
   if(shown >= 3) return;
   shown++;
   Print("Order skipped: ", why, " | lot=", DoubleToString(lot, 2), " min=", SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN),
         " step=", SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP), " max=", SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX),
         " limit=", SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_LIMIT), " free margin=", AccountInfoDouble(ACCOUNT_MARGIN_FREE));
}

// True when the broker accepts a pending order of this volume.
bool VolumeAccepted(ENUM_ORDER_TYPE type, double lot, double price) {
   MqlTradeRequest rq; MqlTradeCheckResult cr;
   ZeroMemory(rq); ZeroMemory(cr);
   rq.action = TRADE_ACTION_PENDING; rq.symbol = _Symbol; rq.volume = lot; rq.price = price; rq.type = type;
   return (OrderCheck(rq, cr) || cr.retcode != TRADE_RETCODE_INVALID_VOLUME);
}

// Margin all waiting pending orders of this symbol would need if they were all filled.
double PendingMargin() {
   double sum = 0;
   for(int i = OrdersTotal() - 1; i >= 0; i--) {
      if(OrderGetTicket(i) == 0 || OrderGetString(ORDER_SYMBOL) != _Symbol) continue;
      long t = OrderGetInteger(ORDER_TYPE);
      bool buy = (t == ORDER_TYPE_BUY_STOP || t == ORDER_TYPE_BUY_LIMIT || t == ORDER_TYPE_BUY_STOP_LIMIT);
      double m = 0;
      if(OrderCalcMargin(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, OrderGetDouble(ORDER_VOLUME_CURRENT), OrderGetDouble(ORDER_PRICE_OPEN), m)) sum += m;
   }
   return sum;
}

// Returns the first volume the broker accepts for this pending order (the requested one on a normal broker), or 0.
double AcceptedLot(ENUM_ORDER_TYPE type, double lot, double price) {
   if(!MarketOpen()) { SkipNote("market closed", lot); return 0; }
   long maxOrders = AccountInfoInteger(ACCOUNT_LIMIT_ORDERS);
   if(maxOrders > 0 && OrdersTotal() >= maxOrders) { SkipNote("order limit", lot); return 0; }
   bool buy = (type == ORDER_TYPE_BUY_STOP);
   if(!VolumeAccepted(type, lot, price)) { SkipNote("invalid volume", lot); return 0; }
   if(!VolumeWithinLimit(lot, buy)) { SkipNote("volume limit", lot); return 0; }
   double margin = 0;
   if(!OrderCalcMargin(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, lot, price, margin)) { SkipNote("margin calculation", lot); return 0; }
   // all waiting orders together must fit, with a reserve, in case they are filled one after another
   if(margin + PendingMargin() > 0.8 * AccountInfoDouble(ACCOUNT_MARGIN_FREE)) { SkipNote("not enough margin", lot); return 0; }
   return lot;
}

// A position whose stop loss or take profit is next to the market cannot be changed or closed (broker freeze level).
bool PositionFrozen(const ulong ticket) {
   double freeze = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL) * SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(freeze <= 0 || !PositionSelectByTicket(ticket)) return false;
   double now = PositionGetDouble(POSITION_PRICE_CURRENT);
   double sl = PositionGetDouble(POSITION_SL), tp = PositionGetDouble(POSITION_TP);
   return ((sl > 0 && MathAbs(now - sl) <= freeze) || (tp > 0 && MathAbs(tp - now) <= freeze));
}

//+------------------------------------------------------------------+
//| Freeze-window guard ke saath modify                              |
//+------------------------------------------------------------------+
bool TryModify(ulong ticket, double sl, double tp, double openPrice, double currentPrice, string tag) {
   long freeze = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   double rawPoint = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(freeze > 0 && MathAbs(currentPrice - openPrice) <= freeze * rawPoint) return false;
   if(!MarketOpen()) return false;
   if(!PositionSelectByTicket(ticket)) return false;
   double pt2 = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   double oldSL = PositionGetDouble(POSITION_SL), oldTP = PositionGetDouble(POSITION_TP);
   if(MathAbs(sl - oldSL) < pt2 / 2 && MathAbs(tp - oldTP) < pt2 / 2) return false;
   if(PositionFrozen(ticket)) return false;
   double stops = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * rawPoint;
   if(sl > 0 && MathAbs(currentPrice - sl) <= stops) return false;
   if(!trade.PositionModify(ticket, sl, tp)) {
      Print("Modify failed (", tag, ") #", ticket, " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
      return false;
   }
   return true;
}

//+------------------------------------------------------------------+
//| Check if cooldown is active and auto-resume when expired         |
//+------------------------------------------------------------------+
void CheckCooldown() {
   if(g_cooldownUntil == 0) return; // No cooldown active
   
   datetime now = TimeCurrent();
   if(now >= g_cooldownUntil) {
      // Cooldown expired - auto resume
      Print("=== COOLDOWN EXPIRED - EA RESUMED ===");
      g_cooldownUntil = 0;
      g_isPaused = false;
      // Reset daily equity baseline for fresh start after cooldown
      g_dailyStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
      g_peakEquity = g_dailyStartEquity;
   }
}

//+------------------------------------------------------------------+
//| MANUAL DAILY TARGETS: Max Profit / Max Loss par ALL CLOSE + COOLDOWN |
//+------------------------------------------------------------------+
bool CheckDailyTargets() {
   if(!InpUseDailyTargets || g_cooldownUntil > 0) return false; // Skip if cooldown active
   
   double dailyPL = AccountInfoDouble(ACCOUNT_EQUITY) - g_dailyStartEquity;
   
   //--- MAX PROFIT TARGET HIT
   if(InpDailyMaxProfitUSD > 0 && dailyPL >= InpDailyMaxProfitUSD) {
      Print("=== DAILY PROFIT TARGET HIT: +$", DoubleToString(dailyPL, 2), " -> ALL CLOSE + ", InpCooldownHours, "h COOLDOWN ===");
      CloseAllPositions();
      DeleteAllPendingOrders();
      g_cooldownUntil = TimeCurrent() + InpCooldownHours * 3600;
      g_isPaused = true;
      return true;
   }
   
   //--- MAX LOSS LIMIT HIT
   if(InpDailyMaxLossUSD > 0 && dailyPL <= -InpDailyMaxLossUSD) {
      Print("=== DAILY MAX LOSS HIT: -$", DoubleToString(MathAbs(dailyPL), 2), " -> ALL CLOSE + ", InpCooldownHours, "h COOLDOWN ===");
      CloseAllPositions();
      DeleteAllPendingOrders();
      g_cooldownUntil = TimeCurrent() + InpCooldownHours * 3600;
      g_isPaused = true;
      return true;
   }
   
   return false;
}

//+------------------------------------------------------------------+
int OnInit() {
   if(!AT24Gate_Init(InpLicenseKey)) return INIT_FAILED;
   trade.SetExpertMagicNumber(InpMagicNumber);
   trade.SetDeviationInPoints(30);
   SetFillingMode(); // AUTO filling - all brokers
   
   g_point = 0.0;
   EffPoint();
   
   handle_atr = iATR(_Symbol, InpTF, 14);
   handle_fractals = iFractals(_Symbol, InpTF);
   
   if(InpUseMTFTrend) {
      handle_ema_fast = iMA(_Symbol, InpMTF_Timeframe, InpFastEMA, 0, MODE_EMA, PRICE_CLOSE);
      handle_ema_slow = iMA(_Symbol, InpMTF_Timeframe, InpSlowEMA, 0, MODE_EMA, PRICE_CLOSE);
   }
   
   g_dailyStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
   g_peakEquity = g_dailyStartEquity;
   g_cooldownUntil = 0; // No cooldown on init
   
   // the timer only refreshes the dashboard; without it the Strategy Tester runs much faster (OnTick still checks the cooldown)
   if(!MQLInfoInteger(MQL_TESTER) || DashOn()) EventSetTimer(1);
   
   UpdateStatistics();
   CheckCooldown(); // Check if cooldown already expired
   if(DashOn()) DrawFinalDashboard();
   ChartRedraw(0);
   
   long digits_long = SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   Print("=== Gold Trinity EA v1.01 on ", _Symbol, " @ ", AccountInfoString(ACCOUNT_COMPANY), " ===");
   Print("DIGITS=", (int)digits_long, " | EFF POINT=", DoubleToString(EffPoint(), (int)digits_long));
   if(InpUseDailyTargets)
      Print("DAILY TARGETS: Max Profit = +$", InpDailyMaxProfitUSD, " | Max Loss = -$", InpDailyMaxLossUSD, " | Cooldown = ", InpCooldownHours, "h");
      
   return INIT_SUCCEEDED;
}

//+------------------------------------------------------------------+
void OnDeinit(const int reason) {
   EventKillTimer();
   ObjectsDeleteAll(0, g_prefix);
   ChartRedraw(0);
   
   if(handle_atr != INVALID_HANDLE)      { IndicatorRelease(handle_atr);      handle_atr = INVALID_HANDLE; }
   if(handle_fractals != INVALID_HANDLE) { IndicatorRelease(handle_fractals); handle_fractals = INVALID_HANDLE; }
   if(handle_ema_fast != INVALID_HANDLE) { IndicatorRelease(handle_ema_fast); handle_ema_fast = INVALID_HANDLE; }
   if(handle_ema_slow != INVALID_HANDLE) { IndicatorRelease(handle_ema_slow); handle_ema_slow = INVALID_HANDLE; }
   
   Print("=== Gold Trinity EA stopped ===");
}

//+------------------------------------------------------------------+
void OnTimer() {
   AT24Gate_Timer(InpLicenseKey);
   UpdateStatistics();
   CheckCooldown(); // Check cooldown every second
   if(DashOn()) DrawFinalDashboard();
   ChartRedraw(0);
}

//+------------------------------------------------------------------+
void OnTick() {
   CheckNewDay();
   CheckCooldown();      // <-- Check if cooldown expired, auto-resume
   CheckDailyTargets();  // <-- Check manual targets (skip if cooldown active)
   ManageTradeExits();   // <-- Always manage existing positions
   
   // Block new trades if: paused, cooldown active, weekend, spread, or prop firm limits
   bool isBlocked = !AT24Gate_Allowed() || g_isPaused || (g_cooldownUntil > 0) || IsWeekendBlocked() || IsSpreadBlocked() || CheckPropFirmLimits();
   
   if(isBlocked) {
      DeleteAllPendingOrders();
   } else {
      static datetime lastHousekeeping = 0;
      if(OrdersTotal() > 0 && TimeCurrent() != lastHousekeeping) {
         lastHousekeeping = TimeCurrent();
         DeleteStalePendingOrders();
         GuardPendingMargin();
      }
      if(IsNewBar()) PlaceBreakoutOrders();
   }
}

//+------------------------------------------------------------------+
void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam) {
   if(id == CHARTEVENT_OBJECT_CLICK) {
      if(sparam == g_prefix+"BtnPause") {
         g_isPaused = !g_isPaused;
         ObjectSetInteger(0, sparam, OBJPROP_STATE, false);
         ChartRedraw(0);
      }
      if(sparam == g_prefix+"BtnClose") {
         CloseAllPositions();
         ObjectSetInteger(0, sparam, OBJPROP_STATE, false);
         ChartRedraw(0);
      }
   }
}

//+------------------------------------------------------------------+
bool DashOn() { return InpShowDashboard && (!MQLInfoInteger(MQL_TESTER) || InpDashInTester); }

void DrawFinalDashboard() {
   int xLeft = 10, yTop = 10, wLeft = 300;
   
   CreateRect(g_prefix+"Header", xLeft, yTop, wLeft, 55, clrPanelBG, clrGoldColor);
   SetLabel(g_prefix+"Brand", xLeft+10, yTop+8, "GOLD TRINITY EA", clrText, 12, "Arial Bold");
   SetLabel(g_prefix+"Sub", xLeft+10, yTop+22, "v1.01 (" + _Symbol + ")", clrGoldColor, 9, "Arial");
   
   string statusText = g_isPaused ? "PAUSED" : ((g_cooldownUntil > 0) ? "COOLDOWN" : "ACTIVE");
   color statusColor = g_isPaused ? clrTextRed : ((g_cooldownUntil > 0) ? clrOrange : clrTextGreen);
   SetLabel(g_prefix+"Status", xLeft+10, yTop+38, statusText, statusColor, 10, "Arial Bold");
   
   int yStats = yTop + 70;
   CreateRect(g_prefix+"StatsBG", xLeft, yStats, wLeft, 85, clrBG, clrGrayBox);
   
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double dailyPL = equity - g_dailyStartEquity;
   double dailyPLPercent = (g_dailyStartEquity > 0) ? (dailyPL / g_dailyStartEquity * 100) : 0;
   double dd = g_peakEquity > 0 ? ((g_peakEquity - equity) / g_peakEquity * 100) : 0;
   
   int spread_eff = EffSpread();
   
   SetLabel(g_prefix+"Balance", xLeft+10, yStats+8, "BAL: $"+DoubleToString(balance, 2), clrText, 9, "Arial Bold");
   SetLabel(g_prefix+"Equity", xLeft+150, yStats+8, "EQ: $"+DoubleToString(equity, 2), clrText, 9, "Arial Bold");
   
   color plColor = (dailyPL >= 0) ? clrTextGreen : clrTextRed;
   SetLabel(g_prefix+"PL", xLeft+10, yStats+24, "P/L: $"+DoubleToString(dailyPL, 2), plColor, 9, "Arial Bold");
   SetLabel(g_prefix+"PLPercent", xLeft+150, yStats+24, "("+DoubleToString(dailyPLPercent, 2)+"%)", plColor, 8, "Arial");
   
   SetLabel(g_prefix+"DD", xLeft+10, yStats+40, "DD: "+DoubleToString(dd, 2)+"%", clrOrange, 9, "Arial Bold");
   SetLabel(g_prefix+"Spread", xLeft+10, yStats+56, "SPREAD: "+IntegerToString(spread_eff)+" pts", clrText, 8, "Arial");
   SetLabel(g_prefix+"Risk", xLeft+150, yStats+56, "RISK: "+DoubleToString(InpRiskPercent, 2)+"%", clrGoldColor, 8, "Arial");
   
   int yPerf = yStats + 95;
   CreateRect(g_prefix+"PerfBG", xLeft, yPerf, wLeft, 65, clrBG, clrGrayBox);
   SetLabel(g_prefix+"PerfTitle", xLeft+10, yPerf+8, "PERFORMANCE", clrBlue, 8, "Arial Bold");
   
   int totalTrades = g_totalWins + g_totalLosses;
   double winRate = (totalTrades > 0) ? (g_totalWins * 100.0 / totalTrades) : 0;
   double profitFactor = (g_totalLosses != 0) ? (g_totalProfit / (g_totalLosses * -1)) : 0;
   
   SetLabel(g_prefix+"WinRate", xLeft+10, yPerf+24, "WIN: "+DoubleToString(winRate, 1)+"%", clrTextGreen, 8, "Arial Bold");
   SetLabel(g_prefix+"Trades", xLeft+10, yPerf+38, "TRADES: "+IntegerToString(totalTrades), clrText, 8, "Arial Bold");
   SetLabel(g_prefix+"PF", xLeft+150, yPerf+24, "PF: "+DoubleToString(profitFactor, 2), clrGoldColor, 8, "Arial Bold");
   SetLabel(g_prefix+"Wins", xLeft+150, yPerf+38, "W:"+IntegerToString(g_totalWins)+" L:"+IntegerToString(g_totalLosses), clrTextGreen, 7, "Arial");
   
   int yModules = yPerf + 75;
   CreateRect(g_prefix+"ModulesBG", xLeft, yModules, wLeft, 65, clrBG, clrGrayBox);
   SetLabel(g_prefix+"ModulesTitle", xLeft+10, yModules+8, "MODULES", clrBlue, 8, "Arial Bold");
   
   CreateModuleRowCompact("Nova", InpEnableNova, yModules+22, xLeft);
   CreateModuleRowCompact("Zenith", InpEnableZenith, yModules+37, xLeft);
   CreateModuleRowCompact("Eclipse", InpEnableEclipse, yModules+52, xLeft);
   
   int yShields = yModules + 75;
   CreateRect(g_prefix+"ShieldsBG", xLeft, yShields, wLeft, 78, clrBG, clrGrayBox);
   SetLabel(g_prefix+"ShieldsTitle", xLeft+10, yShields+8, "SHIELDS & COOLDOWN", clrBlue, 8, "Arial Bold");
   
   string propStatus = InpPropFirmMode ? "ON" : "OFF";
   color propColor = InpPropFirmMode ? clrTextGreen : clrTextRed;
   SetLabel(g_prefix+"Prop", xLeft+10, yShields+22, "PROP: "+propStatus, propColor, 7, "Arial");
   SetLabel(g_prefix+"Weekend", xLeft+70, yShields+22, "WKND: "+(InpWeekendShield ? "ON" : "OFF"), InpWeekendShield ? clrTextGreen : clrTextRed, 7, "Arial");
   SetLabel(g_prefix+"SpreadShield", xLeft+140, yShields+22, "SPRD: "+(InpSpreadShieldEnabled ? "ON" : "OFF"), InpSpreadShieldEnabled ? clrTextGreen : clrTextRed, 7, "Arial");
   
   //--- COOLDOWN ROW
   string cooldownText = "COOLDOWN: OFF";
   color cooldownColor = clrGray;
   if(g_cooldownUntil > 0) {
      int secondsLeft = (int)(g_cooldownUntil - TimeCurrent());
      int hoursLeft = secondsLeft / 3600;
      int minsLeft = (secondsLeft % 3600) / 60;
      cooldownText = "COOLDOWN: "+IntegerToString(hoursLeft)+"h "+IntegerToString(minsLeft)+"m left";
      cooldownColor = clrOrange;
   } else if(InpUseDailyTargets) {
      cooldownText = "COOLDOWN: ARMED ("+IntegerToString(InpCooldownHours)+"h)";
      cooldownColor = clrTextGreen;
   }
   SetLabel(g_prefix+"Cooldown", xLeft+10, yShields+38, cooldownText, cooldownColor, 7, "Arial Bold");
   
   //--- DAILY TARGETS ROW
   string tgtStatus = !InpUseDailyTargets ? "OFF" : ((g_cooldownUntil > 0) ? "COOLDOWN" : "ARMED");
   color tgtColor = !InpUseDailyTargets ? clrGray : ((g_cooldownUntil > 0) ? clrOrange : clrTextGreen);
   SetLabel(g_prefix+"Tgt", xLeft+10, yShields+54, "TGT: +$"+DoubleToString(InpDailyMaxProfitUSD,0)+" / -$"+DoubleToString(InpDailyMaxLossUSD,0), clrGoldColor, 7, "Arial Bold");
   SetLabel(g_prefix+"TgtStatus", xLeft+150, yShields+54, tgtStatus, tgtColor, 7, "Arial Bold");
   
   int yButtons = yShields + 88;
   CreateButton(g_prefix+"BtnPause", xLeft+10, yButtons, 140, 28, g_isPaused ? "RESUME" : "PAUSE", clrText, g_isPaused ? clrGreen : clrRed);
   CreateButton(g_prefix+"BtnClose", xLeft+155, yButtons, 140, 28, "CLOSE ALL", clrText, clrOrange);
   
   SetLabel(g_prefix+"Footer", xLeft+10, yButtons+32, "Gold Trinity EA v1.01", clrGoldColor, 7, "Arial");
   
   int yTrades = yButtons + 50;
   CreateRect(g_prefix+"TradesBG", xLeft, yTrades, wLeft, 100, clrBG, clrGrayBox);
   SetLabel(g_prefix+"TradesTitle", xLeft+10, yTrades+8, "LAST 5 TRADES", clrBlue, 8, "Arial Bold");
   
   int tradeNum = 1;
   int yTrade = yTrades + 22;
   
   for(int i = HistoryDealsTotal() - 1; i >= 0 && tradeNum <= 5; i--) {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket > 0 && 
         HistoryDealGetInteger(ticket, DEAL_MAGIC) == (long)InpMagicNumber && 
         HistoryDealGetString(ticket, DEAL_SYMBOL) == _Symbol &&
         HistoryDealGetInteger(ticket, DEAL_ENTRY) == DEAL_ENTRY_OUT) {
         datetime closeTime = (datetime)HistoryDealGetInteger(ticket, DEAL_TIME);
         double profit = HistoryDealGetDouble(ticket, DEAL_PROFIT);
         long dealType = HistoryDealGetInteger(ticket, DEAL_TYPE);
         
         string side = (dealType == DEAL_TYPE_BUY) ? "S" : "B";
         color profitColor = (profit >= 0) ? clrTextGreen : clrTextRed;
         string grade = GetTradeGrade(profit);
         
         SetLabel(g_prefix+"TNum"+IntegerToString(tradeNum), xLeft+10, yTrade, IntegerToString(tradeNum), clrText, 7, "Arial");
         SetLabel(g_prefix+"TSide"+IntegerToString(tradeNum), xLeft+28, yTrade, side, side == "B" ? clrTextGreen : clrTextRed, 7, "Arial Bold");
         SetLabel(g_prefix+"TProfit"+IntegerToString(tradeNum), xLeft+55, yTrade, "$"+DoubleToString(profit, 2), profitColor, 8, "Arial Bold");
         SetLabel(g_prefix+"TGrade"+IntegerToString(tradeNum), xLeft+130, yTrade, grade, clrGoldColor, 7, "Arial");
         SetLabel(g_prefix+"TTime"+IntegerToString(tradeNum), xLeft+170, yTrade, TimeToString(closeTime, TIME_DATE|TIME_MINUTES), clrGray, 7, "Arial");
         
         yTrade += 18;
         tradeNum++;
      }
   }
   
   ChartRedraw(0);
}

//+------------------------------------------------------------------+
void CreateModuleRowCompact(string moduleName, bool enabled, int yPos, int xPos) {
   string status = enabled ? "ON" : "OFF";
   color statusColor = enabled ? clrTextGreen : clrTextRed;
   SetLabel(g_prefix+"Mod"+moduleName, xPos+10, yPos, moduleName+": "+status, statusColor, 7, "Arial");
}

//+------------------------------------------------------------------+
string GetTradeGrade(double profit) {
   if(profit >= 10.0) return "S+ BEST";
   if(profit >= 5.0) return "A+ EXC";
   if(profit >= 2.0) return "A GOOD";
   if(profit >= 0) return "B NORM";
   if(profit >= -2.0) return "C POOR";
   return "D LOSS";
}

//+------------------------------------------------------------------+
void CreateRect(string name, int x, int y, int w, int h, color bgColor, color borderColor) {
   if(ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, name, OBJPROP_XSIZE, w);
   ObjectSetInteger(0, name, OBJPROP_YSIZE, h);
   ObjectSetInteger(0, name, OBJPROP_BGCOLOR, bgColor);
   ObjectSetInteger(0, name, OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, name, OBJPROP_COLOR, borderColor);
   ObjectSetInteger(0, name, OBJPROP_BACK, false);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
}

//+------------------------------------------------------------------+
void SetLabel(string name, int x, int y, string text, color clr, int size, string font) {
   if(ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, size);
   ObjectSetString(0, name, OBJPROP_FONT, font);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, name, OBJPROP_BACK, false);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
}

//+------------------------------------------------------------------+
void CreateButton(string name, int x, int y, int w, int h, string text, color txtColor, color bgColor) {
   if(ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, name, OBJPROP_XSIZE, w);
   ObjectSetInteger(0, name, OBJPROP_YSIZE, h);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, name, OBJPROP_COLOR, txtColor);
   ObjectSetInteger(0, name, OBJPROP_BGCOLOR, bgColor);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, 8);
   ObjectSetString(0, name, OBJPROP_FONT, "Arial Bold");
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
}

//+------------------------------------------------------------------+
void UpdateStatistics() {
   g_totalWins = 0;
   g_totalLosses = 0;
   g_totalProfit = 0;
   
   for(int i = HistoryDealsTotal() - 1; i >= 0; i--) {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket > 0 && 
         HistoryDealGetInteger(ticket, DEAL_MAGIC) == (long)InpMagicNumber && 
         HistoryDealGetString(ticket, DEAL_SYMBOL) == _Symbol &&
         HistoryDealGetInteger(ticket, DEAL_ENTRY) == DEAL_ENTRY_OUT) {
         double profit = HistoryDealGetDouble(ticket, DEAL_PROFIT);
         g_totalProfit += profit;
         if(profit > 0) g_totalWins++;
         else if(profit < 0) g_totalLosses++;
      }
   }
}

//+------------------------------------------------------------------+
// Forget positions that were closed by stop loss or take profit, so the list searched on every tick stays small.
void PruneLocks() {
   static datetime last = 0;
   if(TimeCurrent() - last < 60) return;
   last = TimeCurrent();
   for(int i = ArraySize(g_locks) - 1; i >= 0; i--)
      if(!PositionSelectByTicket(g_locks[i].ticket)) RemoveLock(i);
}

void ManageTradeExits() {
   PruneLocks();
   double point = EffPoint();
   
   long digits_long = SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   int digits = (int)digits_long;
   
   for(int i = PositionsTotal() - 1; i >= 0; i--) {
      if(!posInfo.SelectByIndex(i)) continue;
      if(posInfo.Symbol() != _Symbol || posInfo.Magic() != InpMagicNumber) continue;
      
      ulong ticket = posInfo.Ticket();
      int idx = FindLock(ticket);
      if(idx == -1) idx = AddLock(ticket);
      
      double openPrice = posInfo.PriceOpen();
      double currentSL = posInfo.StopLoss();
      double currentTP = posInfo.TakeProfit();
      double currentPrice = posInfo.PriceCurrent();
      double profit = posInfo.Profit() + posInfo.Swap() + posInfo.Commission();
      
      // TIME STOP
      if(InpTimeStopEnabled) {
         long posTime = PositionGetInteger(POSITION_TIME);
         int minutesOpen = (int)((TimeCurrent() - posTime) / 60);
         if(minutesOpen >= InpTimeStopMinutes && profit < 0 && MarketOpen() && !PositionFrozen(ticket)) {
            if(!trade.PositionClose(ticket))
               Print("Close failed #", ticket, " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
            RemoveLock(idx);
            continue;
         }
      }
      
      // BREAKEVEN
      if(InpAutoBreakeven && !g_locks[idx].isBE) {
         double triggerDist = InpBE_TriggerPoints * point;
         double lockDist = InpBE_LockPoints * point;
         
         if(posInfo.PositionType() == POSITION_TYPE_BUY) {
            if((currentPrice - openPrice) >= triggerDist) {
               double newSL = NormalizeDouble(openPrice + lockDist, digits);
               if(newSL > currentSL && newSL < currentPrice) {
                  if(TryModify(ticket, newSL, currentTP, openPrice, currentPrice, "BE")) g_locks[idx].isBE = true;
               }
            }
         } else {
            if((openPrice - currentPrice) >= triggerDist) {
               double newSL = NormalizeDouble(openPrice - lockDist, digits);
               if((newSL < currentSL || currentSL == 0) && newSL > currentPrice) {
                  if(TryModify(ticket, newSL, currentTP, openPrice, currentPrice, "BE")) g_locks[idx].isBE = true;
               }
            }
         }
      }
      
      // TRAILING
      if(InpSmartTrailing) {
         double trailStartDist = InpTrailStartPoints * point;
         double trailStepDist = InpTrailStepPoints * point;
         
         if(posInfo.PositionType() == POSITION_TYPE_BUY) {
            if((currentPrice - openPrice) >= trailStartDist) {
               double newSL = NormalizeDouble(currentPrice - trailStepDist, digits);
               if(newSL > currentSL) TryModify(ticket, newSL, currentTP, openPrice, currentPrice, "Trail");
            }
         } else {
            if((openPrice - currentPrice) >= trailStartDist) {
               double newSL = NormalizeDouble(currentPrice + trailStepDist, digits);
               if(newSL < currentSL || currentSL == 0) TryModify(ticket, newSL, currentTP, openPrice, currentPrice, "Trail");
            }
         }
      }
      
      // MOONLOCK
      if(InpMoonLockEnabled) {
         if(!g_locks[idx].active && profit >= InpMoonLockStart) {
            g_locks[idx].active = true;
            g_locks[idx].peakProfit = profit;
         }
         if(g_locks[idx].active && profit > g_locks[idx].peakProfit) {
            g_locks[idx].peakProfit = profit;
         }
         if(g_locks[idx].active && profit <= g_locks[idx].peakProfit * (InpMoonLockPercent / 100.0) && profit > 0 && MarketOpen() && !PositionFrozen(ticket)) {
            if(!trade.PositionClose(ticket))
               Print("Close (MoonLock) failed #", ticket, " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
            RemoveLock(idx);
         }
      }
   }
}

//+------------------------------------------------------------------+
bool CheckPropFirmLimits() {
   double currentEquity = AccountInfoDouble(ACCOUNT_EQUITY);
   g_peakEquity = MathMax(g_peakEquity, currentEquity);
   
   if(InpPropFirmMode) {
      double profitTargetAmount = g_dailyStartEquity * (InpPropFirmProfitTarget / 100.0);
      if((currentEquity - g_dailyStartEquity) >= profitTargetAmount) {
         CloseAllPositions(); DeleteAllPendingOrders(); g_isPaused = true; return true;
      }
      double maxDDAmount = g_peakEquity * (InpPropFirmMaxDrawdown / 100.0);
      if((g_peakEquity - currentEquity) >= maxDDAmount) {
         CloseAllPositions(); DeleteAllPendingOrders(); g_isPaused = true; return true;
      }
   }
   else if(InpDailyLossLimitEnabled) {
      double maxLossAmount = g_dailyStartEquity * (InpMaxDailyLossPercent / 100.0);
      if((g_dailyStartEquity - currentEquity) >= maxLossAmount) {
         CloseAllPositions(); DeleteAllPendingOrders(); g_isPaused = true; return true;
      }
   }
   return false;
}

//+------------------------------------------------------------------+
void CloseAllPositions() {
   for(int i = PositionsTotal() - 1; i >= 0; i--) {
      if(posInfo.SelectByIndex(i)) {
         if(posInfo.Symbol() == _Symbol && posInfo.Magic() == InpMagicNumber && MarketOpen() && !PositionFrozen(posInfo.Ticket())) {
            if(!trade.PositionClose(posInfo.Ticket()))
               Print("Close failed #", posInfo.Ticket(), " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
         }
      }
   }
}

//+------------------------------------------------------------------+
bool IsTrendUp() {
   if(!InpUseMTFTrend) return true;
   double fast = GetInd(handle_ema_fast, 0, 1);
   double slow = GetInd(handle_ema_slow, 0, 1);
   return (fast > slow && fast > 0 && slow > 0);
}

//+------------------------------------------------------------------+
bool IsTrendDown() {
   if(!InpUseMTFTrend) return true;
   double fast = GetInd(handle_ema_fast, 0, 1);
   double slow = GetInd(handle_ema_slow, 0, 1);
   return (fast < slow && fast > 0 && slow > 0);
}

//+------------------------------------------------------------------+
bool IsWeekendBlocked() {
   if(!InpWeekendShield) return false;
   MqlDateTime dt; TimeCurrent(dt);
   if(dt.day_of_week == 0 || dt.day_of_week == 6) return true;
   if(dt.day_of_week == 5 && dt.hour >= InpFridayPauseHour) return true;
   if(dt.day_of_week == 1 && dt.hour < InpMondayResumeHour) return true;
   return false;
}

//+------------------------------------------------------------------+
bool IsSpreadBlocked() {
   if(!InpSpreadShieldEnabled) return false;
   return (EffSpread() > InpMaxSpreadPoints);
}

//+------------------------------------------------------------------+
void PlaceBreakoutOrders() {
   g_tradesToday = CountTodayTrades();
   if(g_tradesToday >= InpMaxTradesPerDay) return;
   
   double point = EffPoint();
   double rawPoint = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   
   long digits_long = SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   long stopLevel_long = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   int digits = (int)digits_long;
   int stopLevel = (int)stopLevel_long;
   double minDist = stopLevel * rawPoint + 10 * point;
   
   double slDist = InpStopLossPoints * point;
   double tpDist = InpTakeProfitPoints * point;
   double buffer = InpBreakoutBufferPoints * point;
   
   double atr_val = GetInd(handle_atr, 0, 1);
   if(atr_val <= 0) return;
   
   double lot = CalculateLotSize();
   
   bool trendUp = IsTrendUp();
   bool trendDown = IsTrendDown();
   
   //--- NOVA: Daily High/Low Breakout
   if(InpEnableNova) {
      double h = iHigh(_Symbol, PERIOD_D1, 1), l = iLow(_Symbol, PERIOD_D1, 1);
      if(h > 0 && l > 0) {
         if(trendUp) PlacePending(ORDER_TYPE_BUY_STOP, h+buffer, slDist, tpDist, "Nova_Buy", digits, minDist, lot);
         if(trendDown) PlacePending(ORDER_TYPE_SELL_STOP, l-buffer, slDist, tpDist, "Nova_Sell", digits, minDist, lot);
      }
   }
   
   //--- ZENITH: 20-Bar High/Low Breakout
   if(InpEnableZenith) {
      double h = iHigh(_Symbol, InpTF, iHighest(_Symbol, InpTF, MODE_HIGH, 20, 1));
      double l = iLow(_Symbol, InpTF, iLowest(_Symbol, InpTF, MODE_LOW, 20, 1));
      if(h > 0 && l > 0) {
         if(trendUp) PlacePending(ORDER_TYPE_BUY_STOP, h+buffer, slDist, tpDist, "Zenith_Buy", digits, minDist, lot);
         if(trendDown) PlacePending(ORDER_TYPE_SELL_STOP, l-buffer, slDist, tpDist, "Zenith_Sell", digits, minDist, lot);
      }
   }
   
   //--- ECLIPSE: Fractal Breakout (EMPTY_VALUE SAFE)
   if(InpEnableEclipse) {
      double h = GetLastFractal(handle_fractals, 0, 100);
      double l = GetLastFractal(handle_fractals, 1, 100);
      if(h > 0 && l > 0) {
         if(trendUp) PlacePending(ORDER_TYPE_BUY_STOP, h+buffer, slDist, tpDist, "Eclipse_Buy", digits, minDist, lot);
         if(trendDown) PlacePending(ORDER_TYPE_SELL_STOP, l-buffer, slDist, tpDist, "Eclipse_Sell", digits, minDist, lot);
      }
   }
}

//+------------------------------------------------------------------+
void PlacePending(ENUM_ORDER_TYPE type, double price, double slDist, double tpDist, string moduleName, int digits, double minDist, double lot) {
   //--- SANITY GUARD 1: invalid / EMPTY_VALUE (DBL_MAX) prices reject
   if(!MathIsValidNumber(price) || price <= 0.0 || price >= DBL_MAX / 2.0) {
      Print(moduleName, ": invalid price detected - order skipped");
      return;
   }
   
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   if(ask <= 0.0 || bid <= 0.0) return;
   
   //--- SANITY GUARD 2: absurd distance reject
   if(price > ask * 2.0 || price < ask * 0.5) {
      Print(moduleName, ": price too far from market - order skipped");
      return;
   }
   
   if(type == ORDER_TYPE_BUY_STOP && price <= ask + minDist) return;
   if(type == ORDER_TYPE_SELL_STOP && price >= bid - minDist) return;
   
   price = NormalizeDouble(price, digits);
   double sl = (type == ORDER_TYPE_BUY_STOP) ? NormalizeDouble(price - slDist, digits) : NormalizeDouble(price + slDist, digits);
   double tp = (type == ORDER_TYPE_BUY_STOP) ? NormalizeDouble(price + tpDist, digits) : NormalizeDouble(price - tpDist, digits);
   
   //--- SANITY GUARD 3: SL/TP validity
   if(!MathIsValidNumber(sl) || !MathIsValidNumber(tp) || sl <= 0.0 || tp <= 0.0) return;
   
   double stopsDist = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(MathAbs(price - sl) <= stopsDist || MathAbs(tp - price) <= stopsDist) return;
   lot = NormalizeLot(lot);
   lot = AcceptedLot(type, lot, price);
   if(lot <= 0) return;
   
   if(type == ORDER_TYPE_BUY_STOP) {
      if(!trade.BuyStop(lot, price, _Symbol, sl, tp, ORDER_TIME_GTC, 0, moduleName))
         Print("BuyStop failed: ", moduleName, " err:", GetLastError(), " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
   } else {
      if(!trade.SellStop(lot, price, _Symbol, sl, tp, ORDER_TIME_GTC, 0, moduleName))
         Print("SellStop failed: ", moduleName, " err:", GetLastError(), " retcode:", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
   }
}

//+------------------------------------------------------------------+
double CalculateLotSize() {
   if(InpSizingMode == 1) {
      double balance = AccountInfoDouble(ACCOUNT_BALANCE);
      double risk_amount = balance * (InpRiskPercent / 100.0);
      double sl_distance_price = InpStopLossPoints * EffPoint();
      double tick_value = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
      double tick_size = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
      if(tick_size == 0 || tick_value == 0) return InpFixedLot;
      double lot = risk_amount / ((sl_distance_price / tick_size) * tick_value);
      if(InpMaxLot > 0 && lot > InpMaxLot) lot = InpMaxLot;
      double lot_step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
      lot = MathFloor(lot / lot_step) * lot_step;
      double min_lot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
      return (lot < min_lot) ? min_lot : lot;
   } else {
      double base_lot = InpFixedLot;
      if(InpAutoLotGrowth && InpAutoLotBalanceStep > 0) {
         double growth_amount = AccountInfoDouble(ACCOUNT_BALANCE) - InpAutoLotBaseBalance;
         if(growth_amount > 0) {
            int steps = (int)MathFloor(growth_amount / InpAutoLotBalanceStep);
            base_lot += (steps * InpAutoLotStepSize);
         }
      }
      if(InpMaxLot > 0 && base_lot > InpMaxLot) base_lot = InpMaxLot;
      return base_lot;
   }
}

//+------------------------------------------------------------------+
double GetInd(int handle, int buffer, int shift) {
   double buf[]; ArraySetAsSeries(buf, true);
   return (CopyBuffer(handle, buffer, shift, 1, buf) > 0) ? buf[0] : 0;
}

// A pending order next to the market cannot be cancelled (broker freeze level).
bool CanDeletePending(const ulong ticket) {
   if(!OrderSelect(ticket)) return false;
   double pt = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK), bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double gap = MathMax((double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL), (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL)) * pt + (ask - bid);
   double price = OrderGetDouble(ORDER_PRICE_OPEN);
   long type = OrderGetInteger(ORDER_TYPE);
   if(type == ORDER_TYPE_BUY_STOP) return (price - ask > gap);
   if(type == ORDER_TYPE_SELL_STOP) return (bid - price > gap);
   return true;
}

// Cancel the newest waiting orders when free margin can no longer carry all of them.
void GuardPendingMargin() {
   if(OrdersTotal() == 0 || !MarketOpen()) return;
   for(int i = OrdersTotal() - 1; i >= 0 && PendingMargin() > 0.9 * AccountInfoDouble(ACCOUNT_MARGIN_FREE); i--) {
      ulong t = OrderGetTicket(i);
      if(t == 0 || OrderGetString(ORDER_SYMBOL) != _Symbol || OrderGetInteger(ORDER_MAGIC) != (long)InpMagicNumber) continue;
      if(CanDeletePending(t) && !trade.OrderDelete(t)) Print("OrderDelete failed #", t, " retcode:", trade.ResultRetcode());
   }
}

//+------------------------------------------------------------------+
void DeleteStalePendingOrders() {
   if(OrdersTotal() == 0 || !MarketOpen()) return;
   datetime now = TimeCurrent();
   for(int i = OrdersTotal() - 1; i >= 0; i--) {
      ulong t = OrderGetTicket(i);
      if(t > 0 && OrderGetString(ORDER_SYMBOL) == _Symbol && OrderGetInteger(ORDER_MAGIC) == (long)InpMagicNumber) {
         if(now - (datetime)OrderGetInteger(ORDER_TIME_SETUP) > 1800) {
            if(CanDeletePending(t) && !trade.OrderDelete(t)) Print("OrderDelete failed #", t, " retcode:", trade.ResultRetcode());
         }
      }
   }
}

//+------------------------------------------------------------------+
void DeleteAllPendingOrders() {
   if(OrdersTotal() == 0 || !MarketOpen()) return;
   for(int i = OrdersTotal() - 1; i >= 0; i--) {
      ulong t = OrderGetTicket(i);
      if(t > 0 && OrderGetString(ORDER_SYMBOL) == _Symbol && OrderGetInteger(ORDER_MAGIC) == (long)InpMagicNumber) {
         if(CanDeletePending(t) && !trade.OrderDelete(t)) Print("OrderDelete failed #", t, " retcode:", trade.ResultRetcode());
      }
   }
}

//+------------------------------------------------------------------+
int CountTodayTrades() {
   int c = 0;
   for(int i = HistoryDealsTotal() - 1; i >= 0; i--) {
      ulong t = HistoryDealGetTicket(i);
      if(t > 0 && 
         HistoryDealGetInteger(t, DEAL_MAGIC) == (long)InpMagicNumber && 
         HistoryDealGetString(t, DEAL_SYMBOL) == _Symbol &&
         HistoryDealGetInteger(t, DEAL_ENTRY) == DEAL_ENTRY_IN) {
         if((datetime)HistoryDealGetInteger(t, DEAL_TIME) >= g_todayStart) c++;
      }
   }
   return c;
}

//+------------------------------------------------------------------+
void CheckNewDay() {
   datetime ts = (datetime)(TimeCurrent() - TimeCurrent() % 86400);   // today 00:00 (no string work on every tick)
   
   if(TimeCurrent() >= ts && g_todayStart != ts) {
      g_todayStart = ts; g_tradesToday = 0;
      g_dailyStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
      g_peakEquity = g_dailyStartEquity;
      g_isPaused = false;
      // Note: g_cooldownUntil NOT reset on new day - cooldown continues across midnight if still active
   }
}

//+------------------------------------------------------------------+
bool IsNewBar() {
   datetime t = iTime(_Symbol, InpTF, 0);
   if(t != g_lastBarTime) { g_lastBarTime = t; return true; }
   return false;
}

//+------------------------------------------------------------------+
int FindLock(ulong t) { for(int i = 0; i < ArraySize(g_locks); i++) if(g_locks[i].ticket == t) return i; return -1; }
int AddLock(ulong t) { int s = ArraySize(g_locks); ArrayResize(g_locks, s+1); g_locks[s].ticket = t; g_locks[s].peakProfit = 0; g_locks[s].active = false; g_locks[s].isBE = false; return s; }
void RemoveLock(int idx) { int s = ArraySize(g_locks); if(idx < 0 || idx >= s) return; for(int i = idx; i < s-1; i++) g_locks[i] = g_locks[i+1]; ArrayResize(g_locks, s-1); }
//+------------------------------------------------------------------+