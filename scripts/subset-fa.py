"""
Réduit Font Awesome (90 Ko de CSS + polices de 100 à 150 Ko) aux seules icônes utilisées par le site.

Icônes gardées : tout nom « fa-... » écrit dans src/ (ts, tsx, json) et dans les guides servis par
l'API des guides (https://guides-api.trainnomad.eu, champ « icon » des sections). La liste est
enregistrée dans src/assets/fonts/fa-icons.txt ; si l'API ne répond pas, la liste précédente est reprise.

À relancer après avoir utilisé une nouvelle icône Font Awesome, ou quand un guide en ajoute une :
    pip install fonttools brotli
    python scripts/subset-fa.py

Produit :
    src/styles/fontawesome-subset.css          (importé par src/main.tsx)
    src/assets/fonts/fa-solid-subset.woff2
    src/assets/fonts/fa-regular-subset.woff2
"""
import glob
import json
import re
import ssl
import sys
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FA = ROOT / "node_modules/@fortawesome/fontawesome-free"
FONTS = ROOT / "src/assets/fonts"
OUT_CSS = ROOT / "src/styles/fontawesome-subset.css"
LIST = FONTS / "fa-icons.txt"
GUIDES_API = "https://guides-api.trainnomad.eu"

# Classes utilitaires (style, taille, animation) : ce ne sont pas des icônes
NOT_ICONS = {
    "fa-solid", "fa-regular", "fa-brands", "fa-classic", "fa-xs", "fa-sm", "fa-lg", "fa-xl", "fa-2xs", "fa-2xl",
    "fa-spin", "fa-pulse", "fa-fw", "fa-border", "fa-inverse",
}


def names_in_code() -> set[str]:
    names = set()
    for f in glob.glob(str(ROOT / "src/**/*.*"), recursive=True):
        if not f.endswith((".ts", ".tsx", ".json")):
            continue
        names |= set(re.findall(r"\bfa-[a-z0-9]+(?:-[a-z0-9]+)*", Path(f).read_text(encoding="utf-8")))
    return names


def names_in_guides() -> set[str] | None:
    ctx = ssl.create_default_context()
    try:
        raw = urllib.request.urlopen(f"{GUIDES_API}/guides", context=ctx, timeout=60).read().decode("utf-8")
        data = json.loads(raw)
        guides = data if isinstance(data, list) else data.get("guides", [])
        names = set(re.findall(r"\bfa-[a-z0-9-]+", raw))
        for g in guides:
            page = urllib.request.urlopen(f"{GUIDES_API}/guides/{g['slug']}", context=ctx, timeout=60).read().decode("utf-8")
            names |= set(re.findall(r"\bfa-[a-z0-9-]+", page))
        return names
    except Exception as err:  # API injoignable : on garde la liste précédente
        print(f"guides : API injoignable ({err}), liste précédente reprise", file=sys.stderr)
        return None


def split_rules(css: str) -> list[str]:
    """Règles de premier niveau (une règle @ garde ses accolades internes)."""
    rules, depth, start = [], 0, 0
    for i, ch in enumerate(css):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                rules.append(css[start : i + 1].strip())
                start = i + 1
    return [r for r in rules if r]


def main() -> None:
    guides = names_in_guides()
    previous = set(LIST.read_text(encoding="utf-8").split()) if LIST.exists() else set()
    wanted = (names_in_code() | (guides if guides is not None else previous)) - NOT_ICONS

    css = (FA / "css/all.min.css").read_text(encoding="utf-8")
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    kept, found, codepoints = [], set(), set()
    icon_rule = re.compile(r"^((?:\.fa-[a-z0-9-]+,?)+)\{--fa:\"\\([0-9a-f]+)\"\}$")
    for rule in split_rules(css):
        m = icon_rule.match(rule)
        if m:
            selectors = set(m.group(1).replace(".", "").split(","))
            if selectors & wanted:
                kept.append(rule)
                found |= selectors & wanted
                codepoints.add(int(m.group(2), 16))
            continue
        if rule.startswith("@font-face"):
            # Seules les deux polices « Font Awesome 7 Free » (solid 900, regular 400) sont gardées
            if '"Font Awesome 7 Free"' not in rule:
                continue
            style = "solid" if "fa-solid-900" in rule else "regular"
            rule = re.sub(r"src:url\([^)]*\)", f"src:url(../assets/fonts/fa-{style}-subset.woff2) format(\"woff2\")", rule)
            rule = rule.replace("font-display:block", "font-display:swap")
            kept.append(rule)
            continue
        if "Brands" in rule or "FontAwesome" in rule or "v4compatibility" in rule:
            continue
        kept.append(rule)

    missing = wanted - found
    if missing:
        print(f"icônes introuvables dans Font Awesome : {', '.join(sorted(missing))}", file=sys.stderr)

    header = (
        "/* Font Awesome Free (CSS : MIT, polices : SIL OFL 1.1, icônes : CC BY 4.0, https://fontawesome.com/license/free)\n"
        "   réduit aux icônes du site par scripts/subset-fa.py : ne pas modifier à la main. */\n"
    )
    OUT_CSS.write_text(header + "\n".join(kept) + "\n", encoding="utf-8")

    for style, weight in (("solid", 900), ("regular", 400)):
        font = TTFont(FA / f"webfonts/fa-{style}-{weight}.woff2")
        cmap = font.getBestCmap()
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = ["*"]
        sub = subset.Subsetter(options)
        sub.populate(unicodes=[c for c in codepoints if c in cmap])
        sub.subset(font)
        out = FONTS / f"fa-{style}-subset.woff2"
        font.flavor = "woff2"
        font.save(out)
        print(f"{out.name} : {out.stat().st_size // 1024} Ko")

    LIST.write_text("\n".join(sorted(found)) + "\n", encoding="utf-8")
    print(f"{len(found)} icônes, CSS {OUT_CSS.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main()
