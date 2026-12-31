import struct
import zlib
from fastapi.testclient import TestClient
from app import app, strip_jpeg_metadata, strip_png_metadata, strip_webp_metadata


def _make_minimal_jpeg_with_exif() -> bytes:
    exif_payload = b"Exif\x00\x00GPS_SECRET_LAT_LON"
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif_payload) + 2) + exif_payload
    sof0_body = struct.pack(">BHHB", 8, 240, 320, 3) + b"\x01\x11\x00\x02\x11\x01\x03\x11\x01"
    sof0 = b"\xff\xc0" + struct.pack(">H", len(sof0_body) + 2) + sof0_body
    sos = b"\xff\xda\x00\x08\x01\x01\x00\x00\x3f\x00\x00\xff\xd9"
    return b"\xff\xd8" + app1 + sof0 + sos


def _make_minimal_png_with_text() -> bytes:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", 16, 12, 8, 2, 0, 0, 0)
    raw = b"\x00" + b"\x10\x20\x30" * 16
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"tEXt", b"Author\x00Private GPS Tag")
        + chunk(b"IDAT", zlib.compress(raw * 12))
        + chunk(b"IEND", b"")
    )


def test_health():
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.headers.get("x-robots-tag") == "noindex, nofollow"
    assert res.headers.get("referrer-policy") == "no-referrer"
    body = res.json()
    assert body["ok"] is True
    assert body["service"] == "museum-media"


def test_jpeg_exif_stripped_and_dimensions_parsed():
    raw = _make_minimal_jpeg_with_exif()
    cleaned = strip_jpeg_metadata(raw)
    assert cleaned is not None
    assert b"GPS_SECRET" not in cleaned
    client = TestClient(app)
    res = client.post("/sanitize/inspect", content=raw, headers={"Content-Type": "image/jpeg"})
    assert res.status_code == 200
    data = res.json()
    assert data["exifStripped"] is True
    assert data["width"] == 320
    assert data["height"] == 240
    assert data["sanitizedBytes"] < data["originalBytes"]


def test_png_text_chunk_stripped_and_spoofed_file_rejected():
    raw_png = _make_minimal_png_with_text()
    cleaned = strip_png_metadata(raw_png)
    assert cleaned is not None
    assert b"Private GPS Tag" not in cleaned

    client = TestClient(app)
    res = client.post("/sanitize/inspect", content=raw_png, headers={"Content-Type": "image/png"})
    assert res.status_code == 200
    assert res.json()["exifStripped"] is True
    assert res.json()["width"] == 16

    bad = client.post("/sanitize/inspect", content=b"<script>alert(1)</script>", headers={"Content-Type": "image/jpeg"})
    assert bad.status_code == 400


def test_video_metadata_honestly_reported_unsanitized():
    fake_mp4 = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2"
    client = TestClient(app)
    res = client.post("/sanitize/inspect", content=fake_mp4, headers={"Content-Type": "video/mp4"})
    assert res.status_code == 200
    data = res.json()
    assert data["mimeType"] == "video/mp4"
    assert data["exifStripped"] is False
    assert data["metadataSanitized"] is False


def test_decompression_bomb_png_rejected_and_security_headers_present():
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", 8192, 8192, 8, 2, 0, 0, 0)
    bomb_png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", b"\x78\x9c\x63\x00\x00\x00\x02\x00\x01") + chunk(b"IEND", b"")
    client = TestClient(app)
    res = client.post("/sanitize/inspect", content=bomb_png, headers={"Content-Type": "image/png"})
    assert res.status_code == 400
    assert res.json()["detail"] == "INVALID_IMAGE_DIMENSIONS"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("cache-control") == "no-store"


def test_webp_exif_and_xmp_stripped_and_dimensions_parsed():
    def chunk(tag: bytes, data: bytes) -> bytes:
        pad = b"\x00" if (len(data) % 2 == 1) else b""
        return tag + struct.pack("<I", len(data)) + data + pad

    vp8x = bytearray(10)
    vp8x[0] = 0x0C  # EXIF + XMP
    w_m1 = 2048 - 1
    h_m1 = 1365 - 1
    vp8x[4:7] = bytes([w_m1 & 0xFF, (w_m1 >> 8) & 0xFF, (w_m1 >> 16) & 0xFF])
    vp8x[7:10] = bytes([h_m1 & 0xFF, (h_m1 >> 8) & 0xFF, (h_m1 >> 16) & 0xFF])

    body = (
        b"WEBP"
        + chunk(b"VP8X", bytes(vp8x))
        + chunk(b"VP8 ", b"\x01\x02\x03\x04")
        + chunk(b"EXIF", b"Exif\x00\x00GPS_WEBP_PRIVATE")
        + chunk(b"XMP ", b"<xmp>SecretCamera</xmp>")
    )
    raw_webp = b"RIFF" + struct.pack("<I", len(body)) + body
    cleaned = strip_webp_metadata(raw_webp)
    assert cleaned is not None
    assert b"GPS_WEBP_PRIVATE" not in cleaned
    assert b"SecretCamera" not in cleaned

    client = TestClient(app)
    res = client.post("/sanitize/inspect", content=raw_webp, headers={"Content-Type": "image/webp"})
    assert res.status_code == 200
    data = res.json()
    assert data["exifStripped"] is True
    assert data["width"] == 2048
    assert data["height"] == 1365
