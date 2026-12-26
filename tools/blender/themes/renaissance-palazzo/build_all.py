"""One-command rebuild of all 17 Renaissance Palazzo (B6.3) assets."""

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
import enrich_part2
import props_statues_frames


def main() -> None:
    arch.main()
    props_statues_frames.main()
    enrich_part2.main()


if __name__ == "__main__":
    main()
