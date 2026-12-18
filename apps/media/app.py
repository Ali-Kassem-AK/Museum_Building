import os
import time
from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware

STARTED_AT = time.time()
DEFAULT_ORIGINS = [
    "https://aliiis-museum-web.static.hf.space",
    "https://aliiis-museum-web.hf.space",
    "http://localhost:5173",
    "http://localhost:7860",
]


def get_allowed_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "")
    if not raw.strip():
        return DEFAULT_ORIGINS
    return [o.strip() for o in raw.split(",") if o.strip() and o.strip() != "*"]


app = FastAPI(title="Our Museum Media Service", version="0.1.0", docs_url=None, redoc_url=None)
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
    return response


@app.get("/health")
async def health():
    return {
        "ok": True,
        "service": "museum-media",
        "version": "0.1.0",
        "uptimeSec": round(time.time() - STARTED_AT, 1),
    }
