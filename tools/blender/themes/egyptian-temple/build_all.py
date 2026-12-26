"""
One-command rebuild runner for Egyptian Temple Blender 5.3 assets (B6.9).
Usage:
  blender --background --python tools/blender/themes/egyptian-temple/build_all.py
  blender --background --python tools/blender/themes/egyptian-temple/build_all.py -- --only=egy_wall,egy_column
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import cat
import ceiling_floor
import colossus
import column
import frames
import obelisk
import props
import pylon_door
import sphinx
import wall


import enrich_part2


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="", help="Comma-separated asset ids")
    args = parser.parse_args(argv)
    wanted = {s.strip() for s in args.only.split(",") if s.strip()}

    if not wanted or "egy_wall" in wanted:
        wall.main()
    if not wanted or "egy_column" in wanted:
        column.main()
    if not wanted or "egy_pylon_door" in wanted:
        pylon_door.main()
    if not wanted or "egy_ceiling" in wanted or "egy_floor" in wanted:
        ceiling_floor.main()
    if not wanted or "egy_colossus_l" in wanted or "egy_colossus_r" in wanted:
        sides = tuple(s for s in ("l", "r") if not wanted or f"egy_colossus_{s}" in wanted)
        if sides:
            colossus.main(sides)
    if not wanted or "egy_sphinx" in wanted:
        sphinx.main()
    if not wanted or "egy_cat" in wanted:
        cat.main()
    if not wanted or "egy_obelisk" in wanted:
        obelisk.main()
    prop_ids = {"egy_jars", "egy_brazier", "egy_bench", "egy_baskets", "egy_offering_table", "egy_boat_model", "egy_palm"}
    if not wanted or (wanted & prop_ids):
        props.main((wanted & prop_ids) if wanted else None)
    frame_ids = {"egy_frame_1", "egy_frame_2", "egy_frame_3"}
    if not wanted or (wanted & frame_ids):
        frames.main((wanted & frame_ids) if wanted else None)

    enrich_part2.main()


if __name__ == "__main__":
    main()
