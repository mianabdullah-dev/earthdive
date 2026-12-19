const island = document.getElementById('island');
const islandBody = document.getElementById('island-body');
const orbBtn = document.getElementById('orb-btn');
const miniLiveDot = document.getElementById('mini-live-dot');
const brandName = document.getElementById('brand-name');
const waveform = document.getElementById('waveform');
const waveBars = Array.from(waveform.querySelectorAll('.bar'));
const stepLabel = document.getElementById('step-label');

const micBtn = document.getElementById('mic-btn');
const micDot = document.getElementById('mic-dot');
const stopBtn = document.getElementById('stop-btn');
const minBtn = document.getElementById('min-btn');
const closeAppBtn = document.getElementById('close-app-btn');

const userTextEl = document.getElementById('user-text');
const aiRow = document.getElementById('ai-row');
const aiTextEl = document.getElementById('ai-text');
const confirmBar = document.getElementById('confirm-bar');
const confirmYesBtn = document.getElementById('confirm-yes');
const confirmNoBtn = document.getElementById('confirm-no');
const queueRow = document.getElementById('queue-row');
const queuePills = document.getElementById('queue-pills');
const errorTextEl = document.getElementById('error-text');

const settingsPopover = document.getElementById('settings-popover');
const settingsForm = document.getElementById('settings-form');
const micSelect = document.getElementById('mic-select');
const refreshMicsBtn = document.getElementById('refresh-mics-btn');
const micMeterFill = document.getElementById('mic-meter-fill');
const groqKeyInput = document.getElementById('groq-key');
const openaiKeyInput = document.getElementById('openai-key');
const geminiKeyInput = document.getElementById('gemini-key');
const deepgramKeyInput = document.getElementById('deepgram-key');
const autoSwitchInput = document.getElementById('auto-switch-models');
const selectedModelSelect = document.getElementById('selected-model');
const sttLanguageSelect = document.getElementById('stt-language');
const visionModeSelect = document.getElementById('vision-mode');
const ttsEnabledInput = document.getElementById('tts-enabled');
const ttsModelSelect = document.getElementById('tts-model');
const saveStatus = document.getElementById('save-status');
const trayBtn = document.getElementById('tray-btn');
const quitBtn = document.getElementById('quit-btn');

let currentMode = 'idle';
let isContinuousListening = false;
let isMinimized = false;
let isIgnoringMouse = true;
let errorHideTimer = null;
let selectedMicId = '';

// ===== Click-through Hit Testing =====
function isPointInRect(x, y, rect) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function updateClickThrough(clientX, clientY) {
  const popoverOpen = settingsPopover.matches(':popover-open');
  const islandRect = island.getBoundingClientRect();
  let inside = isPointInRect(clientX, clientY, islandRect);

  if (!inside && popoverOpen) {
    const popRect = settingsPopover.getBoundingClientRect();
    inside = isPointInRect(clientX, clientY, popRect);
  }

  const shouldIgnore = !inside;
  if (shouldIgnore !== isIgnoringMouse) {
    isIgnoringMouse = shouldIgnore;
    window.earthdive.setIgnoreMouse(shouldIgnore);
  }
}

window.addEventListener('mousemove', (e) => {
  updateClickThrough(e.clientX, e.clientY);
});

window.addEventListener('mouseleave', () => {
  if (!settingsPopover.matches(':popover-open') && !isIgnoringMouse) {
    isIgnoringMouse = true;
    window.earthdive.setIgnoreMouse(true);
  }
});

// ===== Microphone Enumeration & Live Test Meter in Settings =====
let previewStream = null;
let previewCtx = null;
let previewRaf = null;

function stopMicPreview() {
  if (previewRaf) {
    cancelAnimationFrame(previewRaf);
    previewRaf = null;
  }
  try {
    if (previewCtx) previewCtx.close();
  } catch {
    // ignore
  }
  try {
    if (previewStream) previewStream.getTracks().forEach((t) => t.stop());
  } catch {
    // ignore
  }
  previewCtx = null;
  previewStream = null;
  micMeterFill.style.width = '0%';
}

