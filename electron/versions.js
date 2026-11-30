// The versions of the app on this PC: the one the installer put in place
// (resources\app.asar) and updates kept in the app's data folder, ready to
// start: versions\app-<version>.asar, each with app-<version>.json (its
// version and the Electron runtime it needs). boot.js starts the newest that
// fits this runtime. Updating never changes the installed files, and nothing
// else has to run to put an update in place.
//
// A version that doesn't come up twice in a row (its window never loads) is
// set aside, and the next newest (in the end the installed one) starts.
// versions\boot.json: { bad: [versions set aside], trying, tries }.
const path = require("path");
const ofs = require("original-fs"); // .asar files are plain files here

function isNewer(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0), pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let k = 0; k < Math.max(pa.length, pb.length); k++) {
    if ((pa[k] || 0) !== (pb[k] || 0)) return (pa[k] || 0) > (pb[k] || 0);
  }
  return false;
}

const dirOf = (userData) => path.join(userData, "versions");
const bootFile = (userData) => path.join(dirOf(userData), "boot.json");
const readJson = (f) => { try { return JSON.parse(ofs.readFileSync(f, "utf8")); } catch { return null; } };
function writeJson(f, v) {
  try { ofs.mkdirSync(path.dirname(f), { recursive: true }); ofs.writeFileSync(f, JSON.stringify(v)); } catch {}
}

// A line in update.log (shared with the updater).
function log(userData, line) {
  try {
    const f = path.join(userData, "update.log");
    ofs.mkdirSync(userData, { recursive: true });
    ofs.appendFileSync(f, new Date().toISOString().replace("T", " ").slice(0, 19) + "  " + line + "\r\n");
  } catch {}
}

// The saved versions newer than `own` that run on this runtime and weren't
// set aside, newest first.
function available(userData, own, electron) {
  const dir = dirOf(userData);
  let names = [];
  try { names = ofs.readdirSync(dir); } catch { return []; }
  const bad = new Set((readJson(bootFile(userData)) || {}).bad || []);
  return names
    .map((f) => /^app-(\d+\.\d+\.\d+)\.asar$/.exec(f))
    .filter(Boolean)
    .map((m) => m[1])
    .filter((v) => isNewer(v, own) && !bad.has(v) && (readJson(path.join(dir, `app-${v}.json`)) || {}).electron === electron)
    .sort((a, b) => (isNewer(a, b) ? -1 : 1));
}

// Which to start: { version, file } of a saved version, or null for the
// installed one. A version that has failed to come up twice is set aside here.
function choose(userData, own, electron) {
  for (;;) {
    const list = available(userData, own, electron);
    if (!list.length) return null;
    const v = list[0], boot = readJson(bootFile(userData)) || {};
    if (boot.trying === v && boot.tries >= 2) { setAside(userData, v, "it didn't start twice"); continue; }
    return { version: v, file: path.join(dirOf(userData), `app-${v}.asar`) };
  }
}

// The version being started (after the single-instance check, so a second
// copy that just hands over its file doesn't count).
function attempt(userData, version) {
  const boot = readJson(bootFile(userData)) || {};
  writeJson(bootFile(userData), { bad: boot.bad || [], trying: version, tries: boot.trying === version ? (boot.tries || 0) + 1 : 1 });
}

// It came up: no longer on trial.
function started(userData) {
  const boot = readJson(bootFile(userData));
  if (boot && boot.trying) writeJson(bootFile(userData), { bad: boot.bad || [] });
}

function setAside(userData, version, why) {
  const boot = readJson(bootFile(userData)) || {};
  const bad = [...new Set([...(boot.bad || []), version])];
  writeJson(bootFile(userData), { bad });
  log(userData, `version ${version} set aside (${why}); starting the one before it`);
}

// Save a checked update: the app's files (an .asar) for this runtime.
function save(userData, version, electron, bytes, sha256) {
  const dir = dirOf(userData);
  ofs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `app-${version}.asar`);
  ofs.writeFileSync(f + ".part", bytes);
  ofs.rmSync(f, { force: true });
  ofs.renameSync(f + ".part", f);
  writeJson(path.join(dir, `app-${version}.json`), { version, electron, sha256, saved: new Date().toISOString() });
  // a fresh copy gets a fresh start
  const boot = readJson(bootFile(userData)) || {};
  if ((boot.bad || []).includes(version) || boot.trying === version) writeJson(bootFile(userData), { bad: (boot.bad || []).filter((x) => x !== version) });
  return f;
}

// Remove saved versions that aren't needed: the installed one or older, and
// all but the newest two (keeping the one running).
function tidy(userData, installed, running) {
  const dir = dirOf(userData);
  let names = [];
  try { names = ofs.readdirSync(dir); } catch { return; }
  const vs = names.map((f) => /^app-(\d+\.\d+\.\d+)\.asar$/.exec(f)).filter(Boolean).map((m) => m[1]).sort((a, b) => (isNewer(a, b) ? -1 : 1));
  vs.forEach((v, k) => {
    if (v === running) return;
    if (!isNewer(v, installed) || k >= 2) {
      for (const ext of [".asar", ".json"]) { try { ofs.rmSync(path.join(dir, `app-${v}${ext}`), { force: true }); } catch {} }
    }
  });
  for (const f of names) if (f.endsWith(".part")) { try { ofs.rmSync(path.join(dir, f), { force: true }); } catch {} }
}

module.exports = { isNewer, dirOf, available, choose, attempt, started, setAside, save, tidy, log };
