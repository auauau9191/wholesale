"""Lotwise textures and pictures, rendered offline in the brand palette.
Every texture is a material from the goods' journey: kraft paper, carton print, steel, felt, the sea, the shop.
Run: python3 gen-textures.py  (needs numpy, pillow, scipy, matplotlib; reads media/)."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
import math, random

rng = np.random.default_rng(7); random.seed(7)
OUT = "tex/"
INK = (21, 19, 15); KRAFT = (198, 160, 109); STEEL = (36, 40, 43); WHITE = (238, 240, 240); YEL = (255, 212, 0)

def tile_noise(n, scale, octaves=4):
    """Tileable fractal noise in [0,1] via FFT-filtered white noise."""
    f = np.zeros((n, n))
    for o in range(octaves):
        w = rng.standard_normal((n, n))
        k = np.fft.fftfreq(n)
        kx, ky = np.meshgrid(k, k)
        r = np.sqrt(kx**2 + ky**2) + 1e-6
        s = scale * (2 ** o)
        filt = np.exp(-((r / s) ** 2))
        f += np.real(np.fft.ifft2(np.fft.fft2(w) * filt)) / (2 ** o)
    f -= f.min(); f /= f.max(); return f

def save_alpha(a, rgb, name):
    a = np.clip(a, 0, 1)
    img = np.zeros(a.shape + (4,), np.uint8); img[..., :3] = rgb; img[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(img, "RGBA").save(OUT + name, optimize=True)

# 1. kraft paper: fibres and specks, an overlay of carton ink at low alpha (tileable 512)
n = 512
a = (tile_noise(n, 0.08) - 0.5) * 0.10
fib = np.zeros((n, n))
for _ in range(1400):
    x, y = rng.integers(0, n, 2); L = rng.integers(6, 26); ang = rng.uniform(-0.5, 0.5)
    for t in range(L):
        fib[int(y + t * math.sin(ang)) % n, int(x + t * math.cos(ang)) % n] += rng.uniform(0.25, 0.6)
fib = ndimage.gaussian_filter(fib, 0.6, mode="wrap")
spk = (rng.random((n, n)) > 0.9985) * rng.uniform(0.3, 0.8, (n, n))
save_alpha(np.clip(a, 0, 1) + fib * 0.09 + spk * 0.5, INK, "kraft.png")

# 2. white liner paper: softer fibres (tileable 512)
fib2 = ndimage.gaussian_filter(fib, 0.9, mode="wrap")
save_alpha(fib2 * 0.06 + (tile_noise(n, 0.05) * 0.035), INK, "paper.png")

# 3. speckled graphite for steel fields: fine light and dark specks (tileable 512)
lt = (rng.random((n, n)) > 0.992) * rng.uniform(0.15, 0.45, (n, n))
lt = ndimage.gaussian_filter(lt, 0.45, mode="wrap") * 2.2
save_alpha(lt, WHITE, "graphite.png")

# 4. felt for the display mat: matted fibres (tileable 512, opaque, used as a 3D texture)
base = np.array((96, 100, 103), float)
fel = tile_noise(n, 0.25) * 0.5 + tile_noise(n, 0.06) * 0.5
hair = np.zeros((n, n))
for _ in range(9000):
    x, y = rng.integers(0, n, 2); L = rng.integers(3, 11); ang = rng.uniform(0, math.pi)
    for t in range(L):
        hair[int(y + t * math.sin(ang)) % n, int(x + t * math.cos(ang)) % n] += rng.uniform(-1, 1)
hair = ndimage.gaussian_filter(hair, 0.5, mode="wrap")
v = (fel - 0.5) * 34 + hair * 26
img = np.clip(base[None, None, :] + v[..., None], 0, 255).astype(np.uint8)
Image.fromarray(img).save(OUT + "felt.jpg", quality=88)

# 5. single-hue landscape: headlands in steel-blue, shaded by stipple, transparent sky (2400 x 900)
W, H = 2400, 900
hue = np.array((44, 58, 70), float)  # deep steel blue; lighter layers mix toward the sky
canvas = np.zeros((H, W, 4), np.uint8)
xs = np.arange(W)
def ridge(base_y, amp, freq, seed):
    r = np.random.default_rng(seed); y = np.full(W, base_y, float)
    for k in range(7):
        f = freq * (2 ** k); pts = r.standard_normal(int(f) + 3)
        y += amp * (0.55 ** k) * np.interp(xs / W * (int(f) + 1), np.arange(len(pts)), pts)
    # headlands: flatten tops, steepen sides (cliffs)
    return base_y + np.sign(y - base_y) * np.abs(y - base_y) ** 0.85
layers = [(560, 120, 3, 11, 0.40), (640, 90, 4, 12, 0.62), (720, 70, 5, 13, 0.82), (810, 45, 6, 14, 1.0)]
for by, amp, fq, sd, depth in layers:
    top = ridge(by, amp, fq, sd)
    col = hue * depth + np.array((150, 170, 186)) * (1 - depth)
    yy = np.arange(H)[:, None]
    mask = yy >= top[None, :]
    # stippled shading: dot density rises toward each ridge's foot
    dist = np.clip((yy - top[None, :]) / 180.0, 0, 1)
    dots = rng.random((H, W)) < (0.03 + 0.45 * dist ** 1.3)
    shade = np.where(dots, 0.72, 1.0)
    for c in range(3):
        canvas[..., c] = np.where(mask, np.clip(col[c] * shade, 0, 255), canvas[..., c])
    canvas[..., 3] = np.where(mask, 255, canvas[..., 3])
Image.fromarray(canvas, "RGBA").save(OUT + "hills.png", optimize=True)

# 6. cloud sky: grainy single-hue sky (1600 x 1000)
W2, H2 = 1600, 1000
cl = np.array(Image.fromarray((tile_noise(1024, 0.0016, 4) * 255).astype(np.uint8)).resize((W2, H2), Image.BICUBIC), float) / 255
cl = ndimage.gaussian_filter(np.clip((cl - 0.52) * 2.2, 0, 1), 6) ** 1.1
grad = np.linspace(0, 1, H2)[:, None]
sky_top = np.array((62, 78, 92)); sky_bot = np.array((168, 184, 196))
sky = sky_top * (1 - grad[..., None]) + sky_bot * grad[..., None]
sky = sky * (1 - cl[..., None] * 0.55) + np.array((236, 240, 242)) * cl[..., None] * 0.55
sky += rng.normal(0, 7, (H2, W2, 1))  # grain
Image.fromarray(np.clip(sky, 0, 255).astype(np.uint8)).save(OUT + "sky.jpg", quality=82)

# 7. contour lines: a depth chart of the sea between Guangzhou and Sydney (transparent, white lines)
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
f = tile_noise(256, 0.006, 2)
fig = plt.figure(figsize=(16, 10), dpi=100); ax = fig.add_axes([0, 0, 1, 1]); ax.axis("off")
ax.contour(np.array(Image.fromarray((f * 255).astype(np.uint8)).resize((160, 100), Image.BICUBIC)) / 255.0, levels=14, colors="#eef0f0", linewidths=0.9, alpha=0.55)
fig.savefig(OUT + "contours.svg", transparent=True); plt.close(fig)

# 8. impressionist painting of a shop aisle: oriented brush strokes, coarse to fine
src = Image.open("media/retail-aisle-shelves.jpg").convert("RGB")
src = src.resize((1000, 1500), Image.LANCZOS)
a = np.asarray(src, float)
g = ndimage.gaussian_filter(a.mean(2), 3)
gx = ndimage.sobel(g, 1); gy = ndimage.sobel(g, 0)
ang = np.arctan2(gy, gx) + math.pi / 2
S = 2  # draw at 2x, then reduce for soft edges
paint = Image.fromarray(ndimage.gaussian_filter(a, (12, 12, 0)).astype(np.uint8)).resize((1000 * S, 1500 * S))
d = ImageDraw.Draw(paint)
for radius, count, blur in [(16, 5000, 9), (10, 11000, 5), (6, 16000, 2.5)]:
    ref = ndimage.gaussian_filter(a, (blur, blur, 0))
    for _ in range(count):
        x = random.randrange(1000); y = random.randrange(1500)
        c = ref[y, x] * random.uniform(0.88, 1.14) + np.array([random.uniform(-18, 18) for _ in range(3)])
        t = ang[y, x] + random.uniform(-0.25, 0.25); L = radius * random.uniform(1.4, 2.6)
        dx, dy = math.cos(t) * L, math.sin(t) * L
        d.line([(S * (x - dx), S * (y - dy)), (S * (x + dx), S * (y + dy))], fill=tuple(int(v) for v in np.clip(c, 0, 255)), width=int(S * radius * 0.9))
paint = paint.resize((1000, 1500), Image.LANCZOS)
paint.save(OUT + "shop-painted.jpg", quality=84)

print("done")

# 9. carton print: one ink on kraft, the product in halftone (the way corrugated cartons are printed)
from PIL import ImageFont
def halftone(gray, cell):
    """gray: float array 0 (ink) .. 1 (paper). Returns a mask of round dots on a 45-degree screen."""
    h, w = gray.shape; out = Image.new("L", (w * 2, h * 2), 0); d = ImageDraw.Draw(out)
    c, s = math.cos(math.pi / 4), math.sin(math.pi / 4)
    for gy in range(-h, 2 * h, cell):
        for gx in range(-w, 2 * w, cell):
            x = gx * c - gy * s + w / 2; y = gx * s + gy * c
            if 0 <= x < w and 0 <= y < h:
                r = (1 - gray[int(y), int(x)]) ** 0.8 * cell * 0.62
                if r > 0.4: d.ellipse([2 * (x - r), 2 * (y - r), 2 * (x + r), 2 * (y + r)], fill=255)
    return out.resize((w, h), Image.LANCZOS)
jug = Image.open("tex/jug-cut.png").convert("RGBA")
CW, CH = 768, 576
card = Image.new("RGB", (CW, CH), KRAFT)
kr = Image.open("tex/kraft.png").resize((CW, CW)).crop((0, 0, CW, CH)); card.paste(Image.new("RGB", (CW, CH), INK), (0, 0), kr.getchannel("A"))
jw = 300; jh = int(jug.height * jw / jug.width)
jg = jug.resize((jw, jh), Image.LANCZOS)
gray = np.asarray(jg.convert("L"), float) / 255
alpha = np.asarray(jg.getchannel("A"), float) / 255
tone = 1 - alpha * (1 - np.clip(gray * 1.25, 0, 1)) * 0.95
dots = halftone(tone, 7)
inkimg = Image.new("RGB", (jw, jh), INK)
card.paste(inkimg, (60, (CH - jh) // 2 + 10), dots)
d = ImageDraw.Draw(card)
f6 = ImageFont.truetype("/tmp/stix600.ttf", 54); f4 = ImageFont.truetype("/tmp/stix400.ttf", 30)
d.text((400, 150), "Milk jug", font=f6, fill=INK); d.text((400, 212), "600 ml", font=f6, fill=INK)
d.text((400, 300), "CF-CN208-0385", font=f4, fill=INK)
d.text((400, 340), "Stainless steel", font=f4, fill=INK)
# 'this way up': two arrows, the one symbol every carton carries
for ax in (640, 690):
    d.polygon([(ax, 430), (ax - 16, 462), (ax + 16, 462)], fill=INK); d.rectangle([ax - 5, 462, ax + 5, 500], fill=INK)
d.rectangle([400, 520, 700, 526], fill=INK)
card.save(OUT + "carton.png", optimize=True)

# 10. the sample's dispatch label: thermal printers can only print dots, so the photo is dithered
lab = Image.new("RGBA", jug.size, (255, 255, 255, 255)); lab.alpha_composite(jug)
lab = lab.convert("L").resize((240, int(240 * jug.height / jug.width)), Image.LANCZOS)
lab = Image.eval(lab, lambda v: int(min(255, v * 1.15)))
lab.convert("1").save(OUT + "label-jug.png", optimize=True)
print("print done")
