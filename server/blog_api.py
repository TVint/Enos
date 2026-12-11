#!/usr/bin/env python3
"""
ENOS ENERGIA — Minimal Blog Backend API Server (server/blog_api.py)
====================================================================
Micro-backend zero-dependency (Python 3 stdlib) per la gestione CRUD del Blog.
Serve sia i file statici del sito sia gli endpoint REST JSON su /api/v1/blog/posts,
persistendo i dati direttamente in `data/blog-posts.json`.

Avvio rapido:
    python3 server/blog_api.py
    # oppure con porta e token personalizzati:
    ENOS_ADMIN_TOKEN="la-tua-chiave" python3 server/blog_api.py 8080

Endpoint REST esposti:
    GET    /api/v1/blog/posts           -> Lista articoli (pubblici o ?all=1 con auth)
    POST   /api/v1/blog/posts           -> Crea nuovo articolo (richiede X-Admin-Token)
    PUT    /api/v1/blog/posts/<id>      -> Aggiorna articolo esistente (richiede X-Admin-Token)
    DELETE /api/v1/blog/posts/<id>      -> Elimina articolo (richiede X-Admin-Token)
"""

import json
import os
import re
import sys
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_FILE = os.path.join(BASE_DIR, "data", "blog-posts.json")
ADMIN_TOKEN = os.environ.get("ENOS_ADMIN_TOKEN", "enos2026")


def read_posts():
    if not os.path.exists(DATA_FILE):
        return []
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def write_posts(posts):
    os.makedirs(os.path.dirname(DATA_FILE), exist_ok=True)
    tmp_path = DATA_FILE + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(posts, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, DATA_FILE)


def slugify(text):
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "articolo").lower()).strip("-")
    return f"post-{slug[:42]}-{int(time.time()) % 10000}"


class EnosBlogHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self):
        token = self.headers.get("X-Admin-Token", "").strip()
        return token == ADMIN_TOKEN

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 2_000_000:
            return None
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self):
        if self.path.startswith("/api/"):
            self._send_json(204, {})
        else:
            self.send_response(204)
            self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/v1/blog/posts":
            posts = read_posts()
            qs = parse_qs(parsed.query)
            include_all = qs.get("all", ["0"])[0] == "1" and self._is_authorized()
            if not include_all:
                posts = [p for p in posts if p.get("published", True)]
            posts.sort(key=lambda p: p.get("date", ""), reverse=True)
            self._send_json(200, {"ok": True, "posts": posts})
            return

        if parsed.path == "/api/v1/health":
            self._send_json(200, {"ok": True, "service": "enos-blog-api"})
            return

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/v1/blog/posts":
            self._send_json(404, {"ok": False, "error": "Endpoint non trovato"})
            return

        if not self._is_authorized():
            self._send_json(401, {"ok": False, "error": "Token amministratore non valido"})
            return

        try:
            data = self._read_json_body()
            if not data or not data.get("title"):
                self._send_json(400, {"ok": False, "error": "Il titolo è obbligatorio"})
                return

            posts = read_posts()
            new_post = {
                "id": slugify(data.get("title")),
                "title": str(data.get("title", "")).strip(),
                "excerpt": str(data.get("excerpt", "")).strip(),
                "content": str(data.get("content", "")).strip(),
                "category": str(data.get("category", "innovazione")).strip(),
                "date": str(data.get("date", time.strftime("%Y-%m-%d"))).strip(),
                "readTime": str(data.get("readTime", "3 min")).strip(),
                "image": str(data.get("image", "img/A.jpg")).strip() or "img/A.jpg",
                "ctaLabel": str(data.get("ctaLabel", "Scopri le offerte")).strip(),
                "ctaUrl": str(data.get("ctaUrl", "preventivo.html")).strip(),
                "featured": bool(data.get("featured", False)),
                "published": bool(data.get("published", True)),
            }

            if new_post["featured"]:
                for p in posts:
                    p["featured"] = False

            posts.insert(0, new_post)
            write_posts(posts)
            self._send_json(201, {"ok": True, "post": new_post})
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})

    def do_PUT(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/v1/blog/posts/"):
            self._send_json(404, {"ok": False, "error": "Endpoint non trovato"})
            return

        if not self._is_authorized():
            self._send_json(401, {"ok": False, "error": "Token amministratore non valido"})
            return

        post_id = parsed.path.split("/api/v1/blog/posts/", 1)[1].strip("/")
        try:
            data = self._read_json_body()
            if not data:
                self._send_json(400, {"ok": False, "error": "Body JSON mancante"})
                return

            posts = read_posts()
            target = next((p for p in posts if p.get("id") == post_id), None)
            if not target:
                self._send_json(404, {"ok": False, "error": "Articolo non trovato"})
                return

            for field in ("title", "excerpt", "content", "category", "date", "readTime", "image", "ctaLabel", "ctaUrl"):
                if field in data:
                    target[field] = str(data[field]).strip()
            if "published" in data:
                target["published"] = bool(data["published"])
            if "featured" in data:
                if bool(data["featured"]):
                    for p in posts:
                        p["featured"] = False
                target["featured"] = bool(data["featured"])

            write_posts(posts)
            self._send_json(200, {"ok": True, "post": target})
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/v1/blog/posts/"):
            self._send_json(404, {"ok": False, "error": "Endpoint non trovato"})
            return

        if not self._is_authorized():
            self._send_json(401, {"ok": False, "error": "Token amministratore non valido"})
            return

        post_id = parsed.path.split("/api/v1/blog/posts/", 1)[1].strip("/")
        posts = read_posts()
        filtered = [p for p in posts if p.get("id") != post_id]
        if len(filtered) == len(posts):
            self._send_json(404, {"ok": False, "error": "Articolo non trovato"})
            return

        write_posts(filtered)
        self._send_json(200, {"ok": True, "deletedId": post_id})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = ThreadingHTTPServer(("127.0.0.1", port), EnosBlogHandler)
    print(f"[Enos Blog Backend] Attivo su http://127.0.0.1:{port}/")
    print(f"[Enos Blog Backend] Pannello Admin: http://127.0.0.1:{port}/admin-blog.html")
    print(f"[Enos Blog Backend] API CRUD: http://127.0.0.1:{port}/api/v1/blog/posts")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[Enos Blog Backend] Arrestato.")
