#!/usr/bin/env python3
"""Static server for the Igloo Inc recreation (port 4173, bind 0.0.0.0).

Equivalent to `python3 -m http.server 4173 --directory igloo-inc`, plus one
piece of forgiveness: mistaken absolute-path URLs such as
`/home/user/get-avatar/igloo-inc` or `/igloo-inc/app.js` are redirected to
the correct root-relative path (`/` and `/app.js`) instead of 404ing.
The document root is always this file's folder, wherever it is run from.
"""
import http.server
import os
from functools import partial
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
MARKER = "/igloo-inc"


def normalize(raw_path: str) -> str:
    """Map any igloo-inc-prefixed URL path back to a root-relative path."""
    parsed = urlparse(raw_path)
    path = parsed.path or "/"
    if MARKER in path:
        path = path[path.index(MARKER) + len(MARKER):] or "/"
    while "//" in path:
        path = path.replace("//", "/")
    if parsed.query:
        path += "?" + parsed.query
    return path


class Handler(http.server.SimpleHTTPRequestHandler):
    def _redirect_if_needed(self) -> bool:
        target = normalize(self.path)
        if target != self.path:
            self.send_response(302)
            self.send_header("Location", target)
            self.end_headers()
            return True
        return False

    def do_GET(self):
        if not self._redirect_if_needed():
            super().do_GET()

    def do_HEAD(self):
        if not self._redirect_if_needed():
            super().do_HEAD()


if __name__ == "__main__":
    handler = partial(Handler, directory=ROOT)
    server = http.server.ThreadingHTTPServer(("0.0.0.0", 4173), handler)
    print(f"Serving {ROOT} on http://0.0.0.0:4173 (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
