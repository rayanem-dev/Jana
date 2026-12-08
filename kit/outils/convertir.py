#!/usr/bin/env python3
"""Réduit les captures brutes (PNG, 2732 px) en JPG de 1100 px de large : kit/captures/<langue>/ (manuel, présentation) et kit/vitrine/ (vitrine).
Usage : python3 kit/outils/convertir.py"""
from pathlib import Path
from PIL import Image

RACINE = Path(__file__).resolve().parents[2]
# écran de la vitrine -> capture brute (numérotée par kit/outils/captures.cjs)
VITRINE = {'tableau': '01-tableau', 'caisse': '03-caisse-vente', 'ventes': '07-facture', 'achats': '09-a-commander', 'stock': '15-stock',
           'tresorerie': '19-cheques', 'rapports': '22-rapport-abc', 'vendeurs': '21-rapport-caisse', 'profils': '26-droits', 'controle': '24-controle', 'sombre': '30-tableau-sombre'}

def jpg(src: Path, dst: Path, largeur=1100):
    im = Image.open(src).convert('RGB')
    im = im.resize((largeur, round(im.height * largeur / im.width)), Image.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, 'JPEG', quality=86, optimize=True, progressive=True)

for lang in ('fr', 'ar'):
    brut = RACINE / 'kit' / 'captures' / f'brut-{lang}'
    if not brut.exists(): continue
    for png in sorted(brut.glob('*.png')): jpg(png, RACINE / 'kit' / 'captures' / lang / f'{png.stem}.jpg')
    for ecran, nom in VITRINE.items():
        src = brut / f'{nom}.png'
        if src.exists(): jpg(src, RACINE / 'kit' / 'vitrine' / f'jana-{ecran}-{lang}.jpg')
print('ok')
