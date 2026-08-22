"""
Render the Sedge mark to the PWA icon PNGs.

    python scripts/make-icons.py      (from web/, needs Pillow)

The mark is authored once as the curves below and mirrored into
public/favicon.svg and src/brand/Logo.tsx. This re-derives the geometry from the
same control points, flattens the cubics, supersamples 4x and downsamples with
Lanczos. Run it again whenever the mark changes, and copy the printed transform
into favicon.svg so all three stay in step.

Shape notes: a sedge blade, because papyrus is a sedge -- the riverside plant
the first paper was made from. Sedges have edges (that is the botanical
mnemonic: triangular stems, unlike round rushes), so the blade is drawn hard and
tapering rather than soft and rounded. It is close kin to a pen nib, which is
the point: the silhouette carries over from the old mark, the meaning changes.
"""
from pathlib import Path

from PIL import Image, ImageDraw

TILE = "#0D1117"
INK = "#2FB79C"
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"

SS = 4
BASE = 512

# The blade outline, in the 32-unit authoring space, as cubic beziers.
# Base sits low and left; the tip leans right, the way a blade bends under
# its own weight.
BLADE = [
    ((13.0, 29.5), (12.6, 20.5), (15.4, 10.0), (21.5, 3.2)),   # inner edge, base -> tip
    ((21.5, 3.2), (22.6, 12.5), (19.5, 23.0), (13.0, 29.5)),   # outer edge, tip -> base
]
# The midrib, cut straight out of the blade so it works on any background.
RIB = [
    ((13.6, 28.3), (15.0, 21.5), (18.8, 12.0), (21.0, 4.5)),
    ((21.0, 4.5), (19.9, 12.4), (16.6, 22.0), (13.6, 28.3)),
]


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


def flatten(segments):
    pts = []
    for seg in segments:
        pts.extend(cubic(*seg)[:-1])
    return pts


blade = flatten(BLADE)
rib = flatten(RIB)

xs = [p[0] for p in blade]
ys = [p[1] for p in blade]
bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
print(f"blade bbox in 32-space: x {bx0:.2f}..{bx1:.2f}  y {by0:.2f}..{by1:.2f}")

size = BASE * SS
inset = 0.20 * size
fit = (size - 2 * inset) / max(bx1 - bx0, by1 - by0)
tx = (size - (bx1 - bx0) * fit) / 2 - bx0 * fit
ty = (size - (by1 - by0) * fit) / 2 - by0 * fit
print(f"favicon transform: translate({tx/(size/64):.2f} {ty/(size/64):.2f}) "
      f"scale({fit/(size/64):.3f})")


def pt(x, y):
    return (x * fit + tx, y * fit + ty)


img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, size - 1, size - 1], radius=15.0 / 64.0 * size, fill=TILE)
d.polygon([pt(*p) for p in blade], fill=INK)
d.polygon([pt(*p) for p in rib], fill=TILE)

for px in (192, 512):
    dest = OUT / f"icon-{px}.png"
    img.resize((px, px), Image.LANCZOS).save(dest)
    print("wrote", dest)
