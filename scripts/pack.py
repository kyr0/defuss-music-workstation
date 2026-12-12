"""DMW1 portable multisample container. PCM offsets are in int16 values."""
import hashlib
import json
import struct
import tempfile
from pathlib import Path


class Pack:
    def __init__(self, label, provenance):
        self.meta = dict(version=1, label=label, provenance=provenance, samples=[], sounds={},
                         soundNames={}, banks=[], foreign=[], sources=[])
        self.pcm = bytearray()
        self.by_hash = {}

    @classmethod
    def read(cls, file):
        raw=Path(file).read_bytes()
        if len(raw)<8 or raw[:4]!=b'DMW1':raise ValueError('expected a DMW1 base')
        length=struct.unpack_from('<I',raw,4)[0]
        start=8+(length+3)//4*4
        if start>len(raw) or (len(raw)-start)%2:raise ValueError('truncated DMW1 base')
        meta=json.loads(raw[8:8+length])
        if meta['version']!=1:raise ValueError('unsupported DMW1 version')
        instance=cls(meta['label'],meta['provenance'])
        instance.meta=meta
        instance.pcm=bytearray(raw[start:])
        for index,s in enumerate(meta['samples']):
            offset, size=s['offset']*2,s['frames']*s['channels']*2
            payload=instance.pcm[offset:offset+size]
            if len(payload)!=size or hashlib.sha256(payload).hexdigest()!=s['sha256']:
                raise ValueError('corrupt base PCM')
            instance.by_hash[(s['sha256'],s['rate'],s['channels'])]=index
        return instance

    def sample(self, data, rate, channels=1):
        if not (8000 <= rate <= 384000 and channels in (1, 2) and len(data) >= channels * 2
                and len(data) % (2 * channels) == 0):
            raise ValueError('invalid PCM dimensions')
        key = (hashlib.sha256(data).hexdigest(), rate, channels)
        if key not in self.by_hash:
            self.by_hash[key] = len(self.meta['samples'])
            self.meta['samples'].append(dict(offset=len(self.pcm)//2, frames=len(data)//(2*channels),
                                             channels=channels, rate=rate, sha256=key[0]))
            self.pcm.extend(data)
        return self.by_hash[key]

    def sound(self, key, name, zones):
        self.meta['sounds'][str(key)] = zones
        self.meta['soundNames'][str(key)] = name

    def write(self, file):
        head = json.dumps(self.meta, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode()
        out = Path(file)
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=out.parent,delete=False) as file:
            temporary=Path(file.name)
            try:
                file.write(b'DMW1'+struct.pack('<I',len(head)))
                file.write(head)
                file.write(bytes((-len(head))%4))
                file.write(self.pcm)
                file.flush()
            except BaseException:
                temporary.unlink(missing_ok=True)
                raise
        try:
            temporary.replace(out)
        finally:
            temporary.unlink(missing_ok=True)


def zone(sample, root, lo=0, hi=127, **params):
    return dict(sample=sample, root=root, lo=lo, hi=hi, **params)