async function startMicPreview(deviceId) {
  stopMicPreview();
  if (micActive) return; // main capture already drives micMeterFill
  try {
    const audioConstraint = deviceId ? { deviceId: { exact: deviceId } } : true;
    previewStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
    previewCtx = new AudioContext();
    await previewCtx.resume();
    const src = previewCtx.createMediaStreamSource(previewStream);
    const analyser = previewCtx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);

    const tick = () => {
      if (!previewCtx) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const pct = Math.min(100, Math.round(rms * 420));
      micMeterFill.style.width = `${pct}%`;
      previewRaf = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    micMeterFill.style.width = '0%';
  }
}

async function populateMicList(preferredId) {
  try {
    // Ensure device labels are unlocked by requesting permission once if needed
    let devices = await navigator.mediaDevices.enumerateDevices();
    let inputs = devices.filter((d) => d.kind === 'audioinput');
    if (inputs.length > 0 && inputs.every((d) => !d.label)) {
      try {
        const tmp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        tmp.getTracks().forEach((t) => t.stop());
        devices = await navigator.mediaDevices.enumerateDevices();
        inputs = devices.filter((d) => d.kind === 'audioinput');
      } catch {
        // ignore
      }
    }

    micSelect.innerHTML = '';
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = 'System Default Microphone';
    micSelect.appendChild(defaultOpt);

    inputs.forEach((dev, idx) => {
      if (dev.deviceId === 'default' || dev.deviceId === 'communications') return;
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      opt.textContent = dev.label || `Microphone ${idx + 1}`;
      micSelect.appendChild(opt);
    });

    const target = preferredId || selectedMicId || '';
    if (Array.from(micSelect.options).some((o) => o.value === target)) {
      micSelect.value = target;
    } else {
      micSelect.value = '';
    }
  } catch (err) {
    console.error('[Mic list]', err);
  }
}

