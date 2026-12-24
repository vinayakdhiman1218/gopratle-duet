# Duet — revised narrated walkthrough

**Runtime: 5:58.** The original synthetic English narration/audio is preserved byte-for-byte. Original stock-camera app recordings are retained where relevant; updated product scenes are actual local Chromium captures with synthetic camera, microphone, and display test inputs. The people in the original stock footage are not participants or endorsers. Current release captions supersede archived narration when behavior changed. The app does not record calls.

| Time | Visual chapter |
|---|---|
| 0:00 | Current Video/Audio lobby |
| 0:25 | Pre-join camera & mic preview; accessible glass device menus and mic activity |
| 0:41 | Current video effects; old standalone Chat mode removed (in-call chat only) |
| 0:49 | Create room and invite |
| 1:15 | Guest's pre-join preview |
| 1:36 | Audio-only call and camera upgrade |
| 2:01 | Screen share with supported audio, remote receipt; independent shared-audio toggle |
| 2:28 | Original bidirectional media test and negotiation explanation |
| 2:44 | Current reaction picker and remote reaction |
| 2:53 | Saved chat and rejoin |
| 3:22 | Current private-call third visitor waits; host may decline or approve group upgrade (supersedes earlier two-seat/full behavior in original narration) |
| 3:49 | Original signaling-drop recovery |
| 4:19 | Leave or end for everyone |
| 4:42 | Live deployment caveats: 300-second Hobby function reconnect, direct ICE only (no TURN/physical cross-network verification) |
| 4:49 | Original 20-seat capacity test with four test cameras and 16 chat clients |
| 5:10 | Capacity versus bandwidth; group/SFU scaling |
| 5:33 | Future consent-based transcription, encrypted temporary recordings with verified deletion, disclosed opt-in on-device sharing warnings |

## Architecture

React interface and media controls; Node.js / Express HTTP room APIs; MongoDB for rooms, participant seats and durable chat; Socket.IO for offer/answer/ICE signaling, admission, reactions and room events; WebRTC peer transport. Captions and narration distinguish working features from future proposals.

Public URL: https://duet-bay.vercel.app/
Source: https://github.com/vinayakdhiman1218/gopratle-duet
