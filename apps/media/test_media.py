from fastapi.testclient import TestClient
from app import app


def test_health():
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["service"] == "museum-media"
    assert res.headers.get("x-robots-tag") == "noindex, nofollow"