settingsPopover.addEventListener('toggle', async (e) => {
  if (e.newState === 'open') {
    isIgnoringMouse = false;
    window.earthdive.setIgnoreMouse(false);
    saveStatus.textContent = '';
    try {
      const cfg = await window.earthdive.getSettings();
      selectedMicId = cfg.micDeviceId || '';
      groqKeyInput.value = cfg.groqApiKey || '';
      openaiKeyInput.value = cfg.openaiApiKey || '';
      geminiKeyInput.value = cfg.geminiApiKey || '';
      deepgramKeyInput.value = cfg.deepgramApiKey || '';
      autoSwitchInput.checked = cfg.autoSwitchModels !== false;
      selectedModelSelect.value = cfg.selectedModel || 'groq:qwen/qwen3.8-27b';
      sttLanguageSelect.value = cfg.sttLanguage || 'multi';
      visionModeSelect.value = cfg.visionMode || 'off';
      ttsEnabledInput.checked = cfg.ttsEnabled !== false;
      ttsModelSelect.value = cfg.ttsModel || 'aura-asteria-en';
      ttsModelSelect.disabled = !ttsEnabledInput.checked;
      await populateMicList(selectedMicId);
      startMicPreview(micSelect.value);
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  } else {
    stopMicPreview();
    isIgnoringMouse = true;
    window.earthdive.setIgnoreMouse(true);
  }
});

micSelect.addEventListener('change', async () => {
  selectedMicId = micSelect.value;
  await window.earthdive.saveSettings({ micDeviceId: selectedMicId });
  saveStatus.textContent = 'Mic switched';
  setTimeout(() => {
    if (saveStatus.textContent === 'Mic switched') saveStatus.textContent = '';
  }, 1500);
  if (!micActive) {
    startMicPreview(selectedMicId);
  }
});

refreshMicsBtn.addEventListener('click', () => {
  populateMicList(micSelect.value);
});

ttsEnabledInput.addEventListener('change', async () => {
  const enabled = ttsEnabledInput.checked;
  ttsModelSelect.disabled = !enabled;
  await window.earthdive.saveSettings({ ttsEnabled: enabled });
  saveStatus.textContent = enabled ? 'Voice on' : 'Voice muted';
  setTimeout(() => {
    if (saveStatus.textContent === 'Voice on' || saveStatus.textContent === 'Voice muted') {
      saveStatus.textContent = '';
    }
  }, 1500);
});

// ===== UI State Rendering =====
function updateAudioVisuals(rms) {
  const level = Math.min(1, rms * 6.5);
  if (settingsPopover.matches(':popover-open')) {
    micMeterFill.style.width = `${Math.min(100, Math.round(level * 100))}%`;
  }
  if (!waveform.hidden) {
    const weights = [0.55, 0.9, 1.0, 0.85, 0.5];
    waveBars.forEach((bar, i) => {
      const jitter = 0.8 + Math.random() * 0.4;
      const h = Math.max(3, Math.round(3 + level * 13 * weights[i] * jitter));
      bar.style.height = `${h}px`;
    });
  }
}

function refreshExpansion() {
  if (isMinimized) {
    island.classList.remove('expanded');
    islandBody.setAttribute('aria-hidden', 'true');
    return;
  }

  const hasContent =
    !userTextEl.hidden ||
    !aiRow.hidden ||
    !confirmBar.hidden ||
    !queueRow.hidden ||
    !errorTextEl.hidden;

  island.classList.toggle('expanded', hasContent);
  islandBody.setAttribute('aria-hidden', String(!hasContent));
}

function showError(msg) {
  if (errorHideTimer) clearTimeout(errorHideTimer);
  if (!msg) {
    errorTextEl.hidden = true;
    errorTextEl.textContent = '';
    refreshExpansion();
    return;
  }
  errorTextEl.textContent = msg;
  errorTextEl.hidden = false;
  refreshExpansion();
  errorHideTimer = setTimeout(() => {
    errorTextEl.hidden = true;
    errorTextEl.textContent = '';
    refreshExpansion();
  }, 5500);
}

function applyState(state) {
  currentMode = state.mode || 'idle';
  if (typeof state.listening === 'boolean') {
    isContinuousListening = state.listening;
  }
  if (typeof state.minimized === 'boolean') {
    isMinimized = state.minimized;
  }

  island.dataset.mode = currentMode;
  island.classList.toggle('minimized', isMinimized);

  micBtn.classList.toggle('is-listening', isContinuousListening);
  micDot.hidden = !isContinuousListening;
  miniLiveDot.hidden = !(isMinimized && isContinuousListening);

  const isWorking = currentMode === 'thinking' || currentMode === 'acting' || currentMode === 'speaking' || currentMode === 'confirming';
  stopBtn.hidden = !isWorking;

  // Header center slot: clean, zero duplicate labels
  const stepText = typeof state.step === 'string' ? state.step.trim() : '';
  if (currentMode === 'listening' && !stepText) {
    brandName.hidden = true;
    waveform.hidden = false;
    stepLabel.hidden = false;
    stepLabel.textContent = 'Listening';
  } else if (stepText) {
    brandName.hidden = true;
    waveform.hidden = !isContinuousListening || currentMode !== 'listening';
    stepLabel.hidden = false;
    stepLabel.textContent = stepText;
  } else {
    brandName.hidden = false;
    waveform.hidden = true;
    stepLabel.hidden = true;
    stepLabel.textContent = '';
  }

  if (typeof state.userText === 'string') {
    if (state.userText) {
      userTextEl.textContent = state.userText;
      userTextEl.classList.remove('interim');
      userTextEl.hidden = false;
    } else {
      userTextEl.textContent = '';
      userTextEl.hidden = true;
    }
  }

  if (typeof state.aiText === 'string' && !state.keepAiText) {
    if (state.aiText) {
      aiTextEl.textContent = state.aiText;
      aiRow.hidden = false;
    } else {
      aiTextEl.textContent = '';
      aiRow.hidden = true;
    }
  }

  confirmBar.hidden = currentMode !== 'confirming';

  if (state.error) {
    showError(state.error);
  } else if (currentMode !== 'idle') {
    errorTextEl.hidden = true;
  }

  refreshExpansion();
}

// ===== Microphone Capture (16kHz Int16 PCM with AudioWorklet + ScriptProcessor fallback) =====
let mediaStream = null;
let audioCtx = null;
let workletNode = null;
let scriptNode = null;
let sourceNode = null;
let micActive = false;

async function startMicCapture(deviceId = '') {
  stopMicPreview();
  if (micActive) stopMicCapture();
  micActive = true;

  try {
    const audioConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    } catch (firstErr) {
      // If saved deviceId was unplugged, fall back cleanly to system default
      if (deviceId) {
        delete audioConstraints.deviceId;
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      } else {
        throw firstErr;
      }
    }

    if (!micActive) {
      stopMicCapture();
      return;
    }

    audioCtx = new AudioContext();
    await audioCtx.resume();

    if (!micActive) {
      stopMicCapture();
      return;
    }

    sourceNode = audioCtx.createMediaStreamSource(mediaStream);
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    let workletLoaded = false;
    try {
      const workletUrl = new URL('audio-processor.js', window.location.href).href;
      await audioCtx.audioWorklet.addModule(workletUrl);
      if (!micActive) {
        stopMicCapture();
        return;
      }
      workletNode = new AudioWorkletNode(audioCtx, 'pcm16-downsampler', {
        processorOptions: { targetSampleRate: 16000 },
      });
      workletNode.port.onmessage = (event) => {
        if (!micActive || !event.data) return;
        const { pcm, rms } = event.data;
        updateAudioVisuals(rms || 0);
        if (pcm) {
          window.earthdive.sendAudioChunk(new Uint8Array(pcm));
        }
      };
      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      workletLoaded = true;
    } catch (workletErr) {
      console.warn('[Mic] AudioWorklet fallback to ScriptProcessor:', workletErr.message);
    }

    if (!workletLoaded) {
      const srcRate = audioCtx.sampleRate;
      const ratio = srcRate / 16000;
      scriptNode = audioCtx.createScriptProcessor(4096, 1, 1);
      scriptNode.onaudioprocess = (ev) => {
        if (!micActive) return;
        const input = ev.inputBuffer.getChannelData(0);
        const outLen = Math.floor(input.length / ratio);
        const pcm16 = new Int16Array(outLen);
        let sumSq = 0;
        for (let i = 0; i < outLen; i++) {
          const s = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
          sumSq += s * s;
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        updateAudioVisuals(Math.sqrt(sumSq / Math.max(1, outLen)));
        window.earthdive.sendAudioChunk(new Uint8Array(pcm16.buffer));
      };
      sourceNode.connect(scriptNode);
      scriptNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);
    }
  } catch (err) {
    console.error('[Mic]', err);
    stopMicCapture();
    showError(`Microphone error: ${err.message || 'Check mic selection in Settings'}`);
  }
}

