"""
Logos du bandeau des compagnies (accueil) : copies sans marges vides dans public/assets/compagnies/bandeau/, et
leurs proportions dans src/lib/logosBandeau.json. Le bandeau (src/components/OperatorsStrip.tsx) donne à chaque
logo la même surface à l'écran : un logo carré et un logo très allongé paraissent ainsi de même taille.

    python scripts/logos-bandeau.py

À relancer après l'ajout ou le remplacement d'un logo dans public/assets/compagnies/. Dépendance : Pillow.
"""
import json
import os
import re
import shutil

from PIL import Image, ImageChops

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.join(ROOT, "public", "assets", "compagnies")
DEST = os.path.join(SRC, "bandeau")
INDEX = os.path.join(ROOT, "src", "lib", "logosBandeau.json")
COMPONENT = os.path.join(ROOT, "src", "components", "OperatorsStrip.tsx")
MAX_HEIGHT = 96  # pixels : le bandeau affiche les logos en 40 px de haut au plus (net sur écran haute densité)


def content_box(im):
    """Cadre du logo, sans les marges transparentes ou blanches."""
    rgba = im.convert("RGBA")
    flat = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
    flat.alpha_composite(rgba)
    grey = flat.convert("L")
    diff = ImageChops.difference(grey, Image.new("L", grey.size, 255)).point(lambda v: 255 if v > 24 else 0)
    return diff.getbbox() or rgba.split()[3].point(lambda v: 255 if v > 16 else 0).getbbox() or (0, 0, *rgba.size)


def svg_ratio(path):
    text = open(path, encoding="utf-8").read()
    m = re.search(r'viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', text)
    if m:
        return float(m.group(1)) / float(m.group(2))
    w = re.search(r'width="([\d.]+)', text)
    h = re.search(r'height="([\d.]+)', text)
    return float(w.group(1)) / float(h.group(1)) if w and h else 3.0


def main():
    # logos utilisés par le bandeau (champ logo: '…' de OperatorsStrip.tsx)
    logos = sorted(set(re.findall(r"logo: '([^']+)'", open(COMPONENT, encoding="utf-8").read())))
    os.makedirs(DEST, exist_ok=True)
    ratios = {}
    for name in logos:
        src = os.path.join(SRC, name)
        if not os.path.exists(src):
            print(f"  absent : {name}")
            continue
        if name.lower().endswith(".svg"):
            shutil.copyfile(src, os.path.join(DEST, name))
            ratios[name] = round(svg_ratio(src), 3)
            continue
        im = Image.open(src)
        box = content_box(im)
        cropped = im.convert("RGBA").crop(box)
        if cropped.height > MAX_HEIGHT:
            cropped = cropped.resize((round(cropped.width * MAX_HEIGHT / cropped.height), MAX_HEIGHT), Image.LANCZOS)
        out = os.path.splitext(name)[0] + ".png"
        cropped.save(os.path.join(DEST, out), optimize=True)
        ratios[name] = round(cropped.width / cropped.height, 3)
    with open(INDEX, "w", encoding="utf-8") as f:
        json.dump(ratios, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    print(f"{len(ratios)} logos -> {DEST}")


if __name__ == "__main__":
    main()
