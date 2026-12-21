#!/usr/bin/env python3
"""Study Log: a private, offline academic progress tracker.

Starts a small web server that listens on 127.0.0.1 only (this computer, never the
network) and keeps every entry in a SQLite database in your home folder.
Needs Python 3.8 or newer and nothing else: no packages, no internet.
"""
import argparse
import csv
import io
import json
import mimetypes
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import traceback
import uuid
import webbrowser
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import urlopen

APP_ID = "studylog"
APP_NAME = "Study Log"
VERSION = "1.0.0"
HOST = "127.0.0.1"
DEFAULT_PORT = 8765
MAX_BODY = 25 * 1024 * 1024
MAX_IMPORT_ROWS = 50000
BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

STATUSES = ("", "planned", "in_progress", "completed")
STATUS_ALIASES = {
    "in progress": "in_progress", "in-progress": "in_progress", "inprogress": "in_progress",
    "wip": "in_progress", "done": "completed", "complete": "completed", "finished": "completed",
    "plan": "planned", "todo": "planned", "not set": "", "none": "",
}
EXPORT_FIELDS = ("uid", "date", "title", "subject", "body", "minutes", "status", "tags",
                 "created_at", "updated_at")

UID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STAMP_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[T ][0-9:.]{5,15}(Z|[+-]\d{2}:?\d{2})?$")

CSP = ("default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; "
       "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")

SCHEMA = """
CREATE TABLE IF NOT EXISTS entries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    uid        TEXT NOT NULL UNIQUE,
    date       TEXT NOT NULL,
    title      TEXT NOT NULL,
    subject    TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL DEFAULT '',
    minutes    INTEGER,
    status     TEXT NOT NULL DEFAULT '',
    tags       TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(date);
PRAGMA user_version = 1;
"""


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


class ValidationError(ValueError):
    pass


# --------------------------------------------------------------------------- validation

def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean_tags(value):
    if value is None or value == "":
        return []
    if isinstance(value, str):
        parts = re.split(r"[,;]", value)
    elif isinstance(value, list):
        parts = value
    else:
        raise ValidationError("Tags must be a list or comma-separated text.")
    out = []
    for part in parts:
        if not isinstance(part, str):
            raise ValidationError("Each tag must be text.")
        tag = re.sub(r"\s+", " ", part.strip().lstrip("#").strip()).lower()
        if not tag or tag in out:
            continue
        if len(tag) > 30:
            raise ValidationError("Tag \"%s...\" is longer than 30 characters." % tag[:12])
        out.append(tag)
    if len(out) > 20:
        raise ValidationError("Use at most 20 tags per entry.")
    return out


def clean_minutes(value):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise ValidationError("Time spent must be a number of minutes.")
    try:
        minutes = int(round(float(value.strip() if isinstance(value, str) else value)))
    except (TypeError, ValueError, OverflowError):
        raise ValidationError("Time spent must be a number of minutes.")
    if minutes < 0 or minutes > 1440:
        raise ValidationError("Time spent must be between 0 and 1440 minutes (24 hours).")
    return minutes


