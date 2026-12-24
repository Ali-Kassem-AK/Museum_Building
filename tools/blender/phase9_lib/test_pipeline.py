"""
End-to-end Blender 5.3 smoke test for the B5 recipe library + B2/B3 pipeline.
Builds a cobalt-and-gold R3 ceremonial vessel on a white-marble R4 fluted plinth,
bakes PBR maps, exports LOD0/LOD1 meshopt WebP GLBs to temp dir, verifies GLB binary
extensions & B3 budgets, and writes proof images to docs/phase9/cards/.
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import bpy

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import get_material
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import R3_vessel, R4_plinth, join_objects


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # White marble R4 plinth (0.85 m)
    plinth = R4_plinth(
        "SmokePlinth",
        width=0.58,
        depth=0.58,
        height=0.82,
        mat_body=get_material("M_MARBLE_WHITE"),
        mat_accent=get_material("M_BRASS"),
    )

    # Smoothly curved cobalt & gold R3 ceremonial lidded urn (0.78 m) perched cleanly on top
    urn_profile = [
        (0.11, 0.00), (0.14, 0.03), (0.12, 0.06), (0.085, 0.10),
        (0.072, 0.14), (0.105, 0.19), (0.165, 0.25), (0.215, 0.32),
        (0.245, 0.39), (0.250, 0.45), (0.232, 0.51), (0.192, 0.56),
        (0.135, 0.60), (0.102, 0.635), (0.098, 0.68), (0.126, 0.72),
        (0.118, 0.75),
    ]
    urn = R3_vessel(
        "SmokeUrn",
        urn_profile,
        segments=36,
        handles=True,
        lid=True,
        mat_body=get_material("M_GLAZE_COBALT"),
        mat_accent=get_material("M_GOLD"),
    )
    urn.location = (0.0, 0.0, 0.82)

    combined = join_objects([plinth, urn], "pipeline_smoke")
    proof_dir = REPO_ROOT / "docs" / "phase9" / "cards"

    with tempfile.TemporaryDirectory(prefix="om_p9_pipe_") as tmp:
        glb_dir = Path(tmp)
        meta = export_asset_pipeline(
            combined,
            asset_id="pipeline-smoke",
            theme_id="smoke",
            asset_class="furniture",
            glb_out_dir=glb_dir,
            proof_out_dir=proof_dir,
            bake_maps=True,
            closeup_target_offset=(0.0, 0.0, 0.36),
            samples=16,
            reference_notes=[
                "Classic museum pedestal-mounted lidded urn proportion (~1:1 plinth-to-urn height).",
                "Double-curved belly swells to ~0.50 m diameter above narrow waisted stem.",
                "Beveled scroll handles anchor cleanly between shoulder and flared lip.",
                "4-panel recessed plinth die mirrors classical gallery proportions.",
                "Cobalt glaze contrasts warm gold mounts and veined white marble.",
            ],
        )

        # Verify GLB headers, meshopt compression, and WebP embedding
        lod0_bytes = (glb_dir / "pipeline-smoke_lod0.glb").read_bytes()
        lod1_bytes = (glb_dir / "pipeline-smoke_lod1.glb").read_bytes()
        assert lod0_bytes[:4] == b"glTF", "LOD0 missing glTF magic"
        assert lod1_bytes[:4] == b"glTF", "LOD1 missing glTF magic"
        assert b"EXT_meshopt_compression" in lod0_bytes, "LOD0 missing EXT_meshopt_compression"
        assert b"image/webp" in lod0_bytes, "LOD0 missing WebP texture"
        meta["glb_checks"] = {
            "lod0_magic_gltf": True,
            "lod1_magic_gltf": True,
            "lod0_meshopt": True,
            "lod0_webp": True,
        }
        print("PIPELINE_SMOKE_OK", json.dumps(meta))


if __name__ == "__main__":
    main()
