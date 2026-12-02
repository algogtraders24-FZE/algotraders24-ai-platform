import zipfile, shutil, re, html, json
R="E:/algotraders24-ai-platform/ea-research"; M=R+"/marketplace-research/m20-gold-trinity"; L=R+"/lab/MQL5Market/listings"
d=open(L+"/gold_trinity_description_v2.html",encoding="utf-8").read()
d=d.replace("<b>Introductory price: 499 USD for the first 10 buyers. Next price: 1999 USD.</b>","LIMITED OFFER: 499 USD for the first 10 buyers, then 1999 USD.")
d=d.replace('<a href="https://www.mql5.com/en/signals/2402527">Gold Trinity EA signal</a>',"https://www.mql5.com/en/signals/2402527 . As read on 2 December 2026 it showed 678 trades, profit factor 1.17, net profit 730 USD on a 500 USD deposit and a maximum balance drawdown of about 60 percent. The live results on this page come from the same real account.")
d=d.replace("Setup help and updates: send a message on MQL5.","Setup help: support@algotraders24.ai.")
d=re.sub(r"<li>","\n- ",d); d=re.sub(r"</li>|</ul>|<br\s*/?>","\n",d); d=re.sub(r"<b>(.*?)</b>",r"\n\1\n",d); d=re.sub(r"<[^>]+>","",d); d=re.sub(r"\n{3,}","\n\n",html.unescape(d)).strip()
assert "LIMITED OFFER" in d and "signals/2402527" in d
d+="\n\nLICENCE KEY: the download is protected by your AT24 licence key. One key works on ONE trading account at a time and only for this product; you can move it to another account yourself (2 changes per 30 days) from Dashboard > Purchases. Paste the key into the EA input \"InpLicenseKey\" and allow https://www.algotraders24.ai under Tools > Options > Expert Advisors > Allow WebRequest. If a key is refused later the EA stops opening new trades but keeps managing open ones. The Strategy Tester needs no key.\n\nWhat was verified: compiles with 0 errors and 0 warnings in the real MetaEditor and runs in the Strategy Tester (EURUSD H1, XAUUSD D1 and M15 short runs) without failed orders. Broker limit checks (lot step, volume limit, margin, market hours, stop distance) are included. Not verified: long backtest of this build, the licence check with a real purchase. MetaTrader 5 only."
zn=M+"/Gold_Trinity_EA_MT5_v1.00.zip"
readme="GOLD TRINITY EA - MetaTrader 5 v1.00 (licensed Expert Advisor)\n\n"+d+"\n\nINSTALL\n1. MT5 > File > Open Data Folder > MQL5 > Experts: copy Gold_Trinity_EA_Licensed.ex5.\n2. Navigator > Expert Advisors > Refresh.\n3. Tools > Options > Expert Advisors > Allow WebRequest: add https://www.algotraders24.ai\n4. Attach to an XAUUSD M15 chart, paste your licence key in InpLicenseKey, keep Algo Trading on.\n5. Test on a demo account first.\n\nSupport: support@algotraders24.ai\n"
with zipfile.ZipFile(zn,"w",zipfile.ZIP_DEFLATED) as z:
    z.write(R+"/lab/FreeIndicators/AT24_GoldTrinity_Wrap_v1/Gold_Trinity_EA_Licensed.ex5","Gold_Trinity_EA_Licensed.ex5"); z.writestr("README.txt",readme)
shutil.copy(L+"/gold_trinity_logo_400.png",M+"/icon.png"); shutil.copy(L+"/gold_trinity_banner.png",M+"/banner.png"); shutil.copy(L+"/shots/mk_Gold_Trinity_EA_XAUUSD_M15.png",M+"/screenshot.png")
json.dump({"description":d},open(M+"/listing.json","w"),indent=1)
print(len(d))
