"""Cuts the window pictures of shots.mjs and accounts.mjs into the website's files:
    python3 pictures.py <shots folder> <site/assets/shots/zh, tw or en>
Needs Pillow. The app draws at scale 2; areas*.json hold where the open panel is, in window points. Also writes sizes.js: cut zh last,
because the page opens in Simplified Chinese."""
import glob, json, sys
from pathlib import Path
from PIL import Image

shots, out = Path(sys.argv[1]), Path(sys.argv[2])
areas = {}
for file in glob.glob(str(shots / 'areas*.json')): areas.update(json.loads(Path(file).read_text()))
out.mkdir(parents=True, exist_ok=True)
# The page's order. Close-ups, for phones and small cards, in points: left, top, width, height
close = {'product': None, 'direction': (292, 82, 600, 470), 'develop': (293, 38, 609, 500), 'setup': (375, 96, 690, 500),
         'accounts': (152, 162, 640, 440), 'rehearse': (366, 84, 560, 420), 'launch': (366, 148, 640, 402), 'domain': (366, 250, 666, 378),
         'android': (366, 322, 666, 366), 'check': (330, 90, 670, 428), 'data': None, 'update': (366, 330, 670, 374)}
if out.name == 'en': close |= {'domain': (366, 176, 666, 452), 'accounts': (152, 172, 640, 440)}  # longer sentences
# Workbench screens are native WebP captures from scripts/workbench-walk.mjs.
sizes = {name: list(Image.open(out / f'{name}.webp').size) for name in ('workspace', 'resources', 'skills', 'permission')
         if (out / f'{name}.webp').exists()}
for name, box in close.items():
    picture = Image.open(shots / f'{name}.png').convert('RGB')
    def cut(x, y, w, h): return picture.crop(tuple(round(v * 2) for v in (x, y, x + w, y + h)))
    # An open panel is cut out of the dimmed window; a little less on each side hides its rounded edge.
    x, y, w, h = areas[name]
    whole = picture.copy() if name in ('product', 'develop', 'data') else cut(x + 2, y + 2, w - 4, h - 4)
    whole.thumbnail((1700, 1700), Image.LANCZOS)
    whole.save(out / f'{name}.webp', quality=88, method=6)
    sizes[name] = list(whole.size)
    if box:
        small = cut(*box); small.thumbnail((1100, 1100), Image.LANCZOS)
        small.save(out / f'{name}-close.webp', quality=86, method=6)
        sizes[name] += small.size
    print(name, sizes[name])
(out.parent / 'sizes.js').write_text('// Written by tools/site-shots/pictures.py: width, height, then the same for the close-up.\nwindow.SHOTS=' + json.dumps(sizes) + '\n')
