# Duet — updated product walkthrough

Captioned 1080p walkthrough; actual implementation captured in isolated local Chromium sessions using synthetic inputs and a disposable MongoDB database. The public deployment was separately tested. No voice or music; no real personal media or invitation tokens shown.

## 00:00 — A private call, one link

Duet is a small browser-based communication product. Start a private audio or video meeting without creating an account.

Recorded from the actual implementation in isolated Chromium test sessions using fake media. No personal data or real device capture.

## 00:14 — Preview before joining

Join meeting opens a pre-join preview. Test the microphone and camera, verify permissions, and change your mind without creating a room.

Camera feed and audio here are synthetic QA inputs.

## 00:27 — Choose your devices

The accessible glass dropdown selects a camera or microphone. The mic activity meter gives feedback before you enter.

Browser media access is permission-based; unavailable devices degrade gracefully.

## 00:39 — Choose an effect

Natural, portrait, monochrome and related effects are applied to the video pipeline, with a safe fallback when effects are unsupported.

Portrait is full-frame soft focus, not background segmentation. WebKit effects module was tested; real Safari devices need further testing.

## 00:51 — Create & invite

Create a room, then Copy invite to share its private link. The server returns a room invitation and a distinct participant key.

The link is not displayed in this video. Keep invite tokens private.

## 01:03 — Guest joins

A second browser opens the invite, enters a display name and chooses its devices before joining. No account lookup is required.

Each browser retains its own seat key in session storage for rejoin.

## 01:14 — Audio-first conversation

Connected means both clients have negotiated the call. Start with audio only; mute or unmute without leaving.

This demo checks remote media tracks rather than relying only on a green indicator.

## 01:25 — Turn on the camera

An audio-first participant can enable video during the meeting. The remote browser receives the new camera track.

Synthetic test frames demonstrate the upgrade. Mic and camera controls remain independent.

## 01:38 — Share screen + sound

Share screen requests the display video and audio tracks. Shared audio has its own on/off switch, distinct from the microphone.

Synthetic screen stream is injected for safety. The source is a demo canvas, not the user desktop.

## 01:51 — Remote reception

The guest sees the shared canvas. In the automated test, the receiving peer reported inbound audio energy while the presenter mic was muted.

Screen/audio capture support depends on browser, OS and selected source. A physical cross-network audio test remains outstanding.

## 02:03 — Independent sound control

Toggle just the shared audio, then stop screen sharing. Duet restores camera and microphone state; unsupported audio falls back to video-only sharing.

Microphone silence does not imply that shared sound is muted.

## 02:13 — Send a reaction

Open Reactions to choose a quick acknowledgement while staying in the call.

A validated, rate-limited room event carries the reaction.

## 02:23 — A reaction arrives

The guest sees the reaction overlay in the same meeting. Reactions are ephemeral, separate from persisted chat.

A lightweight realtime interaction without changing call state.

## 02:32 — Chat in the meeting

Send a message from the host; the same text appears on the guest. Express and MongoDB authorize and persist the history before live broadcast.

There is no separate standalone chat mode in the public lobby.

## 02:45 — Third visitor waits

A third participant requesting the same link remains outside the meeting while the host decides. They cannot see room chat or media while waiting.

Private one-to-one is the default.

## 02:57 — Host controls access

The host receives a named join request with Decline and Accept controls. Accepting upgrades the room to a group call.

The approval request is authenticated; concurrent seat changes are checked in the database.

## 03:09 — Decline safely

Decline sends feedback to the visitor and keeps the original two-person session intact. They can submit another request.

This prevents a third visitor unexpectedly entering a private call.

## 03:19 — Host-approved group

After the visitor requests again, the host accepts. The three approved participants now share the same session and chat.

Capacity test: 20 clients total, with 4 test cameras + 16 chat clients. Not a 20-camera quality test.

## 03:32 — Recover conversation

Reload the guest tab and rejoin with its reserved seat key. The earlier message returns from MongoDB history.

The current implementation also reconnects signaling and renegotiates media after a dropped connection.

## 03:45 — Leave individually

Leave stops the local media capture and disconnects the guest. The room remains active; the saved seat allows a later rejoin.

Seats remain reserved rather than being assigned to an unexpected visitor.

## 03:55 — End for everyone

Only the host can end the meeting. Connected guests receive Meeting ended and the existing invitation stops working.

MongoDB expiry indexes remove old room and chat records after their retention window.

## 04:05 — Four clear responsibilities

React manages interface and media controls; Express validates HTTP requests and authorizes invitations. MongoDB persists rooms, seats and chat. Socket.IO signals peer events; WebRTC transports media directly.

Architecture diagram.

## 04:23 — Why this design?

A direct WebRTC connection reduces server media bandwidth for one-to-one calls; Socket.IO handles offer, answer, ICE, chat, reactions and admission events. MongoDB is the durable source of truth.

Authenticated room and seat keys; queued ICE candidates; database-write-before-broadcast; explicit permissions and stopped tracks on leave.

## 04:40 — Recovery and limits

Public app: duet-bay.vercel.app. Hobby function lifetime is 300 seconds; reconnect and renegotiation are required when a function cycles. Direct ICE is configured; no TURN relay or physical cross-network call has been verified.

For production: long-running signaling service, shared Socket.IO adapter/presence, TURN relay, and an SFU for larger group calls.

## 04:55 — AI is an opt-in extension

Transcription and summaries: obtain explicit revocable consent from all participants; route only approved media to an asynchronous transcription service with access controls.

Temporary recordings: encrypted private storage, short-lived signed links, lifecycle auto-deletion, verified cleanup and deletion of derivatives.

## 05:12 — Privacy-aware monitoring

Contact-detail sharing: begin with disclosed, opt-in on-device pattern warnings before sending; let people correct false positives. Do not retain matched text or scan private calls.

These three extensions are design proposals, not implemented features.

## 05:27 — Duet

One link. A private conversation. A clear path to scale.

Public: https://duet-bay.vercel.app/
Repo: github.com/vinayakdhiman1218/gopratle-duet

**Runtime:** 5:40.
