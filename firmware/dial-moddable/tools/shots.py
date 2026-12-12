import io
import json
import shutil
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageDraw, ImageFont

SIZE = 240
SCALE = 2
BEZEL = 14
PAGE = (236, 234, 229)
BEZEL_COLOR = (38, 38, 40)
INK = (31, 31, 31)
SOFT = (95, 99, 104)
TILE = SIZE * SCALE + BEZEL * 2
CAPTION_HEIGHT = 74
GAP = 28
SHEET_COLUMNS = 4
VARIANT_GROUPS = {
    "parity",
    "pills-actuel",
    "rows",
    "pills",
    "icons",
    "extra-rows",
    "extra-pills",
    "extra-icons",
}
MARINHA_COLUMNS = [
    ("avant", "Avant, A : rangées XL"),
    ("marinha", "Marinha, fond #16213b"),
    ("night", "Marinha, fond #0a0f1c"),
]
STRIP_COLUMNS = 6
STRIP_CAPTION = 40
GIF_SCALE = 1.5
COMPARE_GROUPS = [
    ("parity", "Parité C++"),
    ("pills-actuel", "Pastilles, protocole actuel"),
    ("rows", "A : rangées XL"),
    ("pills", "B : pastilles"),
    ("icons", "C : icônes en rangée"),
]


def outfit(repo, weight, size):
    font = TTFont(repo / "packages/kiosk/assets/fonts/outfit-var-latin.woff2")
    font.flavor = None
    instancer.instantiateVariableFont(font, {"wght": weight}, inplace=True)
    buffer = io.BytesIO()
    font.save(buffer)
    buffer.seek(0)
    return ImageFont.truetype(buffer, size)


