"""Turn messy pasted input into a clean, de-duplicated list of domains.

Accepted input (one per line, or separated by commas/semicolons):
  - plain domains                     example.com
  - email addresses                   user@example.com, "Name <user@example.com>"
  - URLs                              https://example.com/login, hxxps://evil[.]example[.]org/x
  - defanged text (abuse/threat-intel style)
        example[.]co[.]ke   example.[co.ke]   example.co.[ke]
        example(dot)com     user[at]example[.]com

Lines starting with # are comments. Anything that does not end up as a valid
hostname is returned in the "skipped" list instead of being silently dropped.
"""

import re

_DOT = re.compile(r"\(dot\)|\[dot\]|\{dot\}")
_AT = re.compile(r"\(at\)|\[at\]|\{at\}")
_BRACKETS = re.compile(r"[\[\]\(\)\{\}]")
_SCHEME = re.compile(r"^[a-z][a-z0-9+.\-]*://")  # http://, https://, hxxp://, hxxps://, ftp://
_EMAIL_DOMAIN = re.compile(r"@([^@\s<>;,\"']+)[>\s]*$")  # everything after the last @
_PATH = re.compile(r"[/?#]")
_PORT = re.compile(r":\d+$")
_SPLIT = re.compile(r"[,;]+")
_HOSTNAME = re.compile(
    r"^(?=.{1,253}$)"
    r"(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+"
    r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$"
)


def remove_defang(s: str) -> str:
    """Undo common obfuscation. Expects lowercase input."""
    s = _DOT.sub(".", s)
    s = _AT.sub("@", s)
    return _BRACKETS.sub("", s)  # [.] -> . once the brackets go, same for example.[co.ke]


def extract_domain(entry: str) -> str | None:
    """Return the lowercase (punycode) domain found in one entry, or None."""
    s = remove_defang(entry.strip().lower()).strip("\"'<> \t")
    if not s:
        return None

    if _SCHEME.match(s):
        host = _PATH.split(_SCHEME.sub("", s, count=1), maxsplit=1)[0]
        d = host.rsplit("@", 1)[-1]  # drop user:pass@
    else:
        m = _EMAIL_DOMAIN.search(s)
        d = m.group(1) if m else s

    d = _PORT.sub("", _PATH.split(d, maxsplit=1)[0]).strip(".")

    try:
        d = d.encode("idna").decode("ascii")  # bücher.de -> xn--bcher-kva.de
    except UnicodeError:
        return None

    if _HOSTNAME.match(d) and not d.rsplit(".", 1)[-1].isdigit():  # rejects 1.2.3.4 and "localhost"
        return d
    return None


def parse_entries(text: str) -> tuple[list[str], list[str]]:
    """Return (domains, skipped). Domains keep first-seen order, duplicates removed."""
    domains: list[str] = []
    skipped: list[str] = []
    seen: set[str] = set()

    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        for part in _SPLIT.split(line):
            part = part.strip()
            if not part:
                continue
            d = extract_domain(part)
            if d is None:
                if part not in skipped:
                    skipped.append(part)
            elif d not in seen:
                seen.add(d)
                domains.append(d)
    return domains, skipped
