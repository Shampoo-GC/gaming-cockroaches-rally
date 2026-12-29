GAMING COCKROACHES RALLY 2.0 - 1v1 / 2v2, your PC is the server

START THE HOST
  1. Install Node.js 18 or newer (https://nodejs.org).
  2. Windows: double-click start.bat
     Mac/Linux: npm install, then npm start
     (The first run needs internet to download two packages: express and ws.)

PLAY OVER RADMIN VPN
  1. Everyone installs Radmin VPN and joins the SAME Radmin network.
  2. Turn Radmin VPN on BEFORE starting the server. The window shows:
        Radmin VPN:  http://26.x.x.x:3000
  3. Host: open http://localhost:3000, press Create room, copy the Radmin link.
  4. Friends: open that link in a browser. Nothing to install besides Radmin VPN.
  Links look like http://26.x.x.x:3000/?room=CODE  (/room=CODE also works).

IF FRIENDS CANNOT CONNECT
  Windows often treats the Radmin adapter as a PUBLIC network, so allowing only
  "private networks" is not enough. Open Command Prompt as Administrator and run:

    netsh advfirewall firewall add rule name="Cockroach Rally" dir=in action=allow protocol=TCP localport=3000 remoteip=26.0.0.0/8

  This opens port 3000 to Radmin addresses only.
  Other settings:  set PORT=4000   (different port)
                   set RADMIN_IP=26.1.2.3   (if the address is not detected)

CONTROLS
  A/D move, W jump, Space hit (hold to charge), E smash, I drop (K / L also work).
  Hold A or D while hitting to aim. Touch buttons appear on phones.
  2v2 set/pass: on your team's first touch, hold AWAY from the net and Drop.
  Second keyboard player: arrows, Enter, comma, period.

LOBBY
  Host picks one of five maps. Each team names itself (the host can name both).
  "Change character" cycles Sparky, Pip, Cosmo, Midge. Looks only, same hitbox.
  2v2 court is 1.6x the 1v1 width and shots travel faster to match.
  MVP = points x100 + saves x40 + smashes x20 + touches x10 - errors x30.

RULES (2v2)
  Two touches per team, never twice in a row by the same player.
  Teammates pass through each other. Empty slots are played by bots.
  Power-ups: BIG = longer reach, SPD = faster feet, ZAP = next shot is faster.

DISCONNECTS
  A bot takes over at once and the seat is held. Reopen the same link in the
  same browser to get it back. If the host player leaves, another player gets
  the host controls. The server window must stay open.

FILES
  server.js          web server and WebSocket (binds 0.0.0.0)
  server/rooms.js    rooms, slots, reconnect, 60 Hz loop
  shared/sim.js      physics and rules (balance numbers are at the top)
  shared/bot.js      bot behaviour
  public/            page, styles, renderer, audio, input, networking
  test/              run with: npm test
