from fastapi.testclient import TestClient

import main


def test_parse_endpoint():
    with TestClient(main.app) as c:
        r = c.post("/api/parse", json={"text": "example[.]com\nuser@example.org\nnope nope"})
    assert r.status_code == 200
    assert r.json() == {"domains": ["example.com", "example.org"], "skipped": ["nope nope"]}


def test_lookup_rejects_bad_dns_server():
    with TestClient(main.app) as c:
        r = c.post("/api/lookup", json={"domain": "example.com", "server": "not-an-ip"})
    assert r.status_code == 422
    assert "IP address" in str(r.json())


def test_lookup_rejects_bad_domain():
    with TestClient(main.app) as c:
        r = c.post("/api/lookup", json={"domain": "not a domain"})
    assert r.status_code == 422


def test_lookup_returns_result_shape(monkeypatch):
    async def fake(client, domain, server, with_whois):
        return {
            "domain": domain,
            "status": "OK",
            "hosts": [{"ip": "192.0.2.1", "ptr": ["host.example.net"]}],
            "ns": ["ns1.example.net"],
            "registrar": "Example Registrar",
            "abuse_email": "abuse@example.net",
            "abuse_phone": "+1.555",
            "domain_status": ["client transfer prohibited"],
            "whois_note": "",
        }

    monkeypatch.setattr(main, "lookup_domain", fake)
    with TestClient(main.app) as c:
        r = c.post("/api/lookup", json={"domain": "Example[.]com", "server": " 8.8.8.8 "})
    assert r.status_code == 200
    assert r.json()["domain"] == "example.com"
    assert r.json()["hosts"][0]["ptr"] == ["host.example.net"]


def test_serves_built_frontend_without_hiding_the_api(tmp_path, monkeypatch):
    """Same wiring as main.py: API routes win, everything else comes from the build folder."""
    from fastapi import FastAPI

    (tmp_path / "index.html").write_text("<!doctype html><title>ui</title>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")

    app = FastAPI()

    @app.get("/api/health")
    def health():
        return {"ok": True}

    app.frontend("/", directory=tmp_path)
    c = TestClient(app)
    assert c.get("/api/health").json() == {"ok": True}
    assert "<title>ui</title>" in c.get("/").text
    assert c.get("/assets/app.js").status_code == 200
