---
title: Our Museum Media
emoji: 🖼️
colorFrom: pink
colorTo: yellow
sdk: docker
app_port: 7860
---

# Our Museum — Media Sanitization Service (`apps/media`)

FastAPI + Pillow media validation and EXIF/GPS metadata stripping parity service (`GET /health`, binary JPEG/PNG/WebP verification and sanitization).

In zero-cost production (`apps/api-edge`), pure TypeScript binary magic-byte validation, dimension checks (`<= 8192 px`), and JPEG/PNG/WebP EXIF/GPS/XMP/IPTC stripping run directly inside Cloudflare Workers (`apps/api/src/core/mediaSanitizer.ts`), while `apps/media` remains tested in CI (`pytest apps/media/test_media.py`) for future container/ffmpeg workloads.
