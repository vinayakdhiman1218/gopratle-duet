# Duet · walkthrough

Recorded locally in Chromium with stock camera inputs and synthetic English narration. Screen capture is edited for timing.

## 00:00 · A call in two browsers

Imagine you’ve got five minutes before your next meeting. You want to talk to one person, and you really don’t want to ask them to install anything. That’s the idea behind Duet. Let’s walk through a call, break the connection, and see what comes back. This demo runs locally. The narration is synthetic, and two separate browsers are using stock footage as their cameras.

## 00:25 · Choose your devices

Every time you open Duet, you’ll see a randomly chosen scene. It fades into another one automatically. The choice you make here is how to join. Watch what happens when I select audio. Only the microphone is requested. Chat skips both devices. And if the camera is blocked, the call can still continue with whatever the browser allows. Let’s go with video.

## 00:49 · Create a room

Here’s the room. Alex has a preview in the corner, and there’s a copy invite button at the top. Under the hood, the React form just sent a name to an Express endpoint. The server returned two random values. One identifies the invitation. The other is Alex’s private seat key. Copy invite only shares the first one. That distinction matters when somebody reloads a tab.

## 01:15 · Join from an invite

Now let’s switch to Riya’s browser. She opens the link, types her name, and joins. There’s no account lookup here. The name is just a label. Whoever has the link can claim this seat first, so the link should stay private. Once she joins, the browser saves her own key in session storage. You’ll see why in a minute.

## 01:36 · Camera and microphone

There we go. The large picture is the other browser. The little picture is the local preview. Watch the small one when I switch off the camera. The video track is still there, but it sends black frames. That means we can turn it back on without rebuilding the connection. The microphone works the same way, with silence instead of black frames. Leaving the call stops capture altogether.

## 02:01 · How signaling works

So how do these two browsers find each other? Open call dot J S. The host creates an offer describing the media it can exchange. The guest reads that offer, attaches its tracks, and sends back an answer. Socket I O carries those messages. The browsers exchange possible network routes, and Web R T C handles the media. If a route arrives before the description, the app queues it.

## 02:28 · A two-way video bug

Here’s a case that caught a real bug during development. Both sides said connected, but one video was blank. The guest had created separate media channels instead of using the ones in the offer. Changing how the guest attaches tracks fixed that. The test now checks that both browsers actually decode video, and that each receives an audio track. A green dot alone wouldn’t have caught it.

## 02:53 · Chat across a reload

Let’s send a message from Alex, and reply from Riya’s side. The server identifies the sender using the authenticated socket. It writes the text to Mongo before broadcasting it. Now I’ll reload Riya’s tab. She gets a chance to choose her devices again. When she rejoins, there’s the conversation. The app merges the last hundred saved messages with incoming ones, using each message’s database identifier.

## 03:22 · The third visitor

What happens if a third person tries that same invitation? Here’s Sam. The room is full. In server dot J S, the guest update checks that the room is active and the guest field is empty, all in one database operation. Even if two requests arrive together, only one gets in. There’s a tradeoff here. If someone closes their tab and loses their key, they’ll need a new meeting.

## 03:49 · Recover a dropped connection

Now let’s interrupt the signaling connection. Watch the status change. The socket reconnects, the server checks the seat again, and both browsers start a fresh negotiation. Old signals carry the previous identifier, so they’re ignored. This recovery test runs locally. On restrictive networks, a direct connection might fail. Duet supports temporary relay credentials, but a working relay still needs to be configured and tested across networks.

## 04:19 · Leave or end

Riya can leave while Alex stays. Her seat remains reserved, so a stranger can’t inherit her conversation. Alex can also end the room for everyone. Once that happens, the old invite stops working. The database removes expired records in the background. For a larger deployment, the first thing I’d change is the in-memory list of connected users. Multiple servers would need shared presence and coordinated socket routing.

## 04:49 · A room for twenty

Now, let’s bring in the team. On the home screen, Sam checks Group call before creating the room. One invite now has space for nineteen guests, plus Sam. Watch the counter at the top. Four browsers are sharing test cameras. Sixteen more people are represented by chat clients, so you’ll see their initials. That makes twenty.

## 05:10 · Capacity and bandwidth

Here’s a message from the last seat. One more invite attempt gets a room full response. This checks capacity, not twenty simultaneous cameras. Video still travels directly between browsers. Duet limits outgoing video quality in groups to save bandwidth. For bigger calls, a media server could forward a single upload to multiple viewers.

## 05:33 · Consent and ending the room

What about transcripts and summaries? Those would need everyone’s consent. Temporary recordings would need encrypted storage and verified deletion. Contact sharing warnings could run on the device before sending, so people can correct mistakes. None of that runs here. When Sam ends the room, everyone is disconnected. And that’s Duet. One link for a private conversation, or a group of up to twenty.
