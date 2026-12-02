"""Licensed website copy of Gold Trinity EA: same code + AT24 licence gate (no new orders if refused; open trades still managed)."""
import os, shutil, subprocess, time
FI = "E:/algotraders24-ai-platform/ea-research/lab/FreeIndicators"
SRC = "E:/algotraders24-ai-platform/ea-research/lab/MQL5Market/experts/Gold_Trinity_EA/Gold_Trinity_EA.mq5"
W = FI + "/AT24_GoldTrinity_Wrap_v1"; os.makedirs(W, exist_ok=True)
for f in ("AT24_License.mqh", "AT24_LicenseGate.mqh"): shutil.copy(FI + "/AT24_AutoFib_Wrap_v1/" + f, W + "/" + f)
s = open(SRC, encoding="utf-8").read().replace("\r\n", "\n")
def rep(a, b):
    global s
    assert a in s, a
    s = s.replace(a, b, 1)
rep('#include <Trade\Trade.mqh>', '#define AT24_PRODUCT_ID "AT24-GOLD-TRINITY"\n#include "AT24_LicenseGate.mqh"\n#include <Trade\Trade.mqh>\n\ninput string InpLicenseKey = "";   // Licence key from your AT24 purchase page (Dashboard > Purchases)')
rep("int OnInit() {\n", "int OnInit() {\n   if(!AT24Gate_Init(InpLicenseKey)) return INIT_FAILED;\n")
rep("void OnTimer() {\n", "void OnTimer() {\n   AT24Gate_Timer(InpLicenseKey);\n")
rep("bool isBlocked = g_isPaused ||", "bool isBlocked = !AT24Gate_Allowed() || g_isPaused ||")
out = W + "/Gold_Trinity_EA_Licensed.mq5"
open(out, "w", encoding="utf-8", newline="\n").write(s)
B = chr(92)
subprocess.run(["C:/Program Files/MetaTrader 5/metaeditor64.exe", "/compile:" + out.replace("/", B), "/log:" + (W + "/ea.log").replace("/", B)]); time.sleep(5)
t = open(W + "/ea.log", encoding="utf-16", errors="replace").read()
print([l for l in t.split("\n") if "Result" in l or "error" in l.lower()][:3], os.path.exists(out.replace(".mq5", ".ex5")))
