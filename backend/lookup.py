"""DNS (A / PTR / NS) and RDAP (registrar, abuse contact, domain status) lookups.

RDAP is the modern, JSON-over-HTTPS replacement for WHOIS. The registry's own
RDAP server is found through IANA's bootstrap file; rdap.org is the fallback.
"""

import asyncio
import time
from typing import Any

import dns.asyncresolver
import dns.exception
import dns.reversename
import httpx

IANA_BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json"
RDAP_FALLBACK = "https://rdap.org/domain/"

# --------------------------------------------------------------------------
# DNS
# --------------------------------------------------------------------------
_resolvers: dict[str | None, dns.asyncresolver.Resolver] = {}


def _resolver(server: str | None) -> dns.asyncresolver.Resolver:
    """One cached resolver per DNS server (None = the system's configured DNS)."""
    r = _resolvers.get(server)
    if r is None:
        if server:
            r = dns.asyncresolver.Resolver(configure=False)
            r.nameservers = [server]
        else:
            r = dns.asyncresolver.Resolver()
        r.timeout = 3
        r.lifetime = 6
        _resolvers[server] = r
    return r


async def _query(resolver: dns.asyncresolver.Resolver, name: str, rtype: str) -> list[str]:
    """Resolve one record type. NXDOMAIN, no data and timeouts all come back as []."""
    try:
        answer = await resolver.resolve(name, rtype)
    except (dns.exception.DNSException, OSError):
        return []
    if rtype == "A":
        return sorted({r.address for r in answer})
    return sorted({r.target.to_text().rstrip(".").lower() for r in answer})  # NS, PTR


async def dns_records(domain: str, server: str | None) -> tuple[list[dict], list[str]]:
    """A records (each with its PTR names) and NS records for a domain."""
    r = _resolver(server)
    ips, ns = await asyncio.gather(_query(r, domain, "A"), _query(r, domain, "NS"))
    # PTR = reverse DNS of each IP: which hostname the server behind the A record claims to be.
    ptrs = await asyncio.gather(*[_query(r, dns.reversename.from_address(ip).to_text(), "PTR") for ip in ips])
    return [{"ip": ip, "ptr": p} for ip, p in zip(ips, ptrs, strict=True)], ns


# --------------------------------------------------------------------------
# RDAP
# --------------------------------------------------------------------------
_bootstrap: dict[str, str] = {}  # tld -> RDAP base URL
_bootstrap_expires = float("-inf")
_bootstrap_lock = asyncio.Lock()
_rdap_slots = asyncio.Semaphore(3)  # be gentle with registry servers


async def _rdap_base(client: httpx.AsyncClient, tld: str) -> str | None:
    """Authoritative RDAP server for a TLD. The IANA list is cached for 24 hours."""
    global _bootstrap, _bootstrap_expires
    if time.monotonic() >= _bootstrap_expires:
        async with _bootstrap_lock:
            if time.monotonic() >= _bootstrap_expires:
                try:
                    resp = await client.get(IANA_BOOTSTRAP_URL)
                    resp.raise_for_status()
                    mapping: dict[str, str] = {}
                    for tlds, urls in resp.json().get("services", []):
                        base = next((u for u in urls if u.startswith("https://")), urls[0]).rstrip("/")
                        for t in tlds:
                            mapping[t.lower()] = base
                    _bootstrap, _bootstrap_expires = mapping, time.monotonic() + 86400
                except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError):
                    _bootstrap_expires = time.monotonic() + 60  # try again in a minute
    return _bootstrap.get(tld.lower())


def _find_entity(entities: Any, role: str) -> dict | None:
    """First entity with the given role ('registrar', 'abuse'), searching nested entities too."""
    for e in entities or []:
        if role in (e.get("roles") or []):
            return e
        found = _find_entity(e.get("entities"), role)
        if found:
            return found
    return None


def _vcard(entity: dict | None, field: str) -> str | None:
    """One field ('fn', 'email', 'tel') from an RDAP entity's vcardArray."""
    arr = (entity or {}).get("vcardArray")
    if not arr or len(arr) < 2:
        return None
    for item in arr[1]:
        if len(item) >= 4 and item[0] == field and isinstance(item[3], str):
            return item[3]
    return None


def _empty_whois() -> dict:
    return {"registrar": "", "abuse_email": "", "abuse_phone": "", "domain_status": [], "whois_note": ""}


async def whois(client: httpx.AsyncClient, domain: str) -> dict:
    """Registrar, abuse contact and domain status. Never raises; whois_note says why a field is empty."""
    out = _empty_whois()
    tld = domain.rsplit(".", 1)[-1]
    base = await _rdap_base(client, tld)
    urls = ([f"{base}/domain/{domain}"] if base else []) + [RDAP_FALLBACK + domain]

    data, last_err = None, None
    async with _rdap_slots:
        for url in urls:
            try:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()
                if isinstance(data, dict):
                    break
                data = None
            except httpx.HTTPStatusError as e:
                last_err = str(e.response.status_code)
            except (httpx.HTTPError, ValueError):
                last_err = "timeout/unreachable"
        await asyncio.sleep(0.2)

    if data is None:
        if not base:
            # empty bootstrap = IANA list unreachable; otherwise the TLD really has no RDAP server
            out["whois_note"] = (
                f"no RDAP server for .{tld}"
                if _bootstrap
                else "lookup failed (could not reach the RDAP directory)"
            )
        elif last_err == "404":
            out["whois_note"] = "not found in the registry (domain may be unregistered)"
        else:
            out["whois_note"] = f"lookup failed ({last_err})"
        return out

    reg = _find_entity(data.get("entities"), "registrar")
    # The abuse contact usually sits inside the registrar entity, but some registries list it separately.
    abuse = _find_entity((reg or {}).get("entities"), "abuse") or _find_entity(data.get("entities"), "abuse")

    status = data.get("status")
    if isinstance(status, list):
        out["domain_status"] = [s for s in status if isinstance(s, str)]
    out["registrar"] = _vcard(reg, "fn") or ""
    out["abuse_email"] = _vcard(abuse, "email") or ""
    out["abuse_phone"] = (_vcard(abuse, "tel") or "").removeprefix("tel:")

    if not reg and not abuse:
        out["whois_note"] = "registry returned no entities (privacy/thin registry)"
    elif not abuse:
        out["whois_note"] = "no abuse contact published"
    return out


# --------------------------------------------------------------------------
# One domain, everything
# --------------------------------------------------------------------------
async def lookup_domain(client: httpx.AsyncClient, domain: str, server: str | None, with_whois: bool) -> dict:
    if with_whois:
        (hosts, ns), w = await asyncio.gather(dns_records(domain, server), whois(client, domain))
    else:
        (hosts, ns), w = await dns_records(domain, server), _empty_whois()
    return {"domain": domain, "status": "OK" if hosts else "NO_A", "hosts": hosts, "ns": ns, **w}
