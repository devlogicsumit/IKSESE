"""
Lightweight Tornado HTTP + WebSocket server for IKS RoboSoccer 3D.
Provides ultra-low-latency local/tunnel WebSocket pairing + static file serving.
"""

import json
import os
import socket
import tornado.ioloop
import tornado.web
import tornado.websocket

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT", "8080"))

# Active rooms: { code: {"screen": WSHandler | None, "controllers": set[WSHandler]} }
ROOMS: dict[str, dict] = {}


def get_lan_ips() -> list[str]:
    ips: list[str] = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.2)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            ips.append(ip)
    except OSError:
        pass

    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips


class NoCacheStaticHandler(tornado.web.StaticFileHandler):
    def set_extra_headers(self, path: str) -> None:
        self.set_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")


class InfoHandler(tornado.web.RequestHandler):
    def get(self) -> None:
        self.set_header("Content-Type", "application/json")
        self.set_header("Cache-Control", "no-store")
        ips = get_lan_ips()
        primary_ip = ips[0] if ips else "localhost"
        self.write(
            json.dumps(
                {
                    "port": PORT,
                    "primaryIp": primary_ip,
                    "ips": ips,
                    "lanControllerBase": f"http://{primary_ip}:{PORT}/controller.html",
                }
            )
        )


class RelayWebSocket(tornado.websocket.WebSocketHandler):
    def initialize(self) -> None:
        self.role: str | None = None
        self.code: str | None = None

    def check_origin(self, origin: str) -> bool:
        return True

    def open(self) -> None:
        self.set_nodelay(True)

    def on_message(self, message: str | bytes) -> None:
        if isinstance(message, bytes):
            message = message.decode("utf-8", errors="ignore")
        try:
            data = json.loads(message)
        except json.JSONDecodeError:
            return

        msg_type = data.get("t")

        # Fast-path control packet forwarding
        if msg_type == "c" and self.role == "controller" and self.code:
            room = ROOMS.get(self.code)
            screen = room.get("screen") if room else None
            if screen is not None:
                try:
                    screen.write_message(message)
                except tornado.websocket.WebSocketClosedError:
                    pass
            return

        # Fast-path telemetry / goal state from screen -> controllers
        if msg_type == "s" and self.role == "screen" and self.code:
            room = ROOMS.get(self.code)
            if room:
                for ctrl in list(room["controllers"]):
                    try:
                        ctrl.write_message(message)
                    except tornado.websocket.WebSocketClosedError:
                        room["controllers"].discard(ctrl)
            return

        if msg_type == "ping":
            self.write_message(json.dumps({"t": "pong", "ts": data.get("ts", 0)}))
            return

        if msg_type == "register":
            code = str(data.get("code", "")).strip().upper()
            if not code:
                return
            self._leave_current_room()
            self.role = "screen"
            self.code = code
            room = ROOMS.setdefault(code, {"screen": None, "controllers": set()})
            room["screen"] = self
            self.write_message(json.dumps({"t": "registered", "code": code}))
            if room["controllers"]:
                self.write_message(json.dumps({"t": "peer_joined", "via": "ws"}))
            return

        if msg_type == "join":
            code = str(data.get("code", "")).strip().upper()
            room = ROOMS.get(code)
            if not room or room["screen"] is None:
                self.write_message(
                    json.dumps({"t": "join_err", "msg": f"No active game screen for code {code}"})
                )
                return
            self._leave_current_room()
            self.role = "controller"
            self.code = code
            room["controllers"].add(self)
            self.write_message(json.dumps({"t": "joined", "code": code, "via": "ws"}))
            try:
                room["screen"].write_message(json.dumps({"t": "peer_joined", "via": "ws"}))
            except tornado.websocket.WebSocketClosedError:
                pass
            return

    def on_close(self) -> None:
        self._leave_current_room()

    def _leave_current_room(self) -> None:
        if not self.code:
            return
        room = ROOMS.get(self.code)
        if not room:
            self.code = None
            return

        if self.role == "screen" and room.get("screen") is self:
            room["screen"] = None
            for ctrl in list(room["controllers"]):
                try:
                    ctrl.write_message(json.dumps({"t": "screen_left"}))
                except tornado.websocket.WebSocketClosedError:
                    pass
            if not room["controllers"]:
                ROOMS.pop(self.code, None)
        elif self.role == "controller":
            room["controllers"].discard(self)
            screen = room.get("screen")
            if screen and not room["controllers"]:
                try:
                    screen.write_message(json.dumps({"t": "peer_left", "via": "ws"}))
                except tornado.websocket.WebSocketClosedError:
                    pass
            if screen is None and not room["controllers"]:
                ROOMS.pop(self.code, None)
        self.code = None


def make_app() -> tornado.web.Application:
    return tornado.web.Application(
        [
            (r"/ws", RelayWebSocket),
            (r"/api/info", InfoHandler),
            (
                r"/(.*)",
                NoCacheStaticHandler,
                {"path": BASE_DIR, "default_filename": "index.html"},
            ),
        ]
    )


if __name__ == "__main__":
    app = make_app()
    app.listen(PORT, address="0.0.0.0")
    ips = get_lan_ips()
    print("=" * 60)
    print("  IKS 4WD RoboSoccer 3D Server Running")
    print("=" * 60)
    print(f"  Big Screen (PC):   http://localhost:{PORT}/")
    for ip in ips:
        print(f"  LAN Controller:    http://{ip}:{PORT}/controller.html")
    print("  Press Ctrl+C to stop.")
    print("=" * 60)
    tornado.ioloop.IOLoop.current().start()
