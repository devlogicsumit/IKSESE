# IKS 4WD RoboSoccer 3D – Playable CAD Showcase

Playable 3D football game built directly around your **4WD RoboSoccer Bot CAD model** (two-tier honeycomb & lotus chassis, 4 BO motors & rotating treaded wheels, curved orange front scoop, actuated kicker servo, Arduino Uno, L298N, HC-05, and Ø60mm football) with ultra-low-latency mobile phone remote control.

## Quick Start (Same Wi-Fi / Hotspot)

1. Double-click **`start_game.bat`** (or run `python server.py` using Python 3.14).
2. The Big Screen opens at `http://localhost:8080/`.
3. On your mobile phone (connected to the same Wi-Fi/hotspot), either:
   - Scan the **QR code** shown on the Big Screen, **or**
   - Open `http://<YOUR-PC-LAN-IP>:8080/controller.html` and type the **5-digit room code**.

## Playing Across Different Networks (e.g. Laptop on Wi-Fi + Phone on 4G/5G)

You have two easy options:

### Option A: Instant Public Tunnel (No Deployment Needed)
1. Double-click **`start_public_tunnel.bat`**.
2. Copy the `https://*.lhr.life` URL printed in the terminal.
3. Paste that URL into the **Controller Base URL** box inside the Big Screen's pairing popup (this updates the QR code automatically), or open `https://<your-tunnel>.lhr.life/controller.html` on your phone and enter the 5-digit code.

### Option B: Static Hosting (GitHub Pages / Netlify / Vercel)
All frontend files (`index.html`, `controller.html`, `js/`, `css/`) are 100% static-compatible.
- Upload the project folder to GitHub Pages, Netlify Drop, or Vercel.
- Open `index.html` on the Big Screen and `controller.html` on any phone anywhere, then pair with the 5-digit room code (connects via **WebRTC P2P UDP DataChannel** with **MQTT-over-WSS** signaling/fallback).

## Controls
- **Phone Controller**:
  - **Split RC Mode (Default)**: Left thumb = Forward / Backward; Right thumb = Left / Right + Kick
  - **D-Pad Mode**: Left thumb = 4-way slide pad; Right thumb = Kick
- **Keyboard Fallback (on PC)**: `W/A/S/D` or `Arrow Keys` to drive/steer, `Space` to Kick.
- **Big Screen HUD**: Switch between `Follow`, `Broadcast`, `Top`, and `Orbit` cameras, or open **CAD Inspector** to toggle Exploded View, CAD Layers, and the Deck Embossed Label live!
