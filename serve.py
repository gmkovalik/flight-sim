"""Local web server for the flight sim.

Same as `python -m http.server`, but tells the browser to re-check every file,
so after an update the new scripts load instead of stale cached copies.

    python FlightSim/serve.py            (http://127.0.0.1:8130)
    python FlightSim/serve.py 9000
"""
import functools
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8130
    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(NoCacheHandler, directory=root)
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Flight sim at http://127.0.0.1:{port}")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
