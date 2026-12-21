# Study Log

A private, offline tracker for what you work on academically each day. Everything is stored in a
SQLite database on your own computer. No account, no cloud, no analytics, no internet needed.

## What you need

- **Python 3.8 or newer** (https://www.python.org/downloads/). On Windows, tick **"Add python.exe to PATH"** in the installer.
- A modern browser (Chrome, Edge, Firefox, Safari). Nothing else to install: the app uses only Python's standard library.

## Start it

- **Windows:** double-click `start.bat`.
- **macOS / Linux:** run `./start.sh` in a terminal (or `python3 app.py`).

Your browser opens at http://127.0.0.1:8765. Keep the black console window open while you use the app;
close it (or press Ctrl+C) to stop. Entries are saved to disk the moment you press **Save**, so closing the
window never loses data. To use it again after a restart, just launch it again: it finds your data automatically.

Tip: to start it at login on Windows, press Win+R, type `shell:startup`, and put a shortcut to `start.bat` there.

## Where your data is stored

| What | Location |
|---|---|
| Database | `<your home folder>/StudyLogData/tracker.db` (Windows: `C:\Users\<you>\StudyLogData\tracker.db`) |
| Backups | `<your home folder>/StudyLogData/backups/` |

The Backup page shows the exact paths and has an **Open data folder** button. The data lives outside the app folder,
so you can move, update or delete the app without touching your entries.
To use a different folder, start with `python app.py --data-dir "D:\MyStudyData"` (or set the `STUDYLOG_DATA` environment variable).

## Backing up and restoring

- **Automatic:** one copy of the database is saved per day when you start the app (the newest 14 are kept in `backups/`).
- **Manual:** the Backup page can *Export JSON*, *Export CSV*, *Download database copy*, or *Save a backup now*.
  Copy exports or the whole `StudyLogData` folder to a USB drive or another disk now and then.
- **Restore / import:** Backup page, *Import or restore*, choose a JSON or CSV file. You get a summary first
  (new, already there, different, problems). Nothing is overwritten unless you choose it, and a safety copy of your
  database is saved before every import. Entries are matched by id, so importing the same file twice never duplicates.
- **Restore a whole database copy:** close the app, copy a file from `backups/` over `tracker.db`
  (rename it to `tracker.db`), then start the app.

## Using it

- **Dashboard:** quick entry form, total time, study days, current and longest streak, a 14-day chart, time by subject, recent entries.
  Charts only appear once there is enough data to be meaningful. *Planned* entries are not counted in time, streaks or study days.
- **Entries:** newest first; search plus filters for date range, subject, status and tag; edit or delete (delete asks first).
- **Calendar:** days you logged work are shaded by time; click a day to see or add its entries. Arrow keys move between days.
- **Time spent** accepts `90`, `1h 30m`, `1.5h` or `1:30`.
- Shortcuts: `N` new entry, `Ctrl+Enter` save a form, `Esc` close a dialog.

## Privacy and safety

The server only listens on `127.0.0.1` (this computer), rejects requests from other sites, makes no outside network
requests, and loads no external fonts, scripts or trackers. Text you type is always shown as text, never run as code.
CSV exports guard cells that start with `=`, `+`, `-` or `@` so spreadsheets don't treat them as formulas (the importer undoes this).

## Tests

```
python tests/smoke_test.py      # API: create, restart, persistence, edit, export, safe import
python tests/ui_test.py         # browser flow (needs: pip install playwright && playwright install chromium)
```
