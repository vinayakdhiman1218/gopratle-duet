# Duet

One link for a private call or a group of up to 20, with video, audio and persistent chat. Built with Codex assistance for the GoPratle take-home.

[Watch the cinematic trailer](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/main/Duet-Trailer.mp4) · [44-second quick tour](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/main/Duet-QuickTour.mp4) · [Narrated walkthrough · 5:58](https://raw.githubusercontent.com/vinayakdhiman1218/gopratle-duet/main/Duet-Walkthrough.mp4) · [Timed transcript](Walkthrough.md)

Select **Group call** before creating a room to invite up to 19 guests. Leave it unchecked for the original two-person flow. If a third person requests access to a full private call, they wait for the authenticated host to accept or decline. Acceptance atomically assigns an additional seat and upgrades the call to a group; later guests require approval too. Seats stay reserved until the room ends or expires, even after someone leaves. Use the same tab to rejoin.

Before joining, choose Video or Audio and select **Join meeting**. Camera/microphone capture starts only after that action. Select devices, mute/unmute, and optionally apply camera effects. Soft portrait is full-frame soft focus and vignette, not a background segmentation model. Supported browsers send the processed canvas track; the effects use Canvas 2D pixel transforms instead of browser-specific Canvas filter support. No media is uploaded to an effects service. Audio-only callers can enable a camera during the call, triggering fresh peer negotiation. Cancel/leave stops local tracks. During a call, Share screen requests the browser’s built-in screen picker; the display video replaces the camera until sharing stops, while microphone audio continues. When the browser returns an authorized display/tab audio track, it is mixed with the microphone into one outgoing WebRTC track. Shared audio is independently muteable and stops with screen sharing. If no audio is returned, the UI explains the limitation. Use a Chrome/Edge tab with Share tab audio selected where available. Screen capture is supported only where the browser exposes getDisplayMedia (some mobile browsers do not). Quick emoji reactions are delivered to authenticated participants, rate-limited, and not stored in chat history.

![20-seat test with four test cameras and sixteen chat sessions](docs/group.jpg)

The music-only trailer and quick tour use local app screenshots with stock test inputs from Unsplash ([1](https://images.unsplash.com/photo-1500648767791-00dcc994a43e), [2](https://images.unsplash.com/photo-1534528741775-53994a69daeb), [3](https://images.unsplash.com/photo-1506794778202-cad84cf45f1d), [4](https://images.unsplash.com/photo-1531123897727-8f129e1688ce)). The narrated walkthrough preserves the original private-call demo. The group demo starts at 4:49. The group scenes use four camera sessions and sixteen chat clients.

![Duet call with two test camera feeds](docs/call.jpg)

The edited screen recording uses two Chromium sessions and synthetic English narration. The [host](https://www.pexels.com/video/man-looking-at-the-camera-while-talking-8048255/) and [guest](https://www.pexels.com/video/a-woman-talking-and-waving-while-looking-at-a-camera-8135571/) clips are stock camera inputs from Pexels. The people shown are not participants or endorsers. The app does not record calls.

Duet starts with a random local wallpaper and switches to a different scene every 18 seconds while visible. Reduced motion skips the crossfade. Photos from Unsplash — [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [mountains](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).

## Run locally

Use Node 24 LTS or 26, npm and a modern WebRTC browser. Run from the project root.

```sh
npm ci
npm run local
```

Open http://localhost:3000. First launch downloads a real MongoDB binary via mongodb-memory-server-core. It listens on loopback and keeps its database under ignored .data between launches. Stop with Ctrl+C. Rebuild after client edits with npm run build and refresh.

## Test

```sh
npx playwright install chromium --only-shell
npm test
```

The test harness accepts CHROMIUM_PATH for a custom Chromium executable. Only for isolated test browsers where multicast DNS is unavailable, DUET_LOCAL_ICE=1 allows local ICE candidates. These flags do not apply to the app.

Allow port 3499 and network access for first-time downloads. Tests use a disposable MongoDB instance. They race guest claims, reject unauthorized history, use independent Chromium contexts, check invitation copying, remote decoded video and audio tracks, toggle local tracks, verify pre-join effects and cancellation, decline a third attendee, approve a group upgrade, enable camera in an audio call, verify synthetic display sharing and camera restore, deliver ephemeral reactions, reload chat, interrupt the WebSocket, leave, rejoin, end and simulate denied devices. Group coverage verifies all twelve incoming streams in four independent contexts, checks rejoin and host termination, then adds 16 authenticated chat sockets alongside the four browsers, verifies group chat and mobile layout and rejects seat 21.

For a manual smoke test use two different browser profiles or devices with headphones. Create a video room, copy the link and join in the second profile. Verify speech and motion both ways. Mute and disable camera, then restore each. Send chat both ways. Try a third profile. Reload the guest in the same tab and rejoin. Briefly drop Wi-Fi, reconnect and verify video returns. Leave as guest, rejoin, then end as host and try the old link. Repeat with Audio, Chat and denied permissions. For public release repeat across Wi-Fi and cellular, including a relay-only test with a configured TURN service. Local tests cannot establish public reachability or audible quality.

## Deploy one Node web service

1. Create a dedicated free Atlas deployment in a separate project. Grant a new database user readWrite only on gopratle_duet. Restrict Atlas network access to hosting egress ranges. Keep the SRV URI in the service secret store.
2. Connect this repository to a free Render web service with WebSocket support. Use Node 24, build command `npm ci --include=dev && npm run build`, start command `npm start`, health path `/health`. Set MONGODB_URI as a secret. By default the server uses RENDER_EXTERNAL_URL. Set PUBLIC_ORIGIN for a custom domain (exact HTTPS origin without a trailing slash). The platform supplies PORT. Use a single instance behind HTTPS termination. The browser uses WSS on that origin. A sleeping instance can delay first load.
3. For restrictive NATs configure TURN_URL and TURN_SECRET for a compatible TURN REST relay. The static secret stays on the server. Authenticated clients receive derived credentials expiring with the room. Without these settings only direct ICE with Google STUN is available. Check relay capacity and abuse controls before public use.
4. Verify /health, then complete the smoke test above. Never commit .env or paste connection strings in issues.

## Live deployment

[Duet on Vercel](https://duet-bay.vercel.app). Vercel production embeds the public frontend and WebSocket-compatible Node HTTP server; MongoDB URI is a production secret. Hobby functions can terminate after their duration limit, and cross-instance presence/signaling still needs a shared adapter for robust scaling. Direct ICE may not connect on restrictive networks without a TURN relay. Vercel Web Analytics is limited to public lobby views and excludes room links and query strings.

## Design and API

React → same-origin Express and Socket.IO → MongoDB. Browsers exchange media over WebRTC. The signaling process routes offers, answers and candidates only within an authenticated meeting. Existing users offer to each newcomer. Each pair gets a dedicated connection and targeted signals. In group mode, Chat uses no media connections. Audio and video participants use a mesh. Each video sender requests a 320-pixel width target, 12 fps and 180 kbps per remote peer, subject to browser support. With 20 cameras that can mean 190 peer connections in total and 19 outgoing video copies per person. Performance depends on device and network. Twenty simultaneous cameras have not been load tested. Use a selective forwarding unit (SFU) for sustained large video calls. Each pairing has a fresh epoch to reject stale signals. Disconnect resets the peer connection. Socket.IO reconnects and reauthenticates. Manual retry requests fresh negotiation.

| JSON POST | Request | Result |
| --- | --- | --- |
| /api/rooms | name, optional group boolean | 201 with invite and host key |
| /api/rooms | name, invite, optional wait | 200 with invite and guest key; 202 pending request with private key when approval is required; 409 for full or inactive |
| /api/admissions | host invite/key, optional requestId/decision | List pending requests or accept/decline; host only |
| /api/admission-status | invite, requestId, private key | Request status; optional cancellation |
| /api/history | invite, key | last 100 messages oldest first, 403 without membership |

Socket auth uses invite and key. ready supplies role and ICE configuration. peer starts pairing. signal relays negotiation. retry requests a new epoch. chat is acknowledged after insert and delivered as message. end is restricted to the host. closed terminates the UI.

Meeting documents use the invitation digest as ID, embed a group flag, host and up to 19 guests (name, key digest, join time), ended and expires. A single conditional update claims each available seat. Pending admissions store only the private key digest, expire for decisions after five minutes, and require an authenticated host decision; an approved seat is assigned atomically. Messages reference the meeting digest and store sender role, display name, text, time and expiry. Access expires 24 hours after creation. Mongo TTL cleanup is asynchronous. Ending immediately blocks subsequent access. Chat is server-readable and not end-to-end encrypted. Treat links as private. Direct peers can learn each other's network addresses. Browser permission and a secure context are needed for capture.

Seats stay reserved after leave. Reload the same tab to rejoin. Losing tab storage loses the seat, so create a fresh meeting if needed. No accounts, identity verification, recording, AI or content monitoring. HTTP rate limits and socket event caps are local to one process. Production hardening should add edge connection throttling, shared presence, atomic session ownership and a shared Socket.IO adapter before adding replicas.

## Optional extensions

- Require explicit, revocable agreement from all participants before routing media to a transcription service. Queue transcripts and summaries by meeting, restrict access and give users deletion controls.
- Keep opt-in recordings encrypted in private object storage with short-lived signed reads, lifecycle expiry, deletion verification and alerts on failed cleanup. Apply retention to derivatives and backups.
- Start with disclosed, opt-in on-device contact-pattern warnings before sending. Explain the match, allow corrections and avoid storing matched text or scanning private calls. Review false positives before any enforcement.