function stopMicCapture() {
  micActive = false;
  waveBars.forEach((b) => {
    b.style.height = '4px';
  });
  try {
    if (workletNode) {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
    }
  } catch {
    // ignore
  }
  try {
    if (scriptNode) {
      scriptNode.onaudioprocess = null;
      scriptNode.disconnect();
    }
  } catch {
    // ignore
  }
  try {
    if (sourceNode) sourceNode.disconnect();
  } catch {
    // ignore
  }
  try {
    if (audioCtx) audioCtx.close();
  } catch {
    // ignore
  }
  try {
    if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  } catch {
    // ignore
  }
  workletNode = null;
  scriptNode = null;
  sourceNode = null;
  audioCtx = null;
  mediaStream = null;
}

// ===== TTS Playback =====
let currentAudio = null;

function stopTtsPlayback() {
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch {
      // ignore
    }
    currentAudio = null;
  }
}

function playTtsAudio(payload) {
  stopTtsPlayback();
  if (!payload || !payload.base64) return;
  const mime = payload.mimeType || 'audio/mpeg';
  const audio = new Audio(`data:${mime};base64,${payload.base64}`);
  currentAudio = audio;
  audio.onended = () => {
    if (currentAudio === audio) {
      currentAudio = null;
      window.earthdive.notifyTtsEnded();
    }
  };
  audio.onerror = () => {
    if (currentAudio === audio) {
      currentAudio = null;
      window.earthdive.notifyTtsEnded();
    }
  };
  audio.play().catch((err) => {
    console.error('[TTS play]', err);
    window.earthdive.notifyTtsEnded();
  });
}

