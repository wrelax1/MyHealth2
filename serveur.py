from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os, webbrowser
os.chdir(Path(__file__).resolve().parent)
public = set("/ /index.html /style.css /app.js /cardio.js /charts.js /programme.js /db.js /menus.js /sw.js /manifest.json /icon-192.png /icon-512.png".split())
class Local(SimpleHTTPRequestHandler):
    def send_head(self):
        if self.headers.get('Host') != '127.0.0.1:8272' or self.path.split('?')[0] not in public:
            self.send_error(404)
            return None
        return super().send_head()
with ThreadingHTTPServer(('127.0.0.1',8272), Local) as server:
    print('MyHealth V2 : http://127.0.0.1:8272/   Ctrl+C pour quitter')
    webbrowser.open('http://127.0.0.1:8272/')
    server.serve_forever()
