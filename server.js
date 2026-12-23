import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createServer } from "node:http";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { MongoClient } from "mongodb";
import { Server } from "socket.io";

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
const origin = local
  ? "http://localhost:" + (env.PORT || 3000)
  : publicOrigin;
const io = new Server(server, {
  maxHttpBufferSize: 32768,
  allowRequest: (req, cb) => cb(null, req.headers.origin === origin),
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
app.use(express.static("public"));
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
app.post("/api/rooms", async (req, res) => {
  const { invite, name } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.length > 32)
    return fail(res, "Enter a name up to 32 characters.");
  const key = token(),
    person = { name: name.trim(), digest: hash(key), joined: new Date() };
  if (invite === undefined) {
    const link = token();
    await rooms.insertOne({
      _id: hash(link),
      host: person,
      ended: false,
      expires: new Date(Date.now() + 86400000),
    });
    return res.status(201).json({ invite: link, key });
  }
  if (!valid(invite)) return fail(res, "Invalid invite.");
  const id = hash(invite);
  const result = await rooms.updateOne(
    { ...active(id), guest: { $exists: false } },
    { $set: { guest: person } },
  );
  if (!result.matchedCount)
    return fail(
      res,
      (await rooms.findOne(active(id)))
        ? "Room full. Both seats are taken."
        : "Meeting ended or invite invalid.",
      409,
    );
  res.json({ invite, key });
});
async function authenticate({ invite, key } = {}) {
  if (!valid(invite) || !valid(key)) return;
  const room = await rooms.findOne(active(hash(invite)));
  const role = ["host", "guest"].find((r) => room?.[r]?.digest === hash(key));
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
    next();
  } catch {
    next(Error("Database unavailable."));
  }
});
const peers = new Map();
function pair(id) {
  const sockets = [...peers.get(id).values()];
  const epoch = token();
  for (const s of sockets) {
    s.data.epoch = epoch;
    const other = sockets.find((o) => o !== s);
    s.emit("peer", { epoch, name: other?.data.room[other.data.role].name });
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
  s.emit("ready", { role, iceServers });
  pair(id);
  const timer = setTimeout(() => {
    s.emit("closed", "Meeting expired.");
    s.disconnect();
  }, room.expires - Date.now());
  s.on("disconnect", () => {
    clearTimeout(timer);
    seats.delete(role);
    if (!seats.size) peers.delete(id);
    else pair(id);
  });
  let count = 0,
    start = Date.now(),
    last = 0;
  s.use((packet, next) => {
    if (Date.now() - start > 10000) {
      count = 0;
      start = Date.now();
    }
    if (++count > 150) return s.disconnect();
    next();
  });
  s.on("signal", (data) => {
    if (data?.epoch === s.data.epoch) s.to(id).emit("signal", data);
  });
  s.on("retry", () => {
    if (Date.now() - last > 3000) {
      last = Date.now();
      pair(id);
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
server.listen(env.PORT || 3000, local ? "127.0.0.1" : "0.0.0.0", () =>
  console.log("Duet listening at " + origin),
);
