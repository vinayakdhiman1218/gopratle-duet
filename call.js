import { io } from "socket.io-client";
export async function post(path, body) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
export function connect(auth, stream, remote, update, append, close) {
  const s = io({ auth, transports: ["websocket"] });
  let pc, config, epoch, retry, queue;
  function reset() {
    clearTimeout(retry);
    pc?.close();
    pc = null;
    remote.srcObject = null;
  }
  function recover() {
    update({ status: "Media interrupted · retrying" });
    clearTimeout(retry);
    retry = setTimeout(() => s.connected && s.emit("retry"), 4000);
  }
  s.on("ready", (info) => {
    config = info;
    update({ role: info.role, online: true, error: "" });
    post("history", auth)
      .then(append)
      .catch(() =>
        update({ error: "History unavailable. Reconnect to retry." }),
      );
  });
  s.on("message", (msg) => append([msg]));
  s.on("closed", close);
  s.on("notice", (error) => update({ error }));
  s.on("disconnect", (reason) => {
    reset();
    update({ online: false, status: "Reconnecting…", peer: "" });
    if (reason === "io server disconnect")
      update({ error: "Disconnected. Reload to rejoin." });
  });
  s.on("connect_error", (e) => {
    if (e.message.startsWith("Meeting")) return close(e.message);
    update({ status: "Reconnecting…" });
    if (!s.active)
      setTimeout(() => {
        if (!disposed) s.connect();
      }, 3000);
  });
  let disposed = false;
  s.on("peer", async (data) => {
    reset();
    epoch = data.epoch;
    update({
      peer: data.name,
      status: data.name ? "Connecting…" : "Waiting for your guest",
    });
    if (!data.name) return;
    if (!window.RTCPeerConnection)
      return update({ status: "Chat only · WebRTC unavailable" });
    try {
      const current = (pc = new RTCPeerConnection({
        iceServers: config.iceServers,
      }));
      queue = [];
      for (const kind of ["audio", "video"]) {
        const track = stream.getTracks().find((t) => t.kind === kind);
        if (config.role === "guest") {
          if (track) current.addTrack(track, stream);
          continue;
        }
        current.addTransceiver(track || kind, {
          direction: track ? "sendrecv" : "recvonly",
          streams: [stream],
        });
      }
      const inbound = new MediaStream();
      remote.srcObject = inbound;
      current.ontrack = (e) => {
        if (pc === current) {
          inbound.addTrack(e.track);
          remote
            .play()
            .catch(() =>
              update({ error: "Tap the guest video to play audio." }),
            );
        }
      };
      current.onicecandidate = (e) => {
        if (pc === current && e.candidate)
          s.emit("signal", { epoch, candidate: e.candidate });
      };
      current.onconnectionstatechange = () => {
        if (pc !== current) return;
        if (current.connectionState === "connected") {
          clearTimeout(retry);
          update({ status: "Connected" });
        }
        if (["failed", "disconnected"].includes(current.connectionState))
          recover();
      };
      retry = setTimeout(recover, 18000);
      if (config.role === "host") {
        await current.setLocalDescription(await current.createOffer());
        if (pc === current)
          s.emit("signal", { epoch, description: current.localDescription });
      }
    } catch {
      recover();
    }
  });
  s.on("signal", async (data) => {
    const current = pc;
    if (!current || epoch !== data.epoch) return;
    try {
      if (data.candidate) {
        if (!current.remoteDescription) queue.push(data.candidate);
        else await current.addIceCandidate(data.candidate);
        return;
      }
      if (
        data.description?.type !== (config.role === "host" ? "answer" : "offer")
      )
        return;
      await current.setRemoteDescription(data.description);
      if (pc !== current) return;
      for (const c of queue.splice(0)) await current.addIceCandidate(c);
      if (config.role === "guest") {
        await current.setLocalDescription(await current.createAnswer());
        if (pc === current)
          s.emit("signal", { epoch, description: current.localDescription });
      }
    } catch {
      if (pc === current) recover();
    }
  });
  return {
    socket: s,
    stop() {
      disposed = true;
      s.removeAllListeners();
      s.disconnect();
      reset();
    },
  };
}
