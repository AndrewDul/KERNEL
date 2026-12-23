"""Postać złożona z części: kości, atlas tekstur, siatki LOD i zapis GLB."""
import json
import struct
from dataclasses import dataclass, field
import numpy as np
from shapes import V, Loft, Path, Ring, Slab, frame, tessellate, unit, UP, rot


@dataclass
class Part:
    name: str
    bone: object            # nazwa kości albo funkcja (P, u, v) -> [(kość, waga)]
    surface: object
    material: str           # farba z paint.py albo nazwa osobnego materiału z Body.extra
    paint: object = None    # funkcja dokładająca strefy koloru, szwy i napisy
    chart: str = ''         # części z tym samym polem dzielą kawałek atlasu
    density: float = 1.0
    lods: tuple = (0, 1, 2)
    finer: float = 1.0
    uv: object = None       # własne uv dla materiałów spoza atlasu
    group: str = ''         # osobna siatka, na przykład rekwizyt włączany w grze


@dataclass
class Bone:
    parent: str
    at: np.ndarray
    socket: bool = False


@dataclass
class Body:
    name: str
    bones: dict = field(default_factory=dict)
    parts: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)     # materiały glTF poza atlasem
    ao_pose: dict = field(default_factory=dict)   # obroty kości na czas liczenia okluzji
    sole: tuple = (.10, -.07)                     # palce i pięta: punkty przetoczenia stopy
    knee_out: float = .12                         # jak bardzo kolana patrzą na boki

    def bone(self, name, parent, at, socket=False):
        self.bones[name] = Bone(parent, np.asarray(at, float), socket)

    def add(self, name, bone, surface, material, paint=None, **options):
        part = Part(name, bone, surface, material, paint, **options)
        part.chart = part.chart or name
        self.parts.append(part)
        return part

    # --- atlas ---
    def pack(self, size, gutter):
        """Układa prostokątne kawałki tekstury i szuka największej skali, przy której się mieszczą."""
        charts = {}
        for part in self.parts:
            if part.material in self.extra or part.chart in charts:
                continue
            w, h = part.surface.size
            charts[part.chart] = (part, w * part.density, h * part.density)
        low, high = 50.0, 60000.0
        best = None
        for _ in range(26):
            scale = (low + high) / 2
            placed = _skyline([(k, max(6, w * scale), max(6, h * scale)) for k, (_, w, h) in charts.items()], size, gutter)
            if placed is None:
                high = scale
            else:
                low, best = scale, placed
        self.size = size
        self.charts = {k: (charts[k][0], *box) for k, box in best.items()}
        self.texel = low
        used = sum(w * h for _, _, _, w, h, _ in self.charts.values())
        print(f'{self.name}: {len(charts)} kawałków, {low:.0f} px na jednostkę, zapełnienie {used / size / size:.0%}')

    def atlas_uv(self, part, uv):
        _, x, y, w, h, turned = self.charts[part.chart]
        u, v = uv[:, 0], uv[:, 1]
        px, py = (x + v * h, y + u * w) if turned else (x + u * w, y + v * h)
        return np.stack([px, py], 1) / self.size

    # --- siatki ---
    def mesh(self, lod, only=None):
        """Siatki według grupy i materiału: słownik (grupa, materiał) -> tablice."""
        order = list(self.bones)
        out = {}
        for part in self.parts:
            if lod not in part.lods or (only is not None and not only(part)):
                continue
            memo = part.__dict__.setdefault('_shape', {})
            if lod not in memo:
                memo[lod] = tessellate(part.surface, lod, part.finer)
            p, n, t, uv, faces, outward = memo[lod]
            if part.material in self.extra:
                coords = uv if part.uv is None else part.uv(p, uv)
                key = part.material
            else:
                coords = self.atlas_uv(part, uv)
                if self.charts[part.chart][5]:
                    # Obrócony kawałek: styczna biegnie wzdłuż v.
                    across = t[:, :3]
                    along = -np.cross(n, across) * t[:, 3:]
                    side = np.sign(np.sum(np.cross(n, along) * -across, 1))
                    t = np.concatenate([along, np.where(side == 0, 1, side)[:, None]], 1)
                key = 'Body'
            joints = np.zeros((len(p), 4), np.uint8)
            weights = np.zeros((len(p), 4), float)
            if callable(part.bone):
                pairs = part.bone(p, uv[:, 0], uv[:, 1])
                every = np.stack([np.broadcast_to(weight, len(p)) for _, weight in pairs], 1)
                numbers = np.array([order.index(bone) for bone, _ in pairs])
                strongest = np.argsort(-every, 1)[:, :4]
                got = np.take_along_axis(every, strongest, 1)
                joints[:, :got.shape[1]] = numbers[strongest] * (got > 0)
                weights[:, :got.shape[1]] = got
                weights /= weights.sum(1, keepdims=True)
            else:
                joints[:, 0] = order.index(part.bone)
                weights[:, 0] = 1
            group = out.setdefault((part.group, key), [[], [], [], [], [], [], [], 0])
            for store, value in zip(group, (p, n, t, coords, joints, weights)):
                store.append(value)
            group[6].append(faces + group[7])
            group[7] += len(p)
        return {k: dict(zip(('p', 'n', 't', 'uv', 'j', 'w', 'f'), (np.concatenate(x) for x in g[:7]))) for k, g in out.items()}


