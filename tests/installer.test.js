// What the installer and the app run on Windows must not look like malware
// to antivirus software (plain Node, reads the files): no encoded or hidden
// PowerShell, no reading other programs' command lines, no decoding base64,
// no Invoke-Expression, no removing Windows' "downloaded from the internet"
// mark, no downloading scripts; and the app's main process starts no other
// programs at all (updates are saved files the app starts itself). Also: the
// installer is plain ASCII, and the setup package holds only what it should.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const R = path.join(__dirname, "..");

const RISKY = [
  [/-EncodedCommand|-enc\b/i, "encoded PowerShell"],
  [/FromBase64String/i, "decoding base64"],
  [/Win32_Process|CommandLine/i, "reading other programs' command lines"],
  [/\b(iex|Invoke-Expression)\b/i, "Invoke-Expression"],
  [/Unblock-File|Zone\.Identifier/i, "removing the downloaded-file mark"],
  [/-WindowStyle\s+Hidden|windowsHide/i, "hidden windows"],
  [/DownloadString|DownloadFile|Net\.WebClient|bitsadmin|certutil/i, "download-and-run tools"],
  [/Set-MpPreference|Add-MpPreference|DisableRealtime/i, "changing antivirus settings"],
];
const scripts = ["windows/setup.ps1", "windows/Setup.cmd", "windows/Uninstall.cmd", "windows/Install.cmd"];
const found = [];
for (const f of scripts) {
  const text = fs.readFileSync(path.join(R, f), "utf8");
  // comments don't run
  const code = text.split(/\r?\n/).filter((l) => !/^\s*(#|rem\b|::)/i.test(l)).join("\n");
  for (const [re, what] of RISKY) if (re.test(code)) found.push(`${f}: ${what}`);
}
console.log("installer scripts: nothing that looks like malware", found.length === 0, found.length ? JSON.stringify(found) : "");

// The app's main process: starts no other programs.
const main = fs.readdirSync(path.join(R, "electron")).filter((f) => f.endsWith(".js"));
const spawns = [];
for (const f of main) {
  const t = fs.readFileSync(path.join(R, "electron", f), "utf8");
  if (/require\(["']child_process["']\)|\bspawn\(|\bexecFile\(|powershell|cmd\.exe|wscript|mshta/i.test(t.replace(/\/\/.*$/gm, ""))) spawns.push(f);
}
console.log("the app starts no other programs:", spawns.length === 0, spawns.length ? JSON.stringify(spawns) : "");

// The uninstaller: plain commands (no PowerShell), says "removed" only once
// the program folder is gone, waits for the app to close, clears leftovers,
// asks before removing settings, removes the folder last on one line (it may
// be running from inside it), and doesn't hide a delayed delete in the
// background.
{
  const u = fs.readFileSync(path.join(R, "windows/Uninstall.cmd"), "utf8");
  const lines = u.split(/\r?\n/).filter((l) => l.trim() && !/^\s*rem\b/i.test(l));
  const last = lines[lines.length - 1];
  const checks = {
    noPowerShell: !/powershell/i.test(u),
    waitsForTheApp: /tasklist .*EaglesPDF\.exe/i.test(u) && /taskkill \/im EaglesPDF\.exe/i.test(u),
    shortcuts: /Start Menu\\Programs\\Eagles PDF viewer\.lnk/.test(u) && /Desktop\\Eagles PDF viewer\.lnk/.test(u) && /OneDrive/.test(u),
    leftovers: /%DEST%\.old/.test(u) && /%DEST%\.new/.test(u) && /%DATA%\\versions/.test(u),
    asksAboutSettings: /choice \/c YN/i.test(u) && /if errorlevel 2 goto keepdata/i.test(u),
    folderLastOnOneLine: /^\(if exist "%DEST%" rmdir \/s \/q "%DEST%"/.test(last) && /has been removed/.test(last) && /could not be removed/.test(last),
    removedOnlyAfterwards: u.indexOf("has been removed") === u.lastIndexOf("has been removed") && lines.indexOf(last) === lines.findIndex((l) => /has been removed/.test(l)),
    leavesTheFolderFirst: /cd \/d "%TEMP%"/i.test(u),
    noHiddenDelete: !/start\s+""\s+\/min/i.test(u),
  };
  console.log("uninstaller:", JSON.stringify(checks), Object.values(checks).every(Boolean));
}

// ASCII only (Windows PowerShell 5.1 reads a file without a BOM as ANSI).
const nonAscii = scripts.filter((f) => /[^\x00-\x7f]/.test(fs.readFileSync(path.join(R, f), "utf8")));
console.log("installer scripts are plain ASCII:", nonAscii.length === 0, nonAscii.join(" "));

// The published setup package: only these files.
const zip = path.join(R, "downloads", "EaglesPDF-Setup.zip");
if (fs.existsSync(zip)) {
  const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n").filter(Boolean).filter((n) => !n.endsWith("/"));
  const ok = names.every((n) => /^(Install Eagles PDF viewer\.cmd|README\.txt|files\/(app\.asar|setup\.ps1|Uninstall\.cmd|icon\.ico|licenses\/[^/]+\.txt))$/.test(n));
  console.log("setup package holds only the app, its installer, readme, icon and licenses:", ok, ok ? names.length + " files" : JSON.stringify(names));
}
console.log("no errors");
