// MafLegend Offline Pure-JS QR Code SVG Generator (ISO/IEC 18004 Byte Mode, ECC Level L, Versions 1..10)
(function() {
  'use strict';

  // Capacity (data codewords) & EC codewords per single block for ECC Level L, Versions 1..10
  const V_SPEC = [
    null,
    { size: 21, total: 26,  ec: 7,  blocks: 1, align: [] },
    { size: 25, total: 44,  ec: 10, blocks: 1, align: [6, 18] },
    { size: 29, total: 70,  ec: 15, blocks: 1, align: [6, 22] },
    { size: 33, total: 100, ec: 20, blocks: 1, align: [6, 26] },
    { size: 37, total: 134, ec: 26, blocks: 1, align: [6, 30] },
    { size: 41, total: 172, ec: 18, blocks: 2, align: [6, 34] },
    { size: 45, total: 196, ec: 20, blocks: 2, align: [6, 22, 38] },
    { size: 49, total: 242, ec: 24, blocks: 2, align: [6, 24, 42] },
    { size: 53, total: 292, ec: 30, blocks: 2, align: [6, 26, 46] },
    { size: 57, total: 346, ec: 18, blocks: 4, align: [6, 28, 50] }
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]; }

  function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const root = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
    return rem;
  }

  function encodeMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    let ver = 1;
    while (ver <= 10) {
      const sp = V_SPEC[ver];
      const dataCap = sp.total - sp.ec * sp.blocks;
      const hdrBits = 4 + (ver <= 9 ? 8 : 16);
      if (Math.ceil((hdrBits + bytes.length * 8) / 8) <= dataCap) break;
      ver++;
    }
    if (ver > 10) throw new Error('URL too long for QR v10');
    const sp = V_SPEC[ver];
    const dataCap = sp.total - sp.ec * sp.blocks;

    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    pushBits(0b0100, 4);
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = dataCap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const dataBytes = new Uint8Array(dataCap);
    for (let i = 0; i < bits.length / 8; i++) {
      let v = 0;
      for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
      dataBytes[i] = v;
    }
    for (let i = bits.length / 8, p = 0; i < dataCap; i++, p ^= 1) dataBytes[i] = p ? 0x11 : 0xEC;

    // Split into blocks & interleave
    const shortLen = Math.floor(dataCap / sp.blocks);
    const extra = dataCap % sp.blocks;
    const dBlocks = [], eBlocks = [];
    let offset = 0;
    for (let b = 0; b < sp.blocks; b++) {
      const len = shortLen + (b >= sp.blocks - extra ? 1 : 0);
      const slice = dataBytes.slice(offset, offset + len);
      offset += len;
      dBlocks.push(slice);
      eBlocks.push(rsEncode(slice, sp.ec));
    }
    const fullCodewords = [];
    const maxDLen = shortLen + (extra > 0 ? 1 : 0);
    for (let i = 0; i < maxDLen; i++) {
      for (let b = 0; b < sp.blocks; b++) if (i < dBlocks[b].length) fullCodewords.push(dBlocks[b][i]);
    }
    for (let i = 0; i < sp.ec; i++) {
      for (let b = 0; b < sp.blocks; b++) fullCodewords.push(eBlocks[b][i]);
    }

    const N = sp.size;
    const mat = Array.from({ length: N }, () => new Uint8Array(N));
    const isFunc = Array.from({ length: N }, () => new Uint8Array(N));
    const setFn = (r, c, dark) => { if (r >= 0 && r < N && c >= 0 && c < N) { mat[r][c] = dark ? 1 : 0; isFunc[r][c] = 1; } };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const inRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFn(r0 + dr, c0 + dc, inOuter && (inRing || inCore));
        }
      }
    };
    drawFinder(0, 0); drawFinder(0, N - 7); drawFinder(N - 7, 0);

    for (let i = 8; i < N - 8; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }

    for (const r of sp.align) {
      for (const c of sp.align) {
        if ((r < 9 && c < 9) || (r < 9 && c > N - 10) || (r > N - 10 && c < 9)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    // Reserve format areas + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) { isFunc[8][i] = 1; isFunc[i][8] = 1; }
    }
    for (let i = 0; i < 8; i++) { isFunc[8][N - 1 - i] = 1; isFunc[N - 1 - i][8] = 1; }
    setFn(N - 8, 8, true);

    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const vBits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >>> i) & 1) === 1;
        const a = N - 11 + (i % 3), b = Math.floor(i / 3);
        setFn(a, b, bit); setFn(b, a, bit);
      }
    }

    // Zigzag data placement
    let bitIdx = 0;
    const totalBits = fullCodewords.length * 8;
    for (let right = N - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < N; vert++) {
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? (N - 1 - vert) : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) dark = ((fullCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
            // Mask 0: (r + c) % 2 === 0
            if ((r + c) % 2 === 0) dark = !dark;
            mat[r][c] = dark ? 1 : 0;
          }
        }
      }
    }

    // Format info for ECC Level L (01) + Mask 0 (000) -> data = 0b01000
    let fRem = 0b01000;
    for (let i = 0; i < 10; i++) fRem = (fRem << 1) ^ ((fRem >>> 9) * 0x537);
    const fmt = ((0b01000 << 10) | fRem) ^ 0x5412;
    const fBit = (i) => ((fmt >>> i) & 1);
    for (let i = 0; i <= 5; i++) mat[8][i] = fBit(i);
    mat[8][7] = fBit(6); mat[8][8] = fBit(7); mat[7][8] = fBit(8);
    for (let i = 9; i < 15; i++) mat[14 - i][8] = fBit(i);
    for (let i = 0; i < 8; i++) mat[8][N - 1 - i] = fBit(i);
    for (let i = 8; i < 15; i++) mat[N - 15 + i][8] = fBit(i);

    return mat;
  }

  function renderQrSvg(text, opts = {}) {
    const mat = encodeMatrix(text);
    const N = mat.length;
    const pad = opts.margin ?? 3;
    const total = N + pad * 2;
    const fg = opts.fg || '#090A0D';
    const bg = opts.bg || '#FFFFFF';
    let path = '';
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (mat[r][c]) path += `M${c + pad},${r + pad}h1v1h-1z`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" style="width:100%;height:100%;display:block;border-radius:8px;"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${path}" fill="${fg}"/></svg>`;
  }

  window.MafLegendQR = { toSvg: renderQrSvg };
})();
