// Eagles PDF viewer starts here: it runs the newest version of the app on
// this PC (see versions.js) — an update saved in the app's data folder, or
// the one the installer put in place.
const { app } = require("electron");
const path = require("path");
const versions = require("./versions");

if (process.env.INKLEAF_USER_DATA) app.setPath("userData", process.env.INKLEAF_USER_DATA);
const installed = require("../package.json").version;
const userData = app.getPath("userData");
const ownVersion = app.getVersion.bind(app);
let started = false;
// The newest saved version; one that can't be read is set aside and the next
// one is tried, then the installed one.
while (!started && !process.env.EAGLES_INSTALLED_ONLY) {
  const pick = versions.choose(userData, installed, process.versions.electron);
  if (!pick) break;
  // The app reports its own version, not the installed one's.
  app.getVersion = () => pick.version;
  global.eaglesBoot = { installed, version: pick.version, saved: true };
  try {
    require(path.join(pick.file, "electron", "main.js"));
    started = true;
  } catch (err) {
    versions.setAside(userData, pick.version, "it couldn't be read: " + (err && err.message));
    app.getVersion = ownVersion;
  }
}
if (!started) {
  global.eaglesBoot = { installed, version: installed, saved: false };
  require("./main.js");
}