// ===== Button & Form Handlers =====
orbBtn.addEventListener('click', () => {
  if (isMinimized) {
    window.earthdive.setMinimized(false);
  }
});

minBtn.addEventListener('click', () => {
  if (settingsPopover.matches(':popover-open')) {
    settingsPopover.hidePopover();
  }
  window.earthdive.setMinimized(true);
});

micBtn.addEventListener('click', () => {
  window.earthdive.toggleVoice();
});

stopBtn.addEventListener('click', () => {
  window.earthdive.stopAll();
});

confirmYesBtn.addEventListener('click', () => {
  window.earthdive.confirmAction(true);
});

confirmNoBtn.addEventListener('click', () => {
  window.earthdive.confirmAction(false);
});

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    selectedMicId = micSelect.value;
    await window.earthdive.saveSettings({
      micDeviceId: selectedMicId,
      groqApiKey: groqKeyInput.value,
      openaiApiKey: openaiKeyInput.value,
      geminiApiKey: geminiKeyInput.value,
      deepgramApiKey: deepgramKeyInput.value,
      autoSwitchModels: autoSwitchInput.checked,
      selectedModel: selectedModelSelect.value,
      sttLanguage: sttLanguageSelect.value,
      visionMode: visionModeSelect.value,
      ttsEnabled: ttsEnabledInput.checked,
      ttsModel: ttsModelSelect.value,
    });
    saveStatus.textContent = 'Saved';
    setTimeout(() => {
      if (saveStatus.textContent === 'Saved') saveStatus.textContent = '';
    }, 1800);
  } catch (err) {
    saveStatus.textContent = 'Error';
    console.error(err);
  }
});

trayBtn.addEventListener('click', () => {
  if (settingsPopover.matches(':popover-open')) {
    settingsPopover.hidePopover();
  }
  window.earthdive.hideToTray();
});

quitBtn.addEventListener('click', () => {
  window.earthdive.quitApp();
});

closeAppBtn.addEventListener('click', () => {
  window.earthdive.quitApp();
});

// ===== Main Process IPC Listeners =====
window.earthdive.onState((state) => {
  applyState(state);
});

window.earthdive.onTranscript(({ text, isFinal }) => {
  if (!text) return;
  userTextEl.textContent = text;
  userTextEl.classList.toggle('interim', !isFinal);
  userTextEl.hidden = false;
  refreshExpansion();
});

window.earthdive.onAiSay(({ text }) => {
  if (!text) return;
  aiTextEl.textContent = text;
  aiRow.hidden = false;
  refreshExpansion();
});

window.earthdive.onMicStart((opts) => {
  startMicCapture(opts?.deviceId || selectedMicId || '');
});

window.earthdive.onMicStop(() => {
  stopMicCapture();
});

window.earthdive.onTtsPlay((payload) => {
  playTtsAudio(payload);
});

window.earthdive.onTtsStop(() => {
  stopTtsPlayback();
});

window.earthdive.onQueue((items) => {
  queuePills.innerHTML = '';
  if (!Array.isArray(items) || items.length === 0) {
    queueRow.hidden = true;
    refreshExpansion();
    return;
  }
  items.forEach((item) => {
    const pill = document.createElement('span');
    pill.className = 'queue-pill';

    const txt = document.createElement('span');
    txt.className = 'queue-pill-text';
    txt.textContent = item.text;
    txt.title = item.text;

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'queue-pill-rm';
    rm.textContent = '×';
    rm.title = 'Remove queued task';
    rm.addEventListener('click', () => {
      window.earthdive.removeQueuedTask(item.id);
    });

    pill.appendChild(txt);
    pill.appendChild(rm);
    queuePills.appendChild(pill);
  });
  queueRow.hidden = false;
  refreshExpansion();
});
