import hashlib
import os
import struct
import time
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware

STARTED_AT = time.time()
DEFAULT_ORIGINS = [
    "https://aliiis-museum-web.static.hf.space",
    "https://aliiis-museum-web.hf.space",
    "http://localhost:5173",
    "http://localhost:7860",
]

MAX_IMAGE_BYTES = 20 * 1024 * 1024
MAX_VIDEO_BYTES = 24 * 1024 * 1024
MAX_DIMENSION = 8192
MAX_IMAGE_PIXELS = 25_000_000


def get_allowed_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "")
    if not raw.strip():
        return DEFAULT_ORIGINS
    return [o.strip() for o in raw.split(",") if o.strip() and o.strip() != "*"]


def detect_magic_mime(data: bytes) -> str | None:
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:8] == b"ftyp":
        return "video/mp4"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm"
    return None


def strip_jpeg_metadata(data: bytes) -> bytes | None:
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        return None
    out = bytearray(data[:2])
    offset = 2
    n = len(data)
    while offset + 1 < n:
        if data[offset] != 0xFF:
            return None
        while offset < n and data[offset] == 0xFF:
            offset += 1
        if offset >= n:
            break
        marker = data[offset]
        marker_start = offset - 1
        offset += 1
        if marker == 0xD9:
            out.extend(data[marker_start:offset])
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:
            out.extend(data[marker_start:offset])
            continue
        if marker == 0xDA:
            out.extend(data[marker_start:])
            break
        if offset + 2 > n:
            return None
        seg_len = struct.unpack(">H", data[offset : offset + 2])[0]
        if seg_len < 2 or offset + seg_len > n:
            return None
        seg_end = offset + seg_len
        if marker not in (0xE1, 0xE2, 0xED, 0xFE):
            out.extend(data[marker_start:seg_end])
        offset = seg_end
    return bytes(out)


def parse_jpeg_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        return None
    offset = 2
    n = len(data)
    while offset + 1 < n:
        if data[offset] != 0xFF:
            return None
        while offset < n and data[offset] == 0xFF:
            offset += 1
        if offset >= n:
            return None
        marker = data[offset]
        offset += 1
        if marker in (0xD9, 0xDA):
            return None
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:
            continue
        if offset + 2 > n:
            return None
        seg_len = struct.unpack(">H", data[offset : offset + 2])[0]
        if seg_len < 2 or offset + seg_len > n:
            return None
        is_sof = (
            (0xC0 <= marker <= 0xC3)
            or (0xC5 <= marker <= 0xC7)
            or (0xC9 <= marker <= 0xCB)
            or (0xCD <= marker <= 0xCF)
        )
        if is_sof and seg_len >= 7:
            height, width = struct.unpack(">HH", data[offset + 3 : offset + 7])
            return (width, height)
        offset += seg_len
    return None


def strip_png_metadata(data: bytes) -> bytes | None:
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    out = bytearray(data[:8])
    offset = 8
    n = len(data)
    saw_iend = False
    while offset + 12 <= n:
        length = struct.unpack(">I", data[offset : offset + 4])[0]
        ctype = data[offset + 4 : offset + 8]
        total = 12 + length
        if offset + total > n:
            return None
        if ctype not in (b"eXIf", b"tEXt", b"iTXt", b"zTXt", b"tIME"):
            out.extend(data[offset : offset + total])
        offset += total
        if ctype == b"IEND":
            saw_iend = True
            break
    return bytes(out) if saw_iend else None


def parse_png_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 24 or data[12:16] != b"IHDR":
        return None
    width, height = struct.unpack(">II", data[16:24])
    return (width, height)


