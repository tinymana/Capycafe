#!/usr/bin/env python3
"""Turn the supplied Capy Café art in art/source/ into web assets in public/assets/.

Run from the repo root:  python3 scripts/prepare-art.py
Needs Pillow (pip install pillow). Re-run whenever the source art changes.

Crops avoid the painted logo and painted button labels in the concept art so the
game can draw its real logo image and real HTML buttons on top.
"""
from pathlib import Path
from PIL import Image

SRC = Path("art/source")
OUT = Path("public/assets")
OUT.mkdir(parents=True, exist_ok=True)


def save_jpg(img, name, width):
    img = img.convert("RGB")
    h = round(img.height * width / img.width)
    img.resize((width, h), Image.LANCZOS).save(OUT / name, "JPEG", quality=82, optimize=True, progressive=True)


def save_webp(img, name, width):
    h = round(img.height * width / img.width)
    img.resize((width, h), Image.LANCZOS).save(OUT / name, "WEBP", quality=86, method=6)


start = Image.open(SRC / "start-screen-concept.png")
queue = Image.open(SRC / "promo-customer-queue.png")
promo = Image.open(SRC / "promo-blend-serve-decorate.png")
sunset = Image.open(SRC / "promo-sunset-cheers.png")
splash = Image.open(SRC / "promo-blender-splash.png")
logo = Image.open(SRC / "logo-transparent.png")

# Title background plate: left part of the start-screen concept (no painted buttons/logo).
save_jpg(start.crop((0, 0, 975, 941)), "title-plate.jpg", 1100)
# Results background: sunset promo without its painted logo.
save_jpg(sunset.crop((0, 0, 1180, 941)), "results-plate.jpg", 1200)
# Loading / connecting background: blender splash promo without its painted logo.
save_jpg(splash.crop((0, 0, 1220, 941)), "loading-plate.jpg", 1200)

# Transparent logo.
save_webp(logo, "logo.webp", 900)
logo.resize((450, 300), Image.LANCZOS).save(OUT / "logo.png", optimize=True)

# Character avatars (square crops, shown in circles).
avatars = {
    "avatar-capy": (start, (200, 220, 560, 560)),
    "avatar-partner": (start, (640, 340, 900, 600)),
    "avatar-shelly": (queue, (1010, 440, 1230, 660)),  # turtle
    "avatar-dottie": (promo, (1210, 450, 1430, 670)),  # duck
    "avatar-bunbun": (queue, (1305, 420, 1455, 570)),  # bunny
}
for name, (img, box) in avatars.items():
    img.crop(box).convert("RGB").resize((240, 240), Image.LANCZOS).save(OUT / f"{name}.webp", "WEBP", quality=86)

# Social / favicon.
logo.resize((192, 128), Image.LANCZOS).save(OUT / "icon-192.png")
start.crop((200, 220, 560, 560)).convert("RGB").resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png")
save_jpg(promo, "og-image.jpg", 1200)
print("art written to", OUT)
