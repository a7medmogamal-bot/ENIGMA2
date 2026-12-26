import re, urllib.request, io, sys
SRC = {
 'demo1.html': 'https://a7medmogamal-bot.github.io/ENIGMA1/',
 'demo2.html': 'https://a7medmogamal-bot.github.io/ENIGMA2/',
}
def build(out, url, local=None):
    if local:
        html = io.open(local, encoding='utf-8').read()
    else:
        html = urllib.request.urlopen(url, timeout=30).read().decode('utf-8')
    html = html.replace('https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js', './fake-app.js')
    html = html.replace('https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js', './fake-auth.js')
    html = html.replace('https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js', './fake-firestore.js')
    # expose the app's own crypto module to the seeder
    idx = html.index('/* ==CRYPTO-END== */') + len('/* ==CRYPTO-END== */')
    html = html[:idx] + '\nwindow.__ENIGMA_CRYPTO__ = Crypto;\n' + html[idx:]
    # driver runs after the app module
    html = html.replace('</body>', '<script type="module" src="./drive.js"></script>\n</body>')
    io.open(out, 'w', encoding='utf-8').write(html)
    print(out, len(html))
# --local1=/path/index.html / --local2=... build from a working copy instead of
# the deployed page (same bytes, useful before Pages has rebuilt).
LOCAL = {}
for a in sys.argv[1:]:
    if a.startswith('--local1='): LOCAL['demo1.html'] = a.split('=', 1)[1]
    if a.startswith('--local2='): LOCAL['demo2.html'] = a.split('=', 1)[1]
for out, url in SRC.items():
    build(out, url, LOCAL.get(out))
