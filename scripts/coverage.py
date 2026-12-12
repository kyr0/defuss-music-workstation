"""Line coverage of the actual bundled TypeScript engine, sequencer and effects."""
import re,subprocess
r=subprocess.run(['node','--experimental-test-coverage','--test-coverage-include=dist/index.js','--test','tests/engine.test.mjs'],
                 text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
print(r.stdout,end='')
if r.returncode:raise SystemExit(r.returncode)
score=re.search(r'all files\s*\|\s*(\d+(?:\.\d+)?)',r.stdout)
if not score:raise SystemExit('Missing V8 coverage summary')
print('TOTAL '+score[1]+'%')
