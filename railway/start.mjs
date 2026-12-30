// Railway launcher for HeyForm: checks the variables, waits for MongoDB and Redis, creates the
// owner's account on the first boot, and only then starts HeyForm on the public port. A fresh
// HeyForm lets anyone who finds it sign up.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";

const APP = "/app/packages/server";
const UPLOADS = `${APP}/static/upload`;
const require = createRequire(`${APP}/dist/main.js`);
const env = process.env;
const log = (message) => console.log(`railway: ${message}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const escapeHtml = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const isTrue = (value) => /^(true|1|yes|on)$/i.test((value ?? "").trim());

const portOk = /^\d{2,5}$/.test(env.PORT ?? "") && Number(env.PORT) >= 1024 && Number(env.PORT) < 65536;
const port = portOk ? Number(env.PORT) : 8080;

class SetupError extends Error {}

// Serves the reason with 200 on every path, so the deploy stays up and shows it.
let noticeServer;
let noticeText = "";
function notice(message) {
  if (message !== noticeText) log(`not started. ${message}`);
  noticeText = message;
  if (noticeServer) return;
  noticeServer = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="refresh" content="30"><title>HeyForm setup</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:40em;margin:4em auto;padding:0 1em">
<h1>HeyForm isn't running yet</h1><p>${escapeHtml(noticeText)}</p>
<p>Your forms and responses are untouched. This page reloads every 30 seconds.</p></body>`);
  });
  noticeServer.listen(port, "::");
}
const closeNotice = () => new Promise((resolve) => {
  if (!noticeServer) return resolve();
  noticeServer.close(() => resolve());
  noticeServer.closeAllConnections();
  noticeServer = undefined;
});

function readSettings() {
  if (env.PORT && !portOk) throw new SetupError("PORT must be 8080, the port the public domain points to.");
  if (env.RAILWAY_ENVIRONMENT_ID && env.RAILWAY_VOLUME_MOUNT_PATH !== UPLOADS)
    throw new SetupError(`Attach a volume to this service at ${UPLOADS}. HeyForm keeps uploaded files there, and without it they would be lost at the next redeploy.`);
  const home = (env.APP_HOMEPAGE_URL || `https://${env.RAILWAY_PUBLIC_DOMAIN ?? ""}`).trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/i.test(home))
    throw new SetupError("APP_HOMEPAGE_URL must be the public address of this site without a path, like https://forms.example.com. The template sets it to the Railway domain, so check that the service has a public domain.");
  for (const name of ["SESSION_KEY", "FORM_ENCRYPTION_KEY", "INTEGRATION_ENCRYPTION_KEY"])
    if ((env[name] ?? "").length < 16)
      throw new SetupError(`${name} is missing or shorter than 16 characters. The template generates one. If this HeyForm has been used before, put back the value it had.`);
  if (!/^mongodb(\+srv)?:\/\/[^/]+/.test(env.MONGO_URI ?? ""))
    throw new SetupError("MONGO_URI must be the address of the MongoDB service. The template sets it; put the reference back.");
  if (!env.REDIS_HOST) throw new SetupError("REDIS_HOST must be the address of the Redis service. The template sets it; put the reference back.");
  return { home };
}

const mongoose = require("mongoose");
const Redis = require("ioredis");

async function tryMongo() {
  try {
    await mongoose.connect(env.MONGO_URI, {
      ...(env.MONGO_USER && { user: env.MONGO_USER, pass: env.MONGO_PASSWORD }),
      ...(env.MONGO_SSL_CA_PATH && { tlsCAFile: env.MONGO_SSL_CA_PATH }),
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
    });
    await mongoose.connection.db.command({ ping: 1 });
    return null;
  } catch (error) {
    await mongoose.disconnect().catch(() => {});
    if (error.code === 18 || /auth/i.test(error.message))
      return "MongoDB refused the user name or password in MONGO_URI. MongoDB keeps the password it was created with, so if you changed a variable on that service, put the old value back.";
    return "Waiting for MongoDB to answer. HeyForm starts by itself once it does. If this takes more than a few minutes, check the MongoDB service.";
  }
}

