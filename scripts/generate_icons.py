#!/usr/bin/env python3
"""Generate the extension's PNG icons with a tiny pure-Python rasterizer."""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
SIZES = [16, 32, 48, 128]

SHIELD = [
    (0.50, 0.15), (0.70, 0.21), (0.80, 0.26), (0.80, 0.47), (0.73, 0.66),
    (0.62, 0.79), (0.50, 0.87), (0.38, 0.79), (0.27, 0.66), (0.20, 0.47),
    (0.20, 0.26), (0.30, 0.21),
]
PLAY = [(0.42, 0.34), (0.42, 0.64), (0.68, 0.49)]


def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def in_rounded_rect(x, y, r):
    if x < 0 or x > 1 or y < 0 or y > 1:
        return False
    cx = min(max(x, r), 1 - r)
    cy = min(max(y, r), 1 - r)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def sample(x, y):
    if not in_rounded_rect(x, y, 0.225):
        return (0, 0, 0, 0)
    # Diagonal indigo -> sky gradient with a soft top-left highlight.
    t = max(0.0, min(1.0, (x * 0.55 + y * 0.75)))
    c = mix((67, 56, 202), (14, 165, 233), t)
    glow = max(0.0, 1.0 - math.hypot(x - 0.24, y - 0.18) / 0.62)
    c = mix(c, (129, 140, 248), glow * 0.28)
    if point_in_poly(x, y, SHIELD):
        # Slight inner shading at the bottom of the shield.
        shade = max(0.0, (y - 0.55) / 0.35)
        white = mix((255, 255, 255), (214, 226, 255), shade * 0.55)
        if point_in_poly(x, y, PLAY):
            return (30, 27, 75, 255)
        return (int(white[0]), int(white[1]), int(white[2]), 255)
    return (int(c[0]), int(c[1]), int(c[2]), 255)


def render(size, ss=4):
    rows = []
    inv = 1.0 / (size * ss)
    for py in range(size):
        row = bytearray()
        for px in range(size):
            r = g = b = a = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    x = (px * ss + sx + 0.5) * inv
                    y = (py * ss + sy + 0.5) * inv
                    cr, cg, cb, ca = sample(x, y)
                    r += cr * ca
                    g += cg * ca
                    b += cb * ca
                    a += ca
            if a > 0:
                row += bytes((int(round(r / a)), int(round(g / a)), int(round(b / a)), int(round(a / (ss * ss)))))
            else:
                row += b"\x00\x00\x00\x00"
        rows.append(bytes(row))
    raw = b"".join(b"\x00" + r for r in rows)
    return raw


def write_png(path, size, raw):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in SIZES:
        raw = render(size, 4 if size <= 48 else 3)
        path = os.path.join(OUT_DIR, f"icon{size}.png")
        write_png(path, size, raw)
        print("wrote", path)


if __name__ == "__main__":
    main()
