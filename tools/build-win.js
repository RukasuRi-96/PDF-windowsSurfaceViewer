// Builds the Windows app: dist/EaglesPDF-win-<arch>/ and a .zip of it; for
// x64 also the installer, dist/EaglesPDF-Setup.exe (needs Go and go-winres:
// go install github.com/tc-hib/go-winres@v0.3.3), and the update the
// installed app downloads, dist/EaglesPDF-App.zip.
// usage: node tools/build-win.js [x64|arm64]
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { packager } = require("@electron/packager");

const ROOT = path.join(__dirname, "..");
const arch = process.argv[2] || "x64";
const pkg = require(path.join(ROOT, "package.json"));
const electronVersion = require(path.join(ROOT, "node_modules", "electron", "package.json")).version;
const DIST = path.join(ROOT, "dist");
const STAGE = path.join(DIST, "stage");

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// A program: on PATH, or one of the given places.
function findTool(name, places = [], hint) {
  const exts = process.platform === "win32" ? [".exe", ""] : [""];
  for (const d of (process.env.PATH || "").split(path.delimiter)) for (const e of exts) {
    const p = path.join(d, name + e);
    if (d && fs.existsSync(p)) return p;
  }
  for (const p of places) if (fs.existsSync(p)) return p;
  throw new Error(hint || name + " not found");
}

function findCachedElectronZip(name) {
  const os = require("os");
  const roots = [process.env.electron_config_cache, path.join(os.homedir(), ".cache", "electron"), path.join(os.homedir(), "AppData", "Local", "electron", "Cache"), path.join(os.homedir(), "Library", "Caches", "electron")].filter(Boolean);
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r)) {
      const p = path.join(r, d, name);
      if (fs.existsSync(p)) return p;
      if (d === name) return path.join(r, d);
    }
  }
  throw new Error("Electron zip not found in cache: " + name);
}

