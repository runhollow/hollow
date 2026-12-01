# NOTE: the site icons now come from brand/logo/hollow-avatar-1000.png (the account logo); running this script
# overwrites them with the older art.
# Hollow logo art: the trident mark in a black "port" with pixel corners, over the hero's dark grid and a soft glow,
# with one pulse of light running into it. Kept quiet on purpose. Run from the repo root:
#   python brand/logo/make-logo.py
# Writes brand/logo/hollow-logo-{1024,512}.png, and the site's icons and share image:
# apps/web/public/icon.png (512), apple-icon.png (180), og.png (1200x630). Needs Pillow; reads the mark's mask,
# apps/web/public/brand/hollow-mark.png.
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import math

MARK = Image.open("apps/web/public/brand/hollow-mark.png").convert("RGBA").split()[3]

def render(W, H, k=2):
    """Draws at k times the size, then scales down for clean edges. The port is sized from the shorter side."""
    W, H = W * k, H * k
    u = min(W, H) / 2048                  # 1 at the square master size
    C = round(128 * u)                    # grid cell
    mx, my = W // 2, H // 2
    # line the grid up so a corner sits on the centre
    ox, oy = mx % C, my % C
    img = Image.new("RGB", (W, H), (0, 0, 0))

    grid = Image.new("L", (W, H), 0)
    g = ImageDraw.Draw(grid)
    for x in range(ox, W + 1, C): g.line([(x, 0), (x, H)], fill=46, width=max(1, round(2 * u)))
    for y in range(oy, H + 1, C): g.line([(0, y), (W, y)], fill=46, width=max(1, round(2 * u)))
    R = max(W, H) * 0.62
    fade = Image.radial_gradient("L").resize((W, H)) if W == H else Image.radial_gradient("L").resize((max(W, H),) * 2).crop(((max(W, H) - W) // 2, (max(W, H) - H) // 2, (max(W, H) + W) // 2, (max(W, H) + H) // 2))
    grid = ImageChops.multiply(grid, fade.point(lambda p: max(0, 255 - int(p * 1.35))))
    img.paste((255, 255, 255), (0, 0), grid)

    d = ImageDraw.Draw(img)
    dot = max(1, round(3 * u))
    for x in range(ox, W + 1, C):
        for y in range(oy, H + 1, C):
            a = int(30 + 120 * max(0.0, 1 - math.hypot(x - mx, y - my) / (R * 0.8)))
            d.rectangle([x - dot, y - dot, x + dot, y + dot], fill=(a, a, a))

    # two cells lit, quietly (placed relative to the centre)
    for cx, cy, a in [(-5, -4, 16), (4, 3, 12)]:
        x, y = mx + cx * C, my + cy * C
        d.rectangle([x + 3, y + 3, x + C - 3, y + C - 3], fill=(a, a, a), outline=(a * 3,) * 3, width=max(1, round(2 * u)))

    glow = Image.new("L", (W, H), 0)
    r = 560 * u
    ImageDraw.Draw(glow).ellipse([mx - r, my - r, mx + r, my + r], fill=70)
    img = Image.composite(Image.new("RGB", (W, H), (255, 255, 255)), img, glow.filter(ImageFilter.GaussianBlur(260 * u)))

    # one pulse running along the centre line into the port, from the left
    P = round(380 * u)
    line = Image.new("L", (W, H), 0)
    ld = ImageDraw.Draw(line)
    xe, seg, lw = mx - P, 13 * u, max(2, round(4 * u))
    for i in range(40):
        x1 = xe - 520 * u + i * seg
        ld.line([(x1, my), (x1 + seg, my)], fill=int(20 + 200 * i / 40), width=lw)
    h = 9 * u
    ld.rectangle([xe - h, my - h, xe + h, my + h], fill=255)
    img.paste((255, 255, 255), (0, 0), ImageChops.add(line, line.filter(ImageFilter.GaussianBlur(14 * u))))

    d = ImageDraw.Draw(img)
    d.rectangle([mx - P, my - P, mx + P, my + P], fill=(0, 0, 0), outline=(80, 80, 80), width=max(1, round(3 * u)))
    T, Wt, gap = round(64 * u), round(14 * u), round(22 * u)
    ax, ay, bx, by = mx - P - gap, my - P - gap, mx + P + gap, my + P + gap
    for rr in [(ax, ay, ax + T, ay + Wt), (ax, ay, ax + Wt, ay + T), (bx - T, by - Wt, bx, by), (bx - Wt, by - T, bx, by)]:
        d.rectangle(rr, fill=(255, 255, 255))

    m = round(640 * u)
    alpha = Image.new("L", (W, H), 0)
    alpha.paste(MARK.resize((m, m), Image.LANCZOS), (mx - m // 2, my - m // 2))
    img.paste((255, 255, 255), (0, 0), alpha.filter(ImageFilter.GaussianBlur(30 * u)).point(lambda p: int(p * 0.55)))
    img.paste((255, 255, 255), (0, 0), alpha)
    return img.resize((W // k, H // k), Image.LANCZOS)

sq = render(1024, 1024)
sq.save("brand/logo/hollow-logo-1024.png")
sq.resize((512, 512), Image.LANCZOS).save("brand/logo/hollow-logo-512.png")
# tab icons are tiny, so they keep just the port and its corners, cropped close
icon = sq.crop((512 - 236, 512 - 236, 512 + 236, 512 + 236))
icon.resize((512, 512), Image.LANCZOS).save("apps/web/public/icon.png")
icon.resize((180, 180), Image.LANCZOS).save("apps/web/public/apple-icon.png")
icon.resize((192, 192), Image.LANCZOS).save("apps/web/public/icon-192.png")
# installed-app icon that launchers crop to a circle or squircle: keep the port inside the middle 80%
sq.crop((512 - 330, 512 - 330, 512 + 330, 512 + 330)).resize((512, 512), Image.LANCZOS).save("apps/web/public/icon-maskable.png")
render(1200, 630).save("apps/web/public/og.png")
print("ok")
