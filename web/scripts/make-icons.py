"""
Render the Inkwell nib to the PWA icon PNGs.

    python scripts/make-icons.py      (from web/, needs Pillow)

The mark is authored once as the SEGMENTS below and mirrored into
public/favicon.svg and src/brand/Logo.tsx. This re-derives the geometry from the
same control points, flattens the cubics, supersamples 4x and downsamples with
Lanczos. Run it again whenever the mark changes, and copy the printed transform
into favicon.svg so all three stay in step.

Shape notes: the silhouette has to read as a fountain-pen nib, not a map pin.
That difference is entirely in the proportions -- wide flat shoulders across the
top, then a long taper to a sharp point, with the slit running almost the whole
way down. A domed top over a short taper is a pin.
"""
from pathlib import Path

from PIL import Image, ImageDraw

TILE = "#0D1117"
INK = "#2FB79C"
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"

SS = 4
BASE = 512

# The nib outline, in the 32-unit authoring space, as cubic beziers.
SEGMENTS = [
    ((6.2, 8.5), (8.5, 3.2), (23.5, 3.2), (25.8, 8.5)),       # shoulders
    ((25.8, 8.5), (26.0, 13.0), (21.5, 23.0), (16.0, 30.4)),  # right taper
    ((16.0, 30.4), (10.5, 23.0), (6.0, 13.0), (6.2, 8.5)),    # left taper
]
HOLE = (16.0, 11.2, 2.5)                 # cx, cy, r
SLIT = (15.15, 14.0, 16.85, 28.4, 0.85)  # x0, y0, x1, y1, r


def cubic(p0, c1, c2, p3, steps=200):
    out = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        out.append((
            u*u*u*p0[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*p3[0],
            u*u*u*p0[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*p3[1],
        ))
    return out


raw = []
for seg in SEGMENTS:
    raw.extend(cubic(*seg)[:-1])

# Fit the true outline bbox into the tile, so the mark is optically centred
# rather than centred on its nominal control points.
xs = [p[0] for p in raw]
ys = [p[1] for p in raw]
bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
print(f"nib bbox in 32-space: x {bx0:.2f}..{bx1:.2f}  y {by0:.2f}..{by1:.2f}")

size = BASE * SS
inset = 0.19 * size                       # padding inside the tile
fit = (size - 2 * inset) / max(bx1 - bx0, by1 - by0)
tx = (size - (bx1 - bx0) * fit) / 2 - bx0 * fit
ty = (size - (by1 - by0) * fit) / 2 - by0 * fit

# The same transform expressed for the 64-unit favicon.svg viewBox.
print(f"favicon transform: translate({tx / (size / 64):.2f} {ty / (size / 64):.2f}) "
      f"scale({fit / (size / 64):.3f})")


def pt(x, y):
    return (x * fit + tx, y * fit + ty)


img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, size - 1, size - 1], radius=15.0 / 64.0 * size, fill=TILE)
d.polygon([pt(*p) for p in raw], fill=INK)

# Breather hole and slit are cut back to the tile colour, matching the evenodd
# cut-outs in the SVG.
hx, hy = pt(HOLE[0], HOLE[1])
hr = HOLE[2] * fit
d.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=TILE)

sx0, sy0 = pt(SLIT[0], SLIT[1])
sx1, sy1 = pt(SLIT[2], SLIT[3])
d.rounded_rectangle([sx0, sy0, sx1, sy1], radius=SLIT[4] * fit, fill=TILE)

for px in (192, 512):
    dest = OUT / f"icon-{px}.png"
    img.resize((px, px), Image.LANCZOS).save(dest)
    print("wrote", dest)
