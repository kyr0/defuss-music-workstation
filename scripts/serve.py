"""Serve the instrument locally with correct audio worklet and WASM MIME types."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import argparse,json,signal,sys
from logline import line

class Handler(SimpleHTTPRequestHandler):
    extensions_map=SimpleHTTPRequestHandler.extensions_map|{'.wasm':'application/wasm','.js':'text/javascript','.dmw':'application/octet-stream'}
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()
    # VERIFIED: every 4xx/5xx goes through send_error, which calls log_error first; logging it once there keeps one line per event.
    def log_request(self,code='-',size='-'):
        status=getattr(code,'value',code)
        if not str(status).startswith(('4','5')):
            self.log_message('%s',line('INFO','request',method=self.command,path=self.path,status=status))
    def log_error(self,format,*args):
        self.log_message('%s',line('WARN','request failed',method=getattr(self,'command',None),
                                   path=getattr(self,'path',None),detail=json.dumps(format%args)))
    def log_message(self,format,*args):
        sys.stderr.write(format%args+'\n')

# VERIFIED: SystemExit unwinds serve_forever through the `with` block, closing the socket and exiting 0 for `make stop`.
def stop(signum,frame):
    raise SystemExit(0)

# VERIFIED: default port 4747 sits outside Vite preview's 4173+ range; a Vite server held 4173 on the dev machine.
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--port',type=int,default=4747)
    a=p.parse_args()
    signal.signal(signal.SIGTERM,stop)
    with ThreadingHTTPServer(('127.0.0.1',a.port),partial(Handler,directory=str(Path(__file__).resolve().parents[1]))) as server:
        print(line('INFO','serving',url=f'http://127.0.0.1:{server.server_port}/docs/'),flush=True)
        try:server.serve_forever()
        except KeyboardInterrupt:pass
        finally:print(line('INFO','stopped'),flush=True)
