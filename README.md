<div align="center">

# Duet

### A little closer.

Real-time video and audio calls, private invitations, and in-meeting chat.<br />
No sign-up needed. Join from a modern browser.

**[Launch Duet ↗](https://duet-bay.vercel.app/)** · [Product walkthrough](#watch-duet) · [Run locally](#run-locally) · [Architecture](#architecture)

</div>

[![Duet's glass-interface lobby](docs/hero.jpg)](https://duet-bay.vercel.app/)

## Watch Duet

| Launch film · 28 seconds | Technical walkthrough · 5:39 |
| :---: | :---: |
| [![Watch the Duet launch trailer](docs/trailer-preview.jpg)](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/a48b92fa90ba7f2f6dc3eda1a89cfc5245d7bd90/Duet-Trailer.mp4) | [![Watch the narrated Duet demo](docs/walkthrough-preview.jpg)](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/a48b92fa90ba7f2f6dc3eda1a89cfc5245d7bd90/Duet-Walkthrough.mp4) |
| [Play / download MP4](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/a48b92fa90ba7f2f6dc3eda1a89cfc5245d7bd90/Duet-Trailer.mp4) | [Play / download MP4](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/a48b92fa90ba7f2f6dc3eda1a89cfc5245d7bd90/Duet-Walkthrough.mp4) · [Timed chapters](Walkthrough.md) |

The walkthrough demonstrates the application, implementation decisions, connection recovery, and future extensions. It uses isolated test sessions and stock camera footage, not recordings of real meetings.

## Overview

Duet is a browser-based communication experience designed around a reliable one-to-one call. A shareable invitation opens the room without registration; the host can admit additional people when needed. The application combines a responsive glass-inspired interface, direct WebRTC media, and a MongoDB-backed meeting and chat layer.

### Features

| Feature | Experience |
| --- | --- |
| Private rooms | Create a room, copy an invitation, and join as a guest. |
| Device preview | Preview camera and microphone, choose devices, mute, or apply camera effects before joining. |
| Audio and video | Start with audio or video, toggle either during a meeting, and leave or end the call. |
| Host controls | Approve or decline additional guests; upgrade a private room into a group. |
| Group meetings | Up to 20 reserved seats; performance depends on devices and network. |
| Screen sharing | Present a screen or tab; independently control microphone and shared audio where supported. |
| Reactions | Send live emoji reactions without interrupting the conversation. |
| Meeting chat | Messages saved in MongoDB and restored when a participant rejoins. |
| Connection recovery | Reconnect, reauthenticate, retry peer negotiation, and handle device permission failures. |
| Responsive design | Mobile-friendly layout, device-aware controls, and reduced-motion support. |

## Try it in two minutes

1. Open **[duet-bay.vercel.app](https://duet-bay.vercel.app/)** and enter a display name.
2. Pick **Video** or **Audio**, then choose **Join meeting**. Preview your devices and continue to create a room.
3. Copy the invitation and open it on a second browser profile or device. Enter a name and join.
4. Try microphone/camera controls, send a message, and share a screen. A third visitor to a private two-person room waits for the host's decision.
5. Leave and rejoin from the same tab, or use **End for all** as the host to close the meeting.

> **Screen audio:** Chrome/Edge can share tab audio when the browser offers that option. Choose a tab and enable its audio checkbox. If the browser does not return an audio track, Duet continues with video-only screen sharing. Actual capture features vary by browser and OS.

## Architecture

```mermaid
flowchart LR
    A[Browser A<br/>React UI] <-->|WebRTC audio/video| B[Browser B<br/>React UI]
    A <-->|HTTPS API + WSS| S[Node.js / Express<br/>Socket.IO signaling]
    B <-->|HTTPS API + WSS| S
    S <-->|Meeting state + chat| D[(MongoDB Atlas)]
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Client | React, CSS, esbuild | Lobby, meeting interface, device preview and controls |
| Media | WebRTC, Canvas 2D, Web Audio | Peer audio/video, camera effects and screen-audio mixing |
| Real-time signaling | Socket.IO | Offers, answers, ICE candidates, presence, chats and reactions |
| Server | Node.js, Express | Room APIs, seat assignment, host authorization, validation and rate limits |
| Data | MongoDB | Meetings, embedded participant records, pending admissions and chat history |
| Hosting | Vercel + MongoDB Atlas | Public HTTPS deployment and persistent database |

**Design decisions:** WebRTC carries media directly between peers where possible; Socket.IO coordinates signaling, not video storage. MongoDB conditional updates assign seats atomically to avoid concurrent joins claiming the same seat. The server authenticates a participant using a private session key, separate from the shareable invitation. Stored keys and invitations are represented by hashes.

<details>
<summary><strong>Room lifecycle, APIs and data model</strong></summary>

### HTTP endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Check the service and MongoDB connectivity |
| `POST /api/rooms` | Create or join a room; optionally request admission |
| `POST /api/admissions` | List, approve or decline pending requests (host only) |
| `POST /api/admission-status` | Check or cancel a guest's own request |
| `POST /api/history` | Retrieve the latest 100 messages for an authorized participant |

### Storage

- `meetings`: invitation digest, group flag, host and guest records, admission requests, status and expiry.
- `messages`: meeting digest, sender role, display name, text, timestamp and expiry.
- Meetings expire 24 hours after creation; MongoDB TTL indexes remove expired records asynchronously. Ending a meeting immediately blocks subsequent access. Pending requests expire after five minutes.
- A seat stays reserved when someone leaves. The same tab can rejoin using its session key; if it is lost, create another room.

### Real-time events

`ready`, `peer`, `signal` and `retry` establish or renew peer negotiation. Each pairing receives an epoch so obsolete signals are ignored. `chat` persists a message before acknowledgment and broadcasts `message`. Reactions are ephemeral. `end` is host-only and `closed` terminates the meeting interface.

</details>

## Run locally

**Requirements:** Node.js 24 LTS (or 26), npm, and a modern WebRTC-capable browser.

```bash
git clone https://github.com/vinayakdhiman1218/gopratle-duet.git
cd gopratle-duet
npm ci
npm run local
```

Open **http://localhost:3000**. The first run downloads a real MongoDB binary through `mongodb-memory-server-core`; local data persists in the ignored `.data/` directory. No Atlas account is required for this mode. Rebuild the client after changes with `npm run build`.

### Connect your own MongoDB

Copy `.env.example` to `.env`, configure the following variables, then run `npm run build` and `npm start`.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Dedicated database connection URI, kept on the server |
| `PUBLIC_ORIGIN` | Exact application origin, e.g. `http://localhost:3000` or your HTTPS domain |
| `PORT` | Local server port (defaults to `3000`; hosting provider manages it in production) |
| `TURN_URL`, `TURN_SECRET` | Optional compatible TURN relay configuration for restrictive networks |

Never commit real credentials or private invitation/session keys.

## Deployment

**Live application: [https://duet-bay.vercel.app/](https://duet-bay.vercel.app/)**

The production application uses Vercel for the web interface and WebSocket-capable Node HTTP service, with MongoDB Atlas for database persistence. The MongoDB URI is stored as a production environment secret. The application uses the same origin for HTTP APIs and Socket.IO connections.

For your own deployment:

1. Import the GitHub repository into Vercel as a Node/Express project, with the project root as the root directory.
2. Install dependencies and build the frontend with `npm ci` and `npm run build`.
3. Configure `MONGODB_URI` and `PUBLIC_ORIGIN` as environment variables in the project; set the exact public HTTPS origin. Keep database access restricted and use a dedicated database user.
4. Deploy and check `/health`, then run a two-device meeting test.

The same server can also run as a single persistent Node service supporting WebSockets. See [`render.yaml`](render.yaml) for an alternative deployment configuration. Vercel Web Analytics measures public lobby views only; room/invitation details are excluded.

## Testing

```bash
npx playwright install chromium --only-shell
npm test
```

The automated suite uses a disposable MongoDB instance and isolated Chromium contexts with synthetic camera and microphone inputs. It verifies concurrent guest claims, authorization, actual decoded bidirectional video, remote audio tracks, device controls, host approvals, screen sharing and shared-audio behavior, reactions, chat persistence, reconnects, leave/end and denied permissions. Group capacity coverage uses four active camera browsers and 16 chat clients, not 20 simultaneous video feeds.

Use `CHROMIUM_PATH` only if a custom Chromium executable is necessary. `DUET_LOCAL_ICE=1` is an optional test-only flag for isolated environments without normal local ICE discovery.

For a manual review, open the live application on two separate profiles or devices with headphones; validate audio/video both directions, reconnect, denied permissions, and end-room invalidation. Cross-network testing with Wi-Fi and cellular is recommended before production use.

## Privacy and operational limits

- Media is not recorded by the application. Chat is server-readable and is **not** end-to-end encrypted. Keep invitations private.
- Camera and microphone capture require browser permission; camera effects are rendered on-device. Soft portrait applies full-frame soft focus, not subject segmentation.
- Direct peer connections can fail behind restrictive NATs. TURN support exists, but an operational relay and real cross-network coverage have not been verified.
- The current group implementation uses a WebRTC mesh. Twenty active camera streams have not been load-tested. A selective forwarding unit (SFU) would reduce per-participant upload load for larger calls.
- The Hobby deployment has finite function duration. Reconnect is implemented, but robust multi-instance signaling requires shared presence, connection routing and distributed rate limits.

## Future improvements

| Extension | Proposed design |
| --- | --- |
| AI transcription and summaries | Explicit participant consent, asynchronous transcription jobs, restricted access, and user deletion controls. |
| Temporary recordings | Opt-in encrypted object storage, time-limited access, lifecycle expiry, and deletion verification. |
| Contact-detail sharing warnings | Disclosed, opt-in client-side checks before sending messages; avoid scanning calls or retaining matched text. |
| Production-scale media | TURN relay, SFU for larger group calls, shared signaling state, and connection-quality monitoring. |

## Project structure

```text
app.jsx           React lobby and meeting interface
GlassSelect.jsx   Custom device controls
call.js           WebRTC peer connections and negotiation
media.js          Camera effects and screen/microphone audio mixing
server.js         Express APIs, MongoDB, Socket.IO, and room authorization
public/           Static assets, styles and client entry point
test.js           Automated integration and browser tests
docs/             Product imagery
Walkthrough.md    Narrated video chapter guide
```

<details>
<summary>Media credits and project context</summary>

Built with Codex assistance for a technical product assignment. Product demonstration cameras use stock footage: [host](https://www.pexels.com/video/man-looking-at-the-camera-while-talking-8048255/) and [guest](https://www.pexels.com/video/a-woman-talking-and-waving-while-looking-at-a-camera-8135571/). Wallpapers: [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [mountains](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b). Depicted individuals are not Duet participants or endorsers.

</details>

---

<div align="center">

**Duet · A little closer.**<br />
[Open the application](https://duet-bay.vercel.app/) · [View walkthrough](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/a48b92fa90ba7f2f6dc3eda1a89cfc5245d7bd90/Duet-Walkthrough.mp4)

</div>
