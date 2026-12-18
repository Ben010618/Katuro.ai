import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
// The website needs ABSOLUTE asset paths: with './', a page like /lesson-gen/step-3
// asked for /lesson-gen/assets/index.js, got GitHub Pages' 404 page instead, and
// stayed blank (seen 2026-10-03 after a reload on Step 3). KaTuroDesk loads
// dist/index.html from disk (file://), which needs RELATIVE paths, so desktop
// builds use `vite build --mode desk`. The phone app (Capacitor, Katuro_App/) serves the
// files from a local origin, so it uses relative paths too: `vite build --mode mobile`.
export const baseFor = (mode) => (mode === 'desk' || mode === 'mobile' ? './' : '/')

// The phone app's files go to dist-mobile/ (Katuro_App/capacitor.config.json webDir), so they
// never mix with the website/KaTuroDesk dist/.
export const outDirFor = (mode) => (mode === 'mobile' ? 'dist-mobile' : 'dist')

// KaTuroDesk's voice on the laptop (Piper, see src/services/desk/voice/piperVoice.js) needs its
// engine files next to index.html, so it works offline. Desktop builds only: the website
// never uses them, so they are not uploaded there.
const DESK_VOICE_FILES = {
  'ort-wasm-simd-threaded.mjs': 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm': 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  'piper_phonemize.wasm': 'node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.wasm',
  'piper_phonemize.data': 'node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.data',
}
// KaTuroDesk reads scans and photos on the laptop (Tesseract, see src/services/desk/readers/ocr.js):
// its worker, engine (the .wasm.js files hold the WebAssembly) and the English + Tagalog data.
// Three engine builds, because Tesseract picks the fastest one this computer's CPU supports.
const DESK_OCR_FILES = {
  'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'lang/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'lang/tgl.traineddata.gz': 'node_modules/@tesseract.js-data/tgl/4.0.0/tgl.traineddata.gz',
}
// KaTuroDesk opens from the computer: the Google Fonts sheet must not hold the first screen
// while a slow school connection fetches it (or until it fails offline). It loads alongside;
// the text shows at once in the fallback font.
export function deskFontsLater(html) {
  return html.replace(
    /<link href="(https:\/\/fonts\.googleapis\.com\/[^"]+)" rel="stylesheet" \/>/,
    '<link href="$1" rel="stylesheet" media="print" onload="this.media=\'all\'" />',
  )
}

export function deskVoiceAssets(mode) {
  return {
    name: 'desk-voice-assets',
    apply: 'build',
    transformIndexHtml(html) {
      return mode === 'desk' ? deskFontsLater(html) : html
    },
    generateBundle() {
      if (mode !== 'desk') return
      for (const [name, from] of Object.entries(DESK_VOICE_FILES)) {
        this.emitFile({ type: 'asset', fileName: `desk-voice/${name}`, source: fs.readFileSync(path.resolve(from)) })
      }
      for (const [name, from] of Object.entries(DESK_OCR_FILES)) {
        this.emitFile({ type: 'asset', fileName: `desk-ocr/${name}`, source: fs.readFileSync(path.resolve(from)) })
      }
    },
  }
}

export default defineConfig(({ mode }) => ({
  base: baseFor(mode),
  build: { outDir: outDirFor(mode) },
  plugins: [
    react(),
    tailwindcss(),
    deskVoiceAssets(mode),
  ],
  resolve: {
    alias: [
      // Piper's engine: the variant that loads its .wasm from desk-voice/ (shipped once),
      // instead of the "bundle" variant that makes Vite copy a second 14 MB .wasm into assets.
      { find: /^onnxruntime-web\/wasm$/, replacement: path.resolve('node_modules/onnxruntime-web/dist/ort.wasm.min.mjs') },
    ],
  },
  test: {
    environment: 'node',
    globals: true,
    // Desk agent tests build real Excel/Word files; on a busy PC 5s was occasionally too short.
    testTimeout: 20000,
    // In-memory localStorage/sessionStorage for stores that persist (see the file).
    setupFiles: ['./tests/setup/browserStorage.js'],
  },
}))