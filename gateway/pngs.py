"""Генерация PNG для демо-снимков."""
import math
import random
import struct
import zlib


def png(w, h, pixel):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw.extend(pixel(x, y))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def ultrasound(seed=1, w=320, h=240):
    rnd = random.Random(seed)
    noise = [[rnd.random() for _ in range(w)] for _ in range(h)]
    cx, top = w / 2, 10
    blob_x, blob_y, blob_r = w * (0.4 + 0.2 * rnd.random()), h * 0.55, 30 + 15 * rnd.random()

    def px(x, y):
        dx, dy = x - cx, y - top
        ang = math.atan2(dx, dy)
        r = math.hypot(dx, dy)
        if abs(ang) > 0.62 or r > h - 15 or r < 20:
            return (0, 0, 0)
        v = 60 + 120 * noise[y][x] * (1 - r / h * 0.6)
        if math.hypot(x - blob_x, y - blob_y) < blob_r:
            v *= 0.25
        v = int(max(0, min(255, v)))
        return (v, v, v)
    return png(w, h, px)


def signature(seed=1, w=240, h=90):
    rnd = random.Random(seed)
    a, b, c = 1 + rnd.random(), 2 + rnd.random() * 2, rnd.random() * 3
    pts = set()
    for i in range(1200):
        t = i / 1200
        x = int(15 + t * (w - 30))
        y = int(h / 2 + 22 * math.sin(t * math.pi * a * 3 + c) * math.cos(t * math.pi * b))
        for dx in (0, 1):
            for dy in (0, 1):
                pts.add((x + dx, y + dy))
    return png(w, h, lambda x, y: (25, 55, 160) if (x, y) in pts else (255, 255, 255))


def stamp(w=140, h=140):
    cx, cy = w / 2, h / 2
    def px(x, y):
        r = math.hypot(x - cx, y - cy)
        if 62 < r < 67 or 44 < r < 47:
            return (40, 80, 190)
        return (255, 255, 255)
    return png(w, h, px)
