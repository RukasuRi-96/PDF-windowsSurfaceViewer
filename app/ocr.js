// Text recognition (OCR) with Tesseract, shipped with the app so it works
// offline: the English model and the LSTM engine, in its own worker. The
// recognizer is started on first use (about a second) and stopped after a
// minute without work, as it takes around 100 MB.
const BASE = new URL("./vendor/tesseract/", import.meta.url).href;
const IDLE_MS = 60e3;
let workerP = null, idle = 0, chain = Promise.resolve(), listen = null;

function recognizer() {
  clearTimeout(idle);
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = (await import(BASE + "tesseract.esm.min.js")).default;
      return createWorker("eng", 1 /* LSTM only */, {
        workerPath: BASE + "worker.min.js",
        corePath: BASE + "tesseract-core-simd-lstm.wasm.js",
        langPath: BASE.replace(/\/$/, ""),
        gzip: true,
        cacheMethod: "none",
        workerBlobURL: false,
        logger: (m) => listen?.(m),
        errorHandler: (e) => console.info("OCR:", e),
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

function rest() {
  clearTimeout(idle);
  idle = setTimeout(stopOcr, IDLE_MS);
}

// Stop the recognizer now (also cancels what it's reading).
export async function stopOcr() {
  clearTimeout(idle);
  const p = workerP;
  workerP = null;
  if (p) { try { await (await p).terminate(); } catch {} }
}

// Read the text in an image (a PNG Blob, canvas, ...). One at a time.
// Resolves with { text, words: [{ text, conf, box: [x0, y0, x1, y1], base, line }] },
// boxes in image pixels; `base` is the line's baseline at the word's middle,
// `line` numbers the lines.
// onProgress(0..1) while it reads.
export function recognize(image, { onProgress } = {}) {
  const job = chain.then(async () => {
    const w = await recognizer();
    listen = (m) => { if (m.status === "recognizing text") onProgress?.(m.progress || 0); };
    try {
      const r = await w.recognize(image, {}, { text: true, blocks: true });
      return { text: (r.data.text || "").replace(/\n{3,}/g, "\n\n").trim(), words: wordsOf(r.data) };
    } finally {
      listen = null;
      rest();
    }
  });
  chain = job.catch(() => {});
  return job;
}

function wordsOf(data) {
  const out = [];
  let line = 0;
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    line++;
    const bl = l.baseline;
    for (const w of l.words || []) {
      const t = (w.text || "").trim();
      if (!t) continue;
      const box = [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1];
      let base = box[3];
      if (bl && bl.x1 !== bl.x0) {
        const xm = (box[0] + box[2]) / 2;
        base = bl.y0 + ((bl.y1 - bl.y0) * (xm - bl.x0)) / (bl.x1 - bl.x0);
        if (!(base > box[1] && base <= box[3] + 2)) base = box[3];
      }
      out.push({ text: t, conf: w.confidence, box, base, line });
    }
  }
  return out;
}
