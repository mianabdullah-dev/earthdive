const { app, BrowserWindow, globalShortcut, ipcMain, screen, session, Tray, Menu, nativeImage, desktopCapturer, clipboard } = require('electron');
const path = require('path');

const { ConfigManager } = require('./config');
const { UiaBridge } = require('./uia-bridge');
const { DeepgramSTT } = require('./deepgram-stt');
const { DeepgramTTS } = require('./deepgram-tts');
const { EarthDiveBrain } = require('./brain');
const { drawPixelGridOnBgra } = require('./grid-overlay');

const WINDOW_WIDTH = 520;
const WINDOW_HEIGHT = 600;
const ICON_ICO_PATH = path.join(__dirname, '..', '..', 'assets', 'earthdive.ico');
const ICON_PNG_PATH = path.join(__dirname, '..', '..', 'assets', 'earthdive.png');

app.setAppUserModelId('com.earthdive.app');

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let configManager = null;
let uiaBridge = null;
let stt = null;
let tts = null;
let brain = null;

let currentMode = 'idle'; // idle | listening | thinking | acting | speaking | confirming
let continuousListening = false;
let isMinimized = false;
let escapeRegistered = false;
let idleResetTimer = null;
let taskQueue = [];
let nextQueueId = 1;

function emitQueue() {
  sendToRenderer('earthdive:queue', taskQueue.map((item) => ({ id: item.id, text: item.text })));
}

function clearQueue() {
  if (taskQueue.length > 0) {
    taskQueue = [];
    emitQueue();
  }
}

function isFillerNoise(text) {
  const clean = (text || '').trim().toLowerCase().replace(/[.!?,]/g, '');
  if (!clean || clean.length < 2) return true;
  if (/^(uh|um|uhh|umm|hmm|hm|ah|oh|ok|okay|yeah|yep|yup|huh|ha|haan|ji|bro|man|yo|hey|well|so)$/.test(clean)) {
    return true;
  }
  const words = clean.split(/\s+/).filter(Boolean);
  // Ignore stray 1-word non-commands while a task is already running
  if (words.length === 1 && !/^(undo|wapas|wapis|close|minimize|minimise|maximize|maximise|back|refresh|scroll|pause|play|mute|enter|send|restore)$/.test(words[0])) {
    return true;
  }
  return false;
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendToOverlay(channel, payload) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send(channel, payload);
  }
}

function showOverlayHighlight(info) {
  if (!overlayWindow || overlayWindow.isDestroyed() || !info) return;
  const display = screen.getPrimaryDisplay();
  const scale = display.scaleFactor || 1;
  const ox = display.bounds.x || 0;
  const oy = display.bounds.y || 0;

  const toCssX = (px) => Math.round(px / scale - ox);
  const toCssY = (py) => Math.round(py / scale - oy);

  const payload = {
    x: typeof info.x === 'number' ? toCssX(info.x) : undefined,
    y: typeof info.y === 'number' ? toCssY(info.y) : undefined,
    label: info.label || '',
    doubleClick: Boolean(info.doubleClick),
    kind: info.kind || 'click',
    box: info.box && info.box.w > 0 && info.box.h > 0
      ? {
          l: toCssX(info.box.l),
          t: toCssY(info.box.t),
          w: Math.round(info.box.w / scale),
          h: Math.round(info.box.h / scale),
        }
      : null,
  };
  sendToOverlay('overlay:highlight', payload);
}

function positionOverlayFullScreen() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  overlayWindow.setBounds({ x, y, width, height });
}

function createOverlayWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: 'EarthDiveOverlay',
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'));

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function positionWindowTopCenter() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = screen.getPrimaryDisplay();
  const { x, y, width } = display.workArea;
  const winX = Math.round(x + (width - WINDOW_WIDTH) / 2);
  const winY = y + 8;
  mainWindow.setBounds({ x: winX, y: winY, width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
}

function setEscapeShortcutActive(active) {
  if (active && !escapeRegistered) {
    try {
      escapeRegistered = globalShortcut.register('Escape', () => {
        abortAll();
      });
    } catch {
      escapeRegistered = false;
    }
  } else if (!active && escapeRegistered) {
    try {
      globalShortcut.unregister('Escape');
    } catch {
      // ignore
    }
    escapeRegistered = false;
  }
}

function setMode(mode, extra = {}) {
  if (idleResetTimer) {
    clearTimeout(idleResetTimer);
    idleResetTimer = null;
  }
  currentMode = mode;
  setEscapeShortcutActive(mode !== 'idle' || continuousListening);
  sendToRenderer('earthdive:state', {
    mode,
    listening: continuousListening,
    minimized: isMinimized,
    ...extra,
  });
}

function schedulePostActionReturn(delayMs = 1500) {
  if (idleResetTimer) clearTimeout(idleResetTimer);
  idleResetTimer = setTimeout(() => {
    if (brain?.isRunning() || brain?.hasPendingConfirm()) return;
    if (continuousListening) {
      stt?.setMuted(false);
      setMode('listening', { step: '', userText: '', aiText: '' });
    } else {
      setMode('idle', { step: '', userText: '', aiText: '' });
    }
  }, delayMs);
}

function returnToListeningImmediately(keepTextMs = 2200) {
  if (continuousListening) {
    stt?.setMuted(false);
    setMode('listening', { step: '', keepAiText: true });
    // Clear old text neatly after a brief moment while ALREADY actively listening
    if (idleResetTimer) clearTimeout(idleResetTimer);
    idleResetTimer = setTimeout(() => {
      if (currentMode === 'listening' && !brain?.isRunning()) {
        setMode('listening', { step: '', userText: '', aiText: '' });
      }
    }, keepTextMs);
  } else {
    schedulePostActionReturn(1800);
  }
}

async function speakText(text) {
  const clean = (text || '').trim();
  if (!clean) return;
  const cfg = configManager.get();
  if (!cfg.ttsEnabled || !cfg.deepgramApiKey) return;

  // Mute STT while EarthDive speaks so it does not hear itself
  if (continuousListening) {
    stt?.setMuted(true);
  }

  try {
    const audio = await tts.synthesize(clean, cfg.deepgramApiKey, cfg.ttsModel || 'aura-asteria-en');
    if (audio) {
      sendToRenderer('earthdive:tts-play', audio);
    } else if (continuousListening) {
      stt?.setMuted(false);
    }
  } catch (err) {
    console.error('[TTS]', err.message);
    if (continuousListening) {
      stt?.setMuted(false);
    }
  }
}

function abortAll() {
  if (idleResetTimer) {
    clearTimeout(idleResetTimer);
    idleResetTimer = null;
  }
  clearQueue();
  continuousListening = false;
  stt?.stop();
  tts?.abort();
  brain?.abort();
  sendToRenderer('earthdive:mic-stop');
  sendToRenderer('earthdive:tts-stop');
  sendToOverlay('overlay:clear');
  setMode('idle', { step: '', userText: '', aiText: '' });
}

function startContinuousListening() {
  const cfg = configManager.get();
  if (!cfg.deepgramApiKey) {
    setMode('idle', { error: 'Add your Deepgram API key in Settings.' });
    return;
  }

  if (isMinimized) {
    isMinimized = false;
  }
  if (mainWindow && !mainWindow.isVisible()) {
    mainWindow.showInactive();
  }

  tts.abort();
  sendToRenderer('earthdive:tts-stop');

  continuousListening = true;
  stt.start(cfg.deepgramApiKey, cfg.sttLanguage || 'multi');
  sendToRenderer('earthdive:mic-start', { deviceId: cfg.micDeviceId || '' });

  const isConfirming = brain?.hasPendingConfirm();
  setMode('listening', {
    userText: '',
    step: isConfirming ? 'Say "Yes" or "Cancel"' : '',
    keepAiText: isConfirming,
  });
}

function stopContinuousListening() {
  continuousListening = false;
  sendToRenderer('earthdive:mic-stop');
  const pendingText = stt.finalizeAndStop();

  // If user clicked Mic off right after speaking a final phrase, still run it!
  if (pendingText && !brain?.isRunning()) {
    handleUtterance(pendingText);
    return;
  }

  if (brain?.hasPendingConfirm()) {
    setMode('confirming', { step: 'Confirmation required' });
  } else if (!brain?.isRunning()) {
    setMode('idle', { step: '', userText: '', aiText: '' });
  } else {
    setMode(currentMode);
  }
}

function toggleListening() {
  if (continuousListening) {
    stopContinuousListening();
  } else {
    startContinuousListening();
  }
}

function handleUtterance(transcript) {
  const text = (transcript || '').trim();
  if (!text) return;

  sendToRenderer('earthdive:transcript', { text, isFinal: true });

  // Handle spoken confirmation for destructive actions
  if (brain.hasPendingConfirm()) {
    if (/\b(yes|yeah|yep|confirm|go ahead|do it|sure|proceed|ok|okay)\b/i.test(text)) {
      setMode('acting', { step: 'Executing...' });
      brain.resolveConfirm(true);
      return;
    }
    if (/\b(no|nope|cancel|stop|abort|don't|do not|nevermind)\b/i.test(text)) {
      brain.resolveConfirm(false);
      return;
    }
    const retryMsg = 'Say yes to confirm or cancel to stop.';
    sendToRenderer('earthdive:ai-say', { text: retryMsg });
    speakText(retryMsg);
    setMode('confirming', { step: 'Confirmation required' });
    return;
  }

  // Live Mid-Task Steering + Smart Noise Filter + Live Task Queue!
  if (brain.isRunning()) {
    // 1. Explicit Stop / Cancel -> abort active task AND clear queue
    if (/^\s*(stop|cancel|abort|nevermind|ruk\s+jao|ruko|band\s+karo\s+sab|रुको|رک\s+جاؤ)\s*[.!?]*\s*$/i.test(text)) {
      clearQueue();
      brain.abort();
      tts.abort();
      sendToRenderer('earthdive:tts-stop');
      sendToOverlay('overlay:clear');
      if (continuousListening) {
        stt.setMuted(false);
        setMode('listening', { step: '', userText: '', aiText: '' });
      } else {
        setMode('idle', { step: '', userText: '', aiText: '' });
      }
      return;
    }

    // 2. Ignore 1-word filler/background noise so stray sounds never hijack an active task
    if (isFillerNoise(text)) {
      return;
    }

    // 3. Instant Live Pivot ("actually ...", "instead ...", "pehle ...", "nahi ...", "chhod do ...", "wait ...")
    const pivotMatch = text.match(/^\s*(?:actually|instead|wait|nahi|nahin|pehle|pahle|chhod\s+do|chod\s+do|forget\s+that|never\s*mind|switch\s+to|change\s+to)[,\s]+(.+)$/i);
    if (pivotMatch && pivotMatch[1].trim().length >= 3) {
      const pivotedCmd = pivotMatch[1].trim();
      brain.abort();
      tts.abort();
      sendToRenderer('earthdive:tts-stop');
      sendToOverlay('overlay:clear');
      setMode('thinking', { userText: pivotedCmd, aiText: '', step: 'Pivoting...' });
      brain.runCommand(pivotedCmd);
      return;
    }

    // 4. Live Task Queue: stack the new command while EarthDive finishes the current task!
    if (taskQueue.length < 8) {
      taskQueue.push({ id: nextQueueId++, text });
      emitQueue();
    }
    return;
  }

  setMode('thinking', { userText: text, aiText: '', step: 'Reading screen' });
  brain.runCommand(text);
}

function runNextQueuedTask() {
  if (taskQueue.length === 0 || brain?.isRunning()) return false;
  const next = taskQueue.shift();
  emitQueue();
  setTimeout(() => {
    if (!brain?.isRunning()) {
      setMode('thinking', { userText: next.text, aiText: '', step: 'Next task...' });
      brain.runCommand(next.text);
    }
  }, 160);
  return true;
}

function createTray() {
  const icon = nativeImage.createFromPath(ICON_PNG_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('EarthDive — Voice Desktop Agent');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Show EarthDive',
      click: () => {
        isMinimized = false;
        mainWindow?.showInactive();
        setMode(currentMode);
      },
    },
    {
      label: 'Toggle Listening (Ctrl+Space)',
      click: () => toggleListening(),
    },
    { type: 'separator' },
    {
      label: 'Quit EarthDive',
      click: () => quitCleanly(),
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => {
    isMinimized = false;
    mainWindow?.showInactive();
    setMode(currentMode);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    icon: ICON_ICO_PATH,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  positionWindowTopCenter();
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function capturePrimaryScreen() {
  const display = screen.getPrimaryDisplay();
  const scale = display.scaleFactor || 1;
  const screenW = Math.round(display.bounds.width * scale);
  const screenH = Math.round(display.bounds.height * scale);
  const originX = Math.round(display.bounds.x * scale);
  const originY = Math.round(display.bounds.y * scale);

  const imgW = Math.min(768, screenW);
  const imgH = Math.max(64, Math.round((screenH / Math.max(1, screenW)) * imgW));

  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: imgW, height: imgH },
    });
    const primary =
      sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (primary && !primary.thumbnail.isEmpty()) {
      const thumb = primary.thumbnail;
      const sz = thumb.getSize();
      const bitmap = Buffer.from(thumb.toBitmap());
      drawPixelGridOnBgra(bitmap, sz.width, sz.height, 100);
      const gridded = nativeImage.createFromBitmap(bitmap, { width: sz.width, height: sz.height });
      return {
        base64: gridded.toJPEG(68).toString('base64'),
        screenW,
        screenH,
        imgW: sz.width,
        imgH: sz.height,
        originX,
        originY,
      };
    }
  } catch (err) {
    console.warn('[Vision] desktopCapturer fallback to UIA capture:', err.message);
  }

  return uiaBridge.captureScreen(1024, 68);
}

function setupServices() {
  configManager = new ConfigManager(app.getPath('userData'));
  uiaBridge = new UiaBridge();
  stt = new DeepgramSTT();
  tts = new DeepgramTTS();

  brain = new EarthDiveBrain({
    uia: uiaBridge,
    captureScreen: capturePrimaryScreen,
    clipboard,
    getConfig: () => configManager.get(),
    callbacks: {
      onStep: (stepLabel) => {
        const nextMode =
          stepLabel === 'Done'
            ? 'speaking'
            : stepLabel.startsWith('Reading') || stepLabel.startsWith('Thinking') || stepLabel.startsWith('Planning')
              ? 'thinking'
              : 'acting';
        setMode(nextMode, { step: stepLabel });
      },
      onSay: (text) => {
        sendToRenderer('earthdive:ai-say', { text });
        speakText(text);
      },
      onHighlight: (info) => {
        showOverlayHighlight(info);
      },
      onConfirmNeeded: (promptText) => {
        if (continuousListening) stt.setMuted(false);
        setMode('confirming', { step: 'Confirmation required', confirmPrompt: promptText });
      },
      onDone: ({ say, awaitingReply }) => {
        const cfg = configManager.get();
        const willSpeak = Boolean(say && cfg.ttsEnabled && cfg.deepgramApiKey);

        if (awaitingReply) {
          if (continuousListening) stt.setMuted(false);
          setMode(continuousListening ? 'listening' : 'speaking', {
            step: continuousListening ? '' : 'Click mic to reply',
            keepAiText: true,
          });
          if (!continuousListening) schedulePostActionReturn(6000);
          return;
        }

        // If user stacked more tasks in the Live Queue, flow straight into the next task!
        if (taskQueue.length > 0) {
          runNextQueuedTask();
          return;
        }

        if (willSpeak) {
          // Speaking TTS: tts:ended will instantly return to listening with 0ms delay
          setMode('speaking', { step: 'Done', keepAiText: true });
          // Safety fallback in case audio doesn't fire onended
          schedulePostActionReturn(5500);
        } else {
          // Silent or no speech: INSTANT 0ms return to listening!
          returnToListeningImmediately(2200);
        }
      },
      onError: (message) => {
        setMode(continuousListening ? 'listening' : 'idle', { error: message, step: '' });
      },
    },
  });

  stt.on('transcript', (payload) => {
    sendToRenderer('earthdive:transcript', payload);
  });

  stt.on('utterance', (text) => {
    handleUtterance(text);
  });

  stt.on('error', (err) => {
    console.error('[STT]', err.message);
    if (!continuousListening) return;
    setMode('listening', { error: `Voice connection: ${err.message}` });
  });

  uiaBridge.start().catch((err) => {
    console.error('[UIA Bridge] Startup error:', err.message);
  });
}

function quitCleanly() {
  if (idleResetTimer) clearTimeout(idleResetTimer);
  try { globalShortcut.unregisterAll(); } catch {}
  try { stt?.stop(); } catch {}
  try { tts?.abort(); } catch {}
  try { brain?.abort(); } catch {}
  try { uiaBridge?.stop(); } catch {}
  try { tray?.destroy(); } catch {}
  tray = null;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    try { overlayWindow.destroy(); } catch {}
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.destroy(); } catch {}
  }
  app.exit(0);
}

