"""Cuts the tutorial's still pictures out of what record.mjs photographed (shots/) and what the website already
shows (site/assets/shots/zh, made by tools/site-shots):   python3 pictures.py [name…]
lead-page.png is the one of tools/site-shots/accounts.mjs, copied into shots/.
Needs Pillow. Boxes are in window points; the app draws at scale 2."""
import sys
from pathlib import Path
from PIL import Image
here = Path(__file__).resolve().parent; site = here / '../../site/assets/shots/zh'; out = here / '../../site/blog/img'
PANEL = (172, 41, 936, 718)
cuts = {  # name: (folder, picture, box, widest)
    'direction-7': (here / 'shots', 'direction-17', (152, 34, 974, 732), 1600), 'create-3': (here / 'shots', 'create-15', None, 1600),
    'develop-1': (here / 'shots', 'develop-7', (292, 0, 712, 716), 1424), 'rehearse-2': (here / 'shots', 'rehearse-7', PANEL, 1600),
    'launch-4': (here / 'shots', 'hosting-20', PANEL, 1600), 'launch-6': (here / 'shots', 'hosting-23', PANEL, 1600),
    'update-3': (site, 'update', None, 1600), 'data-3': (here / 'shots', 'data-12', (160, 64, 960, 690), 1600), 'iterate-3': (here / 'shots', 'iterate-9', None, 1600),
    'domain-1': (site, 'domain', None, 1600), 'check-1': (site, 'check', None, 1600), 'android-1': (site, 'android', None, 1600), 'google-1': (here / 'shots', 'lead-page', None, 1600),
    'card-tutorial': (here / 'shots', 'hosting-23', (173, 41, 934, 584), 1200), 'card-intro': (here / 'shots', 'create-15', (0, 0, 1280, 800), 1200)}
only = sys.argv[1:]
for name, (folder, picture, box, widest) in cuts.items():
    if only and name not in only: continue
    im = Image.open(next(folder.glob(f'{picture}.*'))).convert('RGB')
    if box: x, y, w, h = box; im = im.crop((x * 2, y * 2, (x + w) * 2, (y + h) * 2))
    im.thumbnail((widest, widest * 2), Image.LANCZOS); im.save(out / f'{name}.webp', quality=84, method=6); print(name, im.size)
