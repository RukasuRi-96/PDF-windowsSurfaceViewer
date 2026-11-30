// Automatic updates, from the app's public GitHub repository
// (github.com/RukasuRi-96/PDF-windowsSurfaceViewer, folder downloads/).
// downloads/latest.json says:
//   { version, electron, date, notes: [...], changes: [{ version, notes }],
//     setup: { url, sha256, size },   the installer zip (it holds the app)
//     feed?: url }                     where to look from now on, if it moves
// The installer zip is downloaded and checked against its SHA-256. When the
// Electron runtime is the same, the app (files/app.asar) is taken out of it
// and saved in the app's data folder (versions.js), where the next start
// picks it up: restarting is all it takes, the installed files are never
// changed and nothing else runs. A version that needs a new runtime needs
// the installer (the download page opens). Each step is logged in
// update.log, and the next start reports whether the update took
// (startResult), so a failure is never silent.
const { app, net } = require("electron");
const path = require("path");
const ofs = require("original-fs"); // .asar files are plain files here
const crypto = require("crypto");
const zlib = require("zlib");
const versions = require("./versions");

// Where to get the installer by hand, if an update can't install itself.
const DOWNLOAD_PAGE = "https://github.com/RukasuRi-96/PDF-windowsSurfaceViewer#install";
const DEFAULT_FEED = "https://raw.githubusercontent.com/RukasuRi-96/PDF-windowsSurfaceViewer/main/downloads/latest.json";
const FEED = process.env.EAGLES_UPDATE_URL || DEFAULT_FEED;
const isWin = process.platform === "win32";

// a > b, for versions like 1.9.10 and 1.10.0.
const isNewer = versions.isNewer;

// Updates are for the installed Windows app; the feed can be pointed
// elsewhere (EAGLES_UPDATE_URL) to try them anywhere.
const canInstall = () => app.isPackaged && isWin;
// (1.11-1.13 kept downloads and a PowerShell script here; no longer used)
try { ofs.rmSync(path.join(app.getPath("userData"), "update"), { recursive: true, force: true }); } catch {}
const supported = () => canInstall() || !!process.env.EAGLES_UPDATE_URL;
// If latest.json ever names a new address ("feed"), it's kept here and used
// from then on (with the built-in one as a fallback).
const movedFile = () => path.join(app.getPath("userData"), "update-feed.json");
const logFile = () => path.join(app.getPath("userData"), "update.log");
const pendingFile = () => path.join(app.getPath("userData"), "update-pending.json");
const okUrl = (u) => typeof u === "string" && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(u);
function movedFeed() {
  try { const m = JSON.parse(ofs.readFileSync(movedFile(), "utf8")); return m.from === FEED && okUrl(m.feed) ? m.feed : null; } catch { return null; }
}

// One file out of a zip (stored or deflated; no zip64): the app inside the
// installer zip.
function fromZip(buf, name) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("the update isn't a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10), csize = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const nlen = buf.readUInt16LE(at + 28), elen = buf.readUInt16LE(at + 30), clen = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const entry = buf.toString("utf8", at + 46, at + 46 + nlen).replace(/\\/g, "/");
    at += 46 + nlen + elen + clen;
    if (entry !== name) continue;
    if (buf.readUInt32LE(local) !== 0x04034b50) break;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    const out = method === 0 ? Buffer.from(data) : method === 8 ? zlib.inflateRawSync(data) : null;
    if (!out || out.length !== size) throw new Error("the update's zip couldn't be read");
    return out;
  }
  throw new Error(`the update has no ${name}`);
}

let last = null;    // the last check
let staged = null;  // { version, kind, file } downloaded and verified
let onQuit = false; // install when the app closes

async function fetchFeed(url) {
  const r = await net.fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error(`the update server answered ${r.status}`);
  return r.json();
}

