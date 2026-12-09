import base64

from fastapi import FastAPI
from fastapi.testclient import TestClient

from auth import BasicAuthMiddleware


def _client() -> TestClient:
    app = FastAPI()

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/secret")
    def secret():
        return {"data": 1}

    app.add_middleware(BasicAuthMiddleware, username="analyst", password="s3cret:with:colons")
    return TestClient(app)


def _basic(user: str, password: str) -> dict:
    return {"Authorization": "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()}


def test_rejects_missing_and_wrong_credentials():
    c = _client()
    r = c.get("/secret")
    assert r.status_code == 401 and "Basic" in r.headers["www-authenticate"]
    assert c.get("/secret", headers=_basic("analyst", "nope")).status_code == 401
    assert c.get("/secret", headers=_basic("someone", "s3cret:with:colons")).status_code == 401
    assert c.get("/secret", headers={"Authorization": "Basic !!!not-base64"}).status_code == 401
    assert c.get("/secret", headers={"Authorization": "Bearer abc"}).status_code == 401


def test_accepts_correct_credentials_even_with_colons_in_password():
    assert _client().get("/secret", headers=_basic("analyst", "s3cret:with:colons")).json() == {"data": 1}


def test_health_endpoint_stays_open():
    assert _client().get("/api/health").status_code == 200
