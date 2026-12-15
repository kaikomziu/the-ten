# スマホなど同じ Wi-Fi の端末から確認するための https サーバー（公開はしない）
# IP アドレスで開くと http では Web Crypto（SHA-256）が使えないので https にする。
# 証明書は自己署名なので、スマホでは「安全ではない」と出る → 詳細から進む。
# 使い方: python scripts/serve-lan.py  （初回は openssl で .cert/ に証明書を作る）
import http.server, ssl, socket, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CERT = ROOT / '.cert'
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8443

def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))   # 実際には送らない。外向きの経路の IP を知るだけ
        return s.getsockname()[0]
    finally:
        s.close()

ip = lan_ip()
crt, key = CERT / 'lan.crt', CERT / 'lan.key'
if not crt.exists():
    CERT.mkdir(exist_ok=True)
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
                    '-keyout', str(key), '-out', str(crt), '-subj', '/CN=the-ten-local',
                    '-addext', f'subjectAltName=IP:{ip},IP:127.0.0.1,DNS:localhost'], check=True)

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)
    def end_headers(self):
        # 直したファイルが古いまま残らないように、毎回取り直させる
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

srv = http.server.ThreadingHTTPServer(('0.0.0.0', PORT), Handler)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(str(crt), str(key))
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
print(f'PC:    https://localhost:{PORT}')
print(f'スマホ: https://{ip}:{PORT}')
srv.serve_forever()
