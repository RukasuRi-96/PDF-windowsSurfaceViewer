// The installer, EaglesPDF-Setup.exe (installer/, Go), and what the app
// runs on Windows must not look like malware to antivirus software (plain
// Node, reads the files; runs Go's own tests when Go is installed):
// - the installer starts no programs but its own copy (the uninstaller runs
//   from %TEMP%, as other installers do) and the installed app; no
//   PowerShell, cmd, script hosts, scheduled tasks, start-up entries or
//   antivirus settings; it writes only to the current user's registry and
//   never removes Windows' "downloaded from the internet" mark;
// - the app's main process starts no other programs (updates are saved
//   files the app starts itself);
// - the built exe is a Windows GUI program that asks for no administrator
//   rights, says what it is (version info, icon, manifest) and holds this
//   version of the app; the update zip holds only the app.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { execFileSync } = require("child_process");
const R = path.join(__dirname, "..");
const pkg = require(path.join(R, "package.json"));
const results = [];
const check = (what, ok, detail = "") => { results.push(ok); console.log(what + ":", ok, detail); };

// ---- the installer's source
const INST = path.join(R, "installer");
const goFiles = fs.readdirSync(INST).filter((f) => f.endsWith(".go") && !f.endsWith("_test.go"));
const src = Object.fromEntries(goFiles.map((f) => [f, fs.readFileSync(path.join(INST, f), "utf8")]));
const code = (t) => t.replace(/\/\/.*$/gm, ""); // comments don't run
const RISKY = [
  [/powershell|pwsh/i, "PowerShell"],
  [/cmd\.exe|"cmd"|\/c\s/i, "cmd"],
  [/wscript|cscript|mshta|rundll32|regsvr32/i, "script hosts"],
  [/schtasks|ITaskService|CurrentVersion\\\\Run|RunOnce/i, "scheduled tasks or start-up entries"],
  [/LOCAL_MACHINE|HKLM/i, "the machine-wide registry"],
  [/Zone\.Identifier|Unblock/i, "removing the downloaded-file mark"],
  [/Set-MpPreference|Add-MpPreference|DisableRealtime|Windows Defender/i, "changing antivirus settings"],
  [/bitsadmin|certutil|URLDownloadToFile/i, "download-and-run tools"],
  [/MOVEFILE_DELAY_UNTIL_REBOOT|MoveFileEx/i, "deleting files at the next start"],
  [/runas|ShellExecute/i, "asking for administrator rights"],
];
const found = [];
for (const [f, t] of Object.entries(src)) for (const [re, what] of RISKY) if (re.test(code(t))) found.push(`${f}: ${what}`);
check("installer: nothing that looks like malware", found.length === 0, found.length ? JSON.stringify(found) : "");
const runs = Object.values(src).flatMap((t) => [...code(t).matchAll(/exec\.Command\(([^,)]+)/g)].map((m) => m[1].trim()));
check("installer starts only its own copy and the installed app", runs.length > 0 && runs.every((a) => a === "tmp" || a === "exe"), JSON.stringify(runs));
const win = src["win.go"];
check("installer downloads only over https, checked against the runtime's SHA-256",
  /u\.Scheme != "https"/.test(win) && /fetchVerified\(ctx, winOpener, cfg\.ElectronURL, cfg\.ElectronSHA256/.test(win) && /didn't pass its safety check/.test(src["core.go"]));
check("uninstaller: from Settings > Apps, runs from a copy in %TEMP%, asks before removing settings",
  /UninstallString.*--uninstall/.test(win) && /--from-temp/.test(win) && /Also remove my settings/.test(win));

// ---- the app's main process: starts no other programs
const main = fs.readdirSync(path.join(R, "electron")).filter((f) => f.endsWith(".js"));
const spawns = [];
for (const f of main) {
  const t = fs.readFileSync(path.join(R, "electron", f), "utf8");
  if (/require\(["']child_process["']\)|\bspawn\(|\bexecFile\(|powershell|cmd\.exe|wscript|mshta/i.test(t.replace(/\/\/.*$/gm, ""))) spawns.push(f);
}
check("the app starts no other programs", spawns.length === 0, spawns.length ? JSON.stringify(spawns) : "");
check("no script installer left", !["setup.ps1", "Setup.cmd", "Install.cmd", "Uninstall.cmd"].some((f) => fs.existsSync(path.join(R, "windows", f))));

// ---- Go's own tests (download check, unpacking, swap) and a Windows compile
const go = ["go", "/usr/local/go/bin/go"].find((g) => { try { execFileSync(g, ["version"], { stdio: "ignore" }); return true; } catch { return false; } });
if (go && fs.existsSync(path.join(INST, "payload", "config.json"))) {
  const env = { ...process.env, GOFLAGS: "-mod=mod" };
  let out = "";
  try {
    out = execFileSync(go, ["test", "./..."], { cwd: INST, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    check("installer: go test", /^ok\s/m.test(out), out.trim());
  } catch (e) { check("installer: go test", false, String(e.stdout || "") + String(e.stderr || "")); }
  try {
    execFileSync(go, ["vet", "./..."], { cwd: INST, env: { ...env, GOOS: "windows", GOARCH: "amd64" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    check("installer: go vet for Windows", true);
  } catch (e) { check("installer: go vet for Windows", false, String(e.stdout || "") + String(e.stderr || "")); }
} else console.log("installer: go test skipped (needs Go and a build: node tools/build-win.js x64)");

// ---- the built installer
const exePath = path.join(R, "dist", "EaglesPDF-Setup.exe");
if (fs.existsSync(exePath)) {
  const b = fs.readFileSync(exePath);
  const pe = b.readUInt32LE(0x3c);
  const opt = pe + 24;
  check("setup is a 64-bit Windows GUI program",
    b.toString("latin1", 0, 2) === "MZ" && b.toString("latin1", pe, pe + 4) === "PE\0\0" && b.readUInt16LE(pe + 4) === 0x8664 && b.readUInt16LE(opt) === 0x20b && b.readUInt16LE(opt + 68) === 2);
  const u16 = (s) => Buffer.from(s, "utf16le");
  const has = (s) => b.indexOf(typeof s === "string" ? Buffer.from(s, "latin1") : s) >= 0;
  check("setup says what it is (version info)", ["Eagles PDF viewer", "Eagles PDF viewer setup", "EaglesPDF-Setup.exe", pkg.version + ".0"].every((s) => has(u16(s))));
  check("setup asks for no administrator rights and uses the modern controls",
    has('level="asInvoker"') && has("Microsoft.Windows.Common-Controls") && !has('level="requireAdministrator"') && !has('level="highestAvailable"'));
  const pay = path.join(INST, "payload");
  const cfg = JSON.parse(fs.readFileSync(path.join(pay, "config.json"), "utf8"));
  const electron = require(path.join(R, "node_modules", "electron", "package.json")).version;
  check("setup holds this version's settings", has(fs.readFileSync(path.join(pay, "config.json"))) && cfg.version === pkg.version && cfg.electron === electron &&
    cfg.electronUrl === `https://github.com/electron/electron/releases/download/v${electron}/electron-v${electron}-win32-x64.zip` && /^[0-9a-f]{64}$/.test(cfg.electronSha256) && cfg.electronSize > 50e6, JSON.stringify(cfg));
  const gz = fs.readFileSync(path.join(pay, "app.asar.gz"));
  const asar = path.join(R, "dist", "EaglesPDF-win-x64", "resources", "app.asar");
  check("setup holds this version of the app", has(gz) && (!fs.existsSync(asar) || zlib.gunzipSync(gz).equals(fs.readFileSync(asar))), (b.length / 1e6).toFixed(1) + " MB");
}

// ---- the update the installed app downloads: only the app
const appZip = path.join(R, "dist", "EaglesPDF-App.zip");
if (fs.existsSync(appZip)) {
  const names = execFileSync("unzip", ["-Z1", appZip], { encoding: "utf8" }).split("\n").filter(Boolean).filter((n) => !n.endsWith("/"));
  check("the update holds only the app (files/app.asar)", names.length === 1 && names[0] === "files/app.asar", JSON.stringify(names));
}
console.log(results.every(Boolean) ? "no errors" : "ERRORS");
