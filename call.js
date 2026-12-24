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
export function connect(auth, stream, update, append, close, reaction) {
  let sharing = false;
  const mediaAuth = () => ({
    ...auth,
    chatOnly: stream.getTracks().length === 0,
    camera: stream.getVideoTracks().some((t) => t.readyState === "live"),
    screen: sharing,
  });
  const s = io({
    auth: mediaAuth(),
    transports: ["websocket"],
  });
  let config;
  const links = new Map();
  function show() {
    const tiles = [...links.values()].map((x) => x.tile);
    const status = !tiles.length
      ? "Waiting for others"
      : tiles.every((t) => t.connected)
        ? "Connected"
        : "Connecting…";
    update({
      tiles,
      status,
      peer: config.group
        ? tiles.length + 1 + " / " + config.capacity
        : tiles[0]?.name,
    });
  }
  function drop(role) {
    links.get(role)?.stop();
    links.delete(role);
  }
  function reset() {
    for (const role of links.keys()) drop(role);
  }
  s.on("gone", (role) => {
    drop(role);
    show();
  });
  s.on("ready", (info) => {
    config = info;
    update({ role: info.role, group: info.group, online: true, error: "" });
    show();
    post("history", auth)
      .then(append)
      .catch(() =>
        update({ error: "History unavailable. Reconnect to retry." }),
      );
  });
  s.on("message", (msg) => append([msg]));
  s.on("reaction", (event) => reaction?.(event));
  s.on("closed", close);
  s.on("notice", (error) => update({ error }));
  s.on("disconnect", (reason) => {
    reset();
    update({ tiles: [], online: false, status: "Reconnecting…", peer: "" });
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
  s.on("peer", (data) => {
    drop(data.role);
    const link = makeLink(data);
    links.set(data.role, link);
    show();
    link.start();
  });
  s.on("signal", (data) => links.get(data.from)?.signal(data));
  function makeLink({ role, name, epoch, offer, chatOnly, camera, screen }) {
    let pc, retry, queue;
    const tile = {
      role,
      name,
      camera: camera && !chatOnly,
      screen: screen === true,
      stream: new MediaStream(),
      connected: false,
    };
    function stop() {
      clearTimeout(retry);
      pc?.close();
      pc = null;
    }
    function recover() {
      if (!pc) return;
      tile.connected = false;
      show();
      clearTimeout(retry);
      retry = setTimeout(() => s.connected && s.emit("retry", role), 4000);
    }
    async function start() {
      if (chatOnly) {
        tile.connected = true;
        show();
        return;
      }
      if (!window.RTCPeerConnection)
        return update({ status: "Chat only · WebRTC unavailable" });
      try {
        const current = (pc = new RTCPeerConnection({
          iceServers: config.iceServers,
        }));
        queue = [];
        for (const kind of ["audio", "video"]) {
          const track = stream.getTracks().find((t) => t.kind === kind);
          if (!offer) {
            if (track) current.addTrack(track, stream);
            continue;
          }
          current.addTransceiver(track || kind, {
            direction: track ? "sendrecv" : "recvonly",
            streams: [stream],
          });
        }
        const inbound = tile.stream;
        current.ontrack = (e) => {
          if (pc === current) {
            inbound.addTrack(e.track);
            show();
          }
        };
        current.onicecandidate = (e) => {
          if (pc === current && e.candidate)
            s.emit("signal", { to: role, epoch, candidate: e.candidate });
        };
        current.onconnectionstatechange = () => {
          if (pc !== current) return;
          if (current.connectionState === "connected") {
            clearTimeout(retry);
            tile.connected = true;
            // Bound each outbound copy in a group mesh.
            if (config.group && !sharing)
              for (const sender of current.getSenders()) {
                if (sender.track?.kind !== "video") continue;
                const params = sender.getParameters();
                if (!params.encodings?.length) continue;
                for (const encoding of params.encodings) {
                  encoding.maxBitrate = 180000;
                  encoding.maxFramerate = 12;
                  encoding.scaleResolutionDownBy = Math.max(
                    1,
                    (sender.track.getSettings().width || 320) / 320,
                  );
                }
                sender.setParameters(params).catch(() => {
                  /* Browser uses its own congestion control. */
                });
              }
            show();
          }
          if (["failed", "disconnected"].includes(current.connectionState))
            recover();
        };
        retry = setTimeout(recover, 18000);
        if (offer) {
          await current.setLocalDescription(await current.createOffer());
          if (pc === current)
            s.emit("signal", {
              to: role,
              epoch,
              description: current.localDescription,
            });
        }
      } catch {
        recover();
      }
    }
    async function signal(data) {
      const current = pc;
      if (!current || epoch !== data.epoch) return;
      try {
        if (data.candidate) {
          if (!current.remoteDescription) queue.push(data.candidate);
          else await current.addIceCandidate(data.candidate);
          return;
        }
        if (data.description?.type !== (offer ? "answer" : "offer")) return;
        await current.setRemoteDescription(data.description);
        if (pc !== current) return;
        for (const c of queue.splice(0)) await current.addIceCandidate(c);
        if (!offer) {
          await current.setLocalDescription(await current.createAnswer());
          if (pc === current)
            s.emit("signal", {
              to: role,
              epoch,
              description: current.localDescription,
            });
        }
      } catch {
        if (pc === current) recover();
      }
    }
    return { start, signal, stop, tile };
  }
  return {
    socket: s,
    refreshMedia(options = {}) {
      if (disposed) return;
      if (typeof options.sharing === "boolean") sharing = options.sharing;
      s.auth = mediaAuth();
      reset();
      update({ tiles: [], online: false, status: "Reconnecting…", peer: "" });
      s.disconnect().connect();
    },
    stop() {
      disposed = true;
      s.removeAllListeners();
      s.disconnect();
      reset();
    },
  };
}
