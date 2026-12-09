import asyncio

import httpx

import lookup

BOOTSTRAP = {"services": [[["com"], ["https://rdap.registry.test/"]]]}

RDAP_COM = {
    "status": ["client transfer prohibited", "server hold"],
    "entities": [
        {
            "roles": ["registrar"],
            "vcardArray": [
                "vcard",
                [["version", {}, "text", "4.0"], ["fn", {}, "text", "Example Registrar, Inc."]],
            ],
            "entities": [
                {
                    "roles": ["abuse"],
                    "vcardArray": [
                        "vcard",
                        [
                            ["email", {}, "text", "abuse@registrar.test"],
                            ["tel", {"type": "voice"}, "uri", "tel:+1.5550100"],
                        ],
                    ],
                }
            ],
        }
    ],
}


def _client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)


def _reset_bootstrap():
    lookup._bootstrap = {}
    lookup._bootstrap_expires = float("-inf")


def test_whois_parses_registrar_abuse_and_status():
    _reset_bootstrap()

    def handler(req: httpx.Request) -> httpx.Response:
        if "iana.org" in req.url.host:
            return httpx.Response(200, json=BOOTSTRAP)
        assert req.url.host == "rdap.registry.test"  # goes straight to the registry, not rdap.org
        return httpx.Response(200, json=RDAP_COM)

    async def run():
        async with _client(handler) as c:
            return await lookup.whois(c, "example.com")

    out = asyncio.run(run())
    assert out["registrar"] == "Example Registrar, Inc."
    assert out["abuse_email"] == "abuse@registrar.test"
    assert out["abuse_phone"] == "+1.5550100"
    assert out["domain_status"] == ["client transfer prohibited", "server hold"]
    assert out["whois_note"] == ""


def test_whois_notes_for_missing_data():
    _reset_bootstrap()

    def handler(req: httpx.Request) -> httpx.Response:
        if "iana.org" in req.url.host:
            return httpx.Response(200, json=BOOTSTRAP)
        return httpx.Response(404)

    async def run(domain):
        async with _client(handler) as c:
            return await lookup.whois(c, domain)

    assert "not found" in asyncio.run(run("nope.com"))["whois_note"]  # registry says 404
    assert asyncio.run(run("example.xx"))["whois_note"] == "no RDAP server for .xx"


def test_no_abuse_contact_note():
    _reset_bootstrap()
    no_abuse = {
        "status": ["ok"],
        "entities": [{"roles": ["registrar"], "vcardArray": ["vcard", [["fn", {}, "text", "Reg"]]]}],
    }

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=BOOTSTRAP if "iana.org" in req.url.host else no_abuse)

    async def run():
        async with _client(handler) as c:
            return await lookup.whois(c, "example.com")

    out = asyncio.run(run())
    assert out["registrar"] == "Reg" and out["whois_note"] == "no abuse contact published"


def test_dns_records_pairs_each_ip_with_its_ptr(monkeypatch):
    async def fake_query(resolver, name, rtype):
        return {
            ("example.com", "A"): ["192.0.2.1", "192.0.2.2"],
            ("example.com", "NS"): ["ns1.example.net"],
            ("1.2.0.192.in-addr.arpa.", "PTR"): ["web1.example.net"],
        }.get((name, rtype), [])

    monkeypatch.setattr(lookup, "_query", fake_query)
    hosts, ns = asyncio.run(lookup.dns_records("example.com", None))
    assert hosts == [{"ip": "192.0.2.1", "ptr": ["web1.example.net"]}, {"ip": "192.0.2.2", "ptr": []}]
    assert ns == ["ns1.example.net"]


def test_note_when_rdap_directory_is_unreachable():
    _reset_bootstrap()

    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    async def run():
        async with _client(handler) as c:
            return await lookup.whois(c, "example.com")

    assert "RDAP directory" in asyncio.run(run())["whois_note"]
