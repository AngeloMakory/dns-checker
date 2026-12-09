"""FastAPI backend for the DNS & WHOIS lookup tool.

    uv run uvicorn main:app --reload --port 8000

If the built React app exists (../frontend/dist, or the folder named by FRONTEND_DIST) it is
served at / as well, so the whole app runs from this one process.

Environment variables (all optional):
    BASIC_AUTH_USER / BASIC_AUTH_PASSWORD   turn on HTTP Basic auth for UI and API
    FRONTEND_DIST                           folder with the built frontend
"""

import ipaddress
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator

from auth import BasicAuthMiddleware
from lookup import lookup_domain
from normalize import extract_domain, parse_entries

log = logging.getLogger("uvicorn.error")

MAX_DOMAINS = 2000


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with httpx.AsyncClient(
        timeout=15,
        follow_redirects=True,  # rdap.org answers with a redirect to the registry
        headers={"User-Agent": "dns-checker/1.0", "Accept": "application/rdap+json, application/json"},
    ) as client:
        app.state.http = client
        yield


app = FastAPI(title="DNS & WHOIS lookup", lifespan=lifespan)

_auth_user, _auth_password = os.getenv("BASIC_AUTH_USER"), os.getenv("BASIC_AUTH_PASSWORD")
if _auth_user and _auth_password:
    app.add_middleware(BasicAuthMiddleware, username=_auth_user, password=_auth_password)
else:
    log.warning("BASIC_AUTH_USER / BASIC_AUTH_PASSWORD not set: anyone who can reach this server can use it.")


# ---- models ---------------------------------------------------------------
class ParseIn(BaseModel):
    text: str = Field(max_length=500_000)


class ParseOut(BaseModel):
    domains: list[str]
    skipped: list[str]


class LookupIn(BaseModel):
    domain: str = Field(min_length=1, max_length=300)
    server: str | None = None  # custom DNS resolver (IP address); None = system default
    whois: bool = True  # False = DNS only

    @field_validator("server")
    @classmethod
    def _server_is_ip(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        try:
            return str(ipaddress.ip_address(v.strip()))
        except ValueError:
            raise ValueError("DNS server must be an IP address, e.g. 8.8.8.8") from None


class Host(BaseModel):
    ip: str
    ptr: list[str]


class LookupOut(BaseModel):
    domain: str
    status: str  # OK = has an A record, NO_A = none found
    hosts: list[Host]
    ns: list[str]
    registrar: str
    abuse_email: str
    abuse_phone: str
    domain_status: list[str]
    whois_note: str


# ---- routes ---------------------------------------------------------------
@app.get("/api/health")
async def health() -> dict:
    return {"ok": True}


@app.post("/api/parse", response_model=ParseOut)
async def parse(body: ParseIn) -> ParseOut:
    """Clean pasted text into unique domains (emails, URLs and defanged forms handled)."""
    domains, skipped = parse_entries(body.text)
    if len(domains) > MAX_DOMAINS:
        raise HTTPException(422, f"Too many domains ({len(domains)}). The limit is {MAX_DOMAINS} per run.")
    return ParseOut(domains=domains, skipped=skipped[:50])


@app.post("/api/lookup", response_model=LookupOut)
async def lookup(body: LookupIn) -> dict:
    """A, PTR and NS records for one domain, plus registrar/abuse/status unless whois is false."""
    domain = extract_domain(body.domain)
    if domain is None:
        raise HTTPException(422, f"'{body.domain}' is not a valid domain name.")
    return await lookup_domain(app.state.http, domain, body.server, body.whois)


# ---- built frontend (optional) -------------------------------------------
# Registered last: FastAPI tries the API routes above first and only then looks for a frontend file.
_dist = Path(os.getenv("FRONTEND_DIST") or Path(__file__).resolve().parent.parent / "frontend" / "dist")
if _dist.is_dir():
    app.frontend("/", directory=_dist)
