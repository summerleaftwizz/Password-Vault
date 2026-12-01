"""Генератор иконки приложения «Сейф»."""

from PIL import Image, ImageDraw, ImageFilter

S = 512
WHITE = (248, 250, 255, 255)
KEYHOLE = (79, 70, 229, 255)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


# --- диагональный градиент фиолетовый -> индиго -> циан ---
c1 = (124, 58, 237)
c2 = (79, 70, 229)
c3 = (34, 211, 238)

base = Image.new("RGB", (S, S))
px = base.load()
for y in range(S):
    for x in range(S):
        t = (x + y) / (2 * (S - 1))
        if t < 0.55:
            color = lerp(c1, c2, t / 0.55)
        else:
            color = lerp(c2, c3, (t - 0.55) / 0.45)
        px[x, y] = color

base = base.convert("RGBA")

# --- верхний блик ---
gloss = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(gloss)
gd.ellipse((-int(S * 0.35), -int(S * 0.60), int(S * 0.80), int(S * 0.38)), fill=(255, 255, 255, 46))
gloss = gloss.filter(ImageFilter.GaussianBlur(70))
base = Image.alpha_composite(base, gloss)

# --- силуэт замка и тень ---
sil = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sd = ImageDraw.Draw(sil)
sd.arc((207, 165, 305, 263), 180, 360, fill=(0, 0, 0, 255), width=34)
sd.line([(207, 214), (207, 252)], fill=(0, 0, 0, 255), width=34)
sd.line([(305, 214), (305, 252)], fill=(0, 0, 0, 255), width=34)
sd.rounded_rectangle((154, 246, 358, 386), radius=38, fill=(0, 0, 0, 255))

shadow_alpha = sil.getchannel("A").filter(ImageFilter.GaussianBlur(16))
shadow_alpha = shadow_alpha.point(lambda a: int(a * 0.50))
shadow = Image.new("RGBA", (S, S), (28, 15, 66, 0))
shadow.putalpha(shadow_alpha)

# сдвиг тени вниз
canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
canvas.paste(base, (0, 0))
shifted = Image.new("RGBA", (S, S), (0, 0, 0, 0))
shifted.paste(shadow, (0, 12))
canvas = Image.alpha_composite(canvas, shifted)

# --- белый замок ---
lock = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ld = ImageDraw.Draw(lock)
ld.arc((207, 165, 305, 263), 180, 360, fill=WHITE, width=34)
ld.line([(207, 214), (207, 252)], fill=WHITE, width=34)
ld.line([(305, 214), (305, 252)], fill=WHITE, width=34)
ld.rounded_rectangle((154, 246, 358, 386), radius=38, fill=WHITE)
ld.ellipse((237, 281, 275, 319), fill=KEYHOLE)
ld.rounded_rectangle((247, 300, 265, 344), radius=9, fill=KEYHOLE)

canvas = Image.alpha_composite(canvas, lock)

# --- скругление углов ---
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.225), fill=255)
canvas.putalpha(mask)

icon = canvas.resize((256, 256), Image.LANCZOS)
icon.save("icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
icon.save("icon.png")
print("icon.ico готов")