def decode(path):
    data = path.read_bytes()
    image = Image.new("RGB", (SIZE, SIZE))
    pixels = image.load()
    for index in range(SIZE * SIZE):
        value = data[index * 2] | (data[index * 2 + 1] << 8)
        red = (value >> 11) & 31
        green = (value >> 5) & 63
        blue = value & 31
        pixels[index % SIZE, index // SIZE] = (red * 255 // 31, green * 255 // 63, blue * 255 // 31)
    return image


def device(screen, scale=SCALE):
    bezel = BEZEL * scale // SCALE
    size = SIZE * scale + bezel * 2
    tile = Image.new("RGB", (size, size), PAGE)
    draw = ImageDraw.Draw(tile)
    draw.ellipse((0, 0, size - 1, size - 1), fill=BEZEL_COLOR)
    big = screen.resize((SIZE * scale, SIZE * scale), Image.NEAREST)
    mask = Image.new("L", (SIZE * scale * 4, SIZE * scale * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, mask.width - 1, mask.height - 1), fill=255)
    mask = mask.resize(big.size, Image.LANCZOS)
    tile.paste(big, (bezel, bezel), mask)
    return tile


def caption(draw, x, y, width, title, detail, fonts):
    draw.text((x + width // 2, y + 10), title, font=fonts[0], fill=INK, anchor="mt")
    draw.text((x + width // 2, y + 42), detail, font=fonts[1], fill=SOFT, anchor="mt")


def sheet(items, tiles, title, fonts, columns):
    rows = (len(items) + columns - 1) // columns
    width = columns * TILE + (columns + 1) * GAP
    height = 110 + rows * (TILE + CAPTION_HEIGHT + GAP) + GAP
    page = Image.new("RGB", (width, height), PAGE)
    draw = ImageDraw.Draw(page)
    draw.text((GAP, 36), title, font=fonts[2], fill=INK)
    for index, item in enumerate(items):
        column = index % columns
        row = index // columns
        x = GAP + column * (TILE + GAP)
        y = 110 + row * (TILE + CAPTION_HEIGHT + GAP)
        page.paste(tiles[item["id"]], (x, y))
        caption(draw, x, y + TILE, TILE, item["caption"], item["modes"], fonts)
    return page


def compare(scenes, tiles, fonts):
    by_group = {}
    for scene in scenes:
        if scene["lang"] == "pt":
            by_group.setdefault(scene["group"], []).append(scene)
    states = by_group["parity"]
    columns = len(COMPARE_GROUPS)
    label_width = 470
    width = label_width + columns * (TILE + GAP) + GAP
    height = 150 + len(states) * (TILE + GAP) + GAP
    page = Image.new("RGB", (width, height), PAGE)
    draw = ImageDraw.Draw(page)
    draw.text((GAP, 30), "Dial : comparatif des variantes (pt-PT)", font=fonts[2], fill=INK)
    for column, (group, name) in enumerate(COMPARE_GROUPS):
        x = label_width + column * (TILE + GAP)
        draw.text((x + TILE // 2, 112), name, font=fonts[0], fill=INK, anchor="mm")
    for row, state in enumerate(states):
        y = 150 + row * (TILE + GAP)
        draw.text((GAP, y + TILE // 2 - 20), state["caption"], font=fonts[0], fill=INK)
        draw.text((GAP, y + TILE // 2 + 14), state["modes"], font=fonts[1], fill=SOFT)
        for column, (group, _) in enumerate(COMPARE_GROUPS):
            x = label_width + column * (TILE + GAP)
            page.paste(tiles[by_group[group][row]["id"]], (x, y))
    return page


def before_tiles(out, scenes):
    before = out / "avant"
    before.mkdir(exist_ok=True)
    tiles = {}
    for scene in scenes:
        if scene["group"] != "marinha-marinha" and scene["group"] != "marinha-marinha-extra":
            continue
        name = scene["id"].replace("marinha-marinha-extra-", "extra-rows-pt-").replace("marinha-marinha-", "rows-pt-")
        kept = before / f"{name}.png"
        if not kept.exists():
            shutil.copyfile(out.parent / f"{name}.png", kept)
        tiles[scene["id"]] = device(Image.open(kept).convert("RGB"))
    return tiles


def triptych(rows, tiles, before, title, fonts):
    label_width = 470
    width = label_width + len(MARINHA_COLUMNS) * (TILE + GAP) + GAP
    height = 150 + len(rows) * (TILE + GAP) + GAP
    page = Image.new("RGB", (width, height), PAGE)
    draw = ImageDraw.Draw(page)
    draw.text((GAP, 30), title, font=fonts[2], fill=INK)
    for column, (_, name) in enumerate(MARINHA_COLUMNS):
        x = label_width + column * (TILE + GAP)
        draw.text((x + TILE // 2, 112), name, font=fonts[0], fill=INK, anchor="mm")
    for row, scene in enumerate(rows):
        y = 150 + row * (TILE + GAP)
        draw.text((GAP, y + TILE // 2 - 20), scene["caption"], font=fonts[0], fill=INK)
        draw.text((GAP, y + TILE // 2 + 14), scene["modes"], font=fonts[1], fill=SOFT)
        night = scene["id"].replace("marinha-marinha-", "marinha-night-")
        for column, tile in enumerate((before[scene["id"]], tiles[scene["id"]], tiles[night])):
            page.paste(tile, (label_width + column * (TILE + GAP), y))
    return page


def relatives(scenes, tiles, fonts):
    grounds = [("marinha-marinha-proches", "fond #16213b"), ("marinha-night-proches", "fond #0a0f1c")]
    columns = max(len([s for s in scenes if s["group"] == group]) for group, _ in grounds)
    label_width = 300
    width = label_width + columns * (TILE + GAP) + GAP
    height = 110 + len(grounds) * (TILE + CAPTION_HEIGHT + GAP) + GAP
    page = Image.new("RGB", (width, height), PAGE)
    draw = ImageDraw.Draw(page)
    draw.text((GAP, 30), "Dial Marinha : une couleur par proche, nom et point actif (pt-PT)", font=fonts[2], fill=INK)
    for row, (group, name) in enumerate(grounds):
        y = 110 + row * (TILE + CAPTION_HEIGHT + GAP)
        draw.text((GAP, y + TILE // 2), name, font=fonts[0], fill=INK)
        for column, scene in enumerate([s for s in scenes if s["group"] == group]):
            x = label_width + column * (TILE + GAP)
            page.paste(tiles[scene["id"]], (x, y))
            caption(draw, x, y + TILE, TILE, scene["caption"], scene["modes"], fonts)
    return page


def animation_frames(raw, animation):
    count = (animation["until"] - animation["from"]) // animation["every"] + 1
    return [decode(raw / f"{animation['id']}-{index:03d}.rgb565") for index in range(count)]


def gif(frames, animation, path):
    size = round(TILE * GIF_SCALE / SCALE)
    images = [device(frame).resize((size, size), Image.LANCZOS) for frame in frames]
    images[0].save(path, save_all=True, append_images=images[1:], duration=animation["every"], loop=0, optimize=False, disposal=1)


def strip(frames, animation, fonts):
    window = animation["strip"]
    picks = [
        (time, frames[(time - animation["from"]) // animation["every"]])
        for time in range(window["from"], window["until"] + 1, window["every"])
        if animation["from"] <= time <= animation["until"]
    ]
    rows = (len(picks) + STRIP_COLUMNS - 1) // STRIP_COLUMNS
    cell = SIZE + BEZEL
    width = STRIP_COLUMNS * (cell + GAP) + GAP
    height = 100 + rows * (cell + STRIP_CAPTION + GAP) + GAP
    page = Image.new("RGB", (width, height), PAGE)
    draw = ImageDraw.Draw(page)
    draw.text((GAP, 24), animation["caption"], font=fonts[0], fill=INK)
    draw.text((GAP, 60), f"une image toutes les {window['every']} ms, rendu du firmware réel", font=fonts[1], fill=SOFT)
    for index, (time, frame) in enumerate(picks):
        x = GAP + (index % STRIP_COLUMNS) * (cell + GAP)
        y = 100 + (index // STRIP_COLUMNS) * (cell + STRIP_CAPTION + GAP)
        page.paste(device(frame, 1), (x, y))
        draw.text((x + cell // 2, y + cell + 8), f"{time} ms", font=fonts[1], fill=SOFT, anchor="mt")
    return page


def marinha(raw, scenes, animations, out, fonts):
    tiles = {}
    for scene in scenes:
        if not scene["group"].startswith("marinha-"):
            continue
        screen = decode(raw / f"{scene['id']}.rgb565")
        screen.save(out / f"{scene['id']}.png")
        tiles[scene["id"]] = device(screen)
    before = before_tiles(out, scenes)
    states = [s for s in scenes if s["group"] == "marinha-marinha"]
    extras = [s for s in scenes if s["group"] == "marinha-marinha-extra"]
    triptych(states, tiles, before, "Dial : avant et après Marinha, variante A (pt-PT)", fonts).save(out / "avant-apres-pt.png", optimize=True)
    triptych(extras, tiles, before, "Dial : écoute, volume, visages, avant et après Marinha (pt-PT)", fonts).save(out / "avant-apres-extra-pt.png", optimize=True)
    relatives(scenes, tiles, fonts).save(out / "proches-pt.png", optimize=True)
    for old in out.glob("*.gif"):
        old.unlink()
    for animation in animations:
        frames = animation_frames(raw, animation)
        gif(frames, animation, out / f"{animation['id']}.gif")
        strip(frames, animation, fonts).save(out / f"{animation['id']}-bande.png", optimize=True)
    shutil.copyfile(raw / "bench.json", out / "bench.json")
    print(len(tiles), "captures,", len(animations), "animations")


def robustness(raw, scenes, checks, out, fonts):
    items = [scene for scene in scenes if scene["group"] == "robustesse"]
    tiles = {}
    for scene in items:
        screen = decode(raw / f"{scene['id']}.rgb565")
        screen.save(out / f"{scene['id']}.png")
        tiles[scene["id"]] = device(screen)
    sheet(items, tiles, "Dial : démarrage, silence du démon, nuit (pt-PT)", fonts, len(items)).save(out / "planche-robustesse.png", optimize=True)
    for old in out.glob("*.gif"):
        old.unlink()
    for check in checks:
        frames = animation_frames(raw, check)
        gif(frames, check, out / f"{check['id']}.gif")
        strip(frames, check, fonts).save(out / f"{check['id']}-bande.png", optimize=True)
    print(len(items), "captures,", len(checks), "animations")


def variants(raw, scenes, out, fonts):
    scenes = [scene for scene in scenes if scene["group"] in VARIANT_GROUPS]
    tiles = {}
    for scene in scenes:
        screen = decode(raw / f"{scene['id']}.rgb565")
        screen.save(out / f"{scene['id']}.png")
        tiles[scene["id"]] = device(screen)
    groups = {}
    for scene in scenes:
        groups.setdefault((scene["group"], scene["lang"]), []).append(scene)
    names = {
        "parity": "Parité avec le firmware C++",
        "pills-actuel": "Pastilles avec le protocole actuel (aucun changement côté kiosque)",
        "rows": "Proposition A : rangées XL",
        "pills": "Proposition B : pastilles pleines",
        "icons": "Proposition C : rangées à icônes",
        "extra-rows": "Écoute, volume, visages : variante A",
        "extra-pills": "Écoute, volume, visages : variante B",
        "extra-icons": "Écoute, volume, visages : variante C",
    }
    for (group, lang), items in groups.items():
        page = sheet(items, tiles, f"{names[group]} ({lang})", fonts, SHEET_COLUMNS)
        page.save(out / f"planche-{group}-{lang}.png", optimize=True)
    compare(scenes, tiles, fonts).save(out / "comparatif-pt.png", optimize=True)
    print(len(scenes), "captures")


def main():
    raw = Path(sys.argv[1])
    meta = Path(sys.argv[2])
    out = Path(sys.argv[3])
    repo = Path(sys.argv[4])
    mode = sys.argv[5] if len(sys.argv) > 5 else "variants"
    scenes = json.loads((meta / "scenes.json").read_text())
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.png"):
        old.unlink()
    fonts = (outfit(repo, 600, 26), outfit(repo, 400, 20), outfit(repo, 700, 40))
    if mode == "marinha":
        animations = json.loads((meta / "animations.json").read_text())
        marinha(raw, scenes, animations, out, fonts)
    elif mode == "robustesse":
        checks = json.loads((meta / "checks.json").read_text())
        robustness(raw, scenes, checks, out, fonts)
    else:
        variants(raw, scenes, out, fonts)


main()
