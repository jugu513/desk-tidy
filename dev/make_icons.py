"""生成桌面整理图标（PNG + ICO）。用法：python3 dev/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "src-tauri" / "icons"
ICONS.mkdir(parents=True, exist_ok=True)

SIZE = 512
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 阴影
d.rounded_rectangle((44, 56, 468, 480), radius=96, fill=(90, 62, 10, 60))
# 底板：暖琥珀色
d.rounded_rectangle((40, 40, 464, 464), radius=92, fill=(224, 162, 26, 255))

# 四个分区格子
cream = (255, 250, 240, 255)
soft = (214, 235, 255, 255)
d.rounded_rectangle((92, 92, 245, 245), radius=34, fill=cream)
d.rounded_rectangle((267, 92, 420, 245), radius=34, fill=cream)
d.rounded_rectangle((92, 267, 245, 420), radius=34, fill=soft)
d.rounded_rectangle((267, 267, 420, 420), radius=34, fill=cream)

# 格子里的文件行
line = (190, 136, 20, 200)
for y in (136, 170, 204):
    d.rounded_rectangle((116, y, 221 if y < 200 else 180, y + 16), radius=8, fill=line)
for y in (136, 170):
    d.rounded_rectangle((291, y, 396 if y < 160 else 350, y + 16), radius=8, fill=line)
# 左下格：一个小文件夹
d.rounded_rectangle((116, 300, 158, 322), radius=8, fill=(63, 134, 201, 255))
d.rounded_rectangle((116, 318, 221, 392), radius=14, fill=(63, 134, 201, 255))
for y in (332, 356):
    d.rounded_rectangle((291, y, 396 if y < 340 else 350, y + 16), radius=8, fill=line)

img.save(ICONS / "icon.png")
img.save(ICONS / "512x512.png")
img.resize((256, 256), Image.LANCZOS).save(ICONS / "256x256.png")
img.resize((128, 128), Image.LANCZOS).save(ICONS / "128x128.png")
img.resize((256, 256), Image.LANCZOS).save(ICONS / "128x128@2x.png")
img.resize((32, 32), Image.LANCZOS).save(ICONS / "32x32.png")
img.resize((256, 256), Image.LANCZOS).save(
    ICONS / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
)
print("icons written to", ICONS)
