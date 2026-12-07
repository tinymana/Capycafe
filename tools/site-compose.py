#!/usr/bin/env python3
"""Frames the game screenshots in simple device bezels and writes the website images."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

TMP = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/capycafe-shots")
OUT = Path("site/assets")
OUT.mkdir(parents=True, exist_ok=True)
SRC = Path("art/source")
PUB = Path("public/assets")


def webp(img, name, width=None, q=84):
    if width and img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(OUT / name, "WEBP", quality=q, method=6)


def device(shot, radius, bezel, color=(29, 20, 40)):
    """Rounded device frame around a screenshot (transparent outside)."""
    w, h = shot.size
    W, H = w + bezel * 2, h + bezel * 2
    frame = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((0, 0, W - 1, H - 1), radius=radius + bezel, fill=color + (255,))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
    frame.paste(shot.convert("RGB"), (bezel, bezel), mask)
    return frame


def row(images, gap, align="bottom"):
    W = sum(i.width for i in images) + gap * (len(images) - 1)
    H = max(i.height for i in images)
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    x = 0
    for i in images:
        y = H - i.height if align == "bottom" else (H - i.height) // 2
        canvas.alpha_composite(i, (x, y))
        x += i.width + gap
    return canvas


def shot(name):
    return Image.open(TMP / f"{name}.png").convert("RGB")


# Landscape tablet screenshots, framed.
for name in ["blend", "serve", "decorate"]:
    webp(device(shot(name), radius=28, bezel=22), f"{name}.webp", width=1280)

# Three phones side by side.
phones = [device(shot(n), radius=70, bezel=26) for n in ["phone-menu", "phone-guided", "phone-hint"]]
webp(row(phones, 60, "center"), "phones.webp", width=1280)

# Co-op: host phone (lobby) next to the guest's iPad, plus host's blender view.
ipad = device(shot("coop-counter"), radius=40, bezel=34)
phone = device(shot("coop-blender"), radius=70, bezel=26)
phone = phone.resize((round(phone.width * ipad.height * 0.78 / phone.height), round(ipad.height * 0.78)), Image.LANCZOS)
webp(row([phone, ipad], 70), "coop.webp", width=1280)
lobby = device(shot("coop-lobby"), radius=70, bezel=26)
webp(lobby, "lobby.webp", width=520)

# Hero: the customer-queue promo without its painted logo.
queue = Image.open(SRC / "promo-customer-queue.png").convert("RGB").crop((0, 0, 1160, 941))
webp(queue, "hero.webp", width=1600, q=80)

# Crew pictures: the Capy Kart capys and the three customers.
for name in ["staff-capy", "staff-partner", "avatar-dottie", "avatar-shelly", "avatar-bunbun"]:
    Image.open(PUB / f"{name}.webp").save(OUT / f"{name}.webp", "WEBP", quality=88)
for name in ["logo.webp", "icon-192.png", "apple-touch-icon.png"]:
    (OUT / name).write_bytes((PUB / name).read_bytes())
print("site images written to", OUT)