def _skyline(boxes, size, gutter):
    """Pakowanie od najwyższych; długie i wysokie kawałki kładą się poziomo."""
    items = []
    for key, w, h in boxes:
        turned = h > w
        items.append((key, w, h, turned, (h if turned else w) + 2 * gutter, (w if turned else h) + 2 * gutter))
    items.sort(key=lambda i: (-i[5], -i[4]))
    sky = [(0, 0, size)]
    placed = {}
    for key, w, h, turned, bw, bh in items:
        best = None
        for i, (x, _, _) in enumerate(sky):
            if x + bw > size:
                continue
            top, k, left = 0, i, bw
            while left > 0:
                top = max(top, sky[k][1])
                left -= sky[k][2]
                k += 1
            if top + bh <= size and (best is None or (top + bh, x) < best[:2]):
                best = (top + bh, x, i, top)
        if best is None:
            return None
        _, x, i, top = best
        placed[key] = (x + gutter, top + gutter, w, h, turned)
        new = []
        end = x + bw
        for sx, sy, sw in sky:
            if sx + sw <= x or sx >= end:
                new.append((sx, sy, sw))
                continue
            if sx < x:
                new.append((sx, sy, x - sx))
            if sx + sw > end:
                new.append((end, sy, sx + sw - end))
        new.append((x, top + bh, bw))
        new.sort()
        sky = [new[0]]
        for s in new[1:]:
            if abs(s[1] - sky[-1][1]) < 1e-6:
                sky[-1] = (sky[-1][0], sky[-1][1], sky[-1][2] + s[2])
            else:
                sky.append(s)
    return placed


