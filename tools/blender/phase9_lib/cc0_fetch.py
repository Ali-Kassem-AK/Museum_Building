"""
Phase 9 B2 CC0 Museum Scan & Asset Fetcher (SMK Open, Poly Haven).

Strictly enforces license verification: never downloads or records an item unless
its license is explicitly confirmed as CC0 1.0 or Public Domain (CC0).
Caches raw downloads in `tools/blender/cc0_cache/` (gitignored) and writes
deduplicated attribution rows to `docs/CREDITS.md`.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
CACHE_DIR = REPO_ROOT / "tools" / "blender" / "cc0_cache"
CREDITS_PATH = REPO_ROOT / "docs" / "CREDITS.md"
USER_AGENT = "OurMuseum-Phase9-CC0Fetcher/1.0 (https://github.com/Ali-Kassem-AK/Museum_Building)"


@dataclass(frozen=True)
class Cc0Candidate:
    source: str
    item_id: str
    title: str
    author: str
    license: str
    page_url: str
    download_url: str | None


def _fetch_json(url: str, timeout_s: float = 12.0) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def search_smk_open_3d(query: str, rows: int = 5) -> list[Cc0Candidate]:
    """Searches Statens Museum for Kunst (SMK Open) strictly for public_domain=true & has_3d_file=true."""
    encoded = urllib.parse.quote(query)
    url = (
        f"https://api.smk.dk/api/v1/art/search/?keys={encoded}"
        f"&filters=[has_3d_file:true],[public_domain:true]&rows={rows}"
    )
    data = _fetch_json(url)
    items = data.get("items") or []
    out: list[Cc0Candidate] = []
    for it in items:
        if it.get("public_domain") is not True or it.get("has_3d_file") is not True:
            continue
        oid = str(it.get("object_number") or it.get("id") or "")
        titles = it.get("titles") or []
        title = titles[0].get("title", oid) if titles and isinstance(titles[0], dict) else oid
        artists = it.get("artist") or []
        author = ", ".join(str(a) for a in artists) if artists else "SMK Open Collection"
        page = str(it.get("frontend_url") or f"https://open.smk.dk/en/artwork/image/{urllib.parse.quote(oid)}")
        dl = it.get("3d_file_url") or None
        if not dl and isinstance(it.get("files"), list):
            for f in it["files"]:
                if isinstance(f, dict) and str(f.get("mime_type", "")).lower().startswith(("model/", "application/octet")):
                    dl = f.get("url")
                    break
        out.append(Cc0Candidate(
            source="SMK Open",
            item_id=oid,
            title=str(title),
            author=author,
            license="CC0 1.0 (Public Domain)",
            page_url=page,
            download_url=str(dl) if dl else None,
        ))
    return out


def search_polyhaven_models(keyword: str = "", limit: int = 8) -> list[Cc0Candidate]:
    """Lists Poly Haven 3D models (all strictly CC0 1.0)."""
    data = _fetch_json("https://api.polyhaven.com/assets?t=models")
    kw = keyword.strip().lower()
    out: list[Cc0Candidate] = []
    for asset_id, meta in sorted(data.items()):
        if not isinstance(meta, dict):
            continue
        name = str(meta.get("name") or asset_id)
        tags = " ".join(str(t) for t in (meta.get("tags") or []))
        cats = " ".join(str(c) for c in (meta.get("categories") or []))
        hay = f"{asset_id} {name} {tags} {cats}".lower()
        if kw and kw not in hay:
            continue
        authors = ", ".join((meta.get("authors") or {}).keys()) or "Poly Haven"
        out.append(Cc0Candidate(
            source="Poly Haven",
            item_id=asset_id,
            title=name,
            author=authors,
            license="CC0 1.0",
            page_url=f"https://polyhaven.com/a/{asset_id}",
            download_url=None,  # Resolved lazily via resolve_polyhaven_gltf_url()
        ))
        if len(out) >= limit:
            break
    return out


def resolve_polyhaven_gltf_url(asset_id: str, res: str = "1k") -> str | None:
    files = _fetch_json(f"https://api.polyhaven.com/files/{urllib.parse.quote(asset_id)}")
    gltf_block = (files.get("gltf") or {}).get(res) or (files.get("gltf") or {}).get("1k")
    if isinstance(gltf_block, dict) and isinstance(gltf_block.get("gltf"), dict):
        return gltf_block["gltf"].get("url")
    return None


def download_verified_cc0(candidate: Cc0Candidate, filename: str | None = None) -> Path:
    """Downloads a verified CC0/Public Domain candidate into tools/blender/cc0_cache/."""
    lic = candidate.license.lower()
    if "cc0" not in lic and "public domain" not in lic:
        raise ValueError(f"Refusing non-CC0 asset {candidate.item_id}: license={candidate.license!r}")
    url = candidate.download_url
    if not url and candidate.source == "Poly Haven":
        url = resolve_polyhaven_gltf_url(candidate.item_id)
    if not url:
        raise ValueError(f"No direct download URL available for {candidate.source}:{candidate.item_id}")

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = filename or f"{candidate.source.lower().replace(' ', '_')}_{candidate.item_id.replace('/', '_')}.glb"
    dest = CACHE_DIR / safe_name
    if not dest.exists():
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=45.0) as resp:
            dest.write_bytes(resp.read())
    return dest


def record_cc0_credit(
    asset_id: str,
    title: str,
    author: str,
    source_url: str,
    license_str: str = "CC0 1.0",
) -> bool:
    """Appends a deduplicated CC0 attribution entry to docs/CREDITS.md."""
    text = CREDITS_PATH.read_text(encoding="utf-8") if CREDITS_PATH.exists() else "# Credits & Attribution\n"
    marker = f"`{asset_id}`"
    if marker in text:
        return False
    section_header = "## Phase 9 Verified CC0 3D Sources"
    row = f"- {marker} — **{title}** by {author} — {license_str} — {source_url}\n"
    if section_header not in text:
        text = text.rstrip() + f"\n\n{section_header}\n\n{row}"
    else:
        text = text.rstrip() + f"\n{row}"
    CREDITS_PATH.write_text(text, encoding="utf-8")
    return True


def run_probe() -> dict[str, Any]:
    report: dict[str, Any] = {"smk_open": {}, "poly_haven": {}}
    for q in ("venus", "bust", "lion"):
        try:
            cands = search_smk_open_3d(q, rows=3)
            report["smk_open"][q] = [
                {"id": c.item_id, "title": c.title, "author": c.author, "license": c.license, "has_dl": bool(c.download_url)}
                for c in cands
            ]
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            report["smk_open"][q] = {"error": str(exc)}
    for kw in ("bust", "vase", "statue", "chair", "lamp"):
        try:
            cands = search_polyhaven_models(kw, limit=3)
            report["poly_haven"][kw] = [
                {"id": c.item_id, "title": c.title, "author": c.author, "license": c.license}
                for c in cands
            ]
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            report["poly_haven"][kw] = {"error": str(exc)}
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Verified CC0 3D museum scan / asset fetcher")
    parser.add_argument("--probe", action="store_true", help="Probe SMK Open & Poly Haven live CC0 APIs")
    args = parser.parse_args()
    if args.probe:
        print(json.dumps(run_probe(), indent=2, ensure_ascii=False))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