def strip_webp_metadata(data: bytes) -> bytes | None:
    if len(data) < 20 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    kept: list[bytearray] = []
    offset = 12
    n = len(data)
    while offset + 8 <= n:
        fourcc = data[offset : offset + 4]
        chunk_size = struct.unpack("<I", data[offset + 4 : offset + 8])[0]
        padded = chunk_size + (chunk_size % 2)
        if offset + 8 + padded > n:
            return None
        if fourcc not in (b"EXIF", b"XMP "):
            chunk = bytearray(data[offset : offset + 8 + padded])
            if fourcc == b"VP8X" and len(chunk) >= 12:
                chunk[8] = chunk[8] & ~(0x04 | 0x08)
            kept.append(chunk)
        offset += 8 + padded
    payload_len = 4 + sum(len(c) for c in kept)
    out = bytearray(8 + payload_len)
    out[:12] = data[:12]
    struct.pack_into("<I", out, 4, payload_len)
    cursor = 12
    for c in kept:
        out[cursor : cursor + len(c)] = c
        cursor += len(c)
    return bytes(out)


def parse_webp_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 28 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    chunk = data[12:16]
    if chunk == b"VP8X" and len(data) >= 30:
        w = 1 + (data[24] | (data[25] << 8) | (data[26] << 16))
        h = 1 + (data[27] | (data[28] << 8) | (data[29] << 16))
        return (w, h)
    if chunk == b"VP8 " and len(data) >= 30:
        w = (data[26] | (data[27] << 8)) & 0x3FFF
        h = (data[28] | (data[29] << 8)) & 0x3FFF
        return (w, h)
    if chunk == b"VP8L" and len(data) >= 25:
        bits = struct.unpack("<I", data[21:25])[0]
        w = (bits & 0x3FFF) + 1
        h = ((bits >> 14) & 0x3FFF) + 1
        return (w, h)
    return None


app = FastAPI(title="Our Museum Media Service", version="0.2.0", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_privacy_headers(request, call_next):
    response: Response = await call_next(request)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health")
async def health():
    return {
        "ok": True,
        "service": "museum-media",
        "version": "0.2.0",
        "uptimeSec": round(time.time() - STARTED_AT, 1),
        "phase": 5,
    }


@app.post("/sanitize/inspect")
async def sanitize_and_inspect(request: Request):
    """Validates binary magic bytes, dimensions, and strips image EXIF/GPS metadata server-side."""
    raw = await request.body()
    if not raw:
        raise HTTPException(status_code=400, detail="EMPTY_PAYLOAD")

    mime = detect_magic_mime(raw)
    if not mime:
        raise HTTPException(status_code=400, detail="UNSUPPORTED_MEDIA_TYPE")

    if mime.startswith("image/"):
        if len(raw) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="FILE_TOO_LARGE")
        if mime == "image/jpeg":
            cleaned = strip_jpeg_metadata(raw)
            dims = parse_jpeg_dimensions(cleaned) if cleaned else None
        elif mime == "image/png":
            cleaned = strip_png_metadata(raw)
            dims = parse_png_dimensions(cleaned) if cleaned else None
        elif mime == "image/webp":
            cleaned = strip_webp_metadata(raw)
            dims = parse_webp_dimensions(cleaned) if cleaned else None
        else:
            cleaned = raw
            dims = None
        if not cleaned:
            raise HTTPException(status_code=400, detail="CORRUPT_MEDIA")
        if dims and (
            dims[0] < 1
            or dims[1] < 1
            or dims[0] > MAX_DIMENSION
            or dims[1] > MAX_DIMENSION
            or dims[0] * dims[1] > MAX_IMAGE_PIXELS
        ):
            raise HTTPException(status_code=400, detail="INVALID_IMAGE_DIMENSIONS")
        return {
            "ok": True,
            "mimeType": mime,
            "originalBytes": len(raw),
            "sanitizedBytes": len(cleaned),
            "sha256": hashlib.sha256(cleaned).hexdigest(),
            "width": dims[0] if dims else None,
            "height": dims[1] if dims else None,
            "exifStripped": mime in ("image/jpeg", "image/png", "image/webp"),
            "metadataSanitized": mime in ("image/jpeg", "image/png", "image/webp"),
        }

    if len(raw) > MAX_VIDEO_BYTES:
        raise HTTPException(status_code=413, detail="FILE_TOO_LARGE")
    return {
        "ok": True,
        "mimeType": mime,
        "originalBytes": len(raw),
        "sanitizedBytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "exifStripped": False,
        "metadataSanitized": False,
    }
