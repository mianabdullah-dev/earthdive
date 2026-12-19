const targetBox = document.getElementById('target-box');
const targetTag = document.getElementById('target-tag');
const rippleLayer = document.getElementById('ripple-layer');

let hideTimer = null;
let removeTimer = null;

function clearHighlight() {
  if (hideTimer) clearTimeout(hideTimer);
  if (removeTimer) clearTimeout(removeTimer);
  hideTimer = null;
  removeTimer = null;
  targetBox.classList.remove('visible', 'fade-out');
  targetBox.hidden = true;
}

function spawnRipple(x, y, isDouble) {
  const r1 = document.createElement('span');
  r1.className = 'click-ripple';
  r1.style.left = `${x}px`;
  r1.style.top = `${y}px`;
  rippleLayer.appendChild(r1);
  setTimeout(() => r1.remove(), 550);

  if (isDouble) {
    const r2 = document.createElement('span');
    r2.className = 'click-ripple secondary';
    r2.style.left = `${x}px`;
    r2.style.top = `${y}px`;
    rippleLayer.appendChild(r2);
    setTimeout(() => r2.remove(), 650);
  }
}

function showHighlight(data) {
  if (!data) return;
  if (hideTimer) clearTimeout(hideTimer);
  if (removeTimer) clearTimeout(removeTimer);

  const hasBox = data.box && data.box.w >= 4 && data.box.h >= 4;
  if (hasBox) {
    const pad = 3;
    const left = Math.max(0, data.box.l - pad);
    const top = Math.max(0, data.box.t - pad);
    const width = Math.min(window.innerWidth - left, data.box.w + pad * 2);
    const height = Math.min(window.innerHeight - top, data.box.h + pad * 2);

    targetBox.style.left = `${left}px`;
    targetBox.style.top = `${top}px`;
    targetBox.style.width = `${width}px`;
    targetBox.style.height = `${height}px`;

    targetTag.textContent = data.label || '';
    targetTag.hidden = !data.label;
    targetTag.classList.toggle('below', top < 34);

    targetBox.hidden = false;
    targetBox.classList.remove('fade-out');
    // Force reflow for crisp entry transition
    void targetBox.offsetWidth;
    targetBox.classList.add('visible');
  } else {
    targetBox.hidden = true;
  }

  if (typeof data.x === 'number' && typeof data.y === 'number' && data.kind !== 'hover') {
    // Sync ripple with mouse landing (~110ms after glide starts)
    setTimeout(() => {
      spawnRipple(data.x, data.y, Boolean(data.doubleClick));
    }, 105);
  }

  const holdMs = data.kind === 'fill' ? 950 : 700;
  hideTimer = setTimeout(() => {
    targetBox.classList.add('fade-out');
    removeTimer = setTimeout(() => {
      targetBox.hidden = true;
      targetBox.classList.remove('visible', 'fade-out');
    }, 300);
  }, holdMs);
}

window.earthdiveOverlay.onHighlight((data) => {
  showHighlight(data);
});

window.earthdiveOverlay.onClear(() => {
  clearHighlight();
});
