# 000 Product goals and alert rules
Date: 2026-12-12

Goal: A mobile app to watch my home and alert me when someone crosses the boundary or behaves suspiciously at the door.

Platform:
- React Native app, Android first, iOS later.
- Python (FastAPI) backend with SQLite, running at home on one machine.
- Frigate for cameras, recording and person detection.
- Remote access through a tunnel (Tailscale or Cloudflare Tunnel), no open router ports.

Alert rules (to be built in later stages, each with its own requirement file):
| Rule | Trigger | How it is detected |
| --- | --- | --- |
| Boundary crossing | A person enters the boundary zone (fence, gate line) | Frigate zone on the camera covering the boundary |
| Loitering at door | A person stays near the door for more than 30 seconds | Frigate door zone with loitering_time: 30 |
| Forced entry | Someone tries to break or force the door | Door vibration/contact sensor, possibly with Frigate audio detection (to confirm) |
| Device offline | A camera or sensor stops reporting | No heartbeat for 60 seconds |

Alert channels: push notification, email, SMS (SMS for critical alerts only).

Stages:
1. 001 Registration, login and dashboard.
2. Later: Frigate connection and live camera view, boundary and loitering alerts, push alerts, email and SMS, door sensors and forced entry.
