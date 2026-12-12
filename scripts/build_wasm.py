"""Rebuild the bundled DSP with Zig (zig cc) or LLVM clang + wasm-ld.

VERIFIED: Zig 0.17.0 built the current engines/lm1.wasm.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--cc',default=os.getenv('WASM_CC') or shutil.which('zig') or shutil.which('clang'))
a=p.parse_args()
if not a.cc:p.error('install zig 0.14.1 or clang with wasm-ld')
root=Path(__file__).resolve().parents[1]
cmd=[a.cc]+(['cc'] if Path(a.cc).name=='zig' else [])
cmd+=['-target','wasm32-freestanding','-O3','-fno-builtin','-nostdlib','-fvisibility=default',
      '-Wl,--no-entry','-Wl,--export-dynamic','-Wl,--export=__heap_base','-Wl,--export-memory',
      '-Wl,--strip-all','native/lm1/voice.c','-o','engines/lm1.wasm']
subprocess.run(cmd,cwd=root,check=True)
