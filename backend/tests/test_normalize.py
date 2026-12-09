import pytest

from normalize import extract_domain, parse_entries


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("example.com", "example.com"),
        ("EXAMPLE.com.", "example.com"),
        ("alice@example.org", "example.org"),
        ("Bob Smith <bob@example.net>", "example.net"),
        # defanged
        ("example[.]co[.]ke", "example.co.ke"),
        ("example.[co.ke]", "example.co.ke"),
        ("example.co.[ke]", "example.co.ke"),
        ("example(dot)com", "example.com"),
        ("user[at]example[.]com", "example.com"),
        # URLs
        ("https://Sub.Example.com:8443/a?b=1", "sub.example.com"),
        ("hxxps://evil[.]example[.]org/login", "evil.example.org"),
        ("http://user:pw@example.com/x", "example.com"),
        # internationalised
        ("bücher.de", "xn--bcher-kva.de"),
    ],
)
def test_extract_domain(raw, expected):
    assert extract_domain(raw) == expected


@pytest.mark.parametrize("raw", ["", "not a domain", "localhost", "1.2.3.4", "-bad.com", "a..b.com"])
def test_extract_domain_rejects(raw):
    assert extract_domain(raw) is None


def test_parse_entries_dedupes_skips_and_ignores_comments():
    text = """
    # a comment, with example.org in it
    example.com
    EXAMPLE.com
    alice@example.net; bob@example.net
    example[.]co[.]ke
    not a domain
    """
    domains, skipped = parse_entries(text)
    assert domains == ["example.com", "example.net", "example.co.ke"]
    assert skipped == ["not a domain"]
