from PIL import Image, ImageDraw, ImageFont, ImageFilter
SRC = "C:/Users/om/AppData/Local/Temp/claude/8970eec9ceb5d427/70556d94-c699-4e46-af5c-13f78e575019/images/1.webp"
W, H = 1280, 720
bg = (10, 20, 22); GOLD = (235, 196, 90); GREEN = (70, 220, 130); WHITE = (238, 242, 240); DIM = (150, 170, 165)
im = Image.new("RGB", (W, H), bg)
src = Image.open(SRC).convert("RGB")
em = src.crop((680, 120, 1320, 700))                       # emblem only (no text)
em = em.resize((520, int(520 * em.height / em.width)), Image.LANCZOS)
mask = Image.new("L", em.size, 0)
ImageDraw.Draw(mask).rounded_rectangle([20, 20, em.width - 20, em.height - 20], radius=60, fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(24))
im.paste(em, (720, 90), mask)
d = ImageDraw.Draw(im)
def F(n, s): return ImageFont.truetype("C:/Windows/Fonts/" + n, s)
for y in range(0, H, 3): d.line([(0, y), (3, y)], fill=(20, 60, 40))
d.rectangle([64, 96, 76, 232], fill=GOLD)
d.text((100, 84), "GOLD TRINITY", font=F("segoeuib.ttf", 76), fill=GOLD)
d.text((100, 170), "Expert Advisor for XAUUSD  |  MetaTrader 5", font=F("segoeui.ttf", 30), fill=WHITE)
items = ["Three breakout modules with a trend filter", "Daily profit and loss targets with cooldown", "Break-even, trailing stop and profit lock",
         "Spread, weekend and prop firm shields", "No martingale. No grid. No DLL."]
y = 296
for t in items:
    d.ellipse([70, y + 12, 86, y + 28], fill=GREEN)
    d.text((106, y), t, font=F("segoeui.ttf", 31), fill=WHITE)
    y += 58
d.rounded_rectangle([64, 612, 700, 678], radius=33, outline=GREEN, width=3)
d.ellipse([90, 634, 112, 656], fill=GREEN)
d.text((130, 625), "Live signal on a real account", font=F("segoeuib.ttf", 29), fill=GREEN)
d.text((760, 636), "Past results do not predict future results.", font=F("segoeui.ttf", 21), fill=DIM)
im.save("listings/gold_trinity_banner_v2.png")
print("ok")
