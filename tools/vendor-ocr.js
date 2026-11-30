// Copies the text recognition (OCR) engine from node_modules into
// app/vendor/tesseract/, where the app loads it from, so OCR works offline:
// Tesseract.js, its WebAssembly core (the SIMD build of the LSTM engine) and
// the English model (tessdata 4.0.0 best_int). Runs after `npm install`.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NM = path.join(ROOT, "node_modules");
const dst = path.join(ROOT, "app", "vendor", "tesseract");
const files = [
  ["tesseract.js/dist/tesseract.esm.min.js", "tesseract.esm.min.js"],
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
  ["tesseract.js/LICENSE.md", "LICENSE-tesseract.js.txt"],
  ["tesseract.js-core/LICENSE", "LICENSE-tesseract-core.txt"],
];
if (!fs.existsSync(path.join(NM, "tesseract.js"))) {
  console.warn("vendor-ocr: node_modules/tesseract.js not found; run npm install first");
  process.exit(0);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
for (const [from, to] of files) {
  const src = path.join(NM, from);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dst, to));
  else if (!/LICENSE/.test(to)) throw new Error("vendor-ocr: missing " + from);
}
console.log("vendor-ocr: copied Tesseract.js", require(path.join(NM, "tesseract.js", "package.json")).version, "and the English model into app/vendor/tesseract");
