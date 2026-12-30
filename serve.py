#!/usr/bin/env python3
"""Serve the game over http://localhost:8000 with correct MIME types.

The game loads .glb models with fetch(); opening index.html as file://
makes fetch fail and the models silently don't load. Run this and open
http://localhost:8000 instead.
"""
import http.server
import functools

PORT = 8000

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=".")

if __name__ == "__main__":
    with http.server.ThreadingHTTPServer(("", PORT), Handler) as httpd:
        print(f"Voxel Vanguard -> http://localhost:{PORT}")
        httpd.serve_forever()