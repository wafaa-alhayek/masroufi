"""Start the backend inside the APK, on 127.0.0.1 only.

Any app on the phone can open a port on 127.0.0.1, so every request must
carry the token that MainActivity made for this launch, as a cookie.
"""

import os
import sys

COOKIE = "masroufi_local"


class LocalOnly:
    def __init__(self, app, token: str) -> None:
        self.app = app
        self.expected = f"{COOKIE}={token}"

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            cookies = dict(scope["headers"]).get(b"cookie", b"").decode()
            if self.expected not in [c.strip() for c in cookies.split(";")]:
                await send({"type": "http.response.start", "status": 403, "headers": []})
                await send({"type": "http.response.body", "body": b""})
                return
        await self.app(scope, receive, send)


def start(bundle_dir: str, data_dir: str, port: int, token: str) -> None:
    os.environ["DATABASE_URL"] = f"sqlite:///{data_dir}/masroufi.db"
    os.chdir(data_dir)
    sys.path.insert(0, bundle_dir)

    import uvicorn
    from app.main import app

    config = uvicorn.Config(
        LocalOnly(app, token), host="127.0.0.1", port=port, loop="asyncio",
        http="h11", ws="none", lifespan="on", log_level="info",
    )
    uvicorn.Server(config).run()