async function check() {
  const current = app.getVersion();
  if (!supported()) return { supported: false, current };
  const moved = movedFeed();
  let info;
  try { info = await fetchFeed(moved || FEED); } catch (err) { if (!moved) throw err; info = await fetchFeed(FEED); }
  // The files have moved: look there from now on.
  if (okUrl(info.feed) && info.feed !== (moved || FEED)) {
    try { ofs.writeFileSync(movedFile(), JSON.stringify({ from: FEED, feed: info.feed })); } catch {}
  }
  const kind = info.electron && info.electron !== process.versions.electron ? "setup" : "app";
  // The installer zip holds the app too; older feeds had the app on its own.
  const asset = info.setup || (kind === "app" ? info.app : null);
  last = { info, kind, asset, zipped: !!info.setup };
  return {
    supported: true, current, latest: String(info.version || ""), newer: !!asset && isNewer(info.version, current),
    notes: Array.isArray(info.notes) ? info.notes.map(String) : [], date: info.date || "", kind, size: asset?.size || 0,
    // What changed in every version since this one (newest first).
    changes: Array.isArray(info.changes) ? info.changes.filter((c) => c && isNewer(c.version, current)).map((c) => ({ version: String(c.version), notes: (c.notes || []).map(String) })) : [],
    ready: staged?.version === info.version,
  };
}

async function download(onProgress) {
  if (!last) await check();
  const { info, kind, asset, zipped } = last;
  if (!asset || !isNewer(info.version, app.getVersion())) throw new Error("there is no newer version");
  if (kind !== "app") throw new Error("this version needs the installer (a new app runtime): please get it from the download page");
  if (staged?.version === info.version) return { ok: true, version: info.version, kind };
  const r = await net.fetch(asset.url, { cache: "no-store" });
  if (!r.ok) throw new Error(`the download answered ${r.status}`);
  const total = +r.headers.get("content-length") || asset.size || 0;
  const reader = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(Buffer.from(value));
    got += value.length;
    if (total) onProgress?.(Math.min(1, got / total));
  }
  const buf = Buffer.concat(parts);
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  if (sha !== String(asset.sha256).toLowerCase()) throw new Error("the download didn't pass its safety check (SHA-256); please try again");
  const appBytes = zipped ? fromZip(buf, "files/app.asar") : zlib.gunzipSync(buf);
  const ud = app.getPath("userData"), v = String(info.version);
  versions.save(ud, v, process.versions.electron, appBytes, crypto.createHash("sha256").update(appBytes).digest("hex"));
  // the next start reports whether it took
  ofs.writeFileSync(pendingFile(), JSON.stringify({ version: v, from: app.getVersion(), kind, at: Date.now() }));
  appendLog(`app ${app.getVersion()}: version ${v} downloaded, checked and saved; it starts with the app from now on`);
  staged = { version: v, kind };
  return { ok: true, version: v, kind };
}

function appendLog(line) {
  try {
    const f = logFile();
    // keep it small
    if (ofs.existsSync(f) && ofs.statSync(f).size > 200000) ofs.writeFileSync(f, ofs.readFileSync(f, "utf8").slice(-40000));
  } catch {}
  versions.log(app.getPath("userData"), line);
}

// The update is saved: restarting the app starts it (the caller restarts).
function install(relaunch) {
  if (!staged) return { ok: false, error: "nothing has been downloaded" };
  appendLog(`app ${app.getVersion()}: ${relaunch ? "restarting into" : "will start"} version ${staged.version}`);
  return { ok: true, version: staged.version };
}
// "When I close the app": nothing more to do, it starts next time.
const installOnQuit = () => ({ ok: !!staged });

// At start: did an update that was being installed take? { updated, from }
// or { failed, current, log }, once; null when none was pending.
function startResult() {
  let p;
  try { p = JSON.parse(ofs.readFileSync(pendingFile(), "utf8")); } catch { return null; }
  try { ofs.rmSync(pendingFile(), { force: true }); } catch {}
  const now = app.getVersion();
  if (!isNewer(p.version, now)) {
    appendLog(`app ${now}: started after the update`);
    return { updated: String(now), from: String(p.from || "") };
  }
  appendLog(`app ${now}: started, but version ${p.version} wasn't installed`);
  let lines = [];
  try { lines = ofs.readFileSync(logFile(), "utf8").replace(/^\ufeff/, "").split(/\r?\n/).filter(Boolean); } catch {}
  // the log since that version was saved
  let at = -1;
  lines.forEach((l, k) => { if (l.includes(`version ${p.version} downloaded`)) at = k; });
  return { failed: String(p.version), current: now, log: (at >= 0 ? lines.slice(at) : lines).slice(-14) };
}

module.exports = { isNewer, check, download, install, installOnQuit, startResult, fromZip, FEED, DEFAULT_FEED, DOWNLOAD_PAGE };
