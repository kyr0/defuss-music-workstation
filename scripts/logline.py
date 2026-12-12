"""One log line per event: ISO-8601 UTC timestamp, level, message, key=value fields.
VERIFIED: tests/test_serve.py checks the format on every line of the server."""
from datetime import datetime,timezone

def line(level,message,**fields):
    stamp=datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    return ' '.join([stamp,level,message,*(f'{k}={v}' for k,v in fields.items())])
