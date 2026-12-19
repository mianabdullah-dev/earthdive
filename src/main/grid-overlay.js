// Ultra-fast (~3ms) pure-Node 100px cyan coordinate grid + crisp 5x7 digit labels on BGRA bitmap buffers.
// Avoids any 300ms PowerShell/GDI round-trip while giving Vision models exact pixel rulers.

const DIGITS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};

function blendPixel(buf, w, h, x, y, b, g, r, alpha) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const idx = (y * w + x) * 4;
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + b * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + r * alpha);
  buf[idx + 3] = 255;
}

function drawLabel(buf, w, h, text, startX, startY) {
  const labelW = text.length * 6 + 3;
  const labelH = 11;
  // Dark pill background for crisp legibility on light or dark apps
  for (let dy = 0; dy < labelH; dy++) {
    for (let dx = 0; dx < labelW; dx++) {
      blendPixel(buf, w, h, startX + dx, startY + dy, 18, 12, 8, 0.72);
    }
  }
  // Crisp cyan digits
  for (let ci = 0; ci < text.length; ci++) {
    const glyph = DIGITS[text[ci]];
    if (!glyph) continue;
    const gx = startX + 2 + ci * 6;
    const gy = startY + 2;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          blendPixel(buf, w, h, gx + col, gy + row, 255, 225, 110, 0.96);
        }
      }
    }
  }
}

function drawPixelGridOnBgra(buf, width, height, step = 100) {
  // Vertical 100px lines + top labels
  for (let x = step; x < width; x += step) {
    for (let y = 0; y < height; y++) {
      blendPixel(buf, width, height, x, y, 255, 210, 0, 0.28);
    }
    const label = String(x);
    drawLabel(buf, width, height, label, x - Math.floor((label.length * 6 + 3) / 2), 2);
  }
  // Horizontal 100px lines + left labels
  for (let y = step; y < height; y += step) {
    for (let x = 0; x < width; x++) {
      blendPixel(buf, width, height, x, y, 255, 210, 0, 0.28);
    }
    drawLabel(buf, width, height, String(y), 2, y - 5);
  }
  return buf;
}

module.exports = { drawPixelGridOnBgra };