async function tryRedis() {
  const client = new Redis({
    host: env.REDIS_HOST, port: Number(env.REDIS_PORT) || 6379, username: env.REDIS_USERNAME, password: env.REDIS_PASSWORD,
    ...(env.REDIS_TLS && { tls: {} }), family: 0, connectTimeout: 5000, lazyConnect: true, retryStrategy: () => null, maxRetriesPerRequest: 0,
  });
  let failure;
  client.on("error", (error) => { failure = error; });
  try {
    await client.connect();
    await client.ping();
    return null;
  } catch (error) {
    if (/NOAUTH|WRONGPASS|invalid password|AUTH/i.test(`${error.message} ${failure?.message}`))
      return "Redis refused the password in REDIS_PASSWORD. The template sets it to a reference to the Redis service's password; put the reference back.";
    return "Waiting for Redis to answer. HeyForm starts by itself once it does. If this takes more than a few minutes, check the Redis service.";
  } finally {
    client.disconnect();
  }
}

async function waitFor(attempt) {
  const started = Date.now();
  for (;;) {
    const problem = await attempt();
    if (!problem) return;
    // A wrong password shows at once; a service that is still starting gets a minute first.
    if (!problem.startsWith("Waiting") || Date.now() - started > 60000) notice(problem);
    await sleep(noticeServer ? 10000 : 2000);
  }
}

async function createOwner() {
  const users = mongoose.connection.db.collection("usermodels");
  if (await users.findOne({}, { projection: { _id: 1 } })) return;
  const email = (env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = env.ADMIN_PASSWORD ?? "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new SetupError("ADMIN_EMAIL must be an email address. It is the name you sign in with.");
  if (password.length < 8 || Buffer.byteLength(password) > 72)
    throw new SetupError("ADMIN_PASSWORD must have 8 to 72 characters. The template generates one.");
  const now = new Date();
  // The same record upstream's sign-up writes. One upsert, so a start cut off here leaves
  // either no account or a complete one.
  await users.updateOne({ email }, {
    $setOnInsert: {
      email, name: (env.ADMIN_NAME ?? "").trim() || "Admin",
      password: await require("bcrypt").hash(password, 10),
      lang: "en", isEmailVerified: true, isDeletionScheduled: false, deletionScheduledAt: 0,
      isBlocked: false, lastCheckedAt: 0, publishedFormAt: 0, createdAt: now, updatedAt: now, __v: 0,
    },
  }, { upsert: true });
  log(`created the owner's account ${email}`);
}

let child;
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  if (!child) process.exit(0);
  child.kill("SIGTERM");
  setTimeout(() => child.kill("SIGKILL"), 20000).unref();
}

function startHeyForm({ home }) {
  fs.mkdirSync(UPLOADS, { recursive: true });
  let limit = 0;
  try { limit = Number(fs.readFileSync("/sys/fs/cgroup/memory.max", "utf8")) || 0; } catch { /* no limit */ }
  // Collect garbage before the container's limit is near, instead of at Node's own default.
  const heap = limit ? Math.min(1536, Math.max(200, Math.floor((limit / 1048576) * 0.55))) : 1536;
  const childEnv = {
    // Registration stays closed unless it is opened here; invitation links work either way.
    APP_DISABLE_REGISTRATION: "true",
    // Railway's edge adds two addresses to X-Forwarded-For: the visitor's and its own.
    TRUST_PROXY: "2",
    ...env,
    // Without a mail server nobody could receive the code that confirms an address.
    VERIFY_USER_EMAIL: env.VERIFY_USER_EMAIL || (env.SMTP_HOST ? "true" : "false"),
    NODE_ENV: "production",
    APP_HOMEPAGE_URL: home,
    APP_LISTEN_PORT: String(port),
    APP_LISTEN_HOSTNAME: "::",
  };
  delete childEnv.ADMIN_PASSWORD;
  child = spawn("node", [`--max-old-space-size=${heap}`, "--enable-source-maps", "./dist/main.js"], { cwd: APP, env: childEnv, stdio: "inherit" });
  child.on("exit", (code, signal) => {
    if (!stopping) log(`HeyForm stopped (${signal ?? code})`);
    process.exit(stopping ? 0 : code || 1);
  });
}

async function main() {
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  try {
    const settings = readSettings();
    await waitFor(tryMongo);
    await waitFor(tryRedis);
    await createOwner();
    await mongoose.disconnect();
    await closeNotice();
    if (!stopping) startHeyForm(settings);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    await mongoose.disconnect().catch(() => {});
    notice(`${error.message} Change it in the service's Variables tab on Railway and redeploy.`);
  }
}

main().catch((error) => {
  log(`start failed: ${error.stack}`);
  process.exit(1);
});
