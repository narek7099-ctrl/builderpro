#!/usr/bin/env python3
"""Every BuilderPro icon, drawn from one mark on a white background.

  python3 tools/brand-icons.py

Source: brand-social/builderpro-logo-clear.png (the hexagon mark, clear background).
Writes the website tab icon, the home-screen and installed-app icons, the phone
apps' launcher icons and the white profile picture. The clear marks used inside
pages (assets/brand/logo-mark-*.png) are left as they are: pages are white already.
"""
import glob, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = Image.open(os.path.join(ROOT, "brand-social/builderpro-logo-clear.png")).convert("RGBA")
MARK = SRC.crop(SRC.getbbox())          # the hexagon alone
WHITE = (255, 255, 255, 255)


def tile(size, fill, shape="square", radius=0.0):
    """White tile of `size` px with the mark filling `fill` of its height.
    shape: square | round (circle, clear outside) | soft (rounded corners, clear outside)."""
    big = size * 4                        # draw large, shrink once: clean edges at 16px
    im = Image.new("RGBA", (big, big), WHITE)
    h = round(big * fill)
    w = round(MARK.width * h / MARK.height)
    m = MARK.resize((w, h), Image.LANCZOS)
    im.alpha_composite(m, ((big - w) // 2, (big - h) // 2))
    if shape != "square":
        mask = Image.new("L", (big, big), 0)
        d = ImageDraw.Draw(mask)
        if shape == "round":
            d.ellipse((0, 0, big - 1, big - 1), fill=255)
        else:
            d.rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * radius), fill=255)
        im.putalpha(mask)
    return im.resize((size, size), Image.LANCZOS)


def save(im, rel, flat=False):
    p = os.path.join(ROOT, rel)
    (im.convert("RGB") if flat else im).save(p, optimize=True)
    print("wrote", rel, im.size)


# --- website and installed web app
for rel in ("assets/app/apple-touch-icon.png", "assets/brand/apple-touch-icon.png"):
    save(tile(180, 0.70), rel, flat=True)
save(tile(192, 0.70), "assets/app/icon-192.png", flat=True)
save(tile(512, 0.70), "assets/app/icon-512.png", flat=True)
save(tile(192, 0.52), "assets/app/icon-maskable-192.png", flat=True)   # mark stays inside the safe circle
save(tile(512, 0.52), "assets/app/icon-maskable-512.png", flat=True)
save(tile(32, 0.84, "soft", 0.22), "assets/brand/favicon-32.png")
save(tile(64, 0.84, "soft", 0.22), "assets/brand/favicon-64.png")
ico = tile(96, 0.84, "soft", 0.22)
ico.save(os.path.join(ROOT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (96, 96)])
print("wrote favicon.ico")

# --- phone apps (Capacitor shell in mobile/)
save(tile(1024, 0.66), "mobile/resources/icon-only.png", flat=True)
save(Image.new("RGB", (1024, 1024), "#ffffff"), "mobile/resources/icon-background.png")
save(tile(1024, 0.66), "mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", flat=True)  # no clear pixels: the App Store refuses them
for d in sorted(glob.glob(os.path.join(ROOT, "mobile/android/app/src/main/res/mipmap-*dpi"))):
    rel = os.path.relpath(d, ROOT)
    if not os.path.exists(os.path.join(d, "ic_launcher.png")):
        continue
    n = Image.open(os.path.join(d, "ic_launcher.png")).size[0]
    save(tile(n, 0.66), rel + "/ic_launcher.png", flat=True)
    save(tile(n, 0.62, "round"), rel + "/ic_launcher_round.png")
    b = Image.open(os.path.join(d, "ic_launcher_background.png")).size
    save(Image.new("RGB", b, "#ffffff"), rel + "/ic_launcher_background.png")

# --- the white profile picture for social pages
save(tile(1080, 0.60), "brand-social/builderpro-profile-white.png", flat=True)

# --- the small icons the phone shell's own manifest lists
for p in sorted(glob.glob(os.path.join(ROOT, "mobile/icons/icon-*.webp"))):
    n = int(os.path.basename(p)[5:-5])
    tile(n, 0.70).convert("RGB").save(p, "WEBP", quality=95, method=6)
    print("wrote", os.path.relpath(p, ROOT), n)

# --- opening screens: the app is white, so the dark-mode opening screen is the white one too
import shutil
pairs = [("mobile/resources/splash.png", "mobile/resources/splash-dark.png")]
ios = "mobile/ios/App/App/Assets.xcassets/Splash.imageset/"
pairs += [(ios + "Default@%dx~universal~anyany.png" % k, ios + "Default@%dx~universal~anyany-dark.png" % k) for k in (1, 2, 3)]
res = "mobile/android/app/src/main/res/"
for d in sorted(glob.glob(os.path.join(ROOT, res, "drawable*night*"))):
    night = os.path.basename(d)
    day = night.replace("-night", "")
    if os.path.exists(os.path.join(ROOT, res, day, "splash.png")):
        pairs.append((res + day + "/splash.png", res + night + "/splash.png"))
for a, b in pairs:
    shutil.copyfile(os.path.join(ROOT, a), os.path.join(ROOT, b))
    print("copied", a, "->", b)
