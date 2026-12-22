"""Static file server of the browser tests.

``python -m http.server`` listens with a backlog of 5 and closes the connection after every file. With 16 workers
loading the sidebar's modules at once, pages stayed blank. This server keeps the same handler, and so the same
MIME types, with a long backlog and keep-alive.

    python tests/e2e/static_server.py <port> <directory>
"""

from __future__ import annotations

import functools
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    # Keep-alive: one connection serves many modules.
    protocol_version = "HTTP/1.1"

    def log_request(self, code: object = "-", size: object = "-") -> None:
        """No line per request; errors are still reported."""


class Server(ThreadingHTTPServer):
    request_queue_size = 1024
    daemon_threads = True


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: static_server.py <port> <directory>", file=sys.stderr)
        return 2
    handler = functools.partial(Handler, directory=argv[1])
    with Server(("127.0.0.1", int(argv[0])), handler) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
