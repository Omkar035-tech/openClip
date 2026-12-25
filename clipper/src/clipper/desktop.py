"""Local Windows host for the same API and production UI used by the browser."""
import os
import socket
import threading
import time
from pathlib import Path

import uvicorn
import webview
from fastapi.responses import Response

from clipper.server import app


def launch_desktop_app():
    with socket.socket() as listener:
        try:
            listener.bind(("127.0.0.1", 18763))
        except OSError:
            listener.bind(("127.0.0.1", 0))
        host = "127.0.0.1:" + str(listener.getsockname()[1])
        origin = "http://" + host

        @app.middleware("http")
        async def local_only(request, call_next):
            headers = request.headers
            if (headers.get("host") != host or headers.get("origin", origin) != origin
                    or headers.get("sec-fetch-site") in {"cross-site", "same-site"}):
                return Response(status_code=403)
            return await call_next(request)

        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", log_config=None))
        worker = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        worker.start()
        try:
            for _ in range(300):
                if server.started:
                    break
                if not worker.is_alive():
                    raise RuntimeError("The local editing service stopped during startup.")
                time.sleep(.1)
            if not server.started:
                raise TimeoutError("The local editing service did not start.")
            webview.create_window("openClip Studio", origin, width=1400, height=900,
                                  min_size=(1024, 700), background_color="#0b0f19",
                                  confirm_close=True)
            profile = Path(os.environ["LOCALAPPDATA"]) / "openClipStudio" / "profile"
            webview.start(gui="edgechromium", private_mode=False, storage_path=str(profile))
        finally:
            server.should_exit = True
            worker.join(timeout=5)


if __name__ == "__main__":
    launch_desktop_app()
