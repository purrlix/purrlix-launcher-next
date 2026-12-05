"""Prepare Steve and Alex previews directly from Mojang's official manifest."""
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]

def get(url):
    with urlopen(url, timeout=50) as response:
        return response.read()

m = json.loads(get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"))
ref = next(v for v in m["versions"] if v["id"] == "1.21.4")
meta_bytes = get(ref["url"])
if hashlib.sha1(meta_bytes).hexdigest() != ref["sha1"]:
    raise SystemExit("Minecraft version manifest checksum mismatch.")
d = json.loads(meta_bytes)["downloads"]["client"]
client_bytes = get(d["url"])
if hashlib.sha1(client_bytes).hexdigest() != d["sha1"]:
    raise SystemExit("Minecraft client checksum mismatch.")
with ZipFile(io.BytesIO(client_bytes)) as z:
    for model, name in (("wide", "steve"), ("slim", "alex")):
        relative = f"assets/minecraft/textures/entity/player/{model}/{name}.png"
        data = z.read(relative)
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise SystemExit(f"Invalid PNG: {relative}")
        (root / "public" / f"purrlix-{name}.png").write_bytes(data)