# --- poza: obroty kości w osiach postaci ---
def quat_matrix(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def world_matrices(body, pose):
    """pose: kość -> (kwaternion albo macierz, przesunięcie, skala). Zwraca macierze świata 4 x 4."""
    out = {}
    for name, bone in body.bones.items():
        parent = body.bones.get(bone.parent)
        local = np.eye(4)
        local[:3, 3] = bone.at - (parent.at if parent else 0)
        if name in pose:
            q, move, scale = pose[name]
            m = np.eye(3) if q is None else (q if np.shape(q) == (3, 3) else quat_matrix(q))
            local[:3, :3] = m * (1 if scale is None else np.asarray(scale))
            if move is not None:
                local[:3, 3] += move
        out[name] = local if parent is None else out[bone.parent] @ local
    return out


def skin(body, mesh, pose):
    world = world_matrices(body, pose)
    ms = []
    for name, bone in body.bones.items():
        inverse = np.eye(4)
        inverse[:3, 3] = -bone.at
        ms.append(world[name] @ inverse)
    ms = np.array(ms)
    m = np.einsum('vk,vkij->vij', mesh['w'], ms[mesh['j']])
    p = np.einsum('vij,vj->vi', m[:, :3, :3], mesh['p']) + m[:, :3, 3]
    return p, unit(np.einsum('vij,vj->vi', m[:, :3, :3], mesh['n']))


# --- zapis GLB ---
class Glb:
    def __init__(self):
        self.doc = {'asset': {'version': '2.0', 'generator': 'KERNEL tools/characters'}, 'scene': 0,
                    'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [],
                    'materials': [], 'extensionsUsed': ['KHR_mesh_quantization'],
                    'extensionsRequired': ['KHR_mesh_quantization']}
        self.data = bytearray()

    def view(self, blob, target=None, stride=None):
        while len(self.data) % 4:
            self.data.append(0)
        view = {'buffer': 0, 'byteOffset': len(self.data), 'byteLength': len(blob)}
        if target:
            view['target'] = target
        if stride:
            view['byteStride'] = stride
        self.data += blob
        self.doc['bufferViews'].append(view)
        return len(self.doc['bufferViews']) - 1

    def accessor(self, array, kind, target=None, normalized=False, bounds=False, stride=None):
        code = {np.dtype('f4'): 5126, np.dtype('u4'): 5125, np.dtype('u2'): 5123, np.dtype('i2'): 5122,
                np.dtype('u1'): 5121, np.dtype('i1'): 5120}[array.dtype]
        blob = array
        if stride:
            blob = np.zeros((len(array), stride), np.uint8)
            raw = array.view(np.uint8).reshape(len(array), -1)
            blob[:, :raw.shape[1]] = raw
        item = {'bufferView': self.view(blob.tobytes(), target, stride), 'componentType': code,
                'count': len(array), 'type': kind}
        if normalized:
            item['normalized'] = True
        if bounds:
            flat = array.reshape(len(array), -1)
            item['min'], item['max'] = flat.min(0).tolist(), flat.max(0).tolist()
        self.doc['accessors'].append(item)
        return len(self.doc['accessors']) - 1

    def image(self, name, path):
        blob = open(path, 'rb').read()
        self.doc.setdefault('images', []).append(
            {'name': name, 'mimeType': 'image/webp' if path.endswith('webp') else 'image/png', 'bufferView': self.view(blob)})
        self.doc.setdefault('samplers', [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}])
        source = len(self.doc['images']) - 1
        texture = {'sampler': 0, 'source': source}
        if path.endswith('webp'):
            texture = {'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': source}}}
            self.use('EXT_texture_webp', True)
        self.doc.setdefault('textures', []).append(texture)
        return {'index': len(self.doc['textures']) - 1}

    def use(self, extension, required=False):
        for key in ['extensionsUsed'] + (['extensionsRequired'] if required else []):
            if extension not in self.doc[key]:
                self.doc[key].append(extension)

    def skeleton(self, body):
        nodes = self.doc['nodes']
        index = {}
        for name, bone in body.bones.items():
            parent = body.bones.get(bone.parent)
            index[name] = len(nodes)
            nodes.append({'name': name, 'translation': (bone.at - (parent.at if parent else 0)).round(6).tolist()})
            if parent:
                nodes[index[bone.parent]].setdefault('children', []).append(index[name])
            else:
                self.doc['scenes'][0]['nodes'].append(index[name])
        inverse = np.tile(np.eye(4, dtype='f4'), (len(index), 1, 1))
        for i, bone in enumerate(body.bones.values()):
            inverse[i, 3, :3] = -bone.at
        self.doc['skins'] = [{'name': f'{body.name}_Rig', 'joints': list(index.values()), 'skeleton': 0,
                              'inverseBindMatrices': self.accessor(inverse.reshape(-1, 16), 'MAT4')}]
        self.index = index

    def mesh(self, name, primitives):
        """primitives: lista (tablice, numer materiału)."""
        items = []
        for m, material in primitives:
            q = lambda x: np.clip(np.round(x * 127), -127, 127).astype('i1')
            weights = np.round(m['w'] * 255).astype(int)
            weights[:, 0] += 255 - weights.sum(1)
            small = len(m['p']) < 65535
            attributes = {
                'POSITION': self.accessor(m['p'].astype('f4'), 'VEC3', 34962, bounds=True),
                'NORMAL': self.accessor(q(m['n']), 'VEC3', 34962, True, stride=4),
                'TANGENT': self.accessor(q(m['t']), 'VEC4', 34962, True),
                'TEXCOORD_0': self.accessor(np.round(np.clip(m['uv'], 0, 1) * 65535).astype('u2'), 'VEC2', 34962, True),
                'JOINTS_0': self.accessor(m['j'].astype('u1'), 'VEC4', 34962),
                'WEIGHTS_0': self.accessor(weights.astype('u1'), 'VEC4', 34962, True),
            }
            items.append({'attributes': attributes, 'material': material,
                          'indices': self.accessor(m['f'].reshape(-1).astype('u2' if small else 'u4'), 'SCALAR', 34963)})
        self.doc['meshes'].append({'name': name, 'primitives': items})
        node = {'name': name, 'mesh': len(self.doc['meshes']) - 1}
        if 'skins' in self.doc:
            node['skin'] = 0
        self.doc['nodes'].append(node)
        self.doc['scenes'][0]['nodes'].append(len(self.doc['nodes']) - 1)

    def material(self, item):
        self.doc['materials'].append(item)
        for extension in item.get('extensions', {}):
            self.use(extension)
        return len(self.doc['materials']) - 1

    def animation(self, name, duration, fps, tracks, extras=None):
        """tracks: (kość, 'rotation' | 'translation' | 'scale') -> próbki co 1/fps."""
        channels, samplers = [], []
        shared = {}
        for (bone, path), values in tracks.items():
            keep = _reduce(values, path)
            times = (keep / fps).astype('f4')
            key = times.tobytes()
            if key not in shared:
                shared[key] = self.accessor(times, 'SCALAR', bounds=True)
            data = values[keep]
            if path == 'rotation':
                data = np.clip(np.round(data * 32767), -32767, 32767).astype('i2')
                output = self.accessor(data, 'VEC4', normalized=True)
            else:
                output = self.accessor(data.astype('f4'), 'VEC3')
            samplers.append({'input': shared[key], 'output': output, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': self.index[bone], 'path': path}})
        item = {'name': name, 'channels': channels, 'samplers': samplers}
        if extras:
            item['extras'] = extras
        self.doc.setdefault('animations', []).append(item)
        _ = duration

    def save(self, path):
        while len(self.data) % 4:
            self.data.append(0)
        self.doc['buffers'] = [{'byteLength': len(self.data)}]
        if not self.doc['materials']:
            del self.doc['materials']
        text = json.dumps(self.doc, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(self.data)))
            f.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
            f.write(struct.pack('<II', len(self.data), 0x004E4942) + self.data)


def _reduce(values, path):
    """Usuwa klucze, które leżą na prostej między sąsiadami."""
    n = len(values)
    tolerance = {'rotation': 7e-4, 'translation': 1.2e-4, 'scale': 1.5e-3}[path]
    keep = [0]
    start = 0
    while start < n - 1:
        end = start + 1
        while end + 1 < n:
            nxt = end + 1
            share = np.arange(1, nxt - start)[:, None] / (nxt - start)
            line = values[start] * (1 - share) + values[nxt] * share
            if path == 'rotation':
                line = unit(line)
            if np.abs(line - values[start + 1:nxt]).max() > tolerance:
                break
            end = nxt
        keep.append(end)
        start = end
    if len(keep) == 2 and np.abs(values[0] - values[-1]).max() < 1e-6:
        keep = [0, n - 1]
    return np.array(keep)
