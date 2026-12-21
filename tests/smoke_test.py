"""Smoke test: starts the real app against a temporary data folder and checks the main workflows.

Run:  python tests/smoke_test.py
"""
import csv
import io
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8791
BASE = "http://127.0.0.1:%d" % PORT


def call(method, path, body=None, headers=None, raw=False):
    data = None if body is None else json.dumps(body).encode()
    h = {"Content-Type": "application/json", "Origin": BASE}
    h.update(headers or {})
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            payload = r.read()
            return r.status, (payload if raw else json.loads(payload))
    except urllib.error.HTTPError as e:
        payload = e.read()
        return e.code, (payload if raw else json.loads(payload))


def start(data_dir):
    p = subprocess.Popen([sys.executable, str(ROOT / "app.py"), "--data-dir", data_dir, "--port", str(PORT),
                          "--no-browser"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(50):
        try:
            call("GET", "/api/ping")
            return p
        except Exception:
            time.sleep(0.1)
    p.kill()
    raise SystemExit("server did not start")


def stop(p):
    p.terminate()
    p.wait(timeout=5)


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        raise SystemExit(1)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = start(tmp)
        try:
            st, e = call("POST", "/api/entries", {"date": "2026-03-02", "title": "Linear regression", "subject": "Statistics",
                                                  "body": "- Worked through residual plots\nand more", "minutes": 90,
                                                  "status": "completed", "tags": "Exam, ml, #exam"})
            check(st == 201 and e["tags"] == ["exam", "ml"], "create entry (tags normalised)")
            call("POST", "/api/entries", {"date": "2026-03-03", "title": "Plan DBMS revision", "status": "planned"})
            st, _ = call("POST", "/api/entries", {"date": "2026-02-30", "title": "bad date"})
            check(st == 400, "invalid date rejected")
            st, _ = call("POST", "/api/entries", {"date": "2026-03-03", "title": ""})
            check(st == 400, "empty title rejected")
            st, _ = call("POST", "/api/entries", {"date": "2026-03-03", "title": "x"}, headers={"Origin": "http://evil.example"})
            check(st == 403, "cross-site request blocked")
            st, _ = call("GET", "/api/entries", headers={"Host": "evil.example"})
            check(st == 403, "wrong Host header blocked (DNS rebinding)")
        finally:
            stop(p)

        p = start(tmp)  # restart with the same data folder
        try:
            st, data = call("GET", "/api/entries")
            check(st == 200 and len(data["entries"]) == 2, "entries survive a restart")
            entry = [x for x in data["entries"] if x["title"] == "Linear regression"][0]
            check(entry["body"].startswith("- Worked through"), "notes survive a restart")
            st, upd = call("PUT", "/api/entries/%d" % entry["id"], dict(entry, title="Linear regression, part 2", minutes=120))
            check(st == 200 and upd["title"].endswith("part 2") and upd["minutes"] == 120, "edit entry")
            st, data = call("GET", "/api/entries")
            check(data["entries"][1]["title"] == "Linear regression, part 2" or data["entries"][0]["title"] == "Linear regression, part 2", "edit persisted")

            st, raw = call("GET", "/api/export?format=json", raw=True)
            exported = json.loads(raw)
            check(st == 200 and len(exported["entries"]) == 2, "JSON export")
            st, raw = call("GET", "/api/export?format=csv", raw=True)
            rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
            check(len(rows) == 2 and rows[0]["body"].startswith("'- Worked"), "CSV export (formula-safe, opens in Excel)")

            # preview + import: same file again -> nothing new
            st, pv = call("POST", "/api/import/preview", {"filename": "b.json", "content": raw_json(exported)})
            check(pv["new"] == 0 and pv["same"] == 2 and pv["invalid"] == 0, "re-importing own backup adds no duplicates")
            # CSV round trip
            st, pv = call("POST", "/api/import/preview", {"filename": "b.csv", "content": raw.decode("utf-8-sig")})
            check(pv["new"] == 0 and pv["same"] == 2, "CSV round trip is recognised as identical")
            # changed + new + bad rows
            exported["entries"][0]["title"] = "Edited in file"
            exported["entries"].append({"date": "2026-03-09", "title": "Brand new", "tags": ["lab"]})
            exported["entries"].append({"date": "nope", "title": "broken"})
            content = raw_json(exported)
            st, pv = call("POST", "/api/import/preview", {"filename": "b.json", "content": content})
            check((pv["new"], pv["conflicts"], pv["invalid"]) == (1, 1, 1), "preview finds new/conflict/invalid")
            st, r = call("POST", "/api/import/apply", {"content": content, "mode": "skip"})
            check(r["added"] == 1 and r["updated"] == 0 and r["kept_current"] == 1 and r["backup"], "apply (keep mine) + safety backup")
            titles = [x["title"] for x in call("GET", "/api/entries")[1]["entries"]]
            check("Edited in file" not in titles and "Brand new" in titles, "existing entries not overwritten by default")
            st, r = call("POST", "/api/import/apply", {"content": content, "mode": "overwrite"})
            check(r["updated"] == 1, "overwrite only when chosen")
            st, _ = call("POST", "/api/import/apply", {"content": content, "mode": "replace_all"})
            check(st == 400, "replace-all requires explicit confirmation")
            st, r = call("POST", "/api/import/apply", {"content": "not a backup", "mode": "skip"})
            check(st == 400, "garbage file rejected")
            check(len(call("GET", "/api/entries")[1]["entries"]) == 3, "nothing changed by rejected imports")
            st, info = call("GET", "/api/info")
            check(Path(info["db_path"]).exists() and any(Path(info["backup_dir"]).glob("*.db")), "database file and backups exist on disk")
            st, _ = call("DELETE", "/api/entries/%d" % entry["id"])
            check(st == 200 and len(call("GET", "/api/entries")[1]["entries"]) == 2, "delete entry")
        finally:
            stop(p)
    print("\nAll checks passed.")


def raw_json(obj):
    return json.dumps(obj)


if __name__ == "__main__":
    main()
