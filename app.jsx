import React, { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Copy,
  Send,
  PhoneOff,
  AudioLines,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { connect, post } from "./call";
const invite = location.hash.slice(1);
function App() {
  const [state, set] = useState({
    status: "Connecting…",
    name: "",
    mode: "Video",
    messages: [],
  });
  const update = (patch) => set((old) => ({ ...old, ...patch }));
  const {
    name,
    mode,
    auth,
    role,
    peer,
    status,
    online,
    error,
    busy,
    messages,
    done,
    warning,
  } = state;
  const local = useRef(),
    remote = useRef(),
    session = useRef(),
    history = useRef(),
    media = useRef();
  function stop() {
    session.current?.stop();
    media.current?.getTracks().forEach((t) => t.stop());
  }
  function finish(done) {
    stop();
    update({ done, auth: null });
  }
  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return stop;
  }, []);
  useEffect(() => {
    if (history.current)
      history.current.scrollTop = history.current.scrollHeight;
  }, [messages]);
  useEffect(() => {
    if (!auth) return;
    local.current.srcObject = media.current;
    session.current = connect(
      auth,
      media.current,
      remote.current,
      update,
      (rows) =>
        set((old) => {
          const all = new Map(
            [...old.messages, ...rows].map((m) => [m._id, m]),
          );
          return {
            ...old,
            messages: [...all.values()]
              .sort((a, b) => a._id.localeCompare(b._id))
              .slice(-100),
          };
        }),
      finish,
    );
  }, [auth]);
  async function enter(e) {
    e.preventDefault();
    update({ busy: true, error: "" });
    try {
      let data = invite && sessionStorage.getItem(invite);
      const credentials = data
        ? { invite, key: data }
        : await post("rooms", { name, invite: invite || undefined });
      sessionStorage.setItem(credentials.invite, credentials.key);
      window.history.replaceState(null, "", "#" + credentials.invite);
      const stream = (media.current = new MediaStream()),
        missing = [];
      for (const kind of mode === "Video"
        ? ["audio", "video"]
        : mode === "Audio"
          ? ["audio"]
          : []) {
        try {
          const device = await navigator.mediaDevices.getUserMedia({
            [kind]: true,
          });
          const track = device.getTracks()[0];
          stream.addTrack(track);
          track.onended = () =>
            update({ warning: "Device disconnected. Reload to retry." });
        } catch {
          missing.push(kind === "audio" ? "Microphone" : "Camera");
        }
      }
      update({
        auth: credentials,
        busy: false,
        warning: missing.length
          ? missing.join(" + ") +
            " unavailable. Check permissions and reload to retry. Chat still works."
          : "",
      });
    } catch (e) {
      update({ busy: false, error: e.message });
    }
  }
  function control(kind, On, Off, label) {
    const track = media.current.getTracks().find((t) => t.kind === kind);
    const enabled = track?.enabled && track.readyState === "live";
    return (
      <button
        aria-pressed={!!enabled}
        disabled={!track || track.readyState === "ended"}
        onClick={() => {
          track.enabled = !enabled;
          update({});
        }}
      >
        {enabled ? <On /> : <Off />}
        {label} {enabled ? "on" : "off"}
      </button>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      update({ copied: true });
      setTimeout(() => update({ copied: false }), 2200);
    } catch {
      update({ error: "Copy the invite from your address bar." });
    }
  }
  function send(e) {
    e.preventDefault();
    const field = e.target.elements.message,
      text = field.value;
    if (!text.trim()) return;
    session.current.socket.timeout(6000).emit("chat", text, (err, ok) => {
      if (err || !ok)
        return update({
          error: "Send unconfirmed. Check chat before retrying.",
        });
      if (field.value === text) field.value = "";
      update({ error: "" });
    });
  }
  const resume = invite && sessionStorage.getItem(invite);
  return (
    <>
      <header>
        <strong>
          <AudioLines /> duet
        </strong>
        {auth ? (
          <button onClick={copy}>
            <Copy />
            {state.copied ? "Copied!" : "Copy invite"}
          </button>
        ) : (
          <small>ONE-TO-ONE CALLS</small>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {!auth ? (
        <main>
          <section>
            <small>DUET &nbsp; / &nbsp; 01 + 01</small>
            <h1>
              {done || (invite ? "Ready to join?" : "Just the two of you.")}
            </h1>
            {done ? (
              <a href="/">Start again →</a>
            ) : (
              <form onSubmit={enter}>
                {!resume && (
                  <label>
                    Your name
                    <input
                      required
                      maxLength="32"
                      placeholder="Enter display name"
                      value={name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                )}
                <div className="modes">
                  {["Video", "Audio", "Chat"].map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => update({ mode: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <p>
                  {mode === "Video"
                    ? "Camera and microphone"
                    : mode === "Audio"
                      ? "Microphone only"
                      : "No device access"}{" "}
                  · Chat saved for up to 24 hours from creation. No recording.
                </p>
                <button className="primary" disabled={busy}>
                  {busy
                    ? "Joining…"
                    : resume
                      ? "Rejoin room"
                      : invite
                        ? "Join room"
                        : "Create room"}{" "}
                  <ArrowRight />
                </button>
              </form>
            )}
          </section>
          <div className="art" aria-hidden="true">
            <i />
            <i />
          </div>
        </main>
      ) : (
        <article>
          <div>
            <div className="stage">
              <video
                aria-label="Guest"
                ref={remote}
                autoPlay
                playsInline
                onClick={() => remote.current.play().catch(() => {})}
              />
              {!peer && (
                <h2>
                  Share your invite
                  <br />
                  to get started.
                </h2>
              )}
              <b role="status">
                {peer && peer + " · "}
                {status}
              </b>
              <video aria-label="You" ref={local} muted autoPlay playsInline />
            </div>
            {warning && <p role="alert">{warning}</p>}
            <nav>
              {control("audio", Mic, MicOff, "Mic")}
              {control("video", Video, VideoOff, "Camera")}
              <button
                title="Reconnect media"
                disabled={!online}
                onClick={() => session.current.socket.emit("retry")}
              >
                <RefreshCw />
              </button>
              <button onClick={() => finish("You left the room.")}>
                Leave
              </button>
              {role === "host" && (
                <button
                  className="end"
                  disabled={!online}
                  onClick={() => {
                    if (confirm("End this meeting for both people?"))
                      session.current.socket.emit("end");
                  }}
                >
                  <PhoneOff />
                  End for all
                </button>
              )}
            </nav>
          </div>
          <aside>
            <h3>Room chat</h3>
            <div ref={history} role="log">
              {!messages.length && <p>Messages will appear here.</p>}
              {messages.map((m) => (
                <div key={m._id}>
                  <small>
                    {m.role === role ? "You" : m.name} ·{" "}
                    {new Date(m.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                  <p>{m.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={send}>
              <input
                aria-label="Message"
                placeholder="Write a message"
                name="message"
                maxLength="1000"
              />
              <button className="primary" disabled={!online} aria-label="Send">
                <Send />
              </button>
            </form>
          </aside>
        </article>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
