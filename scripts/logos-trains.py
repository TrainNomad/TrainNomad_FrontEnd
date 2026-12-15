"""
Logos des trains (listes de trajets, pages liaisons) : copies sans marges vides dans public/assets/compagnies/rogne/.
Beaucoup de logos d'origine ont un grand fond blanc ou transparent autour du dessin (ave.png : le logo occupe à
peine la moitié de l'image) : à 16 px de haut, ils paraissaient minuscules ou délavés à côté des autres.
TrainLogo (src/components/TrainLogo.tsx) affiche la copie rognée, et l'original si la copie n'existe pas encore.

    python scripts/logos-trains.py

À relancer après l'ajout ou le remplacement d'un logo dans public/assets/compagnies/. Dépendance : Pillow.
"""
import os
import shutil
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module

content_box = import_module("logos-bandeau").content_box

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.join(ROOT, "public", "assets", "compagnies")
DEST = os.path.join(SRC, "rogne")
MAX_HEIGHT = 72  # pixels : logos affichés en 16 à 20 px de haut, nets jusqu'à 3x
MARGIN = 2  # pixels gardés autour du dessin, pour que l'anticrénelage ne soit pas coupé


def main():
    os.makedirs(DEST, exist_ok=True)
    count = 0
    for name in sorted(os.listdir(SRC)):
        path = os.path.join(SRC, name)
        if not os.path.isfile(path):
            continue
        out = os.path.join(DEST, name)
        ext = name.lower().rsplit(".", 1)[-1]
        if ext == "svg":
            shutil.copyfile(path, out)  # vectoriel : cadré par son viewBox, copié tel quel
            count += 1
            continue
        if ext not in ("png", "jpg", "jpeg", "webp"):
            continue
        im = Image.open(path)
        im.load()
        rgba = im.convert("RGBA")
        x0, y0, x1, y1 = content_box(rgba)
        box = (max(0, x0 - MARGIN), max(0, y0 - MARGIN), min(rgba.width, x1 + MARGIN), min(rgba.height, y1 + MARGIN))
        cropped = rgba.crop(box)
        if cropped.height > MAX_HEIGHT:
            cropped = cropped.resize((max(1, round(cropped.width * MAX_HEIGHT / cropped.height)), MAX_HEIGHT), Image.LANCZOS)
        if ext in ("jpg", "jpeg"):
            cropped.convert("RGB").save(out, quality=90)
        elif ext == "webp":
            cropped.save(out, "WEBP", quality=90)
        else:
            cropped.save(out, optimize=True)
        count += 1
    print(f"logos-trains : {count} logos dans public/assets/compagnies/rogne/")


if __name__ == "__main__":
    main()
