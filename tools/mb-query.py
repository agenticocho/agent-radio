import sqlite3, re, sys

DB = "/Volumes/SanDisk2TB/SanDisk2TB-Mac/AgentDJ-archives/musicbrainz/agentdj.sqlite"

def norm(s):
    s = (s or "").lower()
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)
    s = re.sub(r"&", " and ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()

con = sqlite3.connect(DB)
pairs = [
    ("Genesis", "Mama"),
    ("The Wallflowers", "One Headlight"),
    ("She & Him", "I Was Made for You"),
    ("Maurice and the Cliches", "Soft Core"),
    ("Frankfurt Jazz Trio", "Blue Monk"),
    ("Pius Baumgartner", "Waltzin'"),
]
for artist, title in pairs:
    a, t = norm(artist), norm(title)
    rec = con.execute(
        "SELECT title, artist, length, genres, tags FROM recordings WHERE artist_norm=? AND title_norm=? LIMIT 1",
        (a, t)).fetchone()
    rg = con.execute(
        "SELECT title, first_date, primary_type, secondary FROM release_groups WHERE artist_norm=? AND title_norm=? LIMIT 1",
        (a, t)).fetchone()
    print(f"{artist} - {title}")
    print(f"   recording: {rec}")
    print(f"   release-group: {rg}")
print()
print("tables:", {t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("recordings", "release_groups")})
