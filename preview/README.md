# Preview harness (demo data only)

This is how the screenshots of both apps are made without a Firebase project, an
admin session or a real access code. The app code is untouched: `make.py` fetches
the deployed `index.html`, swaps the three Firebase imports for in-page stand-ins,
and appends a driver that seeds a demo world and walks the UI to a named screen.

- `fake-app.js`, `fake-auth.js`, `fake-firestore.js` — in-memory stand-ins for the
  handful of Firebase calls the apps make (doc/collection/query/onSnapshot/…).
- `seed.js` — builds the demo world with the app's own crypto: a demo admin keypair,
  two groups, four memberships, group messages with a mention and a reply, private
  threads, and one deleted message the admin keeps. The user app is driven as
  أحمد جمال (a member, `demo-member-ahmed`), the admin app as المشرف
  (`demo-admin-uid`).
- `drive.js` — `?screen=code|thread|mention|reply|deleted|private|groups` for the
  user app and `?screen=signin|setup|groups|members|private|deleted-admin|settings|thread`
  for the admin app.
- `make.py` — rebuilds `demo1.html` / `demo2.html` from the live pages.
- `cdp.mjs` — screenshots one screen through Chrome DevTools Protocol, and prints
  the side audit described below.

## The side audit

Every screen is checked, not just eyeballed. `drive.js` reads each rendered bubble
back to its message document, decides whether the signed-in demo user is the sender,
and asserts two things: own messages carry the own bubble style, and everyone else's
do not; and own messages sit on one side of the screen while everyone else's sit on
the other. The result is in `window.__audit`, and `cdp.mjs` prints it, so a screen
where someone else's message lands on your side reports `audit={"ok":false,...}`.

    python3 -m http.server 8099 &
    google-chrome --headless=new --no-sandbox --remote-debugging-port=9222 about:blank &
    python3 make.py
    node cdp.mjs "http://127.0.0.1:8099/demo1.html?screen=thread" out/user-thread.png 30000

Everything it produces is a preview on demo data. Nobody signs in, and nothing in
it is anyone's real conversation.
