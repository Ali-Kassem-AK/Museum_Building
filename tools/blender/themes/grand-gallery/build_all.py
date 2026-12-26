"""One-command rebuild of all 17 Grand Classic Gallery (B6.1) assets."""

from __future__ import annotations

import sys
from pathlib import Path

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import arch
import hero_statues
import props_frames
import enrich_part2


def main() -> None:
    arch.main()
    hero_statues.main()
    props_frames.main()
    enrich_part2.main()


if __name__ == "__main__":
    main()