def clean_entry(raw):
    if not isinstance(raw, dict):
        raise ValidationError("Each entry must be an object with a date and a title.")
    date_s = str(raw.get("date") or "").strip()
    if not DATE_RE.match(date_s):
        raise ValidationError("Date must look like 2026-03-31.")
    try:
        parsed = datetime.strptime(date_s, "%Y-%m-%d")
    except ValueError:
        raise ValidationError("Date \"%s\" is not a real calendar date." % date_s)
    if not 1970 <= parsed.year <= 2200:
        raise ValidationError("Date must be between 1970 and 2200.")
    title = str(raw.get("title") or "").strip()
    if not title:
        raise ValidationError("Title is required.")
    if len(title) > 200:
        raise ValidationError("Title must be 200 characters or fewer.")
    subject = re.sub(r"\s+", " ", str(raw.get("subject") or "")).strip()
    if len(subject) > 100:
        raise ValidationError("Subject must be 100 characters or fewer.")
    body = str(raw.get("body") or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if len(body) > 50000:
        raise ValidationError("Notes must be 50,000 characters or fewer.")
    status = str(raw.get("status") or "").strip().lower()
    status = STATUS_ALIASES.get(status, status)
    if status not in STATUSES:
        raise ValidationError("Status must be planned, in_progress or completed (or left blank).")
    return {
        "date": date_s, "title": title, "subject": subject, "body": body,
        "minutes": clean_minutes(raw.get("minutes")), "status": status,
        "tags": clean_tags(raw.get("tags")),
    }


def row_dict(row):
    return {
        "id": row["id"], "uid": row["uid"], "date": row["date"], "title": row["title"],
        "subject": row["subject"], "body": row["body"], "minutes": row["minutes"],
        "status": row["status"], "tags": json.loads(row["tags"]),
        "created_at": row["created_at"], "updated_at": row["updated_at"],
    }


def same_content(a, b):
    return all(a[k] == b[k] for k in ("date", "title", "subject", "body", "minutes", "status", "tags"))


# CSV cells that start with = + - @ can run as formulas when opened in a spreadsheet.
# We prefix them with an apostrophe on export and remove it again on import.
def csv_safe(value):
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def csv_unsafe(text):
    if len(text) > 1 and text[0] == "'" and text[1] in "=+-@\t\r":
        return text[1:]
    return text


# --------------------------------------------------------------------------- storage

class Store:
    def __init__(self, data_dir):
        self.dir = Path(data_dir).expanduser().resolve()
        self.db_path = self.dir / "tracker.db"
        self.backup_dir = self.dir / "backups"
        self.lock = threading.Lock()

    def connect(self):
        conn = sqlite3.connect(str(self.db_path), timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA synchronous = FULL")  # flush to disk on every commit
        return conn

    @contextmanager
    def tx(self):
        conn = self.connect()
        try:
            with conn:  # commit on success, roll back on error
                yield conn
        finally:
            conn.close()

    def init(self):
        self.dir.mkdir(parents=True, exist_ok=True)
        self.backup_dir.mkdir(exist_ok=True)
        with closing(self.connect()) as conn:
            conn.executescript(SCHEMA)

    # -- entries
    def list_entries(self):
        with self.tx() as c:
            rows = c.execute("SELECT * FROM entries ORDER BY date DESC, id DESC").fetchall()
        return [row_dict(r) for r in rows]

    def count(self):
        with self.tx() as c:
            return c.execute("SELECT COUNT(*) FROM entries").fetchone()[0]

    def _insert(self, c, e, uid, created, updated):
        return c.execute(
            "INSERT INTO entries (uid,date,title,subject,body,minutes,status,tags,created_at,updated_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?)",
            (uid, e["date"], e["title"], e["subject"], e["body"], e["minutes"], e["status"],
             json.dumps(e["tags"], ensure_ascii=False), created, updated))

    def create(self, raw):
        e = clean_entry(raw)
        now = now_iso()
        with self.lock, self.tx() as c:
            cur = self._insert(c, e, uuid.uuid4().hex, now, now)
            row = c.execute("SELECT * FROM entries WHERE id=?", (cur.lastrowid,)).fetchone()
        return row_dict(row)

    def update(self, entry_id, raw):
        e = clean_entry(raw)
        with self.lock, self.tx() as c:
            cur = c.execute(
                "UPDATE entries SET date=?,title=?,subject=?,body=?,minutes=?,status=?,tags=?,updated_at=?"
                " WHERE id=?",
                (e["date"], e["title"], e["subject"], e["body"], e["minutes"], e["status"],
                 json.dumps(e["tags"], ensure_ascii=False), now_iso(), entry_id))
            if cur.rowcount == 0:
                raise ApiError(404, "That entry no longer exists. Reload the page.")
            row = c.execute("SELECT * FROM entries WHERE id=?", (entry_id,)).fetchone()
        return row_dict(row)

    def delete(self, entry_id):
        with self.lock, self.tx() as c:
            cur = c.execute("DELETE FROM entries WHERE id=?", (entry_id,))
            if cur.rowcount == 0:
                raise ApiError(404, "That entry was already deleted.")

    # -- export
    def export_json(self):
        entries = sorted(self.list_entries(), key=lambda e: (e["date"], e["id"]))
        payload = {
            "app": "study-log", "format_version": 1, "exported_at": now_iso(),
            "entries": [{k: e[k] for k in EXPORT_FIELDS} for e in entries],
        }
        return json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8")

    def export_csv(self):
        buf = io.StringIO(newline="")
        w = csv.writer(buf, lineterminator="\r\n")
        w.writerow(["id", "date", "title", "subject", "minutes", "status", "tags", "body",
                    "created_at", "updated_at"])
        for e in sorted(self.list_entries(), key=lambda e: (e["date"], e["id"])):
            w.writerow([e["uid"], e["date"], csv_safe(e["title"]), csv_safe(e["subject"]),
                        "" if e["minutes"] is None else e["minutes"], e["status"],
                        csv_safe("; ".join(e["tags"])), csv_safe(e["body"]),
                        e["created_at"], e["updated_at"]])
        return buf.getvalue().encode("utf-8-sig")  # BOM so Excel reads UTF-8 correctly

    # -- backups
    def make_backup(self, label="manual"):
        self.backup_dir.mkdir(exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        dest, n = self.backup_dir / ("studylog-%s-%s.db" % (label, stamp)), 1
        while dest.exists():
            n += 1
            dest = self.backup_dir / ("studylog-%s-%s-%d.db" % (label, stamp, n))
        with closing(self.connect()) as src, closing(sqlite3.connect(str(dest))) as dst:
            src.backup(dst)  # consistent copy even while the app is running
        return dest

    def list_backups(self):
        files = sorted(self.backup_dir.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
        out = []
        for p in files[:25]:
            st = p.stat()
            out.append({"name": p.name, "size": st.st_size,
                        "modified": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds")})
        return out

    def auto_backup(self):
        """One automatic backup per day (if there is data); keeps the newest 14."""
        try:
            if self.count() == 0:
                return
            today = datetime.now().strftime("%Y%m%d")
            if not any(self.backup_dir.glob("studylog-auto-%s-*.db" % today)):
                self.make_backup("auto")
            for old in sorted(self.backup_dir.glob("studylog-auto-*.db"))[:-14]:
                old.unlink()
        except Exception as exc:  # never block startup because of a backup problem
            print("Warning: automatic backup failed: %s" % exc)

    def db_snapshot_bytes(self):
        fd, tmp = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        try:
            with closing(self.connect()) as src, closing(sqlite3.connect(tmp)) as dst:
                src.backup(dst)
            with open(tmp, "rb") as fh:
                return fh.read()
        finally:
            try:
                os.unlink(tmp)
            except OSError:
                pass

    # -- import
    def parse_import(self, text, filename=""):
        text = text.lstrip("\ufeff")
        head = text.lstrip()[:1]
        rows = []
        if head in ("{", "["):
            try:
                data = json.loads(text)
            except ValueError:
                raise ApiError(400, "This file isn't valid JSON, so nothing was imported.")
            if isinstance(data, dict):
                if not isinstance(data.get("entries"), list):
                    raise ApiError(400, "This JSON file has no \"entries\" list. Is it a Study Log backup?")
                items = data["entries"]
            elif isinstance(data, list):
                items = data
            else:
                raise ApiError(400, "This JSON file isn't a Study Log backup.")
            rows = [(i + 1, item) for i, item in enumerate(items)]
        else:
            csv.field_size_limit(10 * 1024 * 1024)
            try:
                reader = csv.DictReader(io.StringIO(text, newline=""))
                names = [(n or "").strip().lower() for n in (reader.fieldnames or [])]
                if "date" not in names or "title" not in names:
                    raise ApiError(400, "This doesn't look like a Study Log export. A CSV needs at least "
                                        "\"date\" and \"title\" columns in the first row.")
                reader.fieldnames = names
                for i, r in enumerate(reader):
                    r = {k: (v or "") for k, v in r.items() if k}
                    if not any(str(v).strip() for v in r.values()):
                        continue
                    rows.append((i + 2, {
                        "uid": r.get("id") or r.get("uid"),
                        "date": r.get("date"), "title": csv_unsafe(r.get("title", "")),
                        "subject": csv_unsafe(r.get("subject", "")), "body": csv_unsafe(r.get("body", "")),
                        "minutes": r.get("minutes"), "status": r.get("status"),
                        "tags": csv_unsafe(r.get("tags", "")),
                        "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
                    }))
                    if len(rows) > MAX_IMPORT_ROWS:
                        break
            except csv.Error as exc:
                raise ApiError(400, "Couldn't read this CSV file: %s" % exc)
        if len(rows) > MAX_IMPORT_ROWS:
            raise ApiError(400, "That file has more than %d entries, which is more than the importer accepts."
                           % MAX_IMPORT_ROWS)
        return rows

    def analyze(self, rows, existing):
        by_uid = {r["uid"]: r for r in existing}
        keys = {(r["date"], r["title"].lower(), r["body"]) for r in existing}
        res = {"new": [], "same": [], "conflict": [], "invalid": []}
        seen_uids, seen_keys = set(), set()
        now = now_iso()
        for rownum, raw in rows:
            try:
                e = clean_entry(raw)
                uid = raw.get("uid")
                uid = uid.strip() if isinstance(uid, str) and UID_RE.match(uid.strip()) else None
                created, updated = raw.get("created_at"), raw.get("updated_at")
                e["created_at"] = created if isinstance(created, str) and STAMP_RE.match(created) else now
                e["updated_at"] = updated if isinstance(updated, str) and STAMP_RE.match(updated) else e["created_at"]
                e["row"] = rownum
                if uid:
                    if uid in seen_uids:
                        raise ValidationError("The same id appears more than once in this file.")
                    seen_uids.add(uid)
                    e["uid"] = uid
                    current = by_uid.get(uid)
                    if current is None:
                        res["new"].append(e)
                    elif same_content(current, e):
                        res["same"].append(e)
                    else:
                        e["existing_id"] = current["id"]
                        e["existing_title"] = current["title"]
                        res["conflict"].append(e)
                else:
                    key = (e["date"], e["title"].lower(), e["body"])
                    if key in keys or key in seen_keys:
                        res["same"].append(e)
                    else:
                        e["uid"] = uuid.uuid4().hex
                        res["new"].append(e)
                    seen_keys.add(key)
            except ValidationError as exc:
                res["invalid"].append({"row": rownum, "error": str(exc)})
        return res

    def import_preview(self, text, filename):
        rows = self.parse_import(text, filename)
        res = self.analyze(rows, self.list_entries())
        brief = lambda e: {"row": e["row"], "date": e["date"], "title": e["title"]}
        return {
            "total_rows": len(rows),
            "new": len(res["new"]), "same": len(res["same"]),
            "conflicts": len(res["conflict"]), "invalid": len(res["invalid"]),
            "problems": res["invalid"][:15],
            "new_sample": [brief(e) for e in res["new"][:5]],
            "conflict_sample": [dict(brief(e), existing_title=e["existing_title"]) for e in res["conflict"][:6]],
            "existing_count": self.count(),
        }

    def import_apply(self, text, filename, mode, confirm_replace):
        if mode not in ("skip", "overwrite", "replace_all"):
            raise ApiError(400, "Choose how to handle entries that already exist.")
        if mode == "replace_all" and not confirm_replace:
            raise ApiError(400, "Confirm that you want to replace every current entry.")
        rows = self.parse_import(text, filename)
        backup = self.make_backup("before-import") if self.count() > 0 else None
        with self.lock, self.tx() as c:
            existing = [] if mode == "replace_all" else [
                row_dict(r) for r in c.execute("SELECT * FROM entries").fetchall()]
            res = self.analyze(rows, existing)
            if mode == "replace_all":
                if not res["new"]:
                    raise ApiError(400, "The file has no valid entries, so nothing was replaced.")
                c.execute("DELETE FROM entries")
            for e in res["new"]:
                self._insert(c, e, e["uid"], e["created_at"], e["updated_at"])
            updated = 0
            if mode == "overwrite":
                for e in res["conflict"]:
                    c.execute(
                        "UPDATE entries SET date=?,title=?,subject=?,body=?,minutes=?,status=?,tags=?,updated_at=?"
                        " WHERE id=?",
                        (e["date"], e["title"], e["subject"], e["body"], e["minutes"], e["status"],
                         json.dumps(e["tags"], ensure_ascii=False), e["updated_at"], e["existing_id"]))
                    updated += 1
        return {
            "added": len(res["new"]), "updated": updated, "unchanged": len(res["same"]),
            "kept_current": 0 if mode != "skip" else len(res["conflict"]),
            "invalid": len(res["invalid"]), "backup": backup.name if backup else None,
        }

    def info(self):
        try:
            size = self.db_path.stat().st_size
        except OSError:
            size = 0
        return {
            "app": APP_NAME, "version": VERSION, "data_dir": str(self.dir), "db_path": str(self.db_path),
            "backup_dir": str(self.backup_dir), "db_size": size, "entry_count": self.count(),
            "python": sys.version.split()[0], "sqlite": sqlite3.sqlite_version,
        }


# --------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    store = None
    server_version = "StudyLog"

    def log_message(self, fmt, *args):
        pass  # keep the console quiet; errors are printed explicitly

    # -- plumbing
    def _send(self, status, body, ctype, extra=None):
        try:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", CSP)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_json(self, obj, status=200):
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def send_download(self, body, ctype, filename):
        self._send(200, body, ctype, {"Content-Disposition": 'attachment; filename="%s"' % filename})

    def read_json(self):
        ctype = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if ctype != "application/json":
            raise ApiError(415, "Requests must be sent as JSON.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError(400, "Bad Content-Length.")
        if length <= 0:
            raise ApiError(400, "The request was empty.")
        if length > MAX_BODY:
            raise ApiError(413, "That file is too large (the limit is 25 MB).")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise ApiError(400, "The request wasn't valid JSON.")
        return data

    def host_ok(self):
        host = self.headers.get("Host", "").rsplit(":", 1)[0].lower()
        return host in ("127.0.0.1", "localhost")

    def origin_ok(self):
        origin = self.headers.get("Origin")
        return bool(origin) and urlparse(origin).netloc == self.headers.get("Host")

    # -- routing
    def route(self, method):
        try:
            if not self.host_ok():
                raise ApiError(403, "This app only answers requests addressed to localhost.")
            url = urlparse(self.path)
            if method != "GET" and not self.origin_ok():
                raise ApiError(403, "Cross-site requests are not allowed.")
            if url.path.startswith("/api/"):
                self.handle_api(method, url.path, parse_qs(url.query))
            elif method == "GET":
                self.serve_static(url.path)
            else:
                raise ApiError(405, "Method not allowed.")
        except ApiError as exc:
            self.send_json({"error": exc.message}, exc.status)
        except ValidationError as exc:
            self.send_json({"error": str(exc)}, 400)
        except sqlite3.Error as exc:
            traceback.print_exc()
            self.send_json({"error": "The database couldn't complete that (%s). Nothing was changed." % exc}, 500)
        except Exception:
            traceback.print_exc()
            self.send_json({"error": "Something went wrong inside the app. Details are in the app window."}, 500)

    do_GET = lambda self: self.route("GET")
    do_HEAD = lambda self: self.route("GET")
    do_POST = lambda self: self.route("POST")
    do_PUT = lambda self: self.route("PUT")
    do_DELETE = lambda self: self.route("DELETE")

    def handle_api(self, method, path, query):
        s = self.store
        if path == "/api/ping" and method == "GET":
            return self.send_json({"app": APP_ID, "data_dir": str(s.dir)})
        if path == "/api/info" and method == "GET":
            return self.send_json(s.info())
        if path == "/api/entries":
            if method == "GET":
                return self.send_json({"entries": s.list_entries()})
            if method == "POST":
                return self.send_json(s.create(self.read_json()), 201)
        m = re.fullmatch(r"/api/entries/(\d+)", path)
        if m:
            entry_id = int(m.group(1))
            if method == "PUT":
                return self.send_json(s.update(entry_id, self.read_json()))
            if method == "DELETE":
                s.delete(entry_id)
                return self.send_json({"deleted": entry_id})
        if path == "/api/export" and method == "GET":
            fmt = (query.get("format") or ["json"])[0]
            stamp = datetime.now().strftime("%Y-%m-%d")
            if fmt == "csv":
                return self.send_download(s.export_csv(), "text/csv; charset=utf-8", "study-log-%s.csv" % stamp)
            if fmt == "json":
                return self.send_download(s.export_json(), "application/json", "study-log-%s.json" % stamp)
            raise ApiError(400, "Export format must be json or csv.")
        if path == "/api/db" and method == "GET":
            return self.send_download(s.db_snapshot_bytes(), "application/octet-stream",
                                      "study-log-%s.db" % datetime.now().strftime("%Y-%m-%d"))
        if path == "/api/backups":
            if method == "GET":
                return self.send_json({"backups": s.list_backups()})
            if method == "POST":
                self.read_json()
                dest = s.make_backup("manual")
                return self.send_json({"name": dest.name, "path": str(dest)}, 201)
        if path == "/api/open-folder" and method == "POST":
            self.read_json()
            open_folder(s.dir)
            return self.send_json({"ok": True})
        if path == "/api/import/preview" and method == "POST":
            body = self.read_json()
            if not isinstance(body, dict) or not isinstance(body.get("content"), str):
                raise ApiError(400, "No file content was received.")
            return self.send_json(s.import_preview(body["content"], str(body.get("filename") or "")))
        if path == "/api/import/apply" and method == "POST":
            body = self.read_json()
            if not isinstance(body, dict) or not isinstance(body.get("content"), str):
                raise ApiError(400, "No file content was received.")
            return self.send_json(s.import_apply(body["content"], str(body.get("filename") or ""),
                                                 body.get("mode"), bool(body.get("confirm_replace"))))
        raise ApiError(404, "Unknown request.")

    def serve_static(self, path):
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (STATIC_DIR / rel).resolve()
        if STATIC_DIR.resolve() not in target.parents or not target.is_file():
            raise ApiError(404, "Page not found.")
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self._send(200, target.read_bytes(), ctype)


def open_folder(path):
    try:
        if sys.platform.startswith("win"):
            os.startfile(str(path))  # noqa: only exists on Windows
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(path)])
        else:
            subprocess.Popen(["xdg-open", str(path)])
    except Exception as exc:
        raise ApiError(500, "Couldn't open the folder: %s" % exc)


# --------------------------------------------------------------------------- startup

def default_data_dir():
    env = os.environ.get("STUDYLOG_DATA")
    return Path(env).expanduser() if env else Path.home() / "StudyLogData"


def find_running_instance(port, data_dir):
    try:
        with urlopen("http://%s:%d/api/ping" % (HOST, port), timeout=1.5) as resp:
            info = json.loads(resp.read().decode("utf-8"))
        return info.get("app") == APP_ID and Path(info.get("data_dir", "")).resolve() == Path(data_dir).resolve()
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser(description="Study Log: a private, offline academic progress tracker.")
    parser.add_argument("--data-dir", help="folder for the database and backups (default: ~/StudyLogData, "
                                           "or the STUDYLOG_DATA environment variable)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="port to listen on (default 8765)")
    parser.add_argument("--no-browser", action="store_true", help="don't open the browser automatically")
    args = parser.parse_args()

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")

    store = Store(args.data_dir or default_data_dir())
    try:
        store.init()
    except (OSError, sqlite3.Error) as exc:
        print("Could not open the data folder %s: %s" % (store.dir, exc))
        sys.exit(1)
    store.auto_backup()
    Handler.store = store

    server = None
    for port in range(args.port, args.port + 10):
        try:
            server = ThreadingHTTPServer((HOST, port), Handler)
            break
        except OSError:
            if find_running_instance(port, store.dir):
                url = "http://%s:%d/" % (HOST, port)
                print("%s is already running at %s - opening it." % (APP_NAME, url))
                if not args.no_browser:
                    webbrowser.open(url)
                return
    if server is None:
        print("Could not find a free port between %d and %d." % (args.port, args.port + 9))
        sys.exit(1)

    url = "http://%s:%d/" % (HOST, server.server_address[1])
    print("")
    print("  %s is running at %s" % (APP_NAME, url))
    print("  Your data is stored in: %s" % store.db_path)
    print("  Daily backups go to:    %s" % store.backup_dir)
    print("")
    print("  Keep this window open while you use the app.")
    print("  Close it (or press Ctrl+C) to stop. Your entries are already saved.")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. Your data is safe in %s" % store.db_path)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
