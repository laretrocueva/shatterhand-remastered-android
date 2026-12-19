/**
 * Shatterhand Remastered Edition — Main Application Controller
 * NES Emulator (jsnes) + Live Palette/Shader Pipeline + Hot Cheats +
 * SELECT+START Hot Menu + MSU-1 Audio + Touch & Gamepad Support
 */
(function () {
  'use strict';

  const STORAGE_SETTINGS = 'shatterhand_byor_settings_v1';
  const STORAGE_SLOT_PREFIX = 'shatterhand_byor_slot_';
  const STORAGE_ROM_B64 = 'shatterhand_byor_rom_b64';
  const STORAGE_ROM_NAME = 'shatterhand_byor_rom_name';

  // Safe exact-length in-place Spanish text patches (applied in-memory when Shatterhand EU ROM is loaded)
  const SHATTERHAND_ES_PATCHES = [
    { offset: 0x098f1, from: 'START',      to: 'JUGAR' },
    { offset: 0x09a1a, from: 'CONTINUE',   to: 'SEGUIR  ' },
    { offset: 0x09a25, from: 'END',        to: 'FIN' },
    { offset: 0x09d5e, from: 'SCORE',      to: 'PUNT.' },
    { offset: 0x09d74, from: 'SCORE',      to: 'PUNT.' },
    { offset: 0x09d85, from: 'CONTINUE',   to: 'SEGUIR  ' },
    { offset: 0x09df5, from: 'SCORE',      to: 'PUNT.' },
    { offset: 0x09e0a, from: 'LIFE',       to: 'VIDA' },
    { offset: 0x09e25, from: 'ENDING',     to: 'FINAL ' },
    { offset: 0x09e2f, from: 'STAFF ROLL', to: 'CREDITOS  ' },
    { offset: 0x09e3d, from: 'LAST DEMO',  to: 'DEMO FIN.' },
    { offset: 0x09e4a, from: 'TEST MODE',  to: 'MODO TEST' },
    { offset: 0x09e6e, from: 'BOSS A',     to: 'JEFE A' },
    { offset: 0x09e77, from: 'BOSS B',     to: 'JEFE B' },
    { offset: 0x09e80, from: 'BOSS C',     to: 'JEFE C' },
    { offset: 0x09e89, from: 'BOSS D',     to: 'JEFE D' },
    { offset: 0x09e92, from: 'BOSS E',     to: 'JEFE E' },
    { offset: 0x09e9b, from: 'BOSS F',     to: 'JEFE F' },
    { offset: 0x0c453, from: 'SOUND',      to: 'AUDIO' },
    { offset: 0x0c463, from: 'MUSIC',      to: 'MUSIC' }
  ];

  const DEFAULT_SETTINGS = {
    shader: 'crt-glow',
    palette: 'vibrant',
    aspect: 'cine169',
    scanlines: 45,
    brightness: 106,
    saturation: 118,
    zoom: 100,
    modernHud: true,
    nesVol: 85,
    muted: false,
    uiSounds: true,
    romLang: 'es', // 'es' | 'orig'
    touchOpacity: 82,
    haptics: true,
    showTouch: true,
    autoHideTouchOnGamepad: true,
    swapAB: false,
    cheats: {
      infHealth: false,
      infLives: false,
      infCoins: false,
      invincible: false,
      maxPower: false,
      slowMo: false,
      turbo: false
    }
  };

  const CHEAT_DEFS = [
    { id: 'infHealth',  name: 'Energía Infinita',        desc: 'Salud siempre al máximo (05C5:08)' },
    { id: 'infLives',   name: 'Vidas Infinitas',         desc: '9 vidas bloqueadas en RAM (071C:09)' },
    { id: 'infCoins',   name: 'Monedas Infinitas',       desc: 'Oro máximo para mejoras (05C6/C7)' },
    { id: 'invincible', name: 'Traje Robot Invencible',  desc: 'Inmunidad activa en combate (05C2:7E)' },
    { id: 'maxPower',   name: 'Puños Máximo Poder',      desc: 'Chaleco rojo y golpe nivel 3 (05C8:03)' },
    { id: 'slowMo',     name: 'Cámara Lenta Táctica',    desc: 'Reduce la velocidad al 50%' },
    { id: 'turbo',      name: 'Modo Turbo (150%)',       desc: 'Acción acelerada estilo arcade' }
  ];

  // State
  let settings = loadSettings();
  let nes = null;
  let running = false;
  let inGame = false;
  let menuOpen = false;
  let rafId = null;
  let lastTime = 0;
  let frameAccum = 0;
  let gamepadConnected = false;

  // Audio (Pure NES APU with native sample-rate sync, DC-blocker, soft limiter & zero-pop underrun smoothing)
  let audioCtx = null;
  let scriptNode = null;
  let nesGainNode = null;
  const AUDIO_BUF_SIZE = 16384;
  const AUDIO_BUF_MASK = AUDIO_BUF_SIZE - 1;
  const audioRingL = new Float32Array(AUDIO_BUF_SIZE);
  const audioRingR = new Float32Array(AUDIO_BUF_SIZE);
  let audioWritePtr = 0;
  let audioReadPtr = 0;
  let lastSampleL = 0;
  let lastSampleR = 0;
  let pausedByLifecycle = false;
  let hudTick = 0;

  // Fast 64-color NES palette cache (eliminates 61,440 float ops/frame on handheld CPUs)
  let paletteCacheKey = '';
  const paletteCache = new Map();

  // Canvas (Standard 256x240 + Widescreen PPU 424x240 + 64x60 Ambilight)
  const canvas = document.getElementById('nes-canvas');
  const ctx2d = canvas.getContext('2d', { alpha: false });
  const imageData = ctx2d.createImageData(256, 240);
  const buf32 = new Uint32Array(imageData.data.buffer);

  const WIDE_W = 424;
  const WIDE_PAD = 84; // 84 + 256 + 84 = 424 (16:9 exact with 1:1 square NES pixels)
  const wideImageData = ctx2d.createImageData(WIDE_W, 240);
  const wideBuf32 = new Uint32Array(wideImageData.data.buffer);
  // Per-scanline exact PPU scroll capture (eliminates VBlank $2006 scroll corruption & parallax splits)
  const scanScrollX = new Int16Array(240);
  const scanScrollY = new Int16Array(240);
  const scanBgPat = new Int16Array(240);
  const scanValid = new Uint8Array(240);
  let lastValidColLeft = new Int16Array(30);
  let lastValidColRight = new Int16Array(30);

  const ambiCanvas = document.getElementById('ambilight-canvas');
  const ambiCtx = ambiCanvas.getContext('2d', { alpha: false });
  const robotHudCanvas = document.getElementById('mhud-robot-canvas');
  const robotHudCtx = robotHudCanvas ? robotHudCanvas.getContext('2d', { alpha: false }) : null;
  let ambiFrameTick = 0;

  // Input tracking (for SELECT + START hot-menu combo)
  const btnHeld = { SELECT: false, START: false };
  let comboLock = false;

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const homeScreen = $('home-screen');
  const gameScreen = $('game-screen');
  const overlayMenu = $('overlay-menu');
  const crtFrame = $('crt-frame');
  const toastEl = $('toast');

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS);
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        cheats: { ...DEFAULT_SETTINGS.cheats, ...(parsed.cheats || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  function saveSettings() {
    try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); } catch {}
    updateHomeSummaries();
    updateHudBadges();
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  }

  function haptic(ms = 14) {
    if (!settings.haptics) return;
    if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
      window.AndroidBridge.vibrate(ms);
    } else if (navigator.vibrate) {
      navigator.vibrate(ms);
    }
  }

  // =========================================================
  // COLOR PALETTE TRANSFORM (REAL-TIME PER-FRAME REMASTERING)
  // =========================================================
  function transformPixel(rgb24) {
    const p = settings.palette;
    if (p !== paletteCacheKey) {
      paletteCacheKey = p;
      paletteCache.clear();
    }
    const cached = paletteCache.get(rgb24);
    if (cached !== undefined) return cached;

    let r = rgb24 & 0xFF;
    let g = (rgb24 >> 8) & 0xFF;
    let b = (rgb24 >> 16) & 0xFF;

    if (p === 'vibrant') {
      r = Math.min(255, (r * 1.08 + 4) | 0);
      g = Math.min(255, (g * 1.05 + 2) | 0);
      b = Math.min(255, (b * 1.12 + 6) | 0);
    } else if (p === 'ntsc') {
      const nr = Math.min(255, (r * 1.10 + g * 0.06) | 0);
      const ng = Math.min(255, (g * 1.02 + r * 0.04) | 0);
      const nb = Math.min(255, (b * 0.92 + 4) | 0);
      r = nr; g = ng; b = nb;
    } else if (p === 'cyber') {
      const nr = Math.min(255, (r * 1.14 + b * 0.08) | 0);
      const ng = Math.min(255, (g * 1.04 + b * 0.10) | 0);
      const nb = Math.min(255, (b * 1.24 + 10) | 0);
      r = nr; g = ng; b = nb;
    } else if (p === 'oled') {
      r = r < 24 ? 0 : Math.min(255, ((r - 12) * 1.15) | 0);
      g = g < 24 ? 0 : Math.min(255, ((g - 12) * 1.15) | 0);
      b = b < 24 ? 0 : Math.min(255, ((b - 12) * 1.15) | 0);
    }
    const res = 0xFF000000 | (b << 16) | (g << 8) | r;
    paletteCache.set(rgb24, res);
    return res;
  }

  // =========================================================
  // AUDIO ENGINE INIT (ANTI-CRACKLE NATIVE RATE + DSP LIMITER)
  // =========================================================
  function getAudioBufferedCount() {
    return (audioWritePtr - audioReadPtr) & AUDIO_BUF_MASK;
  }

  function clearAudioBuffer() {
    audioReadPtr = audioWritePtr;
    lastSampleL = 0;
    lastSampleR = 0;
  }

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      // Use device's native hardware sample rate (48kHz / 44.1kHz) to avoid Android OS resampling jitter
      audioCtx = new AC();

      // DC-blocker high-pass (removes pops/DC offset clicks)
      const dcBlocker = audioCtx.createBiquadFilter();
      dcBlocker.type = 'highpass';
      dcBlocker.frequency.value = 35;

      // Gentle warm low-pass (removes harsh 8-bit aliasing hiss on handheld speakers)
      const antiAlias = audioCtx.createBiquadFilter();
      antiAlias.type = 'lowpass';
      antiAlias.frequency.value = 13500;
      antiAlias.Q.value = 0.7;

      // Soft limiter (prevents speaker distortion/clipping)
      const limiter = audioCtx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;

      nesGainNode = audioCtx.createGain();
      nesGainNode.gain.value = settings.muted ? 0 : (settings.nesVol / 100) * 0.85;

      // 2048-sample buffer (~42ms @ 48kHz): rock-solid anti-stutter across all Android handheld CPUs
      scriptNode = audioCtx.createScriptProcessor(2048, 0, 2);
      scriptNode.onaudioprocess = (e) => {
        const outL = e.outputBuffer.getChannelData(0);
        const outR = e.outputBuffer.getChannelData(1);
        for (let i = 0; i < outL.length; i++) {
          if (running && audioReadPtr !== audioWritePtr) {
            const l = audioRingL[audioReadPtr];
            const r = audioRingR[audioReadPtr];
            audioReadPtr = (audioReadPtr + 1) & AUDIO_BUF_MASK;
            lastSampleL = l;
            lastSampleR = r;
            outL[i] = l;
            outR[i] = r;
          } else {
            // Smooth exponential decay on underrun/pause instead of abrupt 0 -> ZERO clicks/pops!
            lastSampleL *= 0.96;
            lastSampleR *= 0.96;
            outL[i] = lastSampleL;
            outR[i] = lastSampleR;
          }
        }
      };

      scriptNode.connect(dcBlocker);
      dcBlocker.connect(antiAlias);
      antiAlias.connect(limiter);
      limiter.connect(nesGainNode);
      nesGainNode.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playUISound(type = 'select') {
    if (!audioCtx || settings.muted || !settings.uiSounds) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type === 'open' ? 'triangle' : 'sine';
    if (type === 'open') {
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.exponentialRampToValueAtTime(840, t + 0.10);
    } else if (type === 'close') {
      osc.frequency.setValueAtTime(700, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.09);
    } else if (type === 'cheat') {
      osc.frequency.setValueAtTime(523, t);
      osc.frequency.setValueAtTime(659, t + 0.05);
      osc.frequency.setValueAtTime(1046, t + 0.10);
    } else {
      osc.frequency.setValueAtTime(640, t);
      osc.frequency.exponentialRampToValueAtTime(820, t + 0.045);
    }
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (type === 'cheat' ? 0.18 : 0.10));
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.20);
  }

  // =========================================================
  // USER ROM LOADER (BYOR) + IN-MEMORY SPANISH PATCHER
  // =========================================================
  function getStoredRom() {
    try {
      const b64 = localStorage.getItem(STORAGE_ROM_B64);
      const name = localStorage.getItem(STORAGE_ROM_NAME) || 'ROM personalizada.nes';
      return b64 ? { b64, name } : null;
    } catch {
      return null;
    }
  }

  function applySpanishPatchIfMatch(bytes) {
    if (settings.romLang !== 'es') return { bytes, patched: 0 };
    const out = new Uint8Array(bytes);
    let patched = 0;
    for (const p of SHATTERHAND_ES_PATCHES) {
      if (p.offset + p.from.length > out.length) continue;
      let match = true;
      for (let i = 0; i < p.from.length; i++) {
        if (out[p.offset + i] !== p.from.charCodeAt(i)) { match = false; break; }
      }
      if (match) {
        for (let i = 0; i < p.to.length; i++) out[p.offset + i] = p.to.charCodeAt(i);
        patched++;
      }
    }
    return { bytes: out, patched };
  }

  function bytesToBinaryString(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return bin;
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64(bytes) {
    return btoa(bytesToBinaryString(bytes));
  }

  function handleRomFileSelected(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result);
      // Validate iNES header ("NES\x1a")
      if (bytes.length < 16 || bytes[0] !== 0x4E || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1A) {
        showToast('Archivo inválido: debe ser una ROM NES (.nes)');
        return;
      }
      try {
        localStorage.setItem(STORAGE_ROM_B64, bytesToBase64(bytes));
        localStorage.setItem(STORAGE_ROM_NAME, file.name);
      } catch {
        showToast('ROM cargada en memoria (demasiado grande para caché)');
        window.__tempRomBytes = bytes;
        window.__tempRomName = file.name;
      }
      updateHomeSummaries();
      haptic(20);
      showToast(`ROM cargada: ${file.name}`);
    };
    reader.readAsArrayBuffer(file);
  }

  // =========================================================
  // POLISHED 16:9 PPU NAMETABLE WIDESCREEN RENDERER (424x240)
  // =========================================================
  function hookPPUScanlineScroll(ppu) {
    if (!ppu || ppu.__wideHooked) return;
    ppu.__wideHooked = true;
    const origRender = ppu.renderBgScanline.bind(ppu);
    ppu.renderBgScanline = function (bgbuffer, scan) {
      if (bgbuffer && settings.aspect === 'wide-ppu') {
        const y = scan - 1;
        if (y >= 0 && y < 240) {
          scanScrollX[y] = (((ppu.cntH & 1) << 8) + ((ppu.cntHT & 31) << 3) + (ppu.regFH & 7)) & 511;
          scanScrollY[y] = (((ppu.cntV & 1) * 240) + ((ppu.cntVT & 31) << 3) + (ppu.cntFV & 7)) % 480;
          scanBgPat[y] = ppu.f_bgPatternTable === 0 ? 0 : 256;
          scanValid[y] = 1;
        }
      }
      return origRender(bgbuffer, scan);
    };
  }

  function isColumnBlank(ppu, worldCol, ntY) {
    const wx = (worldCol & 63);
    const ntIdx = ntY + (wx >= 32 ? 1 : 0);
    const nt = ppu.nameTable[ppu.ntable1[ntIdx]];
    const col = wx & 31;
    let nonZero = 0;
    for (let r = 2; r < 28; r++) {
      if (nt.tile[(r << 5) + col] !== 0) {
        if (++nonZero >= 2) return false;
      }
    }
    return true;
  }

  function samplePPUTilePixel(ppu, wx, wy, bgPatOffset, isClassic, bgCol) {
    const wx512 = wx & 511;
    const wy480 = wy % 480;
    const ntIdx = (wy480 >= 240 ? 2 : 0) + (wx512 >= 256 ? 1 : 0);
    const nt = ppu.nameTable[ppu.ntable1[ntIdx]];
    const localY = wy480 >= 240 ? wy480 - 240 : wy480;
    const tileX = (wx512 & 255) >> 3;
    const tileY = localY >> 3;
    const cell = (tileY << 5) + tileX;
    const tile = ppu.ptTile[bgPatOffset + nt.tile[cell]];
    if (tile && tile.pix) {
      const cIdx = tile.pix[((localY & 7) << 3) + (wx512 & 7)];
      if (cIdx !== 0) {
        const palRgb = ppu.imgPalette[(nt.attrib[cell] & 12) + cIdx];
        return isClassic ? (0xFF000000 | palRgb) : transformPixel(palRgb);
      }
    }
    return bgCol;
  }

  function renderFrameToCanvas(fb) {
    const isClassic = settings.palette === 'classic';

    if (settings.aspect === 'wide-ppu' && nes && nes.ppu) {
      if (canvas.width !== WIDE_W) canvas.width = WIDE_W;
      const ppu = nes.ppu;
      const bgRgb = ppu.imgPalette[0] || 0;
      const bgCol = isClassic ? (0xFF000000 | bgRgb) : transformPixel(bgRgb);
      const isHorizMirror = ppu.currentMirroring === 1;
      const leftClipped = (ppu.f_bgClipping === 0);

      // Find nearest valid tile columns for seamless offscreen healing (eliminates black vertical stripes)
      const refScrollX = scanValid[120] ? scanScrollX[120] : 0;
      const refScrollY = scanValid[120] ? scanScrollY[120] : 0;
      const refNtY = refScrollY >= 240 ? 2 : 0;
      const startCol = (refScrollX >> 3);

      // Map each of the 12 extended tile columns on left (-12..-1) and right (32..43) to a valid non-blank column
      const leftColMap = new Int16Array(12);
      let goodL = startCol;
      for (let c = 1; c <= 12; c++) {
        const cand = (startCol - c) & 63;
        if (!isHorizMirror && !isColumnBlank(ppu, cand, refNtY)) {
          goodL = cand;
        }
        leftColMap[c - 1] = goodL;
      }

      const rightColMap = new Int16Array(12);
      let goodR = (startCol + 31) & 63;
      for (let c = 0; c < 12; c++) {
        const cand = (startCol + 32 + c) & 63;
        if (!isHorizMirror && !isColumnBlank(ppu, cand, refNtY)) {
          goodR = cand;
        }
        rightColMap[c] = goodR;
      }

      for (let y = 0; y < 240; y++) {
        const dstRow = y * WIDE_W;
        const srcRow = y * 256;
        const sx = scanValid[y] ? scanScrollX[y] : refScrollX;
        const sy = scanValid[y] ? scanScrollY[y] : y;
        const bgPat = scanValid[y] ? scanBgPat[y] : (ppu.f_bgPatternTable === 0 ? 0 : 256);

        // Center 256px exact NES framebuffer
        if (isClassic) {
          for (let x = 0; x < 256; x++) wideBuf32[dstRow + WIDE_PAD + x] = 0xFF000000 | fb[srcRow + x];
        } else {
          for (let x = 0; x < 256; x++) wideBuf32[dstRow + WIDE_PAD + x] = transformPixel(fb[srcRow + x]);
        }

        // Heal NES left-8px hardware clipping stripe (eliminates the vertical black bar at x=84..91)
        if (leftClipped && !isHorizMirror) {
          for (let x = 0; x < 8; x++) {
            if ((fb[srcRow + x] & 0xFFFFFF) === 0) {
              wideBuf32[dstRow + WIDE_PAD + x] = samplePPUTilePixel(ppu, sx + x, sy, bgPat, isClassic, bgCol);
            }
          }
        }

        // Render left 84px seamlessly (all 240 scanlines — no top/bottom black bars!)
        for (let i = 0; i < WIDE_PAD; i++) {
          const offsetFromLeft = WIDE_PAD - i; // 84..1
          const wx = (sx - offsetFromLeft) & 511;
          const colDist = Math.min(11, (offsetFromLeft - 1) >> 3);
          const mappedCol = leftColMap[colDist];
          const healedWx = (mappedCol << 3) + (wx & 7);
          wideBuf32[dstRow + i] = samplePPUTilePixel(ppu, healedWx, sy, bgPat, isClassic, bgCol);
        }

        // Render right 84px seamlessly (all 240 scanlines — no top/bottom black bars!)
        for (let i = 0; i < WIDE_PAD; i++) {
          const wx = (sx + 256 + i) & 511;
          const colDist = Math.min(11, i >> 3);
          const mappedCol = rightColMap[colDist];
          const healedWx = (mappedCol << 3) + (wx & 7);
          wideBuf32[dstRow + WIDE_PAD + 256 + i] = samplePPUTilePixel(ppu, healedWx, sy, bgPat, isClassic, bgCol);
        }
      }

      scanValid.fill(0);
      ctx2d.putImageData(wideImageData, 0, 0);
      return;
    }

    // Standard 256x240 framebuffer
    if (canvas.width !== 256) canvas.width = 256;
    if (isClassic) {
      for (let i = 0; i < 256 * 240; i++) buf32[i] = 0xFF000000 | fb[i];
    } else {
      for (let i = 0; i < 256 * 240; i++) buf32[i] = transformPixel(fb[i]);
    }
    ctx2d.putImageData(imageData, 0, 0);

    // Update 16:9 Ambilight dynamic glow every 3rd frame (~20fps, negligible CPU)
    if (settings.aspect === 'ambi' && (++ambiFrameTick % 3 === 0)) {
      ambiCtx.drawImage(canvas, 0, 0, 64, 60);
    }
  }

  function initNES() {
    const stored = getStoredRom();
    let rawBytes = null;
    if (stored) rawBytes = base64ToBytes(stored.b64);
    else if (window.__tempRomBytes) rawBytes = window.__tempRomBytes;
    if (!rawBytes) return false;

    const { bytes } = applySpanishPatchIfMatch(rawBytes);

    clearAudioBuffer();
    const targetSampleRate = audioCtx ? audioCtx.sampleRate : 44100;

    nes = new window.jsnes.NES({
      sampleRate: targetSampleRate,
      onFrame: renderFrameToCanvas,
      onAudioSample: (l, r) => {
        const next = (audioWritePtr + 1) & AUDIO_BUF_MASK;
        if (next !== audioReadPtr) {
          audioRingL[audioWritePtr] = l;
          audioRingR[audioWritePtr] = r;
          audioWritePtr = next;
        }
      }
    });

    hookPPUScanlineScroll(nes.ppu);
    nes.loadROM(bytesToBinaryString(bytes));
    return true;
  }

  // =========================================================
  // HOT CHEATS ENGINE (APPLIED EVERY FRAME IN RAM)
  // =========================================================
  function applyHotCheats() {
    if (!nes || !nes.cpu || !nes.cpu.mem) return;
    const mem = nes.cpu.mem;
    const c = settings.cheats;
    if (c.infHealth)  mem[0x05C5] = 0x08;
    if (c.infLives)   mem[0x071C] = 0x09;
    if (c.infCoins) { mem[0x05C6] = 0x0F; mem[0x05C7] = 0x27; }
    if (c.invincible) mem[0x05C2] = 0x7E;
    if (c.maxPower)   mem[0x05C8] = 0x03;
  }

  // =========================================================
  // MAIN 60FPS LOOP (AUDIO-LOCKED ADAPTIVE SYNC FOR 60/90/120HZ)
  // =========================================================
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    pollGamepad();

    if (!running || !nes) return;
    if (!lastTime) lastTime = now;
    const dt = Math.min(50, now - lastTime);
    lastTime = now;

    let speed = 1.0;
    if (settings.cheats.slowMo) speed = 0.5;
    else if (settings.cheats.turbo) speed = 1.5;

    const frameMs = 1000 / (60 * speed);
    frameAccum += dt;

    // Adaptive audio-buffer pacing at 1.0x speed eliminates underruns & drift on 60/90/120Hz displays
    if (speed === 1.0 && audioCtx && audioCtx.state === 'running') {
      const buffered = getAudioBufferedCount();
      if (buffered > 6400) {
        // Slightly ahead of audio clock: hold back a tick to keep latency crisp
        frameAccum = Math.min(frameAccum, frameMs * 0.5);
        return;
      }
      if (buffered < 2000 && frameAccum < frameMs) {
        // Audio buffer running low: pull 1 frame immediately to prevent crackle
        frameAccum = frameMs;
      }
    }

    let steps = 0;
    while (frameAccum >= frameMs && steps < 3) {
      applyHotCheats();
      nes.frame();
      frameAccum -= frameMs;
      steps++;
    }
    updateModernGameHud();
  }

  function updateModernGameHud() {
    const hud = $('modern-game-hud');
    const rHud = $('modern-robot-hud');
    if (!hud) return;
    if (!settings.modernHud || !inGame || !nes || !nes.cpu || !nes.cpu.mem) {
      hud.classList.add('hidden');
      if (rHud) rHud.classList.add('hidden');
      return;
    }
    if (++hudTick % 6 !== 0) return;
    const mem = nes.cpu.mem;
    const hp = mem[0x05C5] || 0;
    const lives = mem[0x071C] || 0;
    // Hide on title/intro screen before gameplay starts
    if (hp === 0 && lives === 0) {
      hud.classList.add('hidden');
      if (rHud) rHud.classList.add('hidden');
      return;
    }
    hud.classList.remove('hidden');
    const maxHp = hp > 8 ? 16 : 8;
    const pct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
    const fill = $('mhud-hp-fill');
    fill.style.width = pct + '%';
    fill.classList.toggle('warn', pct <= 50 && pct > 25);
    fill.classList.toggle('crit', pct <= 25);
    $('mhud-hp-txt').textContent = `${hp}/${maxHp}`;
    $('mhud-lives-txt').textContent = `×${lives}`;
    const rawCoins = ((mem[0x05C7] || 0) << 8) | (mem[0x05C6] || 0);
    const gold = Math.min(99990, rawCoins * 10);
    $('mhud-gold-txt').textContent = String(gold).padStart(5, '0');
    const pwr = mem[0x05C8] || 0;
    $('mhud-pwr-txt').textContent = pwr >= 3 ? 'MAX★' : `NV.${pwr + 1}`;
    $('mhud-robot-pill').classList.toggle('hidden', !(mem[0x05C2] > 0));

    // Mirror the 3 Alpha/Beta robot symbol boxes into the upper-left glass widget
    const robotBox = $('modern-robot-hud');
    if (robotBox && robotHudCtx) {
      robotHudCtx.drawImage(canvas, 94, 14, 76, 28, 0, 0, 76, 28);
      robotBox.classList.remove('hidden');
    }
  }

  // =========================================================
  // VISUAL SHADERS & UI APPLICATION (FRÍO & CALIENTE)
  // =========================================================
  function applyVisualSettings() {
    crtFrame.className = `crt-frame aspect-${settings.aspect} shader-${settings.shader}`;
    ambiCanvas.classList.toggle('hidden', settings.aspect !== 'ambi');
    const root = document.documentElement;
    root.style.setProperty('--scanline-opacity', (settings.scanlines / 100).toFixed(2));
    root.style.setProperty('--game-brightness', (settings.brightness / 100).toFixed(2));
    root.style.setProperty('--game-saturation', (settings.saturation / 100).toFixed(2));
    root.style.setProperty('--game-zoom', (settings.zoom / 100).toFixed(2));
    root.style.setProperty('--touch-opacity', (settings.touchOpacity / 100).toFixed(2));
    updateTouchVisibility();

    // Sync active buttons
    document.querySelectorAll('#shader-choices .choice-card').forEach(b => b.classList.toggle('active', b.dataset.shader === settings.shader));
    document.querySelectorAll('#palette-choices .choice-card').forEach(b => b.classList.toggle('active', b.dataset.palette === settings.palette));
    document.querySelectorAll('#aspect-choices .choice-card').forEach(b => b.classList.toggle('active', b.dataset.aspect === settings.aspect));

    $('slider-zoom').value = settings.zoom;
    $('val-zoom').textContent = settings.zoom + '%';
    $('slider-scanlines').value = settings.scanlines;
    $('val-scanlines').textContent = settings.scanlines + '%';
    $('slider-brightness').value = settings.brightness;
    $('val-brightness').textContent = settings.brightness + '%';
    $('slider-saturation').value = settings.saturation;
    $('val-saturation').textContent = settings.saturation + '%';
    $('slider-touch-opacity').value = settings.touchOpacity;
    $('val-touch-opacity').textContent = settings.touchOpacity + '%';
    $('chk-haptics').checked = settings.haptics;
    $('chk-show-touch').checked = settings.showTouch;
    $('chk-auto-hide-gamepad').checked = settings.autoHideTouchOnGamepad;
    $('chk-swap-ab').checked = settings.swapAB;
    $('chk-modern-hud').checked = settings.modernHud;
    if (!settings.modernHud) {
      $('modern-game-hud').classList.add('hidden');
      $('modern-robot-hud').classList.add('hidden');
    }
  }

  function updateTouchVisibility() {
    const shouldHide = !settings.showTouch || (settings.autoHideTouchOnGamepad && gamepadConnected);
    $('touch-controls').classList.toggle('auto-hidden', shouldHide);
    $('hud-gamepad-badge').classList.toggle('hidden', !gamepadConnected);
  }

  function applyAudioSettings() {
    if (nesGainNode && audioCtx) {
      nesGainNode.gain.setTargetAtTime(settings.muted ? 0 : (settings.nesVol / 100) * 0.85, audioCtx.currentTime, 0.03);
    }
    $('slider-nes-vol').value = settings.nesVol;
    $('val-nes-vol').textContent = settings.nesVol + '%';
    $('chk-mute').checked = settings.muted;
    $('chk-ui-sounds').checked = settings.uiSounds;
    updateHudBadges();
  }

  function updateHomeSummaries() {
    const shaderNames = { pixel: 'Píxel Nítido', crt: 'CRT Clásico', 'crt-glow': 'CRT Fósforo HD', smooth: 'HD Suavizado', lcd: 'Matriz LCD' };
    const palNames = { vibrant: 'Vibrante HD', classic: 'NES Original', ntsc: 'NTSC Cálido', cyber: 'Cyber Neón', oled: 'OLED Profundo' };

    $('home-visual-summary').textContent = `${shaderNames[settings.shader]} · ${palNames[settings.palette]}`;
    $('home-audio-summary').textContent = settings.muted ? 'Silenciado' : `NES Original · ${settings.nesVol}%`;
    const activeCheats = Object.values(settings.cheats).filter(Boolean).length;
    $('home-cheats-summary').textContent = activeCheats === 0 ? 'Ningún truco activo' : `${activeCheats} truco${activeCheats > 1 ? 's' : ''} activo${activeCheats > 1 ? 's' : ''}`;
    $('home-lang-summary').textContent = settings.romLang === 'es' ? 'Español (Parche Integrado)' : 'Inglés (ROM Original EU)';

    // Update BYOR ROM status & Continue button
    const stored = getStoredRom();
    const hasRom = !!(stored || window.__tempRomBytes);
    const romName = stored ? stored.name : (window.__tempRomName || '');
    $('btn-start-label').textContent = hasRom ? 'Iniciar Misión' : 'Cargar ROM (.nes)';
    $('btn-change-rom').classList.toggle('hidden', !hasRom);
    $('rom-status-bar').innerHTML = hasRom
      ? `ROM lista: <strong>${romName}</strong> · Pulsa <kbd>SELECT</kbd> + <kbd>START</kbd> para el Menú en Caliente`
      : 'Sin ROM cargada · Selecciona tu propia copia <strong>.nes</strong> para empezar (se guarda en tu dispositivo)';

    const hasSave = hasRom && !!localStorage.getItem(STORAGE_SLOT_PREFIX + '1');
    $('btn-continue-game').classList.toggle('hidden', !hasSave);
  }

  function updateHudBadges() {
    $('hud-audio-badge').textContent = settings.muted ? '🔇 MUDO' : '♫ NES';
    const activeCheats = Object.values(settings.cheats).filter(Boolean).length;
    const badge = $('hud-cheats-badge');
    badge.classList.toggle('hidden', activeCheats === 0);
    badge.textContent = `⚡ ${activeCheats} TRUCO${activeCheats > 1 ? 'S' : ''}`;
  }

  // =========================================================
  // MENU CONTROLLER (FRÍO Y CALIENTE)
  // =========================================================
  function openMenu(initialTab = 'game') {
    ensureAudio();
    menuOpen = true;
    if (inGame) {
      running = false;
      $('modal-context-badge').textContent = 'MENÚ EN CALIENTE · SELECT+START';
      $('tab-game-btn').classList.remove('hidden');
    } else {
      $('modal-context-badge').textContent = 'CONFIGURACIÓN EN FRÍO';
      $('tab-game-btn').classList.add('hidden');
      if (initialTab === 'game') initialTab = 'visual';
    }
    overlayMenu.classList.remove('hidden');
    switchTab(initialTab);
    renderSaveSlots();
    renderCheats();
    applyAudioSettings();
    playUISound('open');
    haptic(18);
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    overlayMenu.classList.add('hidden');
    playUISound('close');
    if (inGame) {
      lastTime = 0;
      frameAccum = 0;
      running = true;
    }
  }

  function switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tabName));
  }

  // Android lifecycle bridge (prevents audio buzz when sleeping the handheld)
  window.onAndroidLifecycle = function (state) {
    if (state === 'pause') {
      if (running) {
        running = false;
        pausedByLifecycle = true;
      }
      clearAudioBuffer();
      if (audioCtx && audioCtx.state === 'running') audioCtx.suspend().catch(() => {});
    } else if (state === 'resume') {
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      if (pausedByLifecycle && inGame && !menuOpen) {
        pausedByLifecycle = false;
        lastTime = 0;
        frameAccum = 0;
        running = true;
      }
    }
  };
  document.addEventListener('visibilitychange', () => {
    window.onAndroidLifecycle(document.hidden ? 'pause' : 'resume');
  });

  // Native Android handheld gamepad KeyEvent/MotionEvent bridge (Anbernic, Retroid, AYN, Powkiddy, etc.)
  window.onNativeGamepadButton = function (name, down) {
    if (!gamepadConnected) setGamepadConnectedState(true, true);
    if (name === 'MENU') {
      if (down && inGame) {
        if (menuOpen) closeMenu();
        else openMenu('game');
      }
      return;
    }
    let mapped = name;
    if (settings.swapAB) {
      if (name === 'A') mapped = 'B';
      else if (name === 'B') mapped = 'A';
    }
    setButton(mapped, down);
  };
    // Android Back button bridge
  window.onAndroidBackPressed = function () {
    if (menuOpen) {
      closeMenu();
      return true;
    }
    if (inGame) {
      openMenu('game');
      return true;
    }
    return false;
  };

  // =========================================================
  // START / CONTINUE / EXIT GAME
  // =========================================================
  function startGame(loadSlot = null) {
    const stored = getStoredRom();
    if (!stored && !window.__tempRomBytes) {
      $('rom-file-input').click();
      return;
    }
    ensureAudio();
    if (!initNES()) return;
    inGame = true;
    menuOpen = false;
    overlayMenu.classList.add('hidden');
    homeScreen.classList.remove('active');
    gameScreen.classList.add('active');
    applyVisualSettings();
    applyAudioSettings();

    if (loadSlot) {
      loadSaveSlot(loadSlot);
    }

    lastTime = 0;
    frameAccum = 0;
    running = true;
    showToast('Pulsa SELECT + START para el Menú en Caliente');
  }

  function exitToHome() {
    running = false;
    inGame = false;
    menuOpen = false;
    overlayMenu.classList.add('hidden');
    gameScreen.classList.remove('active');
    homeScreen.classList.add('active');
    updateHomeSummaries();
  }

  // =========================================================
  // SAVE STATES (3 SLOTS)
  // =========================================================
  function saveToSlot(slot) {
    if (!nes) return;
    try {
      const payload = {
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        state: nes.toJSON()
      };
      localStorage.setItem(STORAGE_SLOT_PREFIX + slot, JSON.stringify(payload));
      renderSaveSlots();
      showToast(`Partida guardada en Ranura ${slot}`);
      haptic(20);
    } catch (e) {
      showToast('Sin espacio para guardar estado');
    }
  }

  function loadSaveSlot(slot) {
    if (!nes) return;
    try {
      const raw = localStorage.getItem(STORAGE_SLOT_PREFIX + slot);
      if (!raw) return;
      const payload = JSON.parse(raw);
      nes.fromJSON(payload.state);
      showToast(`Ranura ${slot} cargada`);
      closeMenu();
    } catch {
      showToast('Error al cargar la ranura');
    }
  }

  function renderSaveSlots() {
    const grid = $('save-slots-grid');
    grid.innerHTML = '';
    for (let i = 1; i <= 3; i++) {
      const raw = localStorage.getItem(STORAGE_SLOT_PREFIX + i);
      let meta = 'Vacía';
      if (raw) {
        try { meta = 'Guardado ' + JSON.parse(raw).time; } catch { meta = 'Con datos'; }
      }
      const card = document.createElement('div');
      card.className = 'slot-card';
      card.innerHTML = `
        <strong>Ranura ${i}</strong>
        <span class="slot-meta">${meta}</span>
        <div class="slot-btns">
          <button class="slot-btn save" data-save="${i}">Guardar</button>
          <button class="slot-btn" data-load="${i}" ${raw ? '' : 'disabled'}>Cargar</button>
        </div>
      `;
      grid.appendChild(card);
    }
    grid.querySelectorAll('[data-save]').forEach(b => b.onclick = () => saveToSlot(b.dataset.save));
    grid.querySelectorAll('[data-load]').forEach(b => b.onclick = () => loadSaveSlot(b.dataset.load));
  }

  // =========================================================
  // RENDER CHEATS & MSU-1 TRACK LIST
  // =========================================================
  function renderCheats() {
    const list = $('cheats-list');
    list.innerHTML = '';
    CHEAT_DEFS.forEach(ch => {
      const active = !!settings.cheats[ch.id];
      const card = document.createElement('div');
      card.className = 'cheat-card' + (active ? ' active' : '');
      card.innerHTML = `
        <div>
          <strong>${ch.name}</strong>
          <small>${ch.desc}</small>
        </div>
        <div class="switch-pill"></div>
      `;
      card.onclick = () => {
        settings.cheats[ch.id] = !settings.cheats[ch.id];
        // Slow-Mo & Turbo are mutually exclusive
        if (ch.id === 'slowMo' && settings.cheats.slowMo) settings.cheats.turbo = false;
        if (ch.id === 'turbo' && settings.cheats.turbo) settings.cheats.slowMo = false;
        saveSettings();
        renderCheats();
        playUISound('cheat');
        haptic(22);
        showToast(`${ch.name}: ${settings.cheats[ch.id] ? 'ACTIVADO' : 'DESACTIVADO'}`);
      };
      list.appendChild(card);
    });
  }

  // =========================================================
  // NES BUTTON MAPPING + SELECT+START COMBO DETECTOR
  // =========================================================
  const C = window.jsnes.Controller;
  const BTN_MAP = {
    A: C.BUTTON_A,
    B: C.BUTTON_B,
    SELECT: C.BUTTON_SELECT,
    START: C.BUTTON_START,
    UP: C.BUTTON_UP,
    DOWN: C.BUTTON_DOWN,
    LEFT: C.BUTTON_LEFT,
    RIGHT: C.BUTTON_RIGHT
  };

  function setButton(name, down) {
    if (name === 'SELECT' || name === 'START') {
      btnHeld[name] = down;
      if (btnHeld.SELECT && btnHeld.START) {
        if (!comboLock && inGame) {
          comboLock = true;
          // Release both from NES before opening hot menu
          if (nes) {
            nes.buttonUp(1, C.BUTTON_SELECT);
            nes.buttonUp(1, C.BUTTON_START);
          }
          if (menuOpen) closeMenu();
          else openMenu('game');
        }
        return;
      } else if (!btnHeld.SELECT && !btnHeld.START) {
        comboLock = false;
      }
    }
    if (!nes || !running) return;
    const code = BTN_MAP[name];
    if (code === undefined) return;
    if (down) nes.buttonDown(1, code);
    else nes.buttonUp(1, code);
  }

  // =========================================================
  // TOUCH CONTROLS (MULTI-TOUCH + SLIDEABLE D-PAD)
  // =========================================================
  function setupTouchControls() {
    // Action & Meta buttons
    document.querySelectorAll('[data-btn]').forEach(el => {
      const btnName = el.dataset.btn;
      const down = (e) => {
        e.preventDefault();
        ensureAudio();
        el.classList.add('pressed');
        haptic(10);
        setButton(btnName, true);
      };
      const up = (e) => {
        e.preventDefault();
        el.classList.remove('pressed');
        setButton(btnName, false);
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    });

    // Slideable D-Pad
    const dpad = $('dpad');
    let dpadPointerId = null;
    const activeDirs = { UP: false, DOWN: false, LEFT: false, RIGHT: false };

    function updateDpadFromPoint(clientX, clientY) {
      const r = dpad.getBoundingClientRect();
      const dx = clientX - (r.left + r.width / 2);
      const dy = clientY - (r.top + r.height / 2);
      const dead = 14;
      const next = {
        LEFT: dx < -dead,
        RIGHT: dx > dead,
        UP: dy < -dead,
        DOWN: dy > dead
      };
      for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT']) {
        if (next[dir] !== activeDirs[dir]) {
          activeDirs[dir] = next[dir];
          setButton(dir, next[dir]);
        }
      }
    }

    function clearDpad() {
      for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT']) {
        if (activeDirs[dir]) {
          activeDirs[dir] = false;
          setButton(dir, false);
        }
      }
    }

    dpad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      dpadPointerId = e.pointerId;
      dpad.setPointerCapture(e.pointerId);
      haptic(8);
      updateDpadFromPoint(e.clientX, e.clientY);
    });
    dpad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dpadPointerId) return;
      e.preventDefault();
      updateDpadFromPoint(e.clientX, e.clientY);
    });
    const endDpad = (e) => {
      if (e.pointerId !== dpadPointerId) return;
      dpadPointerId = null;
      clearDpad();
    };
    dpad.addEventListener('pointerup', endDpad);
    dpad.addEventListener('pointercancel', endDpad);
  }

  // =========================================================
  // KEYBOARD & GAMEPAD SUPPORT
  // =========================================================
  const KEY_MAP = {
    ArrowUp: 'UP', KeyW: 'UP',
    ArrowDown: 'DOWN', KeyS: 'DOWN',
    ArrowLeft: 'LEFT', KeyA: 'LEFT',
    ArrowRight: 'RIGHT', KeyD: 'RIGHT',
    KeyZ: 'B', KeyK: 'B',
    KeyX: 'A', KeyJ: 'A',
    ShiftLeft: 'SELECT', ShiftRight: 'SELECT', Tab: 'SELECT',
    Enter: 'START'
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && inGame) {
      e.preventDefault();
      if (menuOpen) closeMenu();
      else openMenu('game');
      return;
    }
    const mapped = KEY_MAP[e.code];
    if (mapped) {
      e.preventDefault();
      setButton(mapped, true);
    }
  });

  window.addEventListener('keyup', (e) => {
    const mapped = KEY_MAP[e.code];
    if (mapped) {
      e.preventDefault();
      setButton(mapped, false);
    }
  });

  const gpPrev = {};
  function setGamepadConnectedState(connected, notify = true) {
    if (gamepadConnected === connected) return;
    gamepadConnected = connected;
    updateTouchVisibility();
    if (notify) {
      showToast(connected
        ? (settings.autoHideTouchOnGamepad ? '🎮 Mando detectado — Controles táctiles ocultos' : '🎮 Mando conectado')
        : '🎮 Mando desconectado — Controles táctiles visibles');
    }
  }

  window.addEventListener('gamepadconnected', () => setGamepadConnectedState(true, true));
  window.addEventListener('gamepaddisconnected', () => {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
    if (pads.length === 0) setGamepadConnectedState(false, true);
  });

  function pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const activePads = [];
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected && p.buttons && p.buttons.length >= 4) {
          activePads.push(p);
        }
      }
    }
    if (activePads.length === 0) {
      if (gamepadConnected) setGamepadConnectedState(false, true);
      return;
    }
    if (!gamepadConnected) setGamepadConnectedState(true, true);

    let aRaw = false, bRaw = false, sel = false, st = false;
    let up = false, down = false, left = false, right = false;

    for (const gp of activePads) {
      const b = gp.buttons;
      const ax = gp.axes || [];
      if (b[0]?.pressed || b[3]?.pressed) aRaw = true;
      if (b[1]?.pressed || b[2]?.pressed) bRaw = true;
      if (b[8]?.pressed) sel = true;
      if (b[9]?.pressed) st = true;
      if (b[12]?.pressed || (ax[1] !== undefined && ax[1] < -0.45) || (ax[7] !== undefined && ax[7] < -0.45)) up = true;
      if (b[13]?.pressed || (ax[1] !== undefined && ax[1] > 0.45)  || (ax[7] !== undefined && ax[7] > 0.45)) down = true;
      if (b[14]?.pressed || (ax[0] !== undefined && ax[0] < -0.45) || (ax[6] !== undefined && ax[6] < -0.45)) left = true;
      if (b[15]?.pressed || (ax[0] !== undefined && ax[0] > 0.45)  || (ax[6] !== undefined && ax[6] > 0.45)) right = true;
    }

    const map = [
      ['A', settings.swapAB ? bRaw : aRaw],
      ['B', settings.swapAB ? aRaw : bRaw],
      ['SELECT', sel],
      ['START', st],
      ['UP', up],
      ['DOWN', down],
      ['LEFT', left],
      ['RIGHT', right]
    ];
    for (const [name, pressed] of map) {
      if (gpPrev[name] !== pressed) {
        gpPrev[name] = pressed;
        setButton(name, pressed);
      }
    }
  }

  // =========================================================
  // WIRE UI EVENTS
  // =========================================================
  function wireEvents() {
    $('btn-start-game').onclick = () => startGame(null);
    $('btn-change-rom').onclick = () => $('rom-file-input').click();
    $('rom-file-input').onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleRomFileSelected(f);
      e.target.value = '';
    };
    $('btn-continue-game').onclick = () => startGame(1);
    $('btn-quick-menu').onclick = () => openMenu('game');
    $('btn-close-modal').onclick = closeMenu;
    $('btn-resume').onclick = closeMenu;
    $('btn-restart').onclick = () => {
      initNES();
      closeMenu();
      showToast('Partida reiniciada');
    };
    $('btn-exit-home').onclick = exitToHome;

    // Cold menu quick cards
    document.querySelectorAll('[data-open-settings]').forEach(btn => {
      btn.onclick = () => openMenu(btn.dataset.openSettings);
    });

    $('btn-toggle-rom-lang').onclick = () => {
      settings.romLang = settings.romLang === 'es' ? 'orig' : 'es';
      saveSettings();
      haptic(14);
      showToast(settings.romLang === 'es' ? 'ROM en Español activada' : 'ROM Original (EU) activada');
    };

    $('chk-auto-hide-gamepad').onchange = (e) => {
      settings.autoHideTouchOnGamepad = e.target.checked;
      updateTouchVisibility();
      saveSettings();
    };
    $('chk-swap-ab').onchange = (e) => {
      settings.swapAB = e.target.checked;
      saveSettings();
      showToast(settings.swapAB ? 'Botones A / B invertidos' : 'Botones A / B estándar');
    };

    // Modal tabs
    document.querySelectorAll('.tab-btn').forEach(b => {
      b.onclick = () => {
        switchTab(b.dataset.tab);
        playUISound('select');
      };
    });

    // Visual choices
    document.querySelectorAll('#shader-choices .choice-card').forEach(b => {
      b.onclick = () => { settings.shader = b.dataset.shader; applyVisualSettings(); saveSettings(); playUISound('select'); };
    });
    document.querySelectorAll('#palette-choices .choice-card').forEach(b => {
      b.onclick = () => { settings.palette = b.dataset.palette; applyVisualSettings(); saveSettings(); playUISound('select'); };
    });
    document.querySelectorAll('#aspect-choices .choice-card').forEach(b => {
      b.onclick = () => { settings.aspect = b.dataset.aspect; applyVisualSettings(); saveSettings(); playUISound('select'); };
    });

    $('slider-zoom').oninput = (e) => { settings.zoom = +e.target.value; applyVisualSettings(); saveSettings(); };
    $('slider-scanlines').oninput = (e) => { settings.scanlines = +e.target.value; applyVisualSettings(); saveSettings(); };
    $('slider-brightness').oninput = (e) => { settings.brightness = +e.target.value; applyVisualSettings(); saveSettings(); };
    $('slider-saturation').oninput = (e) => { settings.saturation = +e.target.value; applyVisualSettings(); saveSettings(); };
    $('chk-modern-hud').onchange = (e) => { settings.modernHud = e.target.checked; applyVisualSettings(); saveSettings(); };

    // Audio controls (Pure NES)
    $('slider-nes-vol').oninput = (e) => { settings.nesVol = +e.target.value; applyAudioSettings(); saveSettings(); };
    $('chk-mute').onchange = (e) => { settings.muted = e.target.checked; applyAudioSettings(); saveSettings(); };
    $('chk-ui-sounds').onchange = (e) => { settings.uiSounds = e.target.checked; saveSettings(); };

    // Controls settings
    $('slider-touch-opacity').oninput = (e) => { settings.touchOpacity = +e.target.value; applyVisualSettings(); saveSettings(); };
    $('chk-haptics').onchange = (e) => { settings.haptics = e.target.checked; saveSettings(); };
    $('chk-show-touch').onchange = (e) => { settings.showTouch = e.target.checked; applyVisualSettings(); saveSettings(); };

    // Clock
    function updateClock() {
      $('clock-display').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    updateClock();
    setInterval(updateClock, 15000);
  }

  // Boot UI
  wireEvents();
  setupTouchControls();
  applyVisualSettings();
  updateHomeSummaries();
  updateHudBadges();
  rafId = requestAnimationFrame(loop);
})();