function setupIPC() {
  ipcMain.on('ui:set-ignore-mouse', (_event, ignore) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (ignore) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('stt:audio-chunk', (_event, chunk) => {
    if (!chunk) return;
    const buf = ArrayBuffer.isView(chunk)
      ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      : Buffer.from(chunk);
    stt?.sendAudio(buf);
  });

  ipcMain.handle('voice:toggle', () => {
    toggleListening();
    return { mode: currentMode, listening: continuousListening };
  });

  ipcMain.handle('voice:stop', () => {
    abortAll();
    return { mode: currentMode, listening: false };
  });

  ipcMain.handle('ui:set-minimized', (_event, minimized) => {
    isMinimized = Boolean(minimized);
    setMode(currentMode);
    return { minimized: isMinimized };
  });

  ipcMain.handle('ui:hide-to-tray', () => {
    mainWindow?.hide();
    return { ok: true };
  });

  ipcMain.handle('brain:confirm', (_event, approved) => {
    if (brain?.hasPendingConfirm()) {
      if (approved) {
        setMode('acting', { step: 'Executing...' });
      }
      brain.resolveConfirm(Boolean(approved));
    }
    return { ok: true };
  });

  ipcMain.handle('queue:remove', (_event, id) => {
    taskQueue = taskQueue.filter((item) => item.id !== Number(id));
    emitQueue();
    return { ok: true };
  });

  ipcMain.handle('queue:clear', () => {
    clearQueue();
    return { ok: true };
  });

  ipcMain.on('tts:ended', () => {
    if (continuousListening) {
      stt?.setMuted(false);
    }
    if (currentMode === 'speaking' && !brain?.isRunning()) {
      returnToListeningImmediately(1800);
    }
  });

  ipcMain.handle('settings:get', () => {
    return configManager.get();
  });

  ipcMain.handle('settings:save', (_event, patch) => {
    const prevCfg = configManager.get();
    const updated = configManager.update(patch || {});
    if (!updated.ttsEnabled) {
      tts?.abort();
      sendToRenderer('earthdive:tts-stop');
    }
    // Hot-restart STT if user changed Voice Language while actively listening
    if (continuousListening && updated.sttLanguage !== prevCfg.sttLanguage) {
      stt?.start(updated.deepgramApiKey, updated.sttLanguage || 'multi');
    }
    // If user switched microphone while actively listening, immediately restart capture on the new mic!
    if (continuousListening && updated.micDeviceId !== prevCfg.micDeviceId) {
      sendToRenderer('earthdive:mic-stop');
      sendToRenderer('earthdive:mic-start', { deviceId: updated.micDeviceId || '' });
    }
    return updated;
  });

  ipcMain.handle('app:quit', () => {
    quitCleanly();
  });
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    isMinimized = false;
    mainWindow.showInactive();
    setMode(currentMode);
  }
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      return callback(true);
    }
    return callback(false);
  });

  setupServices();
  setupIPC();
  createOverlayWindow();
  createWindow();
  createTray();

  globalShortcut.register('CommandOrControl+Space', () => {
    toggleListening();
  });

  screen.on('display-metrics-changed', () => {
    positionWindowTopCenter();
    positionOverlayFullScreen();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stt?.stop();
  tts?.abort();
  brain?.abort();
  uiaBridge?.stop();
  tray?.destroy();
});

app.on('window-all-closed', () => {
  app.quit();
});
