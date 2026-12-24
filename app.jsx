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
  MonitorUp,
  MonitorOff,
  Smile,
  Volume2,
  VolumeX,
} from "lucide-react";
import { connect, post } from "./call";
import { effectTrack, videoEffects, mixShareAudio } from "./media";
import GlassSelect from "./GlassSelect";
const reactionsList = [
  ["👍", "Thumbs up"],
  ["❤️", "Heart"],
  ["👏", "Clap"],
  ["😂", "Laugh"],
  ["🎉", "Celebrate"],
  ["😮", "Surprised"],
  ["👎", "Thumbs down"],
];
// Pasting a room link into an open lobby changes only the fragment.
window.addEventListener("hashchange", () => location.reload());
const invite = location.hash.slice(1);
// Only measure public lobby visits. Never include room fragments or query tokens.
if (
  location.hostname.endsWith(".vercel.app") &&
  !location.hash &&
  !location.search &&
  location.pathname === "/"
) {
  inject({
    beforeSend(event) {
      if (
        event.type !== "pageview" ||
        location.hash ||
        location.search ||
        location.pathname !== "/"
      )
        return null;
      const url = new URL(event.url, location.origin);
      if (
        url.origin !== location.origin ||
        url.pathname !== "/" ||
        url.hash ||
        url.search
      )
        return null;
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
    media = useRef(),
    previewVideo = useRef(),
    rawCamera = useRef(),
    effectCleanup = useRef(),
    generation = useRef(0),
    screenTrack = useRef(null),
    cameraBeforeShare = useRef(null),
    micBeforeShare = useRef(null),
    screenAudioTrack = useRef(null),
    audioMixer = useRef(null),
    reactionTimers = useRef(new Set());
  const [preview, setPreview] = useState(false);
  const [devices, setDevices] = useState([]);
  const [choices, setChoices] = useState({ audio: "", video: "" });
  const [effect, setEffect] = useState("none");
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [waiting, setWaiting] = useState(null);
  const [joinRequests, setJoinRequests] = useState([]);
  const [deciding, setDeciding] = useState("");
  const [sharing, setSharing] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [screenSound, setScreenSound] = useState("none");
  const [videoOnlyFallback, setVideoOnlyFallback] = useState(false);
  const [reactionOpen, setReactionOpen] = useState(false);
  const [reactions, setReactions] = useState([]);
  function stopDevices() {
    generation.current++;
    if (screenTrack.current) {
      screenTrack.current.onended = null;
      screenTrack.current.stop();
      screenTrack.current = null;
    }
    screenAudioTrack.current?.stop();
    screenAudioTrack.current = null;
    micBeforeShare.current?.stop();
    micBeforeShare.current = null;
    audioMixer.current?.stop();
    audioMixer.current = null;
    cameraBeforeShare.current?.track?.stop();
    cameraBeforeShare.current = null;
    effectCleanup.current?.();
    effectCleanup.current = null;
    rawCamera.current?.stop();
    rawCamera.current = null;
    media.current?.getTracks().forEach((t) => t.stop());
  }
  function stop() {
    session.current?.stop();
    for (const t of reactionTimers.current) clearTimeout(t);
    reactionTimers.current.clear();
    stopDevices();
  }
  async function refreshDevices() {
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices());
    } catch {
      setDevices([]);
    }
  }
  function trackOf(kind) {
    return media.current?.getTracks().find((t) => t.kind === kind);
  }
  function micTrack() {
    return audioMixer.current ? micBeforeShare.current : trackOf("audio");
  }
  function active(kind) {
    const t = kind === "audio" ? micTrack() : trackOf(kind);
    return !!(t?.enabled && t.readyState === "live");
  }
  function updatePreview() {
    if (previewVideo.current) previewVideo.current.srcObject = media.current;
    if (local.current) local.current.srcObject = media.current;
    update({});
  }
  async function acquire(kind, id = "", requestedEffect = effect) {
    const version = generation.current;
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error(
        "Camera and microphone require a secure, supported browser.",
      );
    const source = await navigator.mediaDevices.getUserMedia({
      [kind]: id ? { deviceId: { exact: id } } : true,
    });
    const raw = source.getTracks()[0];
    if (!raw || version !== generation.current) {
      source.getTracks().forEach((t) => t.stop());
      return false;
    }
    let processed = { track: raw, stop() {} };
    try {
      if (kind === "video") processed = await effectTrack(raw, requestedEffect);
    } catch (err) {
      raw.stop();
      throw err;
    }
    if (version !== generation.current) {
      processed.stop();
      raw.stop();
      return false;
    }
    const previous = trackOf(kind);
    if (previous) {
      media.current.removeTrack(previous);
      previous.stop();
    }
    if (kind === "video") {
      effectCleanup.current?.();
      rawCamera.current?.stop();
      rawCamera.current = raw;
      effectCleanup.current = processed.stop;
    }
    const track = processed.track;
    media.current.addTrack(track);
    raw.onended = () => {
      track.stop();
      setDeviceWarning("Device disconnected. Select another device to retry.");
      update({ warning: "Device disconnected. Turn it on again to retry." });
    };
    setChoices((old) => ({ ...old, [kind]: raw.getSettings().deviceId || id }));
    updatePreview();
    await refreshDevices();
    return true;
  }
  async function beginPreview(e) {
    e.preventDefault();
    stopDevices();
    media.current = new MediaStream();
    setDeviceWarning("");
    setPreview(true);
    setDeviceBusy(true);
    update({ error: "" });
    const version = generation.current;
    const denied = [];
    for (const kind of mode === "Video" ? ["audio", "video"] : ["audio"]) {
      if (generation.current !== version) break;
      try {
        await acquire(kind, choices[kind], effect);
      } catch {
        denied.push(kind === "audio" ? "Microphone" : "Camera");
      }
    }
    if (generation.current === version) {
      setDeviceWarning(
        denied.length
          ? denied.join(" + ") +
              " unavailable. Check permissions and retry, or join without them."
          : "",
      );
      setDeviceBusy(false);
      refreshDevices();
    }
  }
  function cancelPreview() {
    if (waiting)
      post("admission-status", { ...waiting, cancel: true }).catch(() => {});
    setWaiting(null);
    stopDevices();
    setPreview(false);
    setDeviceBusy(false);
    setDeviceWarning("");
    update({ error: "", busy: false });
  }
  function completeJoin(credentials) {
    sessionStorage.setItem(credentials.invite, credentials.key);
    window.history.replaceState(null, "", "#" + credentials.invite);
    setWaiting(null);
    setPreview(false);
    update({ auth: credentials, busy: false, warning: deviceWarning });
  }
  useEffect(() => {
    if (!waiting) return;
    let disposed = false,
      running = false;
    async function poll() {
      if (running || disposed) return;
      running = true;
      try {
        const { status } = await post("admission-status", waiting);
        if (disposed) return;
        if (status === "accepted")
          completeJoin({ invite: waiting.invite, key: waiting.key });
        else if (status !== "pending") {
          setWaiting(null);
          update({
            busy: false,
            error:
              status === "declined"
                ? "The host declined your request."
                : "Your request expired or the meeting ended.",
          });
        }
      } catch (e) {
        if (!disposed)
          update({ error: "Could not check the request. Retrying…" });
      } finally {
        running = false;
      }
    }
    poll();
    const timer = setInterval(poll, 3500);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [waiting]);
  useEffect(() => {
    if (!auth || role !== "host") {
      setJoinRequests([]);
      return;
    }
    let disposed = false,
      running = false;
    async function poll() {
      if (running || disposed) return;
      running = true;
      try {
        const result = await post("admissions", auth);
        if (!disposed) {
          setJoinRequests(result.requests || []);
          if (result.group) update({ group: true });
        }
      } catch {
      } finally {
        running = false;
      }
    }
    poll();
    const timer = setInterval(poll, 3500);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [auth, role]);
  async function decide(requestId, decision) {
    if (deciding) return;
    setDeciding(requestId);
    try {
      const result = await post("admissions", { ...auth, requestId, decision });
      setJoinRequests((old) => old.filter((r) => r.id !== requestId));
      if (result.group) update({ group: true });
    } catch (e) {
      update({ error: e.message || "Could not decide. Try again." });
    } finally {
      setDeciding("");
    }
  }
  async function selectDevice(kind, id) {
    if (deviceBusy) return;
    setDeviceBusy(true);
    setDeviceWarning("");
    const version = generation.current;
    const wasOff = trackOf(kind) && !active(kind);
    try {
      if ((await acquire(kind, id)) && wasOff) {
        trackOf(kind).enabled = false;
        if (kind === "video" && rawCamera.current)
          rawCamera.current.enabled = false;
        updatePreview();
      }
    } catch (e) {
      setDeviceWarning(
        e.message || "Device unavailable. Try a different device.",
      );
    } finally {
      if (version === generation.current) setDeviceBusy(false);
    }
  }
  async function selectEffect(value) {
    if (deviceBusy) return;
    if (!rawCamera.current || rawCamera.current.readyState !== "live") {
      setEffect(value);
      return;
    }
    const version = generation.current,
      raw = rawCamera.current,
      previous = trackOf("video"),
      wasOn = active("video");
    setDeviceBusy(true);
    setDeviceWarning("");
    try {
      const processed = await effectTrack(raw, value);
      if (version !== generation.current) {
        processed.stop();
        return;
      }
      media.current.removeTrack(previous);
      if (previous !== raw) previous.stop();
      effectCleanup.current?.();
      effectCleanup.current = processed.stop;
      processed.track.enabled = wasOn;
      raw.enabled = wasOn;
      media.current.addTrack(processed.track);
      setEffect(value);
      updatePreview();
    } catch (e) {
      setDeviceWarning(e.message || "Effect is unavailable.");
    } finally {
      if (version === generation.current) setDeviceBusy(false);
    }
  }
  async function toggle(kind, inCall = false) {
    if (deviceBusy) return;
    const track = kind === "audio" ? micTrack() : trackOf(kind),
      enabled = active(kind);
    if (track?.readyState === "live") {
      track.enabled = !enabled;
      if (kind === "video" && rawCamera.current)
        rawCamera.current.enabled = !enabled;
      updatePreview();
      return;
    }
    setDeviceBusy(true);
    setDeviceWarning("");
    const version = generation.current;
    try {
      if (kind === "audio" && audioMixer.current) {
        const input = await navigator.mediaDevices.getUserMedia({
          audio: choices.audio ? { deviceId: { exact: choices.audio } } : true,
        });
        const mic = input.getAudioTracks()[0];
        if (version !== generation.current || !audioMixer.current) {
          input.getTracks().forEach((t) => t.stop());
          return;
        }
        micBeforeShare.current?.stop();
        micBeforeShare.current = mic;
        audioMixer.current.setMic(mic);
        updatePreview();
      } else if ((await acquire(kind, choices[kind])) && inCall)
        session.current?.refreshMedia();
    } catch (error) {
      const msg =
        (kind === "audio" ? "Microphone" : "Camera") +
        " unavailable. Check browser permissions and try again.";
      if (inCall) update({ warning: msg });
      else setDeviceWarning(msg);
    } finally {
      if (version === generation.current) setDeviceBusy(false);
    }
  }
  useEffect(() => {
    if (preview && previewVideo.current)
      previewVideo.current.srcObject = media.current;
  }, [preview]);
  useEffect(() => {
    if (!preview || !active("audio")) {
      setMicLevel(0);
      return;
    }
    let ctx, meter, interval;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const input = ctx.createMediaStreamSource(
        new MediaStream([trackOf("audio")]),
      );
      meter = ctx.createAnalyser();
      meter.fftSize = 256;
      input.connect(meter);
      const data = new Uint8Array(meter.frequencyBinCount);
      interval = setInterval(() => {
        meter.getByteFrequencyData(data);
        setMicLevel(
          Math.min(
            100,
            Math.round((data.reduce((a, b) => a + b, 0) / data.length) * 2),
          ),
        );
      }, 100);
    } catch {
      setMicLevel(0);
    }
    return () => {
      clearInterval(interval);
      ctx?.close().catch(() => {});
    };
  }, [preview, choices.audio, active("audio")]);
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
      displayReaction,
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
            wait: true,
          });
      if (credentials.pending) {
        setWaiting(credentials);
        update({ busy: false });
        return;
      }
      completeJoin(credentials);
    } catch (e) {
      update({ busy: false, error: e.message });
    }
  }
  function displayReaction(event) {
    if (!event?.id || !reactionsList.some(([emoji]) => emoji === event.emoji))
      return;
    setReactions((old) => [...old, event].slice(-8));
    const timer = setTimeout(() => {
      setReactions((old) => old.filter((x) => x.id !== event.id));
      reactionTimers.current.delete(timer);
    }, 3200);
    reactionTimers.current.add(timer);
  }
  function sendReaction(emoji) {
    if (!online) return;
    setReactionOpen(false);
    session.current?.socket.timeout(3000).emit("reaction", emoji, (err, ok) => {
      if (err || !ok)
        update({ warning: "Reaction not sent. Try again shortly." });
    });
  }
  function restoreShareAudio() {
    const mixer = audioMixer.current;
    if (mixer) {
      media.current?.removeTrack(mixer.track);
      mixer.stop();
      audioMixer.current = null;
      const mic = micBeforeShare.current;
      micBeforeShare.current = null;
      if (mic?.readyState === "live") media.current.addTrack(mic);
    }
    if (screenAudioTrack.current) {
      screenAudioTrack.current.onended = null;
      screenAudioTrack.current.stop();
      screenAudioTrack.current = null;
    }
    setScreenSound("none");
  }
  function stopSharing() {
    const screen = screenTrack.current;
    if (!screen) return;
    screen.onended = null;
    media.current.removeTrack(screen);
    screen.stop();
    screenTrack.current = null;
    const previous = cameraBeforeShare.current;
    cameraBeforeShare.current = null;
    if (previous?.track?.readyState === "live") {
      previous.track.enabled = previous.enabled;
      if (rawCamera.current) rawCamera.current.enabled = previous.enabled;
      media.current.addTrack(previous.track);
    }
    restoreShareAudio();
    setSharing(false);
    update({ warning: "" });
    updatePreview();
    session.current?.refreshMedia({ sharing: false });
  }
  function toggleScreenSound() {
    const t = screenAudioTrack.current;
    if (t?.readyState !== "live") return;
    t.enabled = !t.enabled;
    setScreenSound(t.enabled ? "on" : "off");
  }
  async function shareScreen({ withSound = true } = {}) {
    if (sharing) {
      stopSharing();
      return;
    }
    if (shareBusy || deviceBusy) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      update({
        warning:
          "Screen sharing is unavailable in this browser or on this device.",
      });
      return;
    }
    setShareBusy(true);
    setVideoOnlyFallback(false);
    update({ warning: "" });
    const version = generation.current;
    let context,
      display,
      warning = "";
    try {
      // Unlock the mixer during the user's click, before the system picker.
      if (withSound)
        try {
          context = new (window.AudioContext || window.webkitAudioContext)();
          context.resume().catch(() => {});
        } catch {}
      const constraints =
        navigator.mediaDevices.getSupportedConstraints?.() || {};
      display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: withSound
          ? constraints.restrictOwnAudio
            ? { restrictOwnAudio: true }
            : true
          : false,
        selfBrowserSurface: "exclude",
        systemAudio: withSound ? "include" : "exclude",
      });
      const screen = display.getVideoTracks()[0];
      if (!screen || version !== generation.current) {
        display.getTracks().forEach((t) => t.stop());
        context?.close().catch(() => {});
        return;
      }
      const shared = display.getAudioTracks()[0];
      if (shared && withSound) {
        try {
          if (!context) throw Error("Audio mixing unavailable");
          await Promise.race([
            context.resume(),
            new Promise((_, reject) =>
              setTimeout(
                () => reject(Error("Audio mixer did not start")),
                3500,
              ),
            ),
          ]);
          if (version !== generation.current) {
            display.getTracks().forEach((t) => t.stop());
            context.close().catch(() => {});
            return;
          }
          const mic = trackOf("audio"),
            mixer = mixShareAudio(context, shared, mic);
          micBeforeShare.current = mic;
          audioMixer.current = mixer;
          screenAudioTrack.current = shared;
          if (mic) media.current.removeTrack(mic);
          media.current.addTrack(mixer.track);
          shared.onended = () => {
            setScreenSound("unavailable");
            update({
              warning: "Shared audio ended. Your microphone is unchanged.",
            });
          };
          setScreenSound("on");
          context = null;
        } catch {
          shared.stop();
          context?.close().catch(() => {});
          setScreenSound("unavailable");
          warning =
            "Screen audio could not be mixed. Microphone audio is still available.";
        }
      } else {
        display.getAudioTracks().forEach((t) => t.stop());
        context?.close().catch(() => {});
        context = null;
        setScreenSound("unavailable");
        if (withSound)
          warning =
            "This share has no audio. Choose a Chrome/Edge tab and enable Share tab audio if the browser offers it.";
      }
      const previous = trackOf("video");
      cameraBeforeShare.current = previous
        ? { track: previous, enabled: previous.enabled }
        : null;
      if (previous) {
        media.current.removeTrack(previous);
        previous.enabled = false;
      }
      if (rawCamera.current) rawCamera.current.enabled = false;
      screen.contentHint = "detail";
      screenTrack.current = screen;
      media.current.addTrack(screen);
      screen.onended = stopSharing;
      setSharing(true);
      update({ warning });
      updatePreview();
      session.current?.refreshMedia({ sharing: true });
    } catch (e) {
      display?.getTracks().forEach((t) => t.stop());
      context?.close().catch(() => {});
      if (version === generation.current) {
        const unsupported =
          withSound &&
          (e.name === "TypeError" ||
            e.name === "NotSupportedError" ||
            e.name === "OverconstrainedError");
        setVideoOnlyFallback(unsupported);
        update({
          warning: unsupported
            ? "This browser cannot capture screen audio. Share video only or use a supported browser."
            : e.name === "NotAllowedError" || e.name === "AbortError"
              ? "Screen sharing cancelled or not permitted."
              : "Screen sharing could not start. Check browser permissions.",
        });
      }
    } finally {
      if (version === generation.current) setShareBusy(false);
    }
  }
  function control(kind, On, Off, label) {
    const enabled = active(kind);
    return (
      <button
        type="button"
        aria-pressed={enabled}
        disabled={deviceBusy || shareBusy || (sharing && kind === "video")}
        onClick={() => toggle(kind, true)}
      >
        {enabled ? <On /> : <Off />}
        {sharing && kind === "video"
          ? "Camera paused"
          : label + (enabled ? " on" : " off")}
      </button>
    );
  }
  function deviceSelect(kind, label) {
    return (
      <GlassSelect
        label={label}
        value={choices[kind]}
        disabled={deviceBusy || busy || !!waiting}
        options={[
          ["", "System default"],
          ...devices
            .filter((d) => d.kind === kind + "input" && d.deviceId)
            .map((d, i) => [d.deviceId, d.label || label + " " + (i + 1)]),
        ]}
        onChange={(id) => selectDevice(kind, id)}
      />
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
            Choose video or audio, preview your devices, then create or join the
            room.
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
                {preview ? (
                  <div className="previewPanel">
                    <div className="previewHeading">
                      <span className="previewTag">PRE-JOIN CHECK</span>
                      <button
                        type="button"
                        onClick={cancelPreview}
                        aria-label="Cancel preview"
                        disabled={busy}
                      >
                        <X />
                      </button>
                    </div>
                    <div className="previewFrame">
                      <video
                        ref={previewVideo}
                        aria-label="Camera preview"
                        muted
                        autoPlay
                        playsInline
                        className={
                          active("video")
                            ? "previewFeed"
                            : "previewFeed hiddenFeed"
                        }
                      />
                      {!active("video") && (
                        <div className="previewPlaceholder">
                          <UserRound />
                          <span>Camera is off</span>
                        </div>
                      )}
                      <div className="previewBadge">
                        {deviceBusy
                          ? "Checking devices…"
                          : "Only you can see this"}
                      </div>
                    </div>
                    <div className="previewControls">
                      <button
                        type="button"
                        disabled={deviceBusy || busy || !!waiting}
                        aria-pressed={active("audio")}
                        onClick={() => toggle("audio")}
                      >
                        {active("audio") ? <Mic /> : <MicOff />} Mic{" "}
                        {active("audio") ? "on" : "off"}
                      </button>
                      <button
                        type="button"
                        disabled={deviceBusy || busy || !!waiting}
                        aria-pressed={active("video")}
                        onClick={() => toggle("video")}
                      >
                        {active("video") ? <Video /> : <VideoOff />} Camera{" "}
                        {active("video") ? "on" : "off"}
                      </button>
                    </div>
                    <div className="micMeter" aria-label="Microphone activity">
                      <span>Mic level</span>
                      <div>
                        <i style={{ width: micLevel + "%" }} />
                      </div>
                    </div>
                    <div className="deviceGrid">
                      {deviceSelect("video", "Camera device")}
                      {deviceSelect("audio", "Microphone device")}
                    </div>
                    <GlassSelect
                      label="Video effect"
                      value={effect}
                      options={videoEffects}
                      disabled={deviceBusy || busy || !!waiting}
                      onChange={selectEffect}
                    />
                    {effect === "portrait" && (
                      <p className="hint">
                        Soft focus and vignette on the full frame. Not
                        background segmentation.
                      </p>
                    )}
                    {deviceWarning && <p role="alert">{deviceWarning}</p>}
                    {waiting ? (
                      <div className="waitingAdmission" role="status">
                        <span className="waitingPulse" />{" "}
                        <div>
                          <strong>Waiting for host approval</strong>
                          <small>
                            The two-person call is full. You will join only if
                            the host accepts.
                          </small>
                        </div>
                        <button type="button" onClick={cancelPreview}>
                          Cancel request
                        </button>
                      </div>
                    ) : (
                      <div className="previewActions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={cancelPreview}
                        >
                          Back
                        </button>
                        <button
                          className="primary"
                          type="button"
                          disabled={deviceBusy || busy}
                          onClick={enter}
                        >
                          {busy
                            ? "Joining…"
                            : resume
                              ? "Rejoin room"
                              : invite
                                ? "Join room"
                                : "Create room"}
                          <ArrowRight />
                        </button>
                      </div>
                    )}
                    <p className="hint">
                      Your devices stay on this screen until you join. No
                      recording.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={beginPreview}>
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
                      Join meeting <ArrowRight />
                    </button>
                  </form>
                )}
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
                <div
                  className={
                    "participant" + (t.screen ? " screenParticipant" : "")
                  }
                  key={t.role}
                >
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
                  <span>
                    {t.name}
                    {t.screen ? " · Sharing screen" : ""}
                  </span>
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
              <video
                aria-label="You"
                className={sharing ? "localSharing" : ""}
                ref={local}
                muted
                autoPlay
                playsInline
              />
              {sharing && (
                <div className="sharingBadge">You are sharing your screen</div>
              )}
              <div className="reactionOverlay" aria-live="polite">
                {reactions.map((event) => (
                  <div key={event.id} className="floatingReaction">
                    <span>{event.emoji}</span>
                    <small>{event.name}</small>
                  </div>
                ))}
              </div>
            </div>
            {warning && <p role="alert">{warning}</p>}
            {role === "host" && joinRequests.length > 0 && (
              <section className="admissions" aria-label="Join requests">
                <h3>
                  Join requests <span>{joinRequests.length}</span>
                </h3>
                {joinRequests.map((request) => (
                  <div className="admissionRow" key={request.id}>
                    <div>
                      <strong>{request.name}</strong>
                      <small>
                        Wants to join. Accept to allow a group call.
                      </small>
                    </div>
                    <button
                      type="button"
                      aria-label={"Decline " + request.name}
                      disabled={!!deciding}
                      onClick={() => decide(request.id, "decline")}
                    >
                      Decline
                    </button>
                    <button
                      className="primary"
                      type="button"
                      aria-label={"Accept " + request.name}
                      disabled={!!deciding}
                      onClick={() => decide(request.id, "accept")}
                    >
                      Accept
                    </button>
                  </div>
                ))}
              </section>
            )}
            <nav>
              {control("audio", Mic, MicOff, "Mic")}
              {control("video", Video, VideoOff, "Camera")}
              <button
                type="button"
                disabled={(!online && !sharing) || shareBusy || deviceBusy}
                aria-pressed={sharing}
                onClick={() => shareScreen()}
              >
                {sharing ? <MonitorOff /> : <MonitorUp />}
                {sharing ? "Stop sharing" : "Share screen"}
              </button>
              {sharing && (screenSound === "on" || screenSound === "off") && (
                <button
                  type="button"
                  aria-pressed={screenSound === "on"}
                  onClick={toggleScreenSound}
                >
                  {screenSound === "on" ? <Volume2 /> : <VolumeX />} Shared
                  audio {screenSound}
                </button>
              )}
              {!sharing && videoOnlyFallback && (
                <button
                  type="button"
                  disabled={shareBusy}
                  onClick={() => shareScreen({ withSound: false })}
                >
                  Share without audio
                </button>
              )}
              <div className="reactionControl">
                <button
                  type="button"
                  aria-label="Reactions"
                  aria-expanded={reactionOpen}
                  disabled={!online}
                  onClick={() => setReactionOpen((v) => !v)}
                >
                  <Smile /> Reactions
                </button>
                {reactionOpen && (
                  <div
                    className="reactionPicker"
                    role="group"
                    aria-label="Choose reaction"
                  >
                    {reactionsList.map(([emoji, label]) => (
                      <button
                        type="button"
                        key={emoji}
                        aria-label={label}
                        title={label}
                        onClick={() => sendReaction(emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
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
