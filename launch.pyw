"""Windows launcher for the flight sim (used by the desktop shortcut; runs with pythonw, so no console window).

Starts the local web server on 127.0.0.1:8130 (or uses the one already running there), opens the sim in a
Microsoft Edge app window with its own profile (map tiles and buildings stay cached between flights), and stops
the server again when that window is closed. Falls back to the default browser if Edge is not installed.
"""
import functools
import http.server
import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser

PORT = 8130
ROOT = os.path.dirname(os.path.abspath(__file__))
URL = f"http://127.0.0.1:{PORT}/"
PROFILE = os.path.join(os.environ.get("LOCALAPPDATA", ROOT), "FlightSim", "edge-profile")
EDGE = [os.path.join(os.environ.get(v, ""), r"Microsoft\Edge\Application\msedge.exe")
        for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")     # an updated script is always picked up
        super().end_headers()

    def log_message(self, *args):                         # pythonw has no console to log to
        pass


def running():
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=0.3):
            return True
    except OSError:
        return False


def main():
    server = None
    if not running():
        server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=ROOT))
        threading.Thread(target=server.serve_forever, daemon=True).start()
    edge = next((p for p in EDGE if os.path.isfile(p)), None)
    if not edge:
        webbrowser.open(URL)
        if server:                                        # no window to wait for: keep serving a while
            time.sleep(6 * 3600)
        return 0
    os.makedirs(PROFILE, exist_ok=True)
    # its own profile makes this a separate Edge process, so waiting on it waits for the sim window to close
    p = subprocess.Popen([edge, f"--app={URL}", f"--user-data-dir={PROFILE}", "--start-maximized",
                          "--no-first-run", "--no-default-browser-check"])
    p.wait()
    if server:
        server.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
