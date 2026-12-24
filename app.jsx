import React, { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { inject } from "@vercel/analytics";
import {
  MessageCircle,
  CircleHelp,
  ShieldCheck,
  X,
  UserRound,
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
// Pasting a room link into an open lobby changes only the fragment.
window.addEventListener("hashchange", () => location.reload());
const invite = location.hash.slice(1);
// Only measure public lobby visits. Never include room fragments or query tokens.
if (location.hostname.endsWith(".vercel.app") && !location.hash && !location.search && location.pathname === "/") {
  inject({
    beforeSend(event) {
      if (event.type !== "pageview" || location.hash || location.search || location.pathname !== "/") return null;
      const url = new URL(event.url, location.origin);
      if (url.origin !== location.origin || url.pathname !== "/" || url.hash || url.search) return null;
      return { ...event, url: location.origin + "/" };
    },
  });
}
const scenes = ["lake", "dusk", "coast"];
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
        : await post("rooms", {
            group: state.group,
            name,
            invite: invite || undefined,
          });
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
  const help = useRef(null);
  const [scene, choose] = useState(() =>
    Math.floor(Math.random() * scenes.length),
  );
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) {
        // A non-zero offset keeps successive wallpapers distinct.
        choose(
          (current) =>
            (current + 1 + Math.floor(Math.random() * (scenes.length - 1))) %
            scenes.length,
        );
      }
    }, 18000);
    return () => clearInterval(timer);
  }, []);
  const [seconds, tick] = useState(0);
  useEffect(() => {
    if (!auth || status !== "Connected") {
      tick(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(
      () => tick(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [auth, status]);
  const resume = invite && sessionStorage.getItem(invite);
  return (
    <>
      {scenes.map((name, index) => (
        <div
          key={name}
          className={"wall " + name + (scene === index ? " visible" : "")}
          aria-hidden="true"
        />
      ))}
      <header>
        <strong>
          <AudioLines /> Duet
        </strong>
        {auth ? (
          <button onClick={copy}>
            <Copy />
            {state.copied ? "Copied!" : "Copy invite"}
          </button>
        ) : (
          <button onClick={() => help.current.showModal()}>
            <CircleHelp /> How it works
          </button>
        )}
      </header>
      <dialog ref={help} aria-labelledby="guide">
        <button aria-label="Close" onClick={() => help.current.close()}>
          <X />
        </button>
        <h2 id="guide">How it works</h2>
        <ol>
          <li>
            Choose video, audio or chat. Allow only the devices you want to use.
          </li>
          <li>
            Copy the invite and send it privately. Private rooms seat two. Group
            rooms seat 20, including you. Chat in a group skips incoming and
            outgoing media.
          </li>
          <li>
            Refresh in the same tab to rejoin. Leave keeps your seat. The host
            can end the room for everyone.
          </li>
        </ol>
        <p>Rooms expire after 24 hours. There’s no call recording.</p>
      </dialog>
      {auth && error && <p role="alert">{error}</p>}
      {!auth ? (
        <main>
          <div className="intro">
            <div className="kicker">
              <span />{" "}
              {invite
                ? "Duet calls"
                : state.group
                  ? "Group calls"
                  : "One-to-one calls"}
            </div>
            <h1>
              {done ||
                (invite ? (
                  "You’re invited."
                ) : (
                  <>
                    A little <br />
                    closer.
                  </>
                ))}
            </h1>
            <p>
              {done
                ? "Thanks for stopping by."
                : invite
                  ? "Choose how you’d like to join."
                  : state.group
                    ? "One link. Up to 20 people."
                    : "One link. Two people. No sign-up."}
            </p>
          </div>
          <section>
            {done ? (
              <a className="primary" href="/">
                Start again <ArrowRight />
              </a>
            ) : (
              <>
                <h2>
                  {resume
                    ? "Welcome back"
                    : invite
                      ? "Join a room"
                      : "Start a call"}
                </h2>
                {error && <p role="alert">{error}</p>}
                <form onSubmit={enter}>
                  {!invite && (
                    <label className="groupOption">
                      <input
                        type="checkbox"
                        checked={!!state.group}
                        onChange={(e) => update({ group: e.target.checked })}
                      />
                      Group call · up to 20
                    </label>
                  )}
                  {!resume && (
                    <label>
                      Your name
                      <div className="name">
                        <UserRound />
                        <input
                          required
                          maxLength="32"
                          placeholder="Enter your name"
                          value={name}
                          onChange={(e) => update({ name: e.target.value })}
                        />
                      </div>
                    </label>
                  )}
                  <div className="modes">
                    {["Video", "Audio"].map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={mode === m}
                        onClick={() => update({ mode: m })}
                      >
                        {m === "Video" ? <Video /> : <Mic />}
                        {m}
                      </button>
                    ))}
                  </div>
                  <p className="hint">
                    {mode === "Video"
                      ? "Camera and microphone"
                      : mode === "Audio"
                        ? "Microphone only"
                        : "No device access"}{" "}
                    · No recording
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
                <div className="privacy">
                  <ShieldCheck /> Chat saved for up to 24 hours
                </div>
              </>
            )}
          </section>
        </main>
      ) : (
        <article>
          <div>
            <div
              data-count={(state.tiles?.length || 0) + 1}
              className={
                state.group && state.tiles?.length
                  ? "stage gridCall" + (state.tiles.length >= 4 ? " crowd" : "")
                  : "stage"
              }
            >
              {state.tiles?.map((t) => (
                <div className="participant" key={t.role}>
                  <video
                    aria-label={t.name}
                    ref={(el) => {
                      if (el && el.srcObject !== t.stream)
                        el.srcObject = t.stream;
                      if (el && t.stream.getTracks().length && el.paused)
                        el.play().catch(() => {});
                    }}
                    autoPlay
                    playsInline
                    onClick={(e) => e.currentTarget.play().catch(() => {})}
                  />
                  {!t.camera && (
                    <strong aria-hidden="true">
                      {Array.from(t.name)[0].toUpperCase()}
                    </strong>
                  )}
                  <span>{t.name}</span>
                </div>
              ))}
              {!state.tiles?.length && (
                <div className="waiting">
                  <AudioLines />
                  <h2>Room ready</h2>
                  <p>Share your invite to start the call.</p>
                </div>
              )}
              <b role="status">
                <span />
                {peer && peer + " · "}
                {status}
                {status === "Connected" && (
                  <time>
                    {String(Math.floor(seconds / 60)).padStart(2, "0")}:
                    {String(seconds % 60).padStart(2, "0")}
                  </time>
                )}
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
                    if (confirm("End this meeting for everyone?"))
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
            <h3>
              <MessageCircle /> Room chat
            </h3>
            <div ref={history} role="log">
              {!messages.length && <p>Messages will appear here.</p>}
              {messages.map((m) => (
                <div
                  className={m.role === role ? "mine" : "theirs"}
                  key={m._id}
                >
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
