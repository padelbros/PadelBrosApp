#!/usr/bin/env python3
"""Local server for the PadelBros app.

    python3 scripts/dev-server.py          → http://localhost:8000  using the TEST database (.env.test)
    python3 scripts/dev-server.py --live   → http://localhost:8001  using the LIVE database (real data!)

Test mode serves app/ unchanged except for two things, both only on your computer:
  * config.js is replaced by one that points at the test project from .env.test
  * index.html gets a red "TEST-DATENBANK" badge so you always know where you are
Nothing in app/ is modified.

The guest page for tournaments (folder turnier/) is served at /turnier/ on the same port,
with the same test database. On live it is a separate Netlify site with its own address.
"""
import argparse
import http.server
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "app"
GUEST = ROOT / "turnier"
LIVE_REF = "nweoqhozcbrkihktqyqc"
BADGE = ('<div style="position:fixed;left:8px;bottom:72px;z-index:99999;pointer-events:none;'
         'background:#b3261e;color:#fff;font:600 11px/1 system-ui,sans-serif;letter-spacing:.06em;'
         'padding:6px 9px;border-radius:99px;box-shadow:0 1px 4px rgba(0,0,0,.3)">TEST-DATENBANK</div>')


def read_env(path):
    env = {}
    for line in path.read_text().splitlines():
        m = re.match(r"\s*([A-Z_]+)\s*=\s*(.*?)\s*$", line)
        if m:
            env[m.group(1)] = m.group(2).strip('"').strip("'")
    return env


def make_handler(test_config, guest_config=None):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(APP), **kw)

        def translate_path(self, path):  # /turnier/… comes from turnier/, everything else from app/
            clean = path.split("?")[0].split("#")[0]
            if clean == "/turnier" or clean.startswith("/turnier/"):
                self.directory = str(GUEST)
                try:
                    return super().translate_path(clean[len("/turnier"):] or "/")
                finally:
                    self.directory = str(APP)
            return super().translate_path(path)

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")  # always the current files while developing
            super().end_headers()

        def _send(self, body, ctype):
            data = body.encode()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/turnier":
                self.send_response(302)
                self.send_header("Location", "/turnier/" + self.path[len(path):])
                return self.end_headers()
            if guest_config and path == "/turnier/config.js":
                return self._send(guest_config, "application/javascript; charset=utf-8")
            if test_config and path in ("/turnier/", "/turnier/index.html"):
                html = (GUEST / "index.html").read_text(encoding="utf-8")
                return self._send(html.replace("<body>", "<body>" + BADGE, 1), "text/html; charset=utf-8")
            if test_config and path == "/config.js":
                return self._send(test_config, "application/javascript; charset=utf-8")
            if test_config and path in ("/", "/index.html"):
                html = (APP / "index.html").read_text(encoding="utf-8")
                return self._send(html.replace("<body>", "<body>" + BADGE, 1), "text/html; charset=utf-8")
            return super().do_GET()

    return Handler


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--live", action="store_true", help="use the LIVE database (real data) on port 8001")
    ap.add_argument("--port", type=int)
    args = ap.parse_args()

    if args.live:
        port, test_config, guest_config = args.port or 8001, None, None
        print("⚠️  LIVE database – everything you click affects real people.")
    else:
        env_file = ROOT / ".env.test"
        if not env_file.exists():
            sys.exit("Missing .env.test – copy .env.test.example and fill it in.")
        env = read_env(env_file)
        url, key = env.get("TEST_SUPABASE_URL", ""), env.get("TEST_SUPABASE_ANON_KEY", "")
        if not url or not key:
            sys.exit("TEST_SUPABASE_URL / TEST_SUPABASE_ANON_KEY missing in .env.test")
        if LIVE_REF in url:
            sys.exit("REFUSING: .env.test points at the LIVE project.")
        port = args.port or 8000
        # push off: the send-push function isn't deployed to the test project
        test_config = "window.PB_CONFIG = " + json.dumps(
            {"push": False, "supabaseUrl": url, "supabaseAnonKey": key,
             "tournamentUrl": f"http://localhost:{port}/turnier"}, indent=2) + ";\n"
        guest_config = "window.TOUR_CONFIG = " + json.dumps(
            {"supabaseUrl": url, "supabaseAnonKey": key, "privacyUrl": "", "imprintUrl": ""}, indent=2) + ";\n"
        print(f"Test database: {url}")

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), make_handler(test_config, guest_config))
    print(f"Serving app/ at http://localhost:{port}  (Ctrl+C to stop)")
    print(f"Guest page for tournaments: http://localhost:{port}/turnier/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
