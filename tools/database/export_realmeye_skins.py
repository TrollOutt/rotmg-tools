"""How each skin is obtained, as RealmEye's class pages list it.

    python tools/database/export_realmeye_skins.py

The client says which item unlocks a skin and, for a hundred or so, one line
about it ("Set Skin", "Only appears during Halloween!"). It never says where
that item comes from. RealmEye does: every class has a page of its skins with
a "How to acquire" column. This reads those pages from the local RealmEye
archive (read-only, no network) and writes data/Index/realmeye-skins.json: for
each skin of the Index, the short facts of that column and the wiki page each
one leads to. tools/generate-skins.js joins them to Index records for the Skin
Viewer.

A row is joined on the class of its page and the name the client gives the
skin. The reward skins every class has ("Artist Extraordinaire") are called
"<Class> - <name>" in the client. A name that joins nothing is left out.

A list with less than half the skins of the committed file means the pages
changed shape: the export stops and writes nothing, unless --accept-drop.
"""
from __future__ import annotations

import argparse
import gzip
import html
import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_ARCHIVE = ROOT / "local/realmeye-monitor/processed/realmeye.sqlite"
DEFAULT_INDEX = ROOT / "data/Index/index.json"
DEFAULT_OUTPUT = ROOT / "data/Index/realmeye-skins.json"
MIN_KEPT_SHARE = 0.5

# Said of a skin whose way is not known, or that says nothing about it.
SAYS_NOTHING = re.compile(r"^(tba|soulbound|\?+( realm gold)?|\(?\w+ \d{4}\)?|current offers on .*)$", re.I)
TRADE = re.compile(r"\s*\(?\b(un)?tradable\b\)?\s*", re.I)


def plain(markup: str) -> str:
    """The words of a cell; a picture with no words beside it is its name."""
    named = re.sub(r'<img[^>]*?\btitle="([^"]*)"[^>]*>', r" \1 ", markup)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", named))).strip()


def key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", html.unescape(name).lower())


def ways(cell: str) -> tuple[list[list[str]], bool]:
    """The facts of one cell as [words, wiki slug or ""], and whether it trades."""
    out, trades = [], False
    for line in re.split(r"<br\s*/?>", cell):
        said = plain(line)
        for match in TRADE.finditer(said):
            trades = trades or not match.group(1)
        said = TRADE.sub(" ", said).strip(" .")
        # A staff skin names the one person it was made for: that is theirs.
        said = re.sub(r"^(Developer-only skin) for .*", r"\1", said)
        if not said or SAYS_NOTHING.match(said):
            continue
        slugs = re.findall(r'href="/wiki/([^"#?]+)"', line)
        one = [said, slugs[0] if slugs else ""]
        if one not in out:
            out.append(one)
    return out, trades


def rows(page_html: str):
    start = page_html.find('class="wiki-page"')
    if start < 0:
        return
    end = page_html.find('<ul class="nav nav-stacked"', start)
    body = page_html[start:end if end > 0 else None]
    for table in re.findall(r"<table\b.*?</table>", body, re.S):
        heads = [plain(one) for one in re.findall(r"<th[^>]*>(.*?)</th>", table, re.S)]
        if "How to acquire" not in heads:
            continue
        at = heads.index("How to acquire")
        for row in re.findall(r"<tr>(.*?)</tr>", table, re.S):
            cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
            if len(cells) > at:
                yield plain(re.sub(r"<img[^>]*>", "", cells[0])) or plain(cells[0]), cells[at]


def export(archive: Path, files_root: Path, index: Path, output: Path, accept_drop: bool) -> None:
    if not archive.exists():
        raise SystemExit(f"  no local RealmEye archive at {archive}; the skins' sources stay as committed")
    known: dict[tuple[str, str], str] = {}
    for one in json.loads(index.read_text(encoding="utf-8"))["records"]:
        for how, to in (one.get("out") or []) if one["kind"] == "skin" else []:
            if how == "worn by":
                known.setdefault((to.removeprefix("class:"), key(one["name"])), one["id"])
    con = sqlite3.connect(archive.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    records, pages, listed = {}, 0, 0
    for klass in sorted({klass for klass, _name in known}):
        row = con.execute("SELECT source_file FROM pages WHERE slug = ?", (klass.lower() + "-skins",)).fetchone()
        page = files_root / row[0].replace("\\", "/") if row else None
        if page is None or not page.is_file():
            print(f"  no page for the {klass} skins")
            continue
        pages += 1
        for name, cell in rows(gzip.open(page).read().decode("utf-8", "replace")):
            listed += 1
            tries = (name, f"{name} Skin", f"{name} {klass}", re.sub(r" Skin$", "", name), f"Mini {name}", f"{klass} - {name}")
            found = next((known[(klass, key(one))] for one in tries if (klass, key(one)) in known), None)
            said, trades = ways(cell)
            if not found or not (said or trades):
                continue
            records[found] = {"ways": said, **({"trades": True} if trades else {})}
    con.close()
    old = json.loads(output.read_text(encoding="utf-8")) if output.exists() else {}
    before = len(old.get("records") or {})
    if (not records or len(records) < before * MIN_KEPT_SHARE) and not accept_drop:
        raise SystemExit(f"  not written: {len(records)} skins against {before} in the committed file. "
                         "Check the pages, or pass --accept-drop.")
    print(f"  {listed} rows on {pages} class pages, {len(records)} joined to a skin of the Index")
    records = dict(sorted(records.items()))
    if old.get("records") == records:
        print("  data/Index/realmeye-skins.json unchanged")
        return
    out = {
        "built": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tool": "tools/database/export_realmeye_skins.py",
        "from": {"kind": "community", "source": "RealmEye", "home": "https://www.realmeye.com/wiki/"},
        "source": "RealmEye (community), not the client",
        "pages": pages,
        "records": records,
    }
    output.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Publish how RealmEye says each skin is obtained.")
    parser.add_argument("--archive", default=str(DEFAULT_ARCHIVE))
    parser.add_argument("--files", default=str(ROOT), help="Folder the archive's page files are relative to")
    parser.add_argument("--index", default=str(DEFAULT_INDEX))
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    parser.add_argument("--accept-drop", action="store_true")
    args = parser.parse_args()
    export(Path(args.archive), Path(args.files), Path(args.index), Path(args.output), args.accept_drop)


if __name__ == "__main__":
    main()
