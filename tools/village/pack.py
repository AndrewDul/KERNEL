"""Prosty format plików świata: gzip, w środku opis JSON i surowe tablice."""
import gzip
import json
import struct
from pathlib import Path

import numpy as np

KINDS = {'f4': 'Float32', 'i2': 'Int16', 'u2': 'Uint16', 'u1': 'Uint8', 'i1': 'Int8', 'u4': 'Uint32'}


def save(file, meta, arrays):
    blobs, table, offset = [], {}, 0
    for name, a in arrays.items():
        a = np.ascontiguousarray(a)
        raw = a.astype(a.dtype.newbyteorder('<')).tobytes()
        table[name] = dict(type=KINDS[a.dtype.str[1:]], offset=offset, length=int(a.size))
        raw += b'\0' * (-len(raw) % 8)
        blobs.append(raw)
        offset += len(raw)
    head = json.dumps(dict(meta, arrays=table), separators=(',', ':'), ensure_ascii=False).encode()
    head += b' ' * (-(len(head) + 4) % 8)
    file = Path(file)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(gzip.compress(struct.pack('<I', len(head)) + head + b''.join(blobs), 9, mtime=0))
    return file.stat().st_size


def load(file):
    raw = gzip.decompress(Path(file).read_bytes())
    n = struct.unpack('<I', raw[:4])[0]
    meta = json.loads(raw[4:4 + n])
    inverse = {v: k for k, v in KINDS.items()}
    return meta, {k: np.frombuffer(raw, '<' + inverse[t['type']], t['length'], 4 + n + t['offset']) for k, t in meta['arrays'].items()}