(async () => {
  // 1. Stage only what the app needs at runtime (no node_modules).
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  copyDir(path.join(ROOT, "app"), path.join(STAGE, "app"));
  copyDir(path.join(ROOT, "electron"), path.join(STAGE, "electron"));
  fs.writeFileSync(path.join(STAGE, "package.json"), JSON.stringify({
    name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, main: pkg.main,
  }, null, 2));

  // 2. Package with Electron for Windows.
  const [outDir] = await packager({
    dir: STAGE,
    out: DIST,
    platform: "win32",
    arch,
    electronVersion,
    name: "EaglesPDF",
    executableName: "EaglesPDF",
    appVersion: pkg.version,
    icon: path.join(ROOT, "electron", "icon.ico"),
    asar: true,
    overwrite: true,
    prune: false,
    appCopyright: "Eagles PDF viewer",
    win32metadata: {
      CompanyName: "Eagles",
      FileDescription: "Eagles PDF viewer",
      ProductName: "Eagles PDF viewer",
      InternalName: "EaglesPDF",
      OriginalFilename: "EaglesPDF.exe",
    },
  });

  // 3. Trim UI translations we don't use (Chromium falls back to en-US).
  const loc = path.join(outDir, "locales");
  for (const f of fs.readdirSync(loc)) if (!/^en-(US|GB)\.pak$/.test(f)) fs.rmSync(path.join(loc, f));

  // 4. Readme (this folder runs as it is: EaglesPDF.exe).
  fs.writeFileSync(path.join(outDir, "README.txt"), fs.readFileSync(path.join(ROOT, "windows", "README.txt"), "utf8").replace("__APP_VERSION__", pkg.version).replace(/\r?\n/g, "\r\n"));

  const lic = path.join(outDir, "licenses");
  fs.mkdirSync(lic, { recursive: true });
  fs.copyFileSync(path.join(ROOT, "node_modules", "mupdf", "LICENSE"), path.join(lic, "MuPDF-AGPL-3.0.txt"));
  fs.copyFileSync(path.join(ROOT, "node_modules", "lucide-static", "LICENSE"), path.join(lic, "Lucide-ISC.txt"));
  fs.copyFileSync(path.join(ROOT, "node_modules", "tesseract.js", "LICENSE.md"), path.join(lic, "Tesseract.js-Apache-2.0.txt"));
  fs.copyFileSync(path.join(ROOT, "node_modules", "tesseract.js-core", "LICENSE"), path.join(lic, "Tesseract-core-Apache-2.0.txt"));
  fs.copyFileSync(path.join(outDir, "LICENSE"), path.join(lic, "Electron-MIT.txt"));

  // 5. Zip.
  const folder = `EaglesPDF-win-${arch}`;
  const final = path.join(DIST, folder);
  fs.rmSync(final, { recursive: true, force: true });
  fs.renameSync(outDir, final);
  const zip = path.join(DIST, `${folder}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync("zip", ["-q", "-r", "-9", zip, folder], { cwd: DIST });
  fs.rmSync(STAGE, { recursive: true, force: true });
  console.log("Built", zip, (fs.statSync(zip).size / 1e6).toFixed(1) + " MB");

  // 6. The installer, EaglesPDF-Setup.exe (installer/, Go): a Windows
  //    program with the app inside; on the PC it fetches the official
  //    Electron runtime from GitHub and checks its SHA-256. And the update
  //    the installed app downloads: a zip with only files/app.asar.
  if (arch === "x64") {
    const cacheZip = findCachedElectronZip(`electron-v${electronVersion}-win32-x64.zip`);
    const zipBytes = fs.readFileSync(cacheZip);
    const sha = require("crypto").createHash("sha256").update(zipBytes).digest("hex");
    const INST = path.join(ROOT, "installer");
    const pay = path.join(INST, "payload");
    fs.rmSync(pay, { recursive: true, force: true });
    fs.mkdirSync(pay, { recursive: true });
    fs.writeFileSync(path.join(pay, "config.json"), JSON.stringify({
      version: pkg.version, electron: electronVersion,
      electronUrl: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-win32-x64.zip`,
      electronSha256: sha, electronSize: zipBytes.length,
    }, null, 2));
    const asar = fs.readFileSync(path.join(final, "resources", "app.asar"));
    fs.writeFileSync(path.join(pay, "app.asar.gz"), require("zlib").gzipSync(asar, { level: 9 }));
    fs.copyFileSync(path.join(ROOT, "electron", "icon.ico"), path.join(pay, "icon.ico"));
    copyDir(path.join(final, "licenses"), path.join(pay, "licenses"));

    const go = findTool("go", ["/usr/local/go/bin/go"]);
    const gopath = execFileSync(go, ["env", "GOPATH"], { encoding: "utf8" }).trim();
    const winres = findTool("go-winres", [path.join(gopath, "bin", "go-winres"), path.join(gopath, "bin", "go-winres.exe")],
      "go-winres not found: go install github.com/tc-hib/go-winres@v0.3.3");
    const v4 = pkg.version + ".0";
    for (const f of fs.readdirSync(INST)) if (f.endsWith(".syso")) fs.rmSync(path.join(INST, f));
    execFileSync(winres, ["make", "--in", "winres/winres.json", "--arch", "amd64", "--product-version", v4, "--file-version", v4], { cwd: INST, stdio: "inherit" });
    const exe = path.join(DIST, "EaglesPDF-Setup.exe");
    fs.rmSync(exe, { force: true });
    execFileSync(go, ["build", "-trimpath", "-ldflags", "-H windowsgui -s -w -buildid=", "-o", exe, "."], {
      cwd: INST, stdio: "inherit", env: { ...process.env, GOOS: "windows", GOARCH: "amd64", CGO_ENABLED: "0", GOFLAGS: "-mod=mod" },
    });
    console.log("Built", exe, (fs.statSync(exe).size / 1e6).toFixed(1) + " MB", "(electron sha256 " + sha + ")");

    const upd = path.join(DIST, "update");
    fs.rmSync(upd, { recursive: true, force: true });
    fs.mkdirSync(path.join(upd, "files"), { recursive: true });
    fs.writeFileSync(path.join(upd, "files", "app.asar"), asar);
    const uzip = path.join(DIST, "EaglesPDF-App.zip");
    fs.rmSync(uzip, { force: true });
    execFileSync("zip", ["-q", "-r", "-9", "-X", uzip, "files"], { cwd: upd });
    fs.rmSync(upd, { recursive: true, force: true });
    // (the script installer of 1.14 and earlier)
    fs.rmSync(path.join(DIST, "EaglesPDF-Setup"), { recursive: true, force: true });
    fs.rmSync(path.join(DIST, "EaglesPDF-Setup.zip"), { force: true });
    console.log("Built", uzip, (fs.statSync(uzip).size / 1e6).toFixed(1) + " MB", "(the update)");
  }
})().catch((e) => { console.error(e); process.exit(1); });
