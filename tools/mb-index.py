"""Index the local MusicBrainz JSON-lines dumps into SQLite.

Two files, both one JSON object per line:
  mbdump/recording      -> recordings(title, artist, mbid, length, genres, tags)
  mbdump/release-group  -> release_groups(title, artist, first_date, type)

Keyed on normalised artist+title so a station's ICY string can be matched without the rate-limited
search API. Progress is printed every 100k records; re-running is safe (it replaces the tables).
"""
import json, os, re, sqlite3, sys, time

BASE = "/Volumes/SanDisk2TB/SanDisk2TB-Mac/AgentDJ-archives/musicbrainz"
DB = os.path.join(BASE, "agentdj.sqlite")

def norm(s):
    s = (s or "").lower()
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)          # drop bracketed suffixes: "Mama (live)"
    s = re.sub(r"&", " and ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()

def artists(rec):
    out = []
    for a in rec.get("artist-credit") or []:
        name = a.get("name") or ((a.get("artist") or {}).get("name"))
        if name:
            out.append(name)
    return out

def tags_of(rec, field):
    vals = []
    for t in rec.get(field) or []:
        n = t.get("name") if isinstance(t, dict) else t
        if n:
            vals.append(n)
    return ",".join(vals[:8])

def index_recording(con, path, limit=None):
    con.execute("DELETE FROM recordings")
    n = 0
    t0 = time.time()
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        batch = []
        for line in f:
            if limit and n >= limit:
                break
            try:
                rec = json.loads(line)
            except Exception:
                continue
            title = rec.get("title") or ""
            if not title:
                continue
            for artist in artists(rec):
                batch.append((norm(artist), norm(title), title, artist, rec.get("id"),
                              rec.get("length"), tags_of(rec, "genres"), tags_of(rec, "tags")))
            n += 1
            if len(batch) >= 5000:
                con.executemany("INSERT INTO recordings VALUES (?,?,?,?,?,?,?,?)", batch)
                batch = []
            if n % 100000 == 0:
                print(f"  recording: {n:,} records, {time.time()-t0:.0f}s", flush=True)
        if batch:
            con.executemany("INSERT INTO recordings VALUES (?,?,?,?,?,?,?,?)", batch)
        con.commit()
    return n

def index_release_group(con, path, limit=None):
    con.execute("DELETE FROM release_groups")
    n = 0
    t0 = time.time()
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        batch = []
        for line in f:
            if limit and n >= limit:
                break
            try:
                rg = json.loads(line)
            except Exception:
                continue
            title = rg.get("title") or ""
            date = (rg.get("first-release-date") or "")[:4]
            if not title:
                continue
            for artist in artists(rg):
                batch.append((norm(artist), norm(title), title, artist, date,
                              rg.get("primary-type"), ",".join(rg.get("secondary-types") or []),
                              tags_of(rg, "genres")))
            n += 1
            if len(batch) >= 5000:
                con.executemany("INSERT INTO release_groups VALUES (?,?,?,?,?,?,?,?)", batch)
                batch = []
            if n % 200000 == 0:
                print(f"  release-group: {n:,} records, {time.time()-t0:.0f}s", flush=True)
        if batch:
            con.executemany("INSERT INTO release_groups VALUES (?,?,?,?,?,?,?,?)", batch)
        con.commit()
    return n

if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "recording"
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else None
    con = sqlite3.connect(DB)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=OFF")
    con.execute("CREATE TABLE IF NOT EXISTS recordings(artist_norm TEXT, title_norm TEXT, title TEXT, artist TEXT, mbid TEXT, length INTEGER, genres TEXT, tags TEXT)")
    con.execute("CREATE TABLE IF NOT EXISTS release_groups(artist_norm TEXT, title_norm TEXT, title TEXT, artist TEXT, first_date TEXT, primary_type TEXT, secondary TEXT, genres TEXT)")
    t0 = time.time()
    if which == "recording":
        n = index_recording(con, os.path.join(BASE, "mbdump/recording"), limit)
    else:
        n = index_release_group(con, os.path.join(BASE, "mbdump/release-group"), limit)
    print(f"indexed {n:,} {which} records in {time.time()-t0:.0f}s")
    if not limit:
        con.execute("CREATE INDEX IF NOT EXISTS rec_key ON recordings(artist_norm, title_norm)")
        con.execute("CREATE INDEX IF NOT EXISTS rg_key ON release_groups(artist_norm, title_norm)")
        con.commit()
        print("indexes built")
    con.close()
