"""blender -b -P stats.py -- <postać>: trójkąty części, bez renderowania."""
import importlib, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapes import tessellate
body = importlib.import_module(sys.argv[sys.argv.index('--') + 1]).build()
total = collections.Counter()
rows = collections.defaultdict(lambda: [0, 0, 0, 0])
for part in body.parts:
    rows[part.chart][3] += 1
    for lod in part.lods:
        n = len(tessellate(part.surface, lod, part.finer)[4])
        rows[part.chart][lod] += n
        total[lod] += n
for k, r in sorted(rows.items(), key=lambda x: -x[1][0])[:int((sys.argv[-1:] + ['40'])[0]) if sys.argv[-1].isdigit() else 40]:
    print(k, r)
print(dict(total), len(body.bones))
