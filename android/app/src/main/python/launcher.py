"""Start the backend inside the APK, on 127.0.0.1 only."""

import os
import sys


def start(bundle_dir: str, data_dir: str, port: int) -> None:
    os.environ["DATABASE_URL"] = f"sqlite:///{data_dir}/masroufi.db"
    os.chdir(data_dir)
    sys.path.insert(0, bundle_dir)

    import uvicorn
    from app.main import app

    config = uvicorn.Config(
        app, host="127.0.0.1", port=port, loop="asyncio", http="h11",
        ws="none", lifespan="on", log_level="info",
    )
    uvicorn.Server(config).run()
