import io
import struct
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageFont

SOURCE = "packages/kiosk/assets/fonts/outfit-var-latin.woff2"
ATLAS_WIDTH = 1024
TEXT_CHARACTERS = (
    [chr(code) for code in range(0x20, 0x7F)]
    + [chr(code) for code in range(0xA1, 0x100) if code != 0xAD]
    + [chr(code) for code in (0x152, 0x153, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x20AC)]
)
DIGIT_CHARACTERS = list(" 0123456789/%")
FACES = [
    ("outfit-bold-49", 700, 49, TEXT_CHARACTERS),
    ("outfit-bold-37", 700, 37, TEXT_CHARACTERS),
    ("outfit-bold-26", 700, 26, TEXT_CHARACTERS),
    ("outfit-bold-19", 700, 19, TEXT_CHARACTERS),
    ("outfit-bold-44", 700, 44, TEXT_CHARACTERS),
    ("outfit-bold-40", 700, 40, TEXT_CHARACTERS),
    ("outfit-bold-34", 700, 34, TEXT_CHARACTERS),
    ("outfit-bold-30", 700, 30, TEXT_CHARACTERS),
    ("outfit-semibold-24", 600, 24, TEXT_CHARACTERS),
    ("outfit-bold-84", 700, 84, DIGIT_CHARACTERS),
]


def instance(repo, weight):
    font = TTFont(repo / SOURCE)
    font.flavor = None
    instancer.instantiateVariableFont(font, {"wght": weight}, inplace=True)
    buffer = io.BytesIO()
    font.save(buffer)
    buffer.seek(0)
    return buffer


def glyphs(face, characters):
    ascent, descent = face.getmetrics()
    result = []
    for char in characters:
        mask, offset = face.getmask2(char, mode="L", anchor="ls")
        width, height = mask.size
        result.append(
            {
                "code": ord(char),
                "w": width,
                "h": height,
                "data": bytes(mask),
                "dx": offset[0],
                "dy": offset[1],
                "advance": round(face.getlength(char)),
            }
        )
    return ascent, descent, result


def pack(items):
    x = y = row = 0
    placed = []
    for glyph in items:
        if x + glyph["w"] + 1 > ATLAS_WIDTH:
            x, y, row = 0, y + row + 1, 0
        placed.append((glyph, x, y))
        x += glyph["w"] + 1
        row = max(row, glyph["h"])
    return placed, y + row + 1


def write_face(repo, out, name, weight, size, characters):
    face = ImageFont.truetype(instance(repo, weight), size)
    ascent, descent, items = glyphs(face, sorted(set(characters)))
    placed, height = pack(items)
    atlas = Image.new("RGBA", (ATLAS_WIDTH, height), (0, 0, 0, 0))
    for glyph, gx, gy in placed:
        if glyph["w"] and glyph["h"]:
            alpha = Image.frombytes("L", (glyph["w"], glyph["h"]), glyph["data"])
            black = Image.new("L", alpha.size, 0)
            atlas.paste(Image.merge("RGBA", (black, black, black, alpha)), (gx, gy))
    atlas.save(out / f"{name}.png")
    info = struct.pack("<hBBHBBBBBBBB", size, 0, 0, 100, 1, 0, 0, 0, 0, 0, 0, 0) + b"Outfit\0"
    common = struct.pack("<HHHHHBBBBB", ascent + descent, ascent, ATLAS_WIDTH, height, 1, 0, 0, 0, 0, 0)
    page = f"{name}.png\0".encode()
    chars = b"".join(
        struct.pack(
            "<IHHHHhhhBB",
            glyph["code"],
            gx,
            gy,
            glyph["w"],
            glyph["h"],
            glyph["dx"],
            ascent + glyph["dy"],
            glyph["advance"],
            0,
            15,
        )
        for glyph, gx, gy in placed
    )
    blocks = b"".join(
        bytes([kind]) + struct.pack("<I", len(body)) + body
        for kind, body in ((1, info), (2, common), (3, page), (4, chars))
    )
    (out / f"{name}.fnt").write_bytes(b"BMF\x03" + blocks)
    return name, size, ascent, descent


def main():
    repo = Path(sys.argv[1])
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for name, weight, size, characters in FACES:
        print(*write_face(repo, out, name, weight, size, characters))


main()
