"""Time EAs in the portable rig tester on one short real-tick window. usage: python spd.py EA1 EA2 ..."""
import subprocess, time, re, glob, os, sys
S = "E:/at24_snap"
B = chr(92)
os.chdir(S)


def run(ex, model="4", fr="2026.10.05", to="2026.10.10"):
    open("spd.ini", "w").write("[Common]\nLogin=53112372\nServer=ICMarketsSC-Demo\n[Tester]\nExpert=AT24Lab" + B + ex +
                               "\nSymbol=XAUUSD\nPeriod=M15\nModel=" + model + "\nFromDate=" + fr + "\nToDate=" + to +
                               "\nDeposit=10000\nLeverage=1:500\nVisual=0\nShutdownTerminal=1\nReplaceReport=1\nReport=spd\n")
    t = time.time()
    p = subprocess.Popen([S + "/terminal64.exe", "/portable", "/config:E:" + B + "at24_snap" + B + "spd.ini"])
    p.wait(timeout=1500)
    time.sleep(3)
    log = max(glob.glob("Tester/Agent-*/logs/*.log"), key=os.path.getmtime)
    txt = open(log, encoding="utf-16", errors="replace").read()
    print(ex, "balance", re.findall(r"final balance ([\d.]+)", txt)[-1:], "test", re.findall(r"Test passed in ([\d:.]+)", txt)[-1:],
          "wall", int(time.time() - t), "s", flush=True)


for a in sys.argv[1:]:
    run(a)
