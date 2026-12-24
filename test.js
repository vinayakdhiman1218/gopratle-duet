import { io } from "socket.io-client";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
const db = await MongoMemoryServer.create({
  instance: { args: ["--nounixsocket"] },
});
const url = "http://localhost:3499";
const server = spawn(process.execPath, ["server.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    MONGODB_URI: db.getUri(),
    PUBLIC_ORIGIN: "",
    RENDER_EXTERNAL_URL: url,
    PORT: "3499",
  },
});
let browser;
try {
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(url + "/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const request = async (body) =>
    fetch(url + "/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await request({ name: " " })).status, 400);
  const { invite } = await (await request({ name: "Host" })).json();
  assert.deepEqual(
    (await Promise.all(["A", "B"].map((name) => request({ invite, name }))))
      .map((r) => r.status)
      .sort(),
    [200, 409],
  );
  assert.equal(
    (
      await fetch(url + "/api/history", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invite, key: "a".repeat(43) }),
      })
    ).status,
    403,
  );
  console.log("PASS validation, concurrent join, history authorization");
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: [
      ...(process.env.DUET_LOCAL_ICE
        ? [
            "--allow-loopback-in-peer-connection",
            "--disable-features=WebRtcHideLocalIpsWithMdns",
          ]
        : []),
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const page = async () => {
    const p = await browser.newPage();
    await p.context().grantPermissions(["camera", "microphone"]);
    p.setDefaultTimeout(35000);
    p.on("pageerror", (e) => console.log(e.message));
    return p;
  };
  const a = await page(),
    b = await page(),
    c = await page();
  await a.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      window.qaShareAudioRequested = !!options.audio;
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 540;
      const ctx = canvas.getContext("2d");
      let n = 0;
      const draw = () => {
        ctx.fillStyle = n++ % 2 ? "#f2ce76" : "#2b608e";
        ctx.fillRect(0, 0, 960, 540);
      };
      draw();
      const timer = setInterval(draw, 50),
        stream = canvas.captureStream(20),
        t = stream.getVideoTracks()[0];
      const orig = t.stop.bind(t);
      t.stop = () => {
        clearInterval(timer);
        orig();
      };
      if (options.audio && !window.qaVideoOnly) {
        const mockAudio = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        const audio = mockAudio.getAudioTracks()[0];
        window.qaScreenSound = audio;
        stream.addTrack(audio);
      }
      return stream;
    };
  });
  await b.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    window.qaPeers = [];
    window.RTCPeerConnection = class extends Original {
      constructor(...args) {
        super(...args);
        window.qaPeers.push(this);
      }
    };
  });
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const enter = async (p, link, name) => {
    if (p.url() === link) await p.reload();
    else await p.goto(link);
    await p.getByLabel("Your name").fill(name);
    await click(p, "Join meeting");
    await click(p, link === url ? "Create room" : "Join room");
  };
  const connected = (p) =>
    p.waitForFunction(() => {
      const v = document.querySelector("video");
      return (
        v?.videoWidth > 0 &&
        v.srcObject?.getAudioTracks().length === 1 &&
        document.body.innerText.includes("Connected")
      );
    });
  await c.goto(url);
  await c.setViewportSize({ width: 390, height: 844 });
  await click(c, "How it works");
  await c.getByRole("dialog").waitFor();
  await click(c, "Close");
  assert.equal(await c.getByRole("group", { name: "Wallpaper" }).count(), 0);
  const first = await c.locator(".wall.visible").getAttribute("class");
  await c.waitForFunction(
    (before) => document.querySelector(".wall.visible")?.className !== before,
    first,
  );
  assert.equal(await c.locator(".wall.visible").count(), 1);
  assert(await c.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click(c, "Audio");
  await c.getByText(/Microphone only/).waitFor();
  assert.equal(
    await c.getByRole("button", { name: "Chat", exact: true }).count(),
    0,
  );
  await c.getByLabel("Your name").fill("Preview QA");
  await click(c, "Video");
  await click(c, "Join meeting");
  await c.waitForFunction(
    () =>
      document.querySelector('video[aria-label="Camera preview"]')?.videoWidth >
      0,
  );
  assert(!c.url().includes("#"));
  await c.getByLabel("Camera device").waitFor();
  await c.getByLabel("Microphone device").waitFor();
  await c.getByRole("combobox", { name: "Video effect" }).click();
  await c.getByRole("option", { name: "Warm light" }).click();
  await c.waitForFunction(
    () =>
      !document.querySelector('[role=combobox][aria-label="Video effect"]')
        ?.disabled,
  );
  assert.match(
    await c.getByRole("combobox", { name: "Video effect" }).innerText(),
    /Warm light/,
  );
  await c.evaluate(
    () =>
      (window.previewTestTracks = document
        .querySelector('video[aria-label="Camera preview"]')
        .srcObject.getTracks()),
  );
  await click(c, "Back");
  assert(
    await c.evaluate(() =>
      window.previewTestTracks.every((t) => t.readyState === "ended"),
    ),
  );
  console.log(
    "PASS pre-join preview, device selection, effect and cancellation cleanup",
  );
  console.log(
    "PASS mobile layout, guide, automatic wallpaper rotation and device choices",
  );
  await enter(a, url, "Alex");
  await a.getByText("Copy invite").waitFor();
  await a
    .context()
    .grantPermissions([
      "clipboard-read",
      "clipboard-write",
      "camera",
      "microphone",
    ]);
  await click(a, "Copy invite");
  const link = await a.evaluate(() => navigator.clipboard.readText());
  assert.equal(link, a.url());
  let transport;
  await b.routeWebSocket("**/socket.io/**", (ws) => {
    transport = ws;
    ws.connectToServer();
  });
  await enter(b, link, "Riya");
  await Promise.all([connected(a), connected(b)]);
  await click(a, "Mic on");
  await click(a, "Camera on");
  assert.deepEqual(
    await a
      .locator("video")
      .last()
      .evaluate((v) => v.srcObject.getTracks().map((t) => t.enabled)),
    [false, false],
  );
  await click(a, "Mic off");
  await click(a, "Camera off");
  await click(a, "Reactions");
  await a.getByRole("button", { name: "Thumbs up", exact: true }).click();
  await b.locator(".floatingReaction").filter({ hasText: "👍" }).waitFor();
  console.log("PASS ephemeral reactions delivered to remote peer");
  await click(a, "Mic on"); // mute microphone; shared sound must remain independent
  await click(a, "Share screen");
  await a
    .getByRole("button", { name: "Shared audio on", exact: true })
    .waitFor();
  assert(
    await a.evaluate(
      () => window.qaShareAudioRequested && window.qaScreenSound.enabled,
    ),
  );
  await a.getByRole("button", { name: "Mic off", exact: true }).waitFor();
  await b.getByText(/Sharing screen/).waitFor();
  await b.waitForFunction(
    () =>
      document.querySelector(".screenParticipant video")?.videoWidth === 960,
  );
  await b.waitForFunction(async () => {
    const pc = window.qaPeers.find((p) => p.connectionState === "connected");
    if (!pc) return false;
    const stats = await pc.getStats();
    return [...stats.values()].some(
      (x) =>
        x.type === "inbound-rtp" &&
        x.kind === "audio" &&
        (x.totalAudioEnergy || 0) > 0.00001,
    );
  });
  await click(a, "Shared audio on");
  assert(await a.evaluate(() => !window.qaScreenSound.enabled));
  await click(a, "Mic off");
  await a.getByRole("button", { name: "Mic on", exact: true }).waitFor();
  await click(a, "Shared audio off");
  assert(await a.evaluate(() => window.qaScreenSound.enabled));
  await click(a, "Stop sharing");
  assert.equal(
    await a.evaluate(() => window.qaScreenSound.readyState),
    "ended",
  );
  await b.waitForFunction(
    () =>
      !document.querySelector(".screenParticipant") &&
      document.querySelector(".participant video")?.videoWidth > 0 &&
      document
        .querySelector("[role=status]")
        ?.textContent.includes("Connected"),
  );
  console.log(
    "PASS synthetic display video/audio energy, independent mute, camera/mic restored",
  );
  await a.evaluate(() => (window.qaVideoOnly = true));
  await click(a, "Share screen");
  await a.getByText(/This share has no audio/).waitFor();
  assert.equal(
    await a
      .getByRole("button", { name: "Shared audio on", exact: true })
      .count(),
    0,
  );
  await click(a, "Stop sharing");
  await connected(b);
  console.log("PASS no audio capture browser fallback");
  await enter(c, link, "Third");
  await c.getByText("Waiting for host approval").waitFor();
  assert.equal(await c.getByRole("heading", { name: "Room chat" }).count(), 0);
  await a.getByRole("button", { name: "Decline Third" }).click();
  await c.getByText(/host declined/).waitFor();
  console.log(
    "PASS invite copy, bidirectional video + audio tracks, device toggles, full room",
  );
  await a.getByLabel("Message", { exact: true }).fill("Hello there");
  await click(a, "Send");
  await b.getByText("Hello there").waitFor();
  await b.reload();
  await click(b, "Join meeting");
  await click(b, "Rejoin room");
  await b.getByText("Hello there").waitFor();
  await connected(b);
  await transport.close();
  await b.getByText("Reconnecting…").waitFor();
  await connected(b);
  console.log("PASS forced signaling disconnect and recovery");
  await click(b, "Leave");
  await a.getByText(/Waiting for/).waitFor();
  await b.reload();
  await click(b, "Join meeting");
  await click(b, "Rejoin room");
  await connected(b);
  a.on("dialog", (d) => d.accept());
  await click(a, "End for all");
  await b.getByText("Meeting ended.").waitFor();
  await enter(c, link, "Later");
  await c.getByText(/invite invalid/).waitFor();
  console.log("PASS chat restore, leave/rejoin, host end, expired link");
  await c.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw Error("denied");
    };
  });
  await enter(c, url, "Denied");
  await c.getByText(/Check permissions/).waitFor();
  console.log("PASS permission denial");
  const audioHost = await page(),
    audioGuest = await page();
  for (const [p, link, name, action] of [
    [audioHost, url, "Audio host", "Create room"],
  ]) {
    await p.goto(link);
    await click(p, "Audio");
    await p.getByLabel("Your name").fill(name);
    await click(p, "Join meeting");
    await click(p, action);
  }
  await audioHost.getByText("Copy invite").waitFor();
  await audioGuest.goto(audioHost.url());
  await click(audioGuest, "Audio");
  await audioGuest.getByLabel("Your name").fill("Audio guest");
  await click(audioGuest, "Join meeting");
  await click(audioGuest, "Join room");
  for (const p of [audioHost, audioGuest])
    await p.waitForFunction(
      () =>
        document
          .querySelector("[role=status]")
          ?.textContent.includes("Connected") &&
        document
          .querySelector(".participant video")
          ?.srcObject?.getAudioTracks().length === 1,
    );
  await click(audioHost, "Camera off");
  await audioGuest.waitForFunction(
    () =>
      document.querySelector(".participant video")?.videoWidth > 0 &&
      document
        .querySelector("[role=status]")
        ?.textContent.includes("Connected"),
  );
  assert(
    await audioHost
      .locator('video[aria-label="You"]')
      .evaluate((v) => v.srcObject.getVideoTracks().length === 1),
  );
  console.log("PASS audio-call camera upgrade and remote video");
  const newGuest = await page();
  await enter(newGuest, audioHost.url(), "Extra guest");
  await newGuest.getByText("Waiting for host approval").waitFor();
  assert.equal(
    await newGuest.getByRole("heading", { name: "Room chat" }).count(),
    0,
  );
  await audioHost.getByRole("button", { name: "Accept Extra guest" }).click();
  await newGuest.getByRole("heading", { name: "Room chat" }).waitFor();
  for (const p of [audioHost, audioGuest, newGuest])
    await p.getByText(/3 \/ 20/).waitFor();
  console.log("PASS host-approved third participant upgrades to group call");
  audioHost.on("dialog", (d) => d.accept());
  await click(audioHost, "End for all");
  await audioGuest.getByText("Meeting ended.").waitFor();
  const members = await Promise.all([page(), page(), page(), page()]);
  const [host, second, third, fourth] = members;
  await host.goto(url);
  await host.getByLabel("Group call", { exact: false }).check();
  await host.getByLabel("Your name").fill("Sam");
  await click(host, "Join meeting");
  await click(host, "Create room");
  await host.getByText("Copy invite").waitFor();
  const groupLink = host.url();
  await Promise.all(
    members
      .slice(1)
      .map((p, i) => enter(p, groupLink, ["Mia", "Leo", "Zoe"][i])),
  );
  const mesh = (p, count) =>
    p.waitForFunction((n) => {
      const videos = [...document.querySelectorAll(".participant video")];
      return (
        videos.length === n &&
        videos.every(
          (v) => v.videoWidth > 0 && v.srcObject.getAudioTracks().length === 1,
        )
      );
    }, count);
  await Promise.all(members.map((p) => mesh(p, 3)));
  await third.getByLabel("Message", { exact: true }).fill("Hi everyone!");
  await click(third, "Send");
  await Promise.all(members.map((p) => p.getByText("Hi everyone!").waitFor()));
  await click(second, "Leave");
  await mesh(fourth, 2);
  await second.reload();
  await click(second, "Join meeting");
  await click(second, "Rejoin room");
  await Promise.all(members.map((p) => mesh(p, 3)));
  const groupInvite = groupLink.split("#")[1];
  const audience = await Promise.all(
    Array.from({ length: 16 }, async (_, i) => {
      const res = await request({ invite: groupInvite, name: "Member " + i });
      assert.equal(res.status, 200);
      const socket = io(url, {
        auth: { ...(await res.json()), chatOnly: true },
        extraHeaders: { Origin: url },
        transports: ["websocket"],
        reconnection: false,
      });
      await new Promise((resolve, reject) => {
        socket.once("ready", resolve);
        socket.once("connect_error", reject);
      });
      return socket;
    }),
  );
  await Promise.all(members.map((p) => p.getByText(/20 \/ 20/).waitFor()));
  assert.equal(
    (await request({ invite: groupInvite, name: "Extra" })).status,
    409,
  );
  await audience[15].timeout(5000).emitWithAck("chat", "Twenty here");
  await host.getByText("Twenty here").waitFor();
  await host.setViewportSize({ width: 390, height: 844 });
  assert(
    await host.evaluate(
      () =>
        document.body.scrollWidth <= innerWidth &&
        [...document.querySelectorAll(".participant")].every(
          (el) => el.offsetHeight > 45,
        ),
    ),
  );
  await host.setViewportSize({ width: 1280, height: 720 });
  for (const s of audience) s.disconnect();
  console.log(
    "PASS 20 active seats (4 media + 16 chat), message from seat 20, mobile grid, seat 21 refused",
  );
  host.on("dialog", (d) => d.accept());
  await click(host, "End for all");
  await Promise.all(
    members.slice(1).map((p) => p.getByText("Meeting ended.").waitFor()),
  );
  console.log(
    "PASS four-way video and audio tracks, capacity, group chat, leave/rejoin and end",
  );
} finally {
  await browser?.close();
  server.kill();
  await db.stop();
}
