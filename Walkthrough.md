## 00:00
Welcome to Duet, a one to one calling app for the Go Pratle assignment. This is a local demonstration with synthetic narration and browser test devices. The code was built with Codex assistance. Here is the React entry screen. Alex chooses video. Audio requests just the microphone, and chat skips both permission prompts. The app explains retention before anyone enters.

## 00:28
Create room sends a request to Express. The server generates separate random values for the invitation and the host seat. Mongo stores their digests. Copy invite shares only the link. Its fragment stays out of ordinary web requests. The app reads that fragment and submits the invite in the request body. Anyone with this link can claim the remaining seat, so share it privately.

## 00:56
Here is the invite in a separate browser context. Riya enters a display name and chooses Join room. That name is only a label. The server issues a separate guest credential and the client stores it in session storage. Keeping the credential in the same tab allows recovery after reload. Opening the invite on another device does not transfer that identity.

## 01:22
A third session tries to join. It sees Room full. The important detail in server dot J S is a conditional Mongo update. It matches only an active meeting without a guest. When two visitors arrive together, only one can change that document. The automated test races two requests and checks for exactly one success. Fixed seats also protect earlier chat from a replacement guest.

## 01:51
The green pattern comes from Chromium. The browsers are actually exchanging media through Web R T C. Socket I O carries the offer, answer and network candidates. Only the host makes offers, which avoids competing negotiations. The guest attaches tracks to the offered channels. Candidates arriving early wait until the remote description is installed. The server does not need to process video frames.

## 02:20
Alex can disable the microphone and camera independently. These controls change the enabled state of the local media tracks, so the connection stays open. Leaving stops capture completely. Device requests are separate, so denying camera access still permits audio. The app also displays a recovery message when a device fails. The circular arrow lets either participant request a fresh media connection.

## 02:50
Both participants have sent a message. The server uses the authenticated seat to identify each sender. It validates the message, saves it to Mongo, then broadcasts to this room. On startup the client requests the latest hundred messages and merges them by database identifier with incoming events. This handles a message arriving while the history request is still in flight.

## 03:18
Riya reloads the page. Rejoin gives her control over device access again. A temporary socket failure works differently. The client automatically reconnects with its original credential. The server authenticates it and gives both sides a fresh negotiation identifier. Late signals from the previous connection are ignored. A browser test explicitly closes the signaling transport and checks that incoming video returns.

## 03:48
Here is the restored call and chat. The automated tests use isolated browser sessions and check decoded video dimensions and incoming audio tracks on both sides. Local testing cannot prove connectivity across restricted networks. A production deployment needs secure web sockets and a relay for cases where direct connectivity fails. The server supports time limited relay credentials when configured with a compatible service.

## 04:18
Riya has left. Her seat remains reserved until the meeting ends or expires. For larger deployments, move live presence and coordination out of the single Node process. A shared socket adapter can route messages between instances. With explicit consent from both users, an optional media service could feed a transcription worker and a summary queue. Neither workflow runs in this demo.

## 04:46
End for all closes the meeting and blocks reuse of the invite. Mongo expiry indexes handle later cleanup. Future temporary recordings would require consent, encrypted storage and verified deletion. Contact sharing warnings could run locally before sending, with a clear explanation and a way to correct mistakes. There is no monitoring or recording in the application today. That concludes the Duet walkthrough.

