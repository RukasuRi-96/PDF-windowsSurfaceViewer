// Publishes a version for download and for automatic updates, after
// `node tools/build-win.js x64`. Everything goes in downloads/ of this
// (public) repository; commit and push, and installed apps find it:
//
//   downloads/EaglesPDF-Setup.exe               the installer (the download link)
//   downloads/updates/EaglesPDF-App-<v>.zip     the update: only the app
//                                               (files/app.asar), for installed apps
//   downloads/latest.json                       what installed apps check
//
// The two newest update zips are kept, so an update that started just
// before a new release still finds its file.
//
// usage: node tools/release.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const REPO = "RukasuRi-96/PDF-windowsSurfaceViewer";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/downloads/`;
const pkg = require(path.join(ROOT, "package.json"));
const electron = require(path.join(ROOT, "node_modules", "electron", "package.json")).version;
const DL = path.join(ROOT, "downloads");
const UPD = path.join(DL, "updates");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const byVersion = (a, b) => { const pa = a.split(".").map(Number), pb = b.split(".").map(Number); for (let k = 0; k < 3; k++) if (pa[k] !== pb[k]) return pb[k] - pa[k]; return 0; };

// The notes for a version: the "- " lines under its heading in CHANGELOG.md.
const changelog = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8").split(/\r?\n/);
function notesFor(version) {
  const at = changelog.findIndex((l) => l.trim() === "## " + version);
  if (at < 0) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  const out = [];
  for (const l of changelog.slice(at + 1)) {
    if (l.startsWith("## ")) break;
    if (l.startsWith("- ")) out.push(l.slice(2).trim());
  }
  return out;
}
// The recent versions with their notes, newest first, so someone a few
// versions behind sees everything that changed since theirs.
const recentChanges = (n = 10) => changelog.filter((l) => /^## \d+\.\d+\.\d+\s*$/.test(l)).slice(0, n).map((l) => ({ version: l.slice(3).trim(), notes: notesFor(l.slice(3).trim()) }));

const exePath = path.join(ROOT, "dist", "EaglesPDF-Setup.exe");
const appZip = path.join(ROOT, "dist", "EaglesPDF-App.zip");
for (const f of [exePath, appZip]) if (!fs.existsSync(f)) throw new Error("Build first (node tools/build-win.js x64): missing " + f);
const exe = fs.readFileSync(exePath);
const bytes = fs.readFileSync(appZip);
const notes = notesFor(pkg.version);

fs.mkdirSync(UPD, { recursive: true });
fs.writeFileSync(path.join(DL, "EaglesPDF-Setup.exe"), exe);
// the script installer (1.14 and earlier): replaced by the program
fs.rmSync(path.join(DL, "EaglesPDF-Setup.zip"), { force: true });
const name = `EaglesPDF-App-${pkg.version}.zip`;
fs.writeFileSync(path.join(UPD, name), bytes);
const ver = (f) => (/^EaglesPDF-(?:App|Setup)-(\d+\.\d+\.\d+)\.zip$/.exec(f) || [])[1];
const kept = fs.readdirSync(UPD).filter(ver).sort((a, b) => byVersion(ver(a), ver(b)));
for (const f of kept.slice(2)) fs.rmSync(path.join(UPD, f));

const latest = {
  version: pkg.version,
  electron,
  date: new Date().toISOString().slice(0, 10),
  notes,
  changes: recentChanges(),
  // (named "setup" for the apps that read it: a zip holding files/app.asar)
  setup: { url: RAW + "updates/" + name, sha256: sha(bytes), size: bytes.length },
  installer: { url: RAW + "EaglesPDF-Setup.exe", sha256: sha(exe), size: exe.length },
};
fs.writeFileSync(path.join(DL, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
console.log(`Release ${pkg.version}: downloads/latest.json, downloads/EaglesPDF-Setup.exe (${(exe.length / 1e6).toFixed(1)} MB, sha256 ${latest.installer.sha256}) and downloads/updates/${name} (${(bytes.length / 1e6).toFixed(1)} MB, sha256 ${latest.setup.sha256})`);
console.log("Kept for updates:", kept.slice(0, 2).join(", "));
