"""Optional HTTP Basic authentication for the whole app (UI and API).

Enabled only when BASIC_AUTH_USER and BASIC_AUTH_PASSWORD are both set. The app has no
user accounts of its own, so this is the simplest way to keep a deployed copy from being
an open DNS/RDAP lookup service. Use it together with HTTPS (a reverse proxy or the
platform's TLS), because Basic auth sends the password with every request.
"""

import base64
import binascii
import secrets

from starlette.responses import Response


class BasicAuthMiddleware:
    """Pure ASGI middleware. /api/health stays open so load balancers can probe it."""

    def __init__(self, app, username: str, password: str, exempt: tuple[str, ...] = ("/api/health",)):
        self.app = app
        self._user = username.encode()
        self._password = password.encode()
        self._exempt = exempt

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in self._exempt:
            await self.app(scope, receive, send)
            return

        headers = dict(scope["headers"])
        if self._authorized(headers.get(b"authorization", b"")):
            await self.app(scope, receive, send)
            return

        response = Response(
            "Authentication required",
            status_code=401,
            headers={"WWW-Authenticate": 'Basic realm="dns-checker", charset="UTF-8"'},
        )
        await response(scope, receive, send)

    def _authorized(self, header: bytes) -> bool:
        scheme, _, token = header.partition(b" ")
        if scheme.lower() != b"basic":
            return False
        try:
            user, _, password = base64.b64decode(token, validate=True).partition(b":")
        except (binascii.Error, ValueError):
            return False
        # compare both before combining so timing does not reveal which one was wrong
        return secrets.compare_digest(user, self._user) & secrets.compare_digest(password, self._password)
