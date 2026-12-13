# Requirements

One file per requirement, numbered in order: `001-short-name.md`, `002-...`.
The Architect agent reads every file here before designing anything.

Template:

```
# NNN Title
Date:
Goal: (one sentence, in plain words)
In scope:
Out of scope:
Acceptance criteria:
Notes / decisions:
```

## Standing decisions
- Code layout: the FastAPI backend lives in `smart-home-api/`; the React Native (Expo) mobile app lives in `smart-home-mobile-app/`.
- Backend runs at home on one machine. Remote access through a tunnel, no open ports.
- Frigate handles cameras, recording and person detection; backend reads Frigate events from MQTT.
- Goal of the product: alert when someone crosses the property boundary, stands near the door for more than 30 seconds, or tries to force the door.
- Build in stages. Each stage gets its own requirement file.
