"""Fail when the original hardware's model name appears in any repository path or text file.

VERIFIED: the human requires the instrument to be called LM-1 (Libertas Music 1) everywhere: code, paths and pages.
The pattern is assembled from parts so that this file does not match itself. It allows LM1 and LM-1.
"""
import re
import subprocess
import sys
from pathlib import Path

NAME = 'm' + '1'
WORD = re.compile(r'(?i)(?<![a-z0-9])' + NAME + r'(?![0-9])')
CAMEL = re.compile(r'(?<=[a-z])' + NAME.upper() + r'(?=[A-Z])')
# Hashes and embedded binaries (lock files, the bundled Brotli WebAssembly) are long base64 runs that can contain the
# two characters by chance; they are blanked before matching.
BASE64 = re.compile(r'[A-Za-z0-9+/=]{64,}')
# The verifier's receipts list the files of earlier runs; it rewrites them after its checks pass.
GENERATED = ('.vae/receipts/',)
BINARY = {'.png', '.wav', '.dmw', '.br', '.wasm', '.gz', '.pdf', '.zip', '.bin', '.ico'}


def hits(text):
    text = BASE64.sub(' ', text)
    return [m.start() for m in WORD.finditer(text)] + [m.start() for m in CAMEL.finditer(text)]


def main(root):
    files = subprocess.run(['git', 'ls-files', '-co', '--exclude-standard'], cwd=root, capture_output=True,
                           text=True, check=True).stdout.splitlines()
    found = []
    for name in files:
        path = Path(root, name)
        if hits(name):
            found.append(f'{name}: path')
        if name.startswith(GENERATED) or path.suffix.lower() in BINARY or not path.is_file():
            continue
        try:
            text = path.read_text()
        except UnicodeDecodeError:
            continue
        for line_no, line in enumerate(text.splitlines(), 1):
            if hits(line):
                found.append(f'{name}:{line_no}: {line.strip()[:120]}')
    for f in found:
        print(f)
    if found:
        print(f'{len(found)} occurrence(s): name the instrument LM-1 and describe the original hardware generically.')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else '.'))
