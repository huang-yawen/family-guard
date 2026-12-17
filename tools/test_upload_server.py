#!/usr/bin/env python3
"""
阶段二测试用上传接收服务（仅用于本地验证批量上传/补传，不是正式后端）。

正式后端为阶段三的 Node.js 服务（见 docs/api.md）。

用法：
    python tools/test_upload_server.py [端口]   # 默认 8080

行为：
    POST /api/locations/batch  -> 打印请求体，返回 {"status":"ok","received_at":<毫秒>}
    其他路径                    -> 404
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/api/locations/batch":
            self.send_error(404, "not found")
            return
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode("utf-8")
        now = int(time.time() * 1000)
        try:
            data = json.loads(body)
            records = data.get("records", [])
            event_ids = [r.get("event_id") for r in records]
            print(f"[{time.strftime('%H:%M:%S')}] received device={data.get('device_id')} "
                  f"count={len(records)} event_ids={event_ids}", flush=True)
            for r in records:
                print(f"    lat={r.get('latitude')} lon={r.get('longitude')} "
                      f"acc={r.get('accuracy')} recorded_at={r.get('recorded_at')} "
                      f"cached={r.get('is_cached')}", flush=True)
        except Exception as e:  # noqa: BLE001
            print(f"bad payload: {e} raw={body[:300]}", flush=True)
        resp = json.dumps({"status": "ok", "received_at": now}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(resp)))
        self.end_headers()
        self.wfile.write(resp)

    def log_message(self, *args):  # 静默默认访问日志
        pass


if __name__ == "__main__":
    print(f"test upload server listening on :{PORT}", flush=True)
    HTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
