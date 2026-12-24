import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createServer } from "node:http";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { MongoClient } from "mongodb";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";

const env = process.env,
  local = process.argv.includes("--local");
let uri = env.MONGODB_URI;
if (local) {
  const { MongoMemoryServer } = await import("mongodb-memory-server-core");
  mkdirSync(".data", { recursive: true });
  const mongo = await MongoMemoryServer.create({
    instance: { dbPath: process.cwd() + "/.data" },
  });
  uri = mongo.getUri();
}
const publicOrigin = env.PUBLIC_ORIGIN || env.RENDER_EXTERNAL_URL;
if (!uri || (!local && !publicOrigin))
  throw Error("Configure MongoDB and PUBLIC_ORIGIN or use npm run local");
const db = (
  await new MongoClient(uri, { serverSelectionTimeoutMS: 5000 }).connect()
).db("gopratle_duet");
const rooms = db.collection("meetings"),
  messages = db.collection("messages");
for (const c of [rooms, messages])
  await c.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
await messages.createIndex({ room: 1, _id: -1 });
const app = express(),
  server = createServer(app);
const origin = local ? "http://localhost:" + (env.PORT || 3000) : publicOrigin;
const io = new Server(server, {
  maxHttpBufferSize: 32768,
  allowRequest: (req, cb) => {\n    const requestOrigin = req.headers.origin;\n    cb(null, !requestOrigin || requestOrigin === origin);\n  },
});
if (env.RENDER) app.set("trust proxy", 1);
app.use(
  helmet({
    strictTransportSecurity: !local,
    contentSecurityPolicy: {
      directives: {
        connectSrc: ["'self'", origin.replace(/^http/, "ws")],
        upgradeInsecureRequests: local ? null : [],
      },
    },
  }),
);
const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
app.use(express.static(publicDir));
app.get("/", (req, res) => res.sendFile("index.html", { root: publicDir }));
app.get("/health", async (req, res) => {
  await db.command({ ping: 1 });
  res.send("ok");
});
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 80,
    message: { error: "Slow down and try again shortly." },
  }),
  express.json({ limit: "4kb" }),
  (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  },
);
const token = () => randomBytes(32).toString("base64url");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const valid = (s) => typeof s === "string" && /^[\w-]{43}$/.test(s);
const active = (id) => ({
  _id: id,
  ended: false,
  expires: { $gt: new Date() },
});
const fail = (res, error, status = 400) => res.status(status).json({ error });
const groupSize = 20;
const guests = Array.from({ length: groupSize - 1 }, (_, i) =>
  i === 0 ? "guest" : "guest" + (i + 1),
);
app.post("/api/rooms", async (req, res) => {
  const { invite, name, group } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.length > 32)
    return fail(res, "Enter a name up to 32 characters.");
  const key = token(),
    person = { name: name.trim(), digest: hash(key), joined: new Date() };
  if (invite === undefined) {
    const link = token();
    await rooms.insertOne({
      _id: hash(link),
      host: person,
      group: group === true,
      ended: false,
      expires: new Date(Date.now() + 86400000),
    });
    return res.status(201).json({ invite: link, key });
  }
  if (!valid(invite)) return fail(res, "Invalid invite.");
  const id = hash(invite);
  // Claim each seat atomically. A join request cannot enlarge the room.
  let result;
  for (const role of guests) {
    result = await rooms.updateOne(
      {
        ...active(id),
        ...(role === "guest" ? {} : { group: true }),
        [role]: { $exists: false },
      },
      { $set: { [role]: person } },
    );
    if (result.matchedCount) break;
  }
  if (!result.matchedCount)
    return fail(
      res,
      (await rooms.findOne(active(id)))
        ? "Room full. All seats are taken."
        : "Meeting ended or invite invalid.",
      409,
    );
  res.json({ invite, key });
});
async function authenticate({ invite, key } = {}) {
  if (!valid(invite) || !valid(key)) return;
  const room = await rooms.findOne(active(hash(invite)));
  const role = ["host", ...guests].find((r) => room?.[r]?.digest === hash(key));
  if (role) return { room, role };
}
app.post("/api/history", async (req, res) => {
  const auth = await authenticate(req.body || {});
  if (!auth) return fail(res, "Meeting ended or access expired.", 403);
  res.json(
    (
      await messages
        .find({ room: auth.room._id }, { projection: { room: 0, expires: 0 } })
        .sort({ _id: -1 })
        .limit(100)
        .toArray()
    ).reverse(),
  );
});
app.use((err, req, res, next) =>
  fail(
    res,
    err.status ? "Invalid request." : "Service unavailable. Retry shortly.",
    err.status || 503,
  ),
);
io.use(async (s, next) => {
  try {
    const auth = await authenticate(s.handshake.auth);
    if (!auth) return next(Error("Meeting ended or access expired."));
    s.data = auth;
    s.data.chatOnly = auth.room.group && s.handshake.auth.chatOnly === true;
    next();
  } catch {
    next(Error("Database unavailable."));
  }
});
const peers = new Map();
function pair(a, b) {
  const epoch = token();
  for (const [s, other] of [
    [a, b],
    [b, a],
  ]) {
    const role = other.data.role;
    s.data.links.set(role, epoch);
    s.emit("peer", {
      role,
      epoch,
      name: other.data.room[role].name,
      offer: s === a,
      chatOnly: s.data.chatOnly || other.data.chatOnly,
      camera: other.handshake.auth.camera === true,
    });
  }
}
io.on("connection", (s) => {
  const { room, role } = s.data,
    id = room._id;
  const previous = peers.get(id)?.get(role);
  previous?.emit("closed", "Opened in another tab.");
  previous?.disconnect();
  if (!peers.has(id)) peers.set(id, new Map());
  const seats = peers.get(id);
  seats.set(role, s);
  s.join(id);
  const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  if (env.TURN_SECRET && env.TURN_URL) {
    const username = Math.floor(room.expires.getTime() / 1000) + ":" + s.id;
    iceServers.push({
      urls: env.TURN_URL,
      username,
      credential: createHmac("sha1", env.TURN_SECRET)
        .update(username)
        .digest("base64"),
    });
  }
  s.data.links = new Map();
  s.emit("ready", {
    role,
    iceServers,
    group: !!room.group,
    capacity: room.group ? groupSize : 2,
  });
  for (const other of seats.values()) if (other !== s) pair(other, s);
  const timer = setTimeout(() => {
    s.emit("closed", "Meeting expired.");
    s.disconnect();
  }, room.expires - Date.now());
  s.on("disconnect", () => {
    clearTimeout(timer);
    seats.delete(role);
    if (!seats.size) peers.delete(id);
    else
      for (const other of seats.values()) {
        other.data.links.delete(role);
        other.emit("gone", role);
      }
  });
  let count = 0,
    start = Date.now();
  const lastRetry = new Map();
  s.use((packet, next) => {
    if (Date.now() - start > 10000) {
      count = 0;
      start = Date.now();
    }
    if (++count > (room.group ? 450 : 150)) return s.disconnect();
    next();
  });
  s.on("signal", (data) => {
    if (data?.epoch && s.data.links.get(data.to) === data.epoch)
      seats.get(data.to)?.emit("signal", { ...data, from: role });
  });
  s.on("retry", (target) => {
    for (const [seat, other] of seats) {
      if (other === s || (target && target !== seat)) continue;
      if (Date.now() - (lastRetry.get(seat) || 0) < 3000) continue;
      lastRetry.set(seat, Date.now());
      pair(other, s);
    }
  });
  let sent = 0;
  s.on("chat", async (text, ack) => {
    if (typeof ack !== "function") return;
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 1000 ||
      Date.now() - sent < 300
    )
      return ack(false);
    sent = Date.now();
    const msg = {
      role,
      name: room[role].name,
      text: text.trim(),
      at: new Date(),
    };
    try {
      const { insertedId } = await messages.insertOne({
        ...msg,
        room: id,
        expires: room.expires,
      });
      io.to(id).emit("message", { ...msg, _id: insertedId });
      ack(true);
    } catch {
      ack(false);
    }
  });
  s.on("end", async () => {
    if (role !== "host") return;
    try {
      await rooms.updateOne({ _id: id }, { $set: { ended: true } });
      io.to(id).emit("closed", "Meeting ended.");
      io.in(id).disconnectSockets(true);
    } catch {
      s.emit("notice", "Could not end meeting. Try again.");
    }
  });
});
// Vercel uses the exported Express app as its HTTP function. Local and Render
// still use the Node listener for Socket.IO and the same-origin server.
export { app, server };
export default server;
if (!process.env.VERCEL) {
  server.listen(env.PORT || 3000, local ? "127.0.0.1" : "0.0.0.0", () =>
    console.log("Duet listening at " + origin),
  );
}
