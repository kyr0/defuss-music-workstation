import re, signal, subprocess, sys, unittest, urllib.error, urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LINE=re.compile(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (INFO|WARN|ERROR) \S')

class ServeTest(unittest.TestCase):
    def test_logs_iso_lines_and_exits_cleanly_on_sigterm(self):
        server=subprocess.Popen([sys.executable,str(ROOT/'scripts/serve.py'),'--port','0'],
                                stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            first=server.stdout.readline()
            url=re.search(r'url=(\S+)',first)[1]
            with urllib.request.urlopen(url+'index.html') as r:
                self.assertEqual(r.status,200)
                self.assertTrue(r.read().lstrip().lower().startswith(b'<!doctype html'))
            with urllib.request.urlopen(url.replace('/docs/','/engines/lm1.wasm')) as r:
                self.assertEqual(r.headers['Content-Type'],'application/wasm')
            with self.assertRaises(urllib.error.HTTPError) as missing:
                urllib.request.urlopen(url+'missing.json')
            self.assertEqual(missing.exception.code,404)
        finally:
            server.send_signal(signal.SIGTERM)
            out,err=server.communicate(timeout=10)
        self.assertEqual(server.returncode,0)
        lines=[first.rstrip('\n'),*out.splitlines(),*err.splitlines()]
        for entry in lines:self.assertRegex(entry,LINE)
        self.assertEqual(sum(' WARN ' in entry and 'missing.json' in entry for entry in lines),1)

if __name__=='__main__':
    unittest.main()
