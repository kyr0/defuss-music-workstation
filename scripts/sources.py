"""Enumerate input bytes without extracting archive paths into the filesystem."""
from pathlib import Path
import hashlib
import io
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def members(paths):
    for root in sorted(map(Path, paths)):
        entries = sorted(root.rglob('*')) if root.is_dir() else [root]
        for path in entries:
            if not path.is_file() or path.name.startswith('.') or path.suffix.lower() == '.png':
                continue
            data = path.read_bytes()
            if zipfile.is_zipfile(io.BytesIO(data)):
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    for member in archive.infolist():
                        if member.is_dir() or any(part.startswith('.') or part == '__MACOSX'
                                                  for part in Path(member.filename).parts):
                            continue
                        yield path.name + '!' + member.filename, archive.read(member)
            else:
                yield path.name, data


if __name__ == '__main__':
    import argparse
    import json
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='+')
    args = parser.parse_args()
    print(json.dumps([{'member': name, 'bytes': len(data), 'sha256': digest(data)}
                      for name, data in members(args.inputs)], indent=2))
