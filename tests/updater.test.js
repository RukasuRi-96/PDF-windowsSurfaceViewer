// The updater (electron/updater.js) and the versions on the PC
// (electron/versions.js) without Electron: a stand-in `electron` module and a
// local server playing the repository's downloads/ folder. Checks version
// order; an update taken out of the installer zip (download, SHA-256,
// files/app.asar byte for byte) and saved in the data folder with the runtime
// it needs; the notes of every version since the installed one; a version
// that needs a new runtime points to the installer; a tampered download is
// refused; latest.json moving the feed elsewhere (remembered, with a
// fallback); which version starts (newest saved one for this runtime, else
// the installed one); a version that doesn't come up twice is set aside; old
// copies are tidied; and the next start says whether the update took.
// Nothing runs PowerShell any more.
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const Module = require("module");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "eagles-upd-"));
const ELECTRON = "44.9.3";
Object.defineProperty(process.versions, "electron", { value: ELECTRON, configurable: true });
const fake = {
  app: { getVersion: () => "1.10.1", isPackaged: false, getPath: () => TMP },
  net: { fetch: (u) => fetch(u) },
};
const load = Module._load;
Module._load = function (req, ...a) {
  if (req === "electron") return fake;
  if (req === "original-fs") return fs;
  return load.call(this, req, ...a);
};

