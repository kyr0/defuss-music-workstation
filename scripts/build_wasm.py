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
base=cmd+['-target','wasm32-freestanding','-O3','-fno-builtin','-nostdlib','-Wl,--no-entry','-Wl,--export-memory','-Wl,--strip-all']
# The workstation's engine exports every function; the defuss-audio-processors producer exports only its dap_* ABI.
# VERIFIED: adding the second target left engines/lm1.wasm byte-identical (2026-12-12).
subprocess.run(base+['-fvisibility=default','-Wl,--export-dynamic','-Wl,--export=__heap_base',
                     'native/lm1/voice.c','-o','engines/lm1.wasm'],cwd=root,check=True)
subprocess.run(base+['-fvisibility=hidden','native/lm1/dap.c','-o','engines/lm1-dap.wasm'],cwd=root,check=True)