// An installer zip like the real one: files/app.asar inside.
const appBytes = crypto.randomBytes(400000);
const ZD = path.join(TMP, "zipsrc");
fs.mkdirSync(path.join(ZD, "files"), { recursive: true });
fs.writeFileSync(path.join(ZD, "files", "app.asar"), appBytes);
fs.writeFileSync(path.join(ZD, "README.txt"), "readme");
execFileSync("zip", ["-q", "-r", "-9", path.join(TMP, "setup.zip"), "."], { cwd: ZD });
const zipBytes = fs.readFileSync(path.join(TMP, "setup.zip"));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
let feed = {}, moved = null, hits = { main: 0, moved: 0 };
const server = http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/downloads/latest.json") { hits.main++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(feed)); return; }
  if (u === "/elsewhere/latest.json") { hits.moved++; if (!moved) { res.writeHead(404); res.end(); return; } res.writeHead(200); res.end(JSON.stringify(moved)); return; }
  if (u === "/downloads/updates/setup.zip") { res.writeHead(200, { "content-length": zipBytes.length }); res.end(zipBytes); return; }
  res.writeHead(404); res.end();
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.EAGLES_UPDATE_URL = base + "/downloads/latest.json";
  const up = require("../electron/updater.js");
  console.log("version order:", [up.isNewer("1.10.0", "1.9.1"), !up.isNewer("1.9.1", "1.10.0"), up.isNewer("1.9.10", "1.9.2"), !up.isNewer("1.10.0", "1.10.0"), up.isNewer("2.0", "1.99.99")].every(Boolean));
  console.log("the built-in feed is the app's own repository:", up.DEFAULT_FEED);
  console.log("zip reader: files/app.asar out of the installer zip", up.fromZip(zipBytes, "files/app.asar").equals(appBytes), "· a missing file is reported", (() => { try { up.fromZip(zipBytes, "nope"); return false; } catch (e) { return /no nope/.test(e.message); } })());

  const setup = { url: base + "/downloads/updates/setup.zip", sha256: sha(zipBytes), size: zipBytes.length };
  feed = { version: "1.10.1", electron: ELECTRON, notes: ["x"], setup };
  let c = await up.check();
  console.log("same version: newer", c.newer);

  // an app update, taken out of the installer zip
  feed = { version: "1.10.2", electron: ELECTRON, notes: ["Faster search", "A fix"], changes: [{ version: "1.10.2", notes: ["Faster search", "A fix"] }, { version: "1.10.1", notes: ["Moved"] }, { version: "1.10.0", notes: ["Updates"] }], setup };
  c = await up.check();
  const prog = [];
  const d = await up.download((p) => prog.push(p));
  const staged = path.join(TMP, "versions", "app-1.10.2.asar");
  const meta = JSON.parse(fs.readFileSync(path.join(TMP, "versions", "app-1.10.2.json"), "utf8"));
  const pend = JSON.parse(fs.readFileSync(path.join(TMP, "update-pending.json"), "utf8"));
  console.log("new version 1.10.2: newer", c.newer, "· kind", c.kind, "· size", c.size === zipBytes.length, "· changes since 1.10.1 only", JSON.stringify(c.changes.map((x) => x.version)), "· downloaded", d.ok, "· progress reached", prog.at(-1), "· saved in the data folder, byte for byte", fs.existsSync(staged) && fs.readFileSync(staged).equals(appBytes), "· for this runtime", meta.electron === ELECTRON && meta.version === "1.10.2", "· to report at the next start", pend.version === "1.10.2" && pend.from === "1.10.1");
  const inst = up.install(true);
  console.log("Restart now: ok", inst.ok, "(the app restarts itself; no other program runs) · nothing else written:", JSON.stringify(fs.readdirSync(TMP).filter((f) => !["versions", "update.log", "update-pending.json", "zipsrc", "setup.zip"].includes(f))));

  // a version that needs a new runtime: the installer
  feed = { ...feed, version: "1.11.0", electron: "45.0.0" };
  c = await up.check();
  let needs = "";
  try { await up.download(); } catch (err) { needs = err.message; }
  console.log("new runtime: kind", c.kind, "· needs the installer", /needs the installer/.test(needs), "· nothing saved for it", !fs.existsSync(path.join(TMP, "versions", "app-1.11.0.asar")));

  // tampered: the fingerprint doesn't match
  feed = { version: "1.12.0", electron: ELECTRON, setup: { ...setup, sha256: "0".repeat(64) } };
  await up.check();
  let refused = "";
  try { await up.download(); } catch (err) { refused = err.message; }
  console.log("tampered download refused:", /safety check/.test(refused), "· nothing saved for it", !fs.existsSync(path.join(TMP, "versions", "app-1.12.0.asar")));

  // latest.json says the files moved: remembered and used from then on,
  // with the original address as a fallback while the new one isn't there
  feed = { version: "1.13.0", electron: ELECTRON, setup, feed: base + "/elsewhere/latest.json" };
  await up.check();
  const remembered = JSON.parse(fs.readFileSync(path.join(TMP, "update-feed.json"), "utf8")).feed === base + "/elsewhere/latest.json";
  hits = { main: 0, moved: 0 };
  c = await up.check(); // the new address isn't there yet (404): falls back
  const fellBack = hits.moved === 1 && hits.main === 1 && c.latest === "1.13.0";
  moved = { version: "1.14.0", electron: ELECTRON, setup };
  hits = { main: 0, moved: 0 };
  c = await up.check();
  console.log("feed moved: remembered", remembered, "· falls back while the new one is missing", fellBack, "· then reads only the new address", hits.moved === 1 && hits.main === 0 && c.latest === "1.14.0");

  // Which version starts (boot.js): the newest saved one for this runtime.
  const V = require("../electron/versions.js");
  const U = fs.mkdtempSync(path.join(os.tmpdir(), "eagles-ver-"));
  const put = (v, electron = ELECTRON) => V.save(U, v, electron, Buffer.from("app " + v), "x");
  console.log("nothing saved: the installed one starts", V.choose(U, "1.13.1", ELECTRON) === null);
  put("1.13.0"); put("1.14.0"); put("1.15.0", "45.0.0"); put("1.14.2");
  let pick = V.choose(U, "1.13.1", ELECTRON);
  console.log("saved 1.13.0, 1.14.0, 1.14.2, 1.15.0 (new runtime): starts", pick.version, "· file", path.basename(pick.file), "· older than the installed one and other runtimes ignored", JSON.stringify(V.available(U, "1.13.1", ELECTRON)));
  // a version that never comes up: set aside after two tries
  V.attempt(U, "1.14.2");
  const once = V.choose(U, "1.13.1", ELECTRON).version;
  V.attempt(U, "1.14.2");
  pick = V.choose(U, "1.13.1", ELECTRON);
  const boot = JSON.parse(fs.readFileSync(path.join(U, "versions", "boot.json"), "utf8"));
  console.log("1.14.2 doesn't come up: after one try still", once, "· after two the one before starts:", pick.version, "· set aside", JSON.stringify(boot.bad), "· logged", /version 1\.14\.2 set aside/.test(fs.readFileSync(path.join(U, "update.log"), "utf8")));
  // one that comes up is fine however often it starts
  for (let k = 0; k < 4; k++) { V.attempt(U, "1.14.0"); V.started(U); }
  console.log("1.14.0 comes up each time: still starts after 4 starts", V.choose(U, "1.13.1", ELECTRON).version === "1.14.0");
  // a fresh download of a version set aside gets a fresh start
  put("1.14.2");
  console.log("1.14.2 downloaded again: starts again", V.choose(U, "1.13.1", ELECTRON).version === "1.14.2");
  // tidy: the installed one or older go, and all but the newest two (not the running one)
  put("1.14.5"); put("1.14.7");
  V.tidy(U, "1.13.1", "1.14.0");
  console.log("tidied (installed 1.13.1, running 1.14.0):", JSON.stringify(fs.readdirSync(path.join(U, "versions")).filter((f) => f.endsWith(".asar")).sort()));
  fs.rmSync(U, { recursive: true, force: true });

  // The next start says whether it took.
  const W = fs.mkdtempSync(path.join(os.tmpdir(), "eagles-res-"));
  fake.app = { getVersion: () => "1.13.1", isPackaged: true, getPath: () => W };
  for (const k of Object.keys(require.cache)) if (k.endsWith(path.join("electron", "updater.js"))) delete require.cache[k];
  const up2 = require("../electron/updater.js");
  fs.writeFileSync(path.join(W, "update-pending.json"), JSON.stringify({ version: "1.14.0", from: "1.13.1" }));
  fs.writeFileSync(path.join(W, "update.log"), "2026-01-01 10:00:00  app 1.13.1: version 1.14.0 downloaded, checked and saved\r\n2026-01-01 10:01:00  version 1.14.0 set aside (it didn't start twice); starting the one before it\r\n");
  const r1 = up2.startResult(), r1b = up2.startResult();
  console.log("next start, still 1.13.1:", JSON.stringify({ failed: r1?.failed, current: r1?.current }), "· with what happened", r1?.log?.some((l) => /set aside/.test(l)), "· once", r1b === null);
  fs.writeFileSync(path.join(W, "update-pending.json"), JSON.stringify({ version: "1.14.0", from: "1.13.1" }));
  fake.app.getVersion = () => "1.14.0";
  console.log("next start, on 1.14.0:", JSON.stringify(up2.startResult()));
  fs.rmSync(W, { recursive: true, force: true });

  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log("no errors");
})().catch((e) => { console.error("FAIL", e); server.close(); process.exit(1); });
