const fs = require('fs');
const path = require('path');

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TRACE_LOG_PATH = path.resolve(__dirname, '..', '..', 'earthdive-trace.log');

// Supported models across Groq, OpenAI, and Google Gemini
const MODEL_CATALOG = [
  { id: 'groq:qwen/qwen3.8-27b', provider: 'groq', model: 'qwen/qwen3.8-27b', vision: true },
  { id: 'groq:openai/gpt-oss-120b', provider: 'groq', model: 'openai/gpt-oss-120b', vision: false },
  { id: 'groq:openai/gpt-oss-20b', provider: 'groq', model: 'openai/gpt-oss-20b', vision: false },
  { id: 'groq:llama-3.3-70b-versatile', provider: 'groq', model: 'llama-3.3-70b-versatile', vision: false },
  { id: 'gemini:gemini-2.5-flash', provider: 'gemini', model: 'gemini-2.5-flash', vision: true },
  { id: 'gemini:gemini-2.0-flash', provider: 'gemini', model: 'gemini-2.0-flash', vision: true },
  { id: 'gemini:gemini-2.5-pro', provider: 'gemini', model: 'gemini-2.5-pro', vision: true },
  { id: 'openai:gpt-4o-mini', provider: 'openai', model: 'gpt-4o-mini', vision: true },
  { id: 'openai:gpt-4.1-mini', provider: 'openai', model: 'gpt-4.1-mini', vision: true },
  { id: 'openai:gpt-4o', provider: 'openai', model: 'gpt-4o', vision: true },
  { id: 'openai:gpt-4.1', provider: 'openai', model: 'gpt-4.1', vision: true },
];

function logTrace(entry) {
  try {
    const line = `[${new Date().toISOString()}] ${JSON.stringify(entry)}\n`;
    fs.appendFileSync(TRACE_LOG_PATH, line, 'utf8');
  } catch {
    // ignore
  }
}

const MAX_STEPS = 40;
const MAX_PROMPT_ELEMENTS = 75;

const STOPWORDS = new Set([
  'the', 'and', 'then', 'please', 'can', 'you', 'open', 'click', 'double', 'press',
  'go', 'to', 'on', 'in', 'at', 'of', 'for', 'my', 'this', 'that', 'it', 'here', 'now',
  'from', 'with', 'into', 'just', 'make', 'sure', 'me', 'a', 'an', 'is', 'are',
]);

function extractTargetTokens(userTranscript) {
  const lower = (userTranscript || '').toLowerCase();
  const tokens = [];
  // Detect drive letters like "e drive", "drive e", "c:", "e:"
  const driveMatches = lower.matchAll(/\b([a-z])\s*drive\b|\bdrive\s+([a-z])\b|\b([a-z]):/gi);
  for (const m of driveMatches) {
    const letter = (m[1] || m[2] || m[3] || '').toLowerCase();
    if (letter) {
      tokens.push(`(${letter}:)`);
      tokens.push(`${letter}:`);
    }
  }
  const rawWords = lower.split(/[^a-z0-9]+/).filter(Boolean);
  for (const w of rawWords) {
    if (w.length >= 2 && !STOPWORDS.has(w)) {
      tokens.push(w);
    }
  }
  // Keep "this pc" as an explicit phrase token since "this" is a stopword
  if (lower.includes('this pc')) tokens.push('this pc');
  return [...new Set(tokens)];
}

const DESTRUCTIVE_RE = /\b(delete|remove|erase|empty\s+trash|permanently|format\s+drive|send\s+email|send\s+message|pay\s+now|place\s+order|submit\s+payment|confirm\s+purchase|buy\s+now|transfer\s+money)\b/i;

const CREATIVE_APP_RE = /\b(canva|photoshop|after\s*effects|afterfx|capcut|premiere|figma|blender|illustrator|davinci|resolve|photopea|mspaint|paint|miro|excalidraw|spline|obs|gimp|krita|inkscape|powerpoint|slides|affinity|resize\s+editing|animate\s+position)\b/i;

const VISUAL_INTENT_RE = /\b(template|canvas|design|edit\s+.*text|change\s+.*text|replace\s+.*text|font|color|colour|background|layer|timeline|clip|trim|split|effect|filter|animate|resize|crop|rotate|thumbnail|poster|logo|banner|export|render|draw|brush|shape|sticker|what\s+do\s+you\s+see|look\s+at)\b/i;

const SYSTEM_PROMPT_UIA = `You are EarthDive, a smart multilingual Windows mouse & keyboard operator using the live UI tree (W=Active Window, T=Taskbar, D=Desktop).
You natively understand English, Urdu (اردو), Hindi (हिन्दी), and Roman Urdu / Hinglish (e.g., "kholo"/"open karo"=open, "band karo"=close, "chota karo"=minimize, "bada karo"=maximize, "likho"=type, "neeche scroll karo"=scroll down, "peeche jao"=go back, "bhej do"=send).
IMPORTANT SCRIPT RULE: ALWAYS write "text" for "type"/"fill" (and "say") in English / Latin letters (A-Z) ONLY — transliterate any Devanagari (हिन्दी) or Urdu/Arabic (اردو) words into clean English/Roman spelling (e.g., "मियांबदुल्लाह" -> "Mian Abdullah") unless the user explicitly asks for Hindi/Urdu script!
Return STRICT JSON ONLY:
{"thought":"1 short sentence","plan":["[x] done item","[ ] next item"],"say":"optional short reply","actions":[{"type":"click|double_click|right_click|hover|fill|type|hotkey|scroll|wait|done|ask","element_id":0,"text":"","clear":false,"submit":false,"keys":[],"amount":0,"ms":0}]}
RULES:
1. ALWAYS use a real "element_id" from the UI list! NEVER use element_id:0 for click/double_click/fill!
2. LIVE CHECKLIST FOR MULTI-TASK COMMANDS (1 to 20+ tasks):
   - Break multi-part commands into an ordered "plan" array of short items marked "[ ]" (pending) and "[x]" (done).
   - Execute ONLY ONE logical step per turn (max 3 micro-actions like Ctrl+T -> wait 250 -> type "youtube.com\n"), mark it "[x]" once verified on screen, and NEVER return {"type":"done"} until EVERY item in "plan" is "[x]"!
   - NEVER dump 10 actions into one turn! After focusing/maximizing/minimizing a window, STOP "actions" so the next turn reads the fresh UI!
   - If "Win:" already says "[maximized]", DO NOT click "Restore" or "Minimize" — it is ALREADY maximized! Move straight to the next "[ ]" item!
   - Opening N tabs with a URL (e.g. "4 tabs: YouTube, Fiverr, ..."): for EACH tab, do ONLY [{"type":"hotkey","keys":["ctrl","t"]},{"type":"wait","ms":250},{"type":"type","text":"youtube.com\\n"}] (use "type", NOT "fill" — Ctrl+T already focuses the address bar!).
   - Minimize ALL apps ("minimize all" / "sab kuch minimize karo"): use [{"type":"hotkey","keys":["win","d"]},{"type":"done"}].
   - Incognito mode in Chrome: use [{"type":"hotkey","keys":["ctrl","shift","n"]}].
3. SELF-RECOVERY (NEVER GET STUCK!):
   - If Chrome opens the "Who's using Chrome?" profile picker: if a running Chrome ("... running window") is on Taskbar (T), click it; otherwise click the first profile (or press ["enter"]) to continue automatically!
   - If a popup ("Restore pages?", etc.) blocks the way, dismiss/click it and keep going with your plan.
4. PHONETIC STT & TASKBAR APPS VS WEBSITES:
   - Voice transcripts often mishear names ("fiber"/"fiver" = "Fiverr", "into gravity"/"anti gravity"/"integratity" = "Antigravity", "germany" = "Gemini", "lorenz" = "Laurens").
   - ALWAYS check Taskbar (T) FIRST when opening any app! If "Antigravity" or "Fiverr" is on Taskbar (T), CLICK its Taskbar button — NEVER type "antigravity.com" into Chrome!
   - If TWO Taskbar buttons exist for an app (pinned launcher vs "... running window"), ALWAYS single-click the "... running window" button!
5. MOUSE FIRST (NEVER use hotkey ["win","e"] or ["win","r"]!):
   - Desktop icons (D) and File Explorer main-pane drives/folders/files: ALWAYS "double_click".
   - Buttons, Taskbar (T) icons, tabs, links, menus, File Explorer left-sidebar Tree items: single "click".
   - If an item is "[clipped]" or missing in an "[unmaximized]" window, click a non-clipped Tree/sidebar copy, OR click "Maximize" / scroll first.
6. SEARCH & TYPING:
   - "search <topic> and press enter" / "go to <site>": use "fill" with submit:true.
   - "search <topic>" / "type <text>" (without press enter): if an Edit input is in the UI list, use "fill" with submit:false and end with {"type":"done"}.
   - If the user says "type here <text>", "type there <text>", "yahan likho <text>", or "write <text>" and NO Edit input is listed in UI, immediately use {"type":"type","text":"<actual text>"} + {"type":"done"}! Never type command words like "type here".
7. CLOSE RIGHT APP/TAB ONLY:
   - Close tab: ONLY click "Close [TabName]" (or click tab + ["ctrl","w"]) — NEVER "Close Window".
   - Close named app: verify "Win:" matches that app first; if not, click it on Taskbar (T) first.
8. SINGLE-STEP STOPPING: Single-part commands ("open a new tab", "open this pc", "minimize this") do the action ONCE and end "actions" with {"type":"done"}.
9. General questions: [{"type":"done"}] with concise "say". Destructive actions (delete/send/pay): [{"type":"ask"}].`;

const SYSTEM_PROMPT = `You are EarthDive, a Skydive-class Windows desktop & creative-tool operator.
You receive BOTH the live UI tree (W=Active Window, T=Taskbar, D=Desktop) AND a live screenshot overlaid with a cyan pixel ruler grid (100px steps along X and Y).

Return STRICT JSON ONLY:
{"thought":"1-2 short sentences: identify target in screenshot using the cyan pixel ruler (or UI element_id) and state exact action","say":"optional short reply","actions":[{"type":"click|double_click|right_click|hover|fill|type|hotkey|scroll|drag|wait|done|ask","element_id":0,"px":0,"py":0,"to_px":0,"to_py":0,"text":"","clear":false,"submit":false,"keys":[],"amount":0,"ms":0}]}

TARGETING & VISION RULES:
- For standard UI controls listed in UI tree: use "element_id" (exact pixel center).
- For ANYTHING visible on a canvas/design/editor/webpage not in UI list (Canva text/shapes/toolbar, Photoshop layers/tools, CapCut timeline/clips, After Effects panels): read its exact screenshot pixel coordinates against the cyan pixel grid lines and set "px" (0..imgW) and "py" (0..imgH) with element_id: 0! For "drag", also set "to_px", "to_py".
- NEVER click an unrelated file or icon (e.g. never click "New Text Document" when asked for "This PC" or "E drive")! If the exact target isn't visible yet, scroll, click a parent sidebar item (like "This PC" Tree item), or wait — NEVER guess a random wrong item!
- NEVER ask the user where an element or text is located when you have a screenshot — locate it visually on the grid and act directly!

CREATIVE TOOL & DESKTOP INTELLIGENCE:
1. EDITING CANVA / FIGMA / SLIDES TEMPLATES:
   - To edit existing text on a design canvas: double_click the center of that text at (px, py) -> wait 250ms -> hotkey ["ctrl","a"] -> type the new text!
   - To change color, font, size, alignment, or effects: click the object on canvas at (px, py) to select it, then click the toolbar control visible in the screenshot on the next step.
   - To move or resize an object: drag from (px, py) to (to_px, to_py).
2. PHOTOSHOP / AFTER EFFECTS / CAPCUT / PREMIERE:
   - Combine visual (px, py) clicks on tools, layers, timeline clips, and panels with standard pro shortcuts (Space=play/pause, V=select/move, T=text tool, Ctrl+Z=undo, Ctrl+T=free transform, Ctrl+B or Ctrl+Shift+D=split clip).
3. CONNECT CONTEXT: Use Recent context + active window + screenshot to understand follow-ups (e.g. "change that title to...", "now click on Mian Abdullah").
4. RESTORE BEFORE RELAUNCHING: If an app is already on the Taskbar (T), single-click it to focus/restore. If there are TWO Taskbar buttons for an app (e.g. a pinned "Google Chrome" launcher AND a "... running window" button with an underline/profile badge), ALWAYS click the "... running window" button to restore the existing minimized window instead of launching a new one!
5. MOUSE-FIRST OPERATION & SMALL/CLIPPED WINDOW RECOVERY (NEVER USE Win+E OR Win+R):
   - NEVER use hotkey ["win","e"] or ["win","r"] to open File Explorer, This PC, or apps!
   - ALWAYS move the mouse and click/double-click the actual visible icon (e.g. double_click "This PC" on Desktop, click "File Explorer" on Taskbar, or click "This PC" in File Explorer sidebar).
   - If the target item is marked "[clipped]" or is cut off / missing in an "[unmaximized]" window: either click a fully visible non-clipped copy (e.g. a left-sidebar "Tree" item like "Tree|New Volume (E:)"), OR click the "Maximize" button first (or scroll down) so the full window is visible, then click it on the next step!
   - Desktop icons (D) and items inside File Explorer's main file/folder/drive pane (drives, folders, files, shortcuts) ALWAYS require "double_click" to open (a single "click" only selects them!).
   - Buttons, Taskbar (T) icons, web links, tabs, menus, and File Explorer left-sidebar Tree items require a single "click".
6. SEARCH & TYPING PRECISION:
   - ALWAYS write "text" for "type"/"fill" in English / Latin letters (A-Z) ONLY — transliterate any Devanagari (हिन्दी) or Urdu/Arabic (اردو) transcript into clean English/Roman spelling unless the user explicitly asks for Hindi/Urdu script!
   - If the user says "search <topic> and press enter" / "hit enter" / "submit" / "go to <site>": use "fill" with submit:true (types AND presses Enter immediately!).
   - If the user says "search <topic>" / "search here <topic>" / "type <text>" WITHOUT asking to press enter/submit: use "fill" with submit:false (just type the text into the field and STOP with {"type":"done"}!).
   - NEVER type command words like "search here" — only type the actual topic/URL the user wants searched!
7. CLOSE THE RIGHT APP/TAB ONLY:
   - To close a TAB: ONLY click "Close [TabName]" (or click the tab + hotkey ["ctrl","w"]) — NEVER click "Close Window" when closing a tab!
   - To close a NAMED APP (e.g. "close Chrome"): CHECK the current "Win:" title/process FIRST! If "Win:" is NOT that app (e.g. Antigravity is active, not Chrome), NEVER click "Close Window" or press Alt+F4 on the active window — first click that app on the Taskbar (T) to focus it, THEN close it on the next step!
8. MULTI-STEP & STOPPING RULE (CRITICAL):
   - NEVER guess clicks on a window/folder/page that hasn't opened yet! After double-clicking an icon/folder/drive or clicking something that opens a new screen, END the "actions" array right there (DO NOT add {"type":"done"} yet if more parts of the user's command remain!) so the next step reads the FRESH screen!
   - Only include {"type":"done"} when the ENTIRE user request is finished on screen (e.g. single-step commands like "minimize this" or the final step of a multi-step command).
9. General questions needing no PC action: [{"type":"done"}] with concise "say".
10. Before destructive actions (delete files/send message/pay), return [{"type":"ask"}] asking confirmation.`;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('ABORTED'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new Error('ABORTED'));
      },
      { once: true }
    );
  });
}

function phoneticKey(word) {
  return (word || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/[vw]/g, 'b')
    .replace(/([a-z])\1+/g, '$1');
}

function isFuzzyTokenMatch(token, nameLower) {
  if (nameLower.includes(token)) return true;
  if (token.length < 4) return false;
  const pTok = phoneticKey(token);
  const nameWords = nameLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  for (const nw of nameWords) {
    const pNw = phoneticKey(nw);
    if (pTok === pNw) return true;
    if (pTok.length >= 4 && (pNw.startsWith(pTok.slice(0, 4)) || pTok.startsWith(pNw.slice(0, 4)))) return true;
  }
  return false;
}

function selectRelevantElements(elements, userTranscript) {
  if (!Array.isArray(elements) || elements.length <= MAX_PROMPT_ELEMENTS) {
    return elements || [];
  }
  const tokens = extractTargetTokens(userTranscript);

  const scored = elements.map((el, idx) => {
    const nameLower = (el.name || '').toLowerCase();
    let score = 0;
    for (const t of tokens) {
      if (nameLower.includes(t)) score += 25;
      else if (isFuzzyTokenMatch(t, nameLower)) score += 18;
    }
    if (nameLower === 'maximize') score += 10;
    if (el.area === 'Taskbar' && nameLower.includes('running window')) score += 8;
    if (nameLower.includes('[clipped]')) score -= 6;
    if (el.area === 'Window') score += 4;
    if (el.area === 'Taskbar') score += 3;
    if (el.role === 'Item' || el.role === 'Tree') score += 4;
    if (el.role === 'Tab' || el.role === 'Edit' || el.role === 'Link') score += 3;
    if (el.role === 'Button' || el.role === 'Menu') score += 1;
    return { el, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, MAX_PROMPT_ELEMENTS).sort((a, b) => a.idx - b.idx).map((s) => s.el);
}

function formatUiTree(tree, userTranscript) {
  if (!tree) return 'Win: (none)\nUI: (none)';
  const winState = tree.title === 'Windows Desktop' ? '' : tree.isMaximized ? ' [maximized]' : ' [unmaximized]';
  const header = `Win: "${(tree.title || 'Untitled').slice(0, 80)}" (${tree.process || '?'})${winState}`;
  const picked = selectRelevantElements(tree.elements, userTranscript);
  if (picked.length === 0) return `${header}\nUI: (none)`;

  const areaChar = (a) => (a === 'Desktop' ? 'D' : a === 'Taskbar' ? 'T' : 'W');
  const lines = picked.map((el) => {
    const cleanName = (el.name || '').slice(0, 44);
    return `${el.id}:${areaChar(el.area)}|${el.role}|${cleanName}@${el.x},${el.y}`;
  });
  return `${header}\nUI:\n${lines.join('\n')}`;
}

class EarthDiveBrain {
  constructor({ uia, captureScreen, clipboard, getConfig, callbacks }) {
    this.uia = uia;
    this.captureScreenFn = captureScreen || (() => uia.captureScreen(1024, 68));
    this.clipboard = clipboard || null;
    this.getConfig = getConfig;
    this.callbacks = callbacks;
    this.abortController = null;
    this.running = false;
    this.pendingConfirm = null;
    this.modelCooldownUntil = new Map();
    this.recentTurns = [];
    this.undoStack = [];
  }

  _pushUndo(entry) {
    this.undoStack.push({ ...entry, ts: Date.now() });
    if (this.undoStack.length > 15) {
      this.undoStack.shift();
    }
  }

  isRunning() {
    return this.running;
  }

  hasPendingConfirm() {
    return Boolean(this.pendingConfirm);
  }

  resolveConfirm(approved) {
    if (!this.pendingConfirm) return false;
    const { resolve } = this.pendingConfirm;
    this.pendingConfirm = null;
    resolve(Boolean(approved));
    return true;
  }

  abort() {
    if (this.pendingConfirm) {
      const { resolve } = this.pendingConfirm;
      this.pendingConfirm = null;
      resolve(false);
    }
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // ignore
      }
      this.abortController = null;
    }
    this.running = false;
  }

  _shouldUseVision(uiTree, userTranscript, visionMode) {
    if (visionMode === 'off') return false;
    if (visionMode === 'always') return true;
    // Smart Hybrid ('auto'):
    const allEls = uiTree?.elements || [];
    const elNames = allEls.slice(0, 35).map((e) => e.name || '').join(' ');
    const titleProc = `${uiTree?.title || ''} ${uiTree?.process || ''} ${elNames}`;
    if (CREATIVE_APP_RE.test(titleProc)) return true;
    if (VISUAL_INTENT_RE.test(userTranscript || '')) return true;

    const windowEls = allEls.filter((e) => e.area === 'Window');
    if (windowEls.length < 14 && (uiTree?.title || '').trim() !== 'Windows Desktop') return true;

    // Auto-Vision fallback: if ANY important target token (like "e:" or "creative") is missing from UIA,
    // turn on Vision so EarthDive can visually see the screen instead of guessing blind!
    const tokens = extractTargetTokens(userTranscript);
    if (tokens.length > 0) {
      const fullHaystack = allEls.map((e) => (e.name || '').toLowerCase()).join(' ');
      const missingCount = tokens.filter((t) => !fullHaystack.includes(t)).length;
      if (missingCount > 0 && missingCount >= Math.ceil(tokens.length / 2)) return true;
    }
    return false;
  }

  async runCommand(userTranscript) {
    this.abort();
    const cfg = this.getConfig();
    const hasAnyAiKey = Boolean(cfg.groqApiKey || cfg.openaiApiKey || cfg.geminiApiKey);
    const visionMode = cfg.visionMode || 'off';
    if (!hasAnyAiKey) {
      this.callbacks.onError('No AI API key configured. Open Settings to add a Groq, OpenAI, or Gemini key.');
      return;
    }

    this.running = true;
    this._currentCmd = userTranscript;
    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    const history = [];
    const executedCounts = new Map();
    let currentPlan = [];
    let consecutiveNoOps = 0;
    const wantsRepeat =
      /\b([2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten|both|several|multiple|different|all|every|each|twice|again|keep|times|tabs|do|teen|teeno|char|chaar|charon|paanch|panch|chhe|saat|aath|nau|das|dono|sab|sabb|har|baar|bar|alag)\b/i.test(userTranscript) ||
      /[२-९]|दो|तीन|चार|पांच|पाँच|सभी|हर|دو|تین|چار|پانچ|سب/.test(userTranscript);
    const isSingleWindowCmd = /^\s*(minimise|minimize|maximise|maximize|close|restore|hide)\s*(this|it|window|this window|app|this app)?\s*[.!?]*\s*$/i.test(userTranscript);
    let initialWindowTitle = '';

    try {
      // 1. Instant Voice Undo Stack ("undo", "undo that", "undo last 2 actions", "wapas karo") — 0 LLM calls!
      if (await this._tryVoiceUndo(userTranscript, signal)) {
        return;
      }

      // 2. Ghost Clipboard AI ("fix grammar of what I copied", "iska professional reply likh ke paste kar do")
      if (await this._tryGhostClipboard(userTranscript, cfg, signal)) {
        return;
      }

      for (let step = 1; step <= MAX_STEPS; step++) {
        if (signal.aborted) break;

        this.callbacks.onStep(step === 1 ? 'Analyzing' : `Step ${step}`);
        let uiTree = null;
        let screenCapture = null;

        // Run UIA + Vision screen capture IN PARALLEL when visionMode is 'always' (saves ~150-300ms per step!)
        const wantParallelVision = visionMode === 'always';
        if (wantParallelVision) {
          const [treeRes, capRes] = await Promise.all([
            this.uia.getUiTree(260).catch(() => this.uia.getUiTree(260)),
            this.captureScreenFn().catch(() => null),
          ]);
          uiTree = treeRes;
          screenCapture = capRes;
        } else {
          try {
            uiTree = await this.uia.getUiTree(260);
          } catch {
            try {
              uiTree = await this.uia.getUiTree(260);
            } catch (retryErr) {
              throw new Error(`Screen read failed: ${retryErr.message}`);
            }
          }
          if (!signal.aborted && this._shouldUseVision(uiTree, userTranscript, visionMode)) {
            screenCapture = await this.captureScreenFn().catch(() => null);
          }
        }
        if (signal.aborted) break;

        const curWinTitle = (uiTree?.title || '').trim();
        const curProcess = (uiTree?.process || '').trim();
        if (step === 1) {
          initialWindowTitle = curWinTitle;
        } else if (isSingleWindowCmd && initialWindowTitle && curWinTitle !== initialWindowTitle) {
          this._recordTurn(userTranscript, history, '');
          this.callbacks.onStep('Done');
          this.callbacks.onDone({ say: '', completed: true });
          return;
        }

        const decision = await this._callAiWithRouter(
          cfg,
          userTranscript,
          uiTree,
          screenCapture,
          history,
          currentPlan,
          signal
        );
        if (signal.aborted) break;

        if (Array.isArray(decision.plan) && decision.plan.length > 0) {
          currentPlan = decision.plan.slice(0, 24).map((p) => String(p).slice(0, 80));
        }

        // Only trust visual px/py coordinates if the model that actually answered REALLY received the screenshot!
        const effectiveCapture = decision._usedVision ? screenCapture : null;

        const say = typeof decision.say === 'string' ? decision.say.trim() : '';
        if (say) {
          this.callbacks.onSay(say);
        }

        let actions = Array.isArray(decision.actions)
          ? decision.actions
          : decision.action
            ? [decision.action]
            : [{ type: 'done' }];

        if (actions.length === 0) actions = [{ type: 'done' }];
        actions = actions.slice(0, 4);

        let ended = false;
        let navigatedUrl = false;
        let didDoubleClick = false;
        let executedAnyRealAction = false;

        for (const action of actions) {
          if (signal.aborted) break;
          const actionType = String(action?.type || 'done').toLowerCase();

          if (actionType === 'done') {
            this._recordTurn(userTranscript, history, say);
            this.callbacks.onStep('Done');
            this.callbacks.onDone({ say, completed: true });
            ended = true;
            break;
          }

          if (actionType === 'ask') {
            this.callbacks.onStep('Waiting for reply');
            this.callbacks.onDone({ say, completed: false, awaitingReply: true });
            ended = true;
            break;
          }

          let targetEl = null;
          if (action.element_id && Array.isArray(uiTree?.elements)) {
            targetEl = uiTree.elements.find((e) => Number(e.id) === Number(action.element_id)) || null;
          }

          // Guardrail: never accidentally un-maximize ("Restore") an already-maximized window or click "Minimize" when user didn't ask to minimize!
          const elNameLower = (targetEl?.name || '').toLowerCase();
          if (actionType === 'click' && elNameLower === 'restore' && uiTree?.isMaximized && !/\b(restore|unmaximize|chota|small)\b/i.test(userTranscript)) {
            history.push(`${step}:SKIPPED Restore (window "${curWinTitle}" is ALREADY maximized!)`);
            continue;
          }
          if (actionType === 'click' && elNameLower === 'minimize' && !/\b(minimise|minimize|chota|hide)\b/i.test(userTranscript)) {
            history.push(`${step}:SKIPPED accidental Minimize (user did not ask to minimize!)`);
            continue;
          }

          // If the answering model did NOT see a screenshot and guessed an element_id: 0 click (in thin air!),
          // record why it failed so the model picks a real element_id instead of looping blind!
          if (!effectiveCapture && !targetEl && (actionType === 'click' || actionType === 'double_click' || actionType === 'right_click' || actionType === 'fill')) {
            history.push(`${step}:INVALID(element_id=0 not allowed without vision; Win is still "${curWinTitle}")`);
            break;
          }

          // Anti-loop circuit breaker for identical UIA clicks/hotkeys (allow visual nx/ny edits on canvas)
          const hasVisionCoords = !targetEl && (action.nx != null || action.ny != null);
          const actionSig = hasVisionCoords
            ? `${actionType}|v:${Math.round(Number(action.nx) / 20)},${Math.round(Number(action.ny) / 20)}`
            : `${actionType}|${(targetEl?.name || '').toLowerCase()}|${Array.isArray(action.keys) ? action.keys.join('+') : ''}|${(action.text || '').trim().toLowerCase().slice(0, 40)}`;

          const isTrackable = actionType === 'click' || actionType === 'double_click' || actionType === 'hotkey' || actionType === 'type' || actionType === 'fill';
          const prevCount = executedCounts.get(actionSig) || 0;
          const repeatLimit = wantsRepeat ? 25 : 1;
          if ((targetEl || actionType === 'type' || !effectiveCapture) && isTrackable && prevCount >= repeatLimit) {
            this._recordTurn(userTranscript, history, '');
            this.callbacks.onStep('Done');
            this.callbacks.onDone({ say: '', completed: true });
            ended = true;
            break;
          }
          if (isTrackable) {
            executedCounts.set(actionSig, prevCount + 1);
          }

          const safetyReason = this._detectDestructive(actionType, action, targetEl, userTranscript);
          if (safetyReason) {
            const promptText = `Confirm before I ${safetyReason}?`;
            this.callbacks.onSay(promptText);
            this.callbacks.onStep('Confirmation required');
            const approved = await this._waitForConfirmation(promptText, signal);
            if (signal.aborted) break;
            if (!approved) {
              this.callbacks.onSay('Cancelled.');
              this.callbacks.onStep('Cancelled');
              this.callbacks.onDone({ say: 'Cancelled.', completed: false });
              ended = true;
              break;
            }
          }

          // Guardrail: NEVER close the wrong app window (e.g. user said "close chrome" while Antigravity is active)
          const wrongCloseMsg = this._checkWrongWindowClose(userTranscript, actionType, action, targetEl, curWinTitle, curProcess);
          if (wrongCloseMsg) {
            history.push(`${step}:${wrongCloseMsg}`);
            break; // Re-plan immediately to focus the right app first!
          }

          const execRes = await this._executeAction(actionType, action, targetEl, effectiveCapture, signal);
          if (actionType !== 'wait' && !String(execRes.summary || '').startsWith('BLOCKED') && !String(execRes.summary || '').startsWith('Target not ready')) {
            executedAnyRealAction = true;
          }
          if (execRes.userOverride) {
            this.callbacks.onSay('Control is yours.');
            this.callbacks.onStep('Paused');
            this.callbacks.onDone({ say: 'Control is yours.', completed: false });
            ended = true;
            break;
          }

          history.push(`${step}[${curWinTitle.slice(0, 22)}]:${execRes.summary}`);
          if (isSingleWindowCmd && (actionType === 'click' || actionType === 'hotkey')) {
            this._recordTurn(userTranscript, history, say);
            this.callbacks.onStep('Done');
            this.callbacks.onDone({ say, completed: true });
            ended = true;
            break;
          }
          if (actionType === 'double_click') {
            didDoubleClick = true;
          }
          if (actionType === 'type' && /https?:\/\/|\.com|\.org|\.io|\n/.test(String(action.text || ''))) {
            navigatedUrl = true;
          }
          if (actionType === 'fill' && action.submit) {
            navigatedUrl = true;
          }

          // If this click changed the active window (Taskbar switch, Minimize, Maximize, Restore, Close),
          // break out of the chain immediately so the next step reads a FRESH UI tree instead of clicking stale coordinates!
          const changedWindow =
            actionType === 'click' &&
            (targetEl?.area === 'Taskbar' ||
              elNameLower === 'minimize' ||
              elNameLower === 'maximize' ||
              elNameLower === 'restore' ||
              elNameLower === 'close window');
          if (changedWindow) {
            break;
          }

          // Brief inter-action settle between chained clicks so Windows minimize/focus animations don't swallow the next click
          if (actions.length > 1 && (actionType === 'click' || actionType === 'double_click')) {
            await sleep(160, signal);
          }
        }

        if (ended || signal.aborted) return;

        // Hard anti-loop breaker: never burn API rate limit if 2 consecutive steps execute zero real actions
        if (executedAnyRealAction) {
          consecutiveNoOps = 0;
        } else {
          consecutiveNoOps++;
          if (consecutiveNoOps >= 2) {
            this.callbacks.onStep('Done');
            this.callbacks.onDone({ say: '', completed: false });
            return;
          }
        }

        // Wait longer after double_click (opening Desktop icons/drives/folders) or URL loads so UI finishes rendering
        const settleMs = navigatedUrl ? 850 : didDoubleClick ? 650 : screenCapture ? 260 : 220;
        await sleep(settleMs, signal);
      }

      if (!signal.aborted) {
        this._recordTurn(userTranscript, history, '');
        this.callbacks.onStep('Done');
        this.callbacks.onDone({ say: '', completed: true });
      }
    } catch (err) {
      if (err.message === 'ABORTED' || err.name === 'AbortError' || signal.aborted) {
        return;
      }
      this.callbacks.onError(err.message || 'EarthDive encountered an error.');
    } finally {
      this.running = false;
      this.abortController = null;
    }
  }

  _resolveCoords(action, targetEl, screenCapture) {
    if (targetEl) {
      return { x: targetEl.x, y: targetEl.y, label: `"${targetEl.name}"` };
    }
    if (screenCapture && (action.px != null || action.py != null)) {
      const px = Math.max(0, Math.min(screenCapture.imgW, Number(action.px) || 0));
      const py = Math.max(0, Math.min(screenCapture.imgH, Number(action.py) || 0));
      const x = (screenCapture.originX || 0) + Math.round((px / Math.max(1, screenCapture.imgW)) * screenCapture.screenW);
      const y = (screenCapture.originY || 0) + Math.round((py / Math.max(1, screenCapture.imgH)) * screenCapture.screenH);
      return { x, y, label: `(${x}, ${y})` };
    }
    if (screenCapture && (action.nx != null || action.ny != null)) {
      const nx = Math.max(0, Math.min(1000, Number(action.nx) || 0));
      const ny = Math.max(0, Math.min(1000, Number(action.ny) || 0));
      const x = (screenCapture.originX || 0) + Math.round((nx / 1000) * screenCapture.screenW);
      const y = (screenCapture.originY || 0) + Math.round((ny / 1000) * screenCapture.screenH);
      return { x, y, label: `(${x}, ${y})` };
    }
    const x = Number(action.x) || 0;
    const y = Number(action.y) || 0;
    return { x, y, label: `(${x}, ${y})` };
  }

  _checkWrongWindowClose(userTranscript, actionType, action, targetEl, curWinTitle, curProcess) {
    const isWindowClose =
      (actionType === 'click' && (targetEl?.name || '').toLowerCase() === 'close window') ||
      (actionType === 'hotkey' && Array.isArray(action.keys) && action.keys.map((k) => String(k).toLowerCase()).join('+') === 'alt+f4');
    if (!isWindowClose) return null;

    const m = (userTranscript || '').match(/\bclose\s+(?:the\s+)?([a-z0-9][a-z0-9\s._-]{1,24})/i);
    if (!m) return null;
    const rawTarget = m[1]
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+(app|window|browser|now|please)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawTarget || /^(this|it|window|app|current|tab|all|everything)$/.test(rawTarget) || rawTarget.includes('tab')) {
      return null;
    }

    const activeHaystack = `${curWinTitle} ${curProcess}`.toLowerCase();
    const targetWords = rawTarget.split(/\s+/).filter((w) => w.length >= 3);
    const matchesActive = targetWords.length === 0 || targetWords.some((w) => activeHaystack.includes(w));
    if (!matchesActive) {
      return `BLOCKED Close Window: active window is "${curWinTitle}" (${curProcess}), NOT "${rawTarget}". Click "${rawTarget}" on Taskbar (T) first!`;
    }
    return null;
  }

  _recordTurn(userTranscript, history, say) {
    const summary = history.length > 0 ? history.slice(-3).join(', ') : say || 'done';
    this.recentTurns.push(`User:"${userTranscript.slice(0, 70)}" => ${summary.slice(0, 100)}`);
    if (this.recentTurns.length > 5) {
      this.recentTurns.shift();
    }
  }

  _detectDestructive(actionType, action, targetEl, userTranscript) {
    if (actionType === 'click' || actionType === 'double_click') {
      const label = targetEl?.name || '';
      if (label && DESTRUCTIVE_RE.test(label)) {
        return `click "${label}"`;
      }
    }
    if (actionType === 'hotkey' && Array.isArray(action.keys)) {
      const joined = action.keys.map((k) => String(k).toLowerCase()).join('+');
      if (joined.includes('shift+delete') || joined.includes('shift+del')) {
        return `permanently delete with ${joined}`;
      }
    }
    if ((actionType === 'type' || actionType === 'fill') && typeof action.text === 'string' && /\b(rm -rf|del \/f|format )\b/i.test(action.text)) {
      return `run "${action.text.slice(0, 40)}"`;
    }
    if (actionType === 'hotkey' && DESTRUCTIVE_RE.test(userTranscript) && Array.isArray(action.keys)) {
      const joined = action.keys.map((k) => String(k).toLowerCase()).join('+');
      if (joined === 'ctrl+enter' || joined === 'delete' || joined === 'del') {
        return `execute ${joined}`;
      }
    }
    return null;
  }

  _waitForConfirmation(promptText, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error('ABORTED'));
      const onAbort = () => {
        this.pendingConfirm = null;
        reject(new Error('ABORTED'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.pendingConfirm = {
        resolve: (val) => {
          signal.removeEventListener('abort', onAbort);
          resolve(val);
        },
      };
      this.callbacks.onConfirmNeeded(promptText);
    });
  }

  async _executeAction(actionType, action, targetEl, screenCapture, signal) {
    if (signal.aborted) throw new Error('ABORTED');

    switch (actionType) {
      case 'click':
      case 'double_click':
      case 'right_click': {
        const { x, y, label } = this._resolveCoords(action, targetEl, screenCapture);
        // Never glide to (0, 0) top-left corner when target wasn't found yet — wait for window to finish loading!
        if (x <= 2 && y <= 2) {
          this.callbacks.onStep('Waiting for UI...');
          await sleep(500, signal);
          return { summary: 'Target not ready yet, waited', userOverride: false };
        }
        const isTaskbar = targetEl?.area === 'Taskbar';
        const autoDouble =
          !isTaskbar &&
          (actionType === 'double_click' ||
            (actionType === 'click' && targetEl?.area === 'Desktop' && targetEl?.role === 'Item' && /\bopen\b/i.test(this._currentCmd || '')));
        const verb = autoDouble ? 'Double-clicking' : actionType === 'right_click' ? 'Right-clicking' : 'Clicking';
        this.callbacks.onStep(`${verb} ${label}`);
        this.callbacks.onHighlight?.({
          x,
          y,
          box: targetEl && targetEl.w > 0 ? { l: targetEl.l, t: targetEl.t, w: targetEl.w, h: targetEl.h } : null,
          label: `${verb} ${label}`,
          doubleClick: autoDouble,
          kind: 'click',
        });
        const res = await this.uia.moveAndClick(
          x,
          y,
          actionType === 'right_click' ? 'right' : 'left',
          autoDouble
        );
        // Track reversible action for Voice Undo Stack
        const lblLow = (targetEl?.name || '').toLowerCase();
        if (lblLow.startsWith('close [')) {
          this._pushUndo({ kind: 'close_tab', label });
        } else if (lblLow === 'minimize') {
          this._pushUndo({ kind: 'minimize', label });
        } else if (lblLow === 'maximize') {
          this._pushUndo({ kind: 'maximize', label });
        } else if (targetEl?.role === 'Link') {
          this._pushUndo({ kind: 'navigate', label });
        } else {
          this._pushUndo({ kind: 'click', label });
        }
        return { summary: `${verb} ${label}`, userOverride: Boolean(res?.userOverride) };
      }

      case 'hover': {
        const { x, y, label } = this._resolveCoords(action, targetEl, screenCapture);
        if (x <= 2 && y <= 2) {
          await sleep(400, signal);
          return { summary: 'Target not ready yet, waited', userOverride: false };
        }
        this.callbacks.onStep(`Hovering ${label}`);
        this.callbacks.onHighlight?.({
          x,
          y,
          box: targetEl && targetEl.w > 0 ? { l: targetEl.l, t: targetEl.t, w: targetEl.w, h: targetEl.h } : null,
          label: `Hovering ${label}`,
          kind: 'hover',
        });
        const res = await this.uia.moveMouse(x, y);
        return { summary: `Hovered ${label}`, userOverride: Boolean(res?.userOverride) };
      }

      case 'fill': {
        const { x, y, label } = this._resolveCoords(action, targetEl, screenCapture);
        if (x <= 2 && y <= 2) {
          await sleep(400, signal);
          return { summary: 'Input not ready yet, waited', userOverride: false };
        }
        const text = String(action.text || '');
        this.callbacks.onStep(`Filling ${label}`);
        this.callbacks.onHighlight?.({
          x,
          y,
          box: targetEl && targetEl.w > 0 ? { l: targetEl.l, t: targetEl.t, w: targetEl.w, h: targetEl.h } : null,
          label: `Typing into ${label}`,
          kind: 'fill',
        });
        const res = await this.uia.clickAndType(x, y, text, Boolean(action.clear), Boolean(action.submit));
        this._pushUndo({ kind: action.submit ? 'navigate' : 'text', label });
        return { summary: `Filled ${label}="${text.slice(0, 22)}"`, userOverride: Boolean(res?.userOverride) };
      }

      case 'drag': {
        const { x: x1, y: y1 } = this._resolveCoords(action, targetEl, screenCapture);
        let x2 = Number(action.to_x) || x1;
        let y2 = Number(action.to_y) || y1;
        if (screenCapture && (action.to_px != null || action.to_py != null)) {
          const tpx = Math.max(0, Math.min(screenCapture.imgW, Number(action.to_px) || 0));
          const tpy = Math.max(0, Math.min(screenCapture.imgH, Number(action.to_py) || 0));
          x2 = (screenCapture.originX || 0) + Math.round((tpx / Math.max(1, screenCapture.imgW)) * screenCapture.screenW);
          y2 = (screenCapture.originY || 0) + Math.round((tpy / Math.max(1, screenCapture.imgH)) * screenCapture.screenH);
        } else if (screenCapture && (action.to_nx != null || action.to_ny != null)) {
          const tnx = Math.max(0, Math.min(1000, Number(action.to_nx) || 0));
          const tny = Math.max(0, Math.min(1000, Number(action.to_ny) || 0));
          x2 = (screenCapture.originX || 0) + Math.round((tnx / 1000) * screenCapture.screenW);
          y2 = (screenCapture.originY || 0) + Math.round((tny / 1000) * screenCapture.screenH);
        }
        this.callbacks.onStep('Dragging');
        const res = await this.uia.drag(x1, y1, x2, y2);
        return { summary: `Dragged (${x1},${y1})->(${x2},${y2})`, userOverride: Boolean(res?.userOverride) };
      }

      case 'type': {
        const text = String(action.text || '');
        const preview = text.replace(/\n/g, '↵').slice(0, 24);
        this.callbacks.onStep(`Typing "${preview}"`);
        await this.uia.typeText(text);
        this._pushUndo({ kind: 'text', label: `"${preview}"` });
        return { summary: `Typed "${preview}"`, userOverride: false };
      }

      case 'hotkey': {
        const keys = Array.isArray(action.keys) ? action.keys.map(String) : [];
        const norm = keys.map((k) => k.toLowerCase()).join('+');
        if (norm === 'win+e' || norm === 'win+r' || norm === 'meta+e' || norm === 'meta+r') {
          return { summary: `BLOCKED ${norm} — use mouse to click/double_click the icon instead!`, userOverride: false };
        }
        const label = keys.join('+');
        this.callbacks.onStep(`Pressing ${label}`);
        await this.uia.pressHotkey(keys);
        if (norm === 'ctrl+w') this._pushUndo({ kind: 'close_tab', label: 'tab' });
        else if (norm === 'win+d' || norm === 'win+m') this._pushUndo({ kind: 'minimize_all', label: 'all windows' });
        else if (norm === 'ctrl+t') this._pushUndo({ kind: 'new_tab', label: 'new tab' });
        return { summary: `Hotkey ${label}`, userOverride: false };
      }

      case 'scroll': {
        const amount = Number(action.amount) || -5;
        this.callbacks.onStep(amount > 0 ? 'Scrolling up' : 'Scrolling down');
        await this.uia.scroll(0, amount);
        return { summary: `Scroll ${amount}`, userOverride: false };
      }

      case 'wait': {
        const ms = Math.max(150, Math.min(2500, Number(action.ms) || 600));
        this.callbacks.onStep('Waiting...');
        await sleep(ms, signal);
        return { summary: `Wait ${ms}ms`, userOverride: false };
      }

      default:
        return { summary: `No-op (${actionType})`, userOverride: false };
    }
  }

  async _tryVoiceUndo(userTranscript, signal) {
    const clean = (userTranscript || '').trim();
    const isUndo =
      /^\s*(please\s+)?(undo(\s+(that|it|last(\s+\d+)?(\s+actions?)?))?|wapas\s+karo|wapis\s+karo|galat\s+ho\s+gaya.*undo|वापस\s+करो|واپس\s+کرو)\s*[.!?]*\s*$/i.test(clean);
    if (!isUndo) return false;

    const numMatch = clean.match(/\b([1-5])\b/);
    const count = numMatch ? Math.min(5, Math.max(1, Number(numMatch[1]))) : 1;

    if (this.undoStack.length === 0) {
      this.callbacks.onStep('Undoing (Ctrl+Z)');
      await this.uia.pressHotkey(['ctrl', 'z']);
      this.callbacks.onSay('Sent undo.');
      this.callbacks.onStep('Done');
      this.callbacks.onDone({ say: 'Sent undo.', completed: true });
      return true;
    }

    const undoneLabels = [];
    for (let i = 0; i < count && this.undoStack.length > 0; i++) {
      if (signal.aborted) return true;
      const item = this.undoStack.pop();
      this.callbacks.onStep(`Undoing ${item.kind}...`);

      switch (item.kind) {
        case 'close_tab':
          await this.uia.pressHotkey(['ctrl', 'shift', 't']);
          undoneLabels.push('reopened tab');
          break;
        case 'new_tab':
          await this.uia.pressHotkey(['ctrl', 'w']);
          undoneLabels.push('closed new tab');
          break;
        case 'minimize_all':
          await this.uia.pressHotkey(['win', 'd']);
          undoneLabels.push('restored windows');
          break;
        case 'minimize':
          await this.uia.pressHotkey(['alt', 'tab']);
          undoneLabels.push('restored window');
          break;
        case 'maximize':
          await this.uia.pressHotkey(['win', 'down']);
          undoneLabels.push('unmaximized');
          break;
        case 'navigate':
          await this.uia.pressHotkey(['alt', 'left']);
          undoneLabels.push('went back');
          break;
        case 'paste':
          await this.uia.pressHotkey(['ctrl', 'z']);
          if (this.clipboard && typeof item.prevClipboard === 'string') {
            this.clipboard.writeText(item.prevClipboard);
          }
          undoneLabels.push('undid paste');
          break;
        default:
          await this.uia.pressHotkey(['ctrl', 'z']);
          undoneLabels.push('undid typing');
          break;
      }
      if (i < count - 1) await sleep(160, signal);
    }

    const msg = undoneLabels.length === 1 ? `Undone (${undoneLabels[0]}).` : `Undone ${undoneLabels.length} actions.`;
    this.callbacks.onSay(msg);
    this.callbacks.onStep('Done');
    this.callbacks.onDone({ say: msg, completed: true });
    return true;
  }

  async _tryGhostClipboard(userTranscript, cfg, signal) {
    if (!this.clipboard) return false;
    const clean = (userTranscript || '').trim();
    const isClipboardCmd =
      /\b(what\s+i\s+copied|copied\s+(text|message|msg|code|email|paragraph)|my\s+clipboard|clipboard|jo\s+copy\s+kiya|copy\s+kiya|iska\s+.*reply|is\s+message\s+ka\s+reply|कॉपी\s+किया|کاپی\s+کیا)\b/i.test(clean);
    if (!isClipboardCmd) return false;

    const clipText = (this.clipboard.readText() || '').trim();
    if (!clipText) {
      const msg = 'Your clipboard is empty — copy some text first.';
      this.callbacks.onSay(msg);
      this.callbacks.onStep('Clipboard empty');
      this.callbacks.onDone({ say: msg, completed: false });
      return true;
    }

    this.callbacks.onStep('Ghost Clipboard AI...');
    const wantsPaste = /\b(paste|reply|likh|write|type|fix|rewrite|improve|polish|translate|bhej|send|respond)\b/i.test(clean) &&
      !/\b(only\s+summarize|just\s+summarize|sirf\s+batao|only\s+tell)\b/i.test(clean);

    const ghostSys = `You are EarthDive Ghost Clipboard AI. Transform or answer based on the user's clipboard text.
Return STRICT JSON ONLY:
{"result":"the transformed text, reply, translation, or summary (always clean English/Latin script unless user asked for Urdu/Hindi script)","say":"short 1-sentence confirmation","shouldPaste":true}
Set "shouldPaste": true if the user wants the result pasted (reply, fix grammar, rewrite, translate & paste), or false if they only asked for a summary/explanation.`;

    const ghostUser = `User instruction: "${clean}"\nDefault shouldPaste hint: ${wantsPaste}\nClipboard text:\n"""\n${clipText.slice(0, 3500)}\n"""`;

    const candidates = this._orderedCandidateModels(cfg, false);
    if (candidates.length === 0) {
      throw new Error('No AI API key configured for Ghost Clipboard.');
    }

    let parsed = null;
    for (const entry of candidates) {
      if (signal.aborted) return true;
      const apiKey = this._providerKey(cfg, entry.provider);
      try {
        const { res, isGemini } = await this._fetchProviderCompletion(entry, apiKey, ghostSys, ghostUser, null, signal);
        if (!res.ok) continue;
        const data = await res.json();
        const raw = isGemini
          ? data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
          : data.choices?.[0]?.message?.content || '';
        const txt = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        const match = txt.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(match ? match[0] : txt);
        if (parsed && typeof parsed.result === 'string' && parsed.result.trim()) break;
      } catch {
        continue;
      }
    }

    if (!parsed || !parsed.result) {
      throw new Error('Ghost Clipboard could not process your text right now.');
    }

    const resultText = parsed.result.trim();
    const shouldPaste = typeof parsed.shouldPaste === 'boolean' ? parsed.shouldPaste : wantsPaste;

    if (shouldPaste) {
      this.clipboard.writeText(resultText);
      this.callbacks.onStep('Pasting result...');
      await sleep(80, signal);
      await this.uia.pressHotkey(['ctrl', 'v']);
      this._pushUndo({ kind: 'paste', label: 'clipboard paste', prevClipboard: clipText });
      const msg = parsed.say || 'Pasted into your app.';
      this.callbacks.onSay(msg);
      this.callbacks.onStep('Done');
      this.callbacks.onDone({ say: msg, completed: true });
    } else {
      this.clipboard.writeText(resultText);
      this.callbacks.onSay(resultText);
      this.callbacks.onStep('Copied summary');
      this.callbacks.onDone({ say: resultText, completed: true });
    }
    return true;
  }

  _providerKey(cfg, provider) {
    if (provider === 'groq') return cfg.groqApiKey || '';
    if (provider === 'openai') return cfg.openaiApiKey || '';
    if (provider === 'gemini') return cfg.geminiApiKey || '';
    return '';
  }

  _orderedCandidateModels(cfg, preferVision) {
    const now = Date.now();
    const selectedId = cfg.selectedModel || 'groq:qwen/qwen3.8-27b';
    const autoSwitch = cfg.autoSwitchModels !== false;

    const selectedEntry = MODEL_CATALOG.find((m) => m.id === selectedId);
    let pool = [];

    if (!autoSwitch) {
      // Fixed-model mode: strictly use the user's chosen model
      if (selectedEntry && this._providerKey(cfg, selectedEntry.provider)) {
        pool = [selectedEntry];
      } else {
        return [];
      }
    } else {
      // Auto-switch failover mode: prioritize selected model first, then all other configured models
      const available = MODEL_CATALOG.filter((m) => Boolean(this._providerKey(cfg, m.provider)));
      if (preferVision) {
        const vis = available.filter((m) => m.vision);
        const nonVis = available.filter((m) => !m.vision);
        pool = [...vis, ...nonVis];
      } else {
        pool = [...available];
      }
      if (selectedEntry && this._providerKey(cfg, selectedEntry.provider)) {
        pool = [selectedEntry, ...pool.filter((m) => m.id !== selectedEntry.id)];
      }
    }

    const ready = [];
    const cooling = [];
    for (const entry of pool) {
      const until = this.modelCooldownUntil.get(entry.id) || 0;
      if (until <= now) ready.push(entry);
      else cooling.push({ entry, until });
    }
    cooling.sort((a, b) => a.until - b.until);
    return [...ready, ...cooling.map((c) => c.entry)];
  }

  _setCooldown(modelId, ms) {
    this.modelCooldownUntil.set(modelId, Date.now() + ms);
  }

  async _fetchProviderCompletion(entry, apiKey, systemPrompt, userText, screenCapture, signal) {
    const canSendImage = Boolean(screenCapture && entry.vision);

    if (entry.provider === 'gemini') {
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(entry.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const parts = [{ text: userText }];
      if (canSendImage) {
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: screenCapture.base64,
          },
        });
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 900,
            responseMimeType: 'application/json',
          },
        }),
        signal,
      });
      return { res, canSendImage, isGemini: true };
    }

    // OpenAI-compatible (Groq & OpenAI)
    const endpoint = entry.provider === 'openai' ? OPENAI_ENDPOINT : GROQ_ENDPOINT;
    const userContent = canSendImage
      ? [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${screenCapture.base64}` } },
        ]
      : userText;

    const bodyPayload = {
      model: entry.model,
      temperature: 0.1,
      max_completion_tokens: 900,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    };

    if (entry.provider === 'groq' && entry.model.startsWith('openai/gpt-oss')) {
      bodyPayload.reasoning_effort = 'low';
    }

    let res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal,
    });

    if (res.status === 400 && bodyPayload.reasoning_effort) {
      delete bodyPayload.reasoning_effort;
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal,
      });
    }

    return { res, canSendImage, isGemini: false };
  }

  async _callAiWithRouter(cfg, userTranscript, uiTree, screenCapture, history, currentPlan, signal) {
    const recentBlock = this.recentTurns.length > 0 ? `Recent context:\n${this.recentTurns.slice(-4).join('\n')}\n` : '';
    const planBlock = Array.isArray(currentPlan) && currentPlan.length > 0 ? `Current Plan:\n${currentPlan.join('\n')}\n` : '';
    const historyBlock = history.length > 0 ? `Steps done this turn (${history.length} total): ${history.slice(-22).join('; ')}` : 'Steps done this turn: none';
    const visionHint = screenCapture
      ? `\nLive screenshot attached (${screenCapture.imgW}x${screenCapture.imgH} px with cyan 100px grid ruler). Read the cyan grid lines to set exact px (0..${screenCapture.imgW}) and py (0..${screenCapture.imgH}) for any canvas/visual element.`
      : '';
    const userText = `${recentBlock}${planBlock}Current Cmd: "${userTranscript}"\n${formatUiTree(uiTree, userTranscript)}${visionHint}\n${historyBlock}`;

    const candidates = this._orderedCandidateModels(cfg, Boolean(screenCapture));
    if (candidates.length === 0) {
      const sel = cfg.selectedModel || 'selected model';
      throw new Error(`Missing API key for ${sel}. Open Settings to add it or enable Auto-Switch.`);
    }

    let lastErr = '';

    for (let i = 0; i < candidates.length; i++) {
      if (signal.aborted) throw new Error('ABORTED');
      const entry = candidates[i];
      const apiKey = this._providerKey(cfg, entry.provider);
      const sysPrompt = screenCapture && entry.vision ? SYSTEM_PROMPT : SYSTEM_PROMPT_UIA;

      let res;
      let canSendImage = false;
      let isGemini = false;
      try {
        const out = await this._fetchProviderCompletion(entry, apiKey, sysPrompt, userText, screenCapture, signal);
        res = out.res;
        canSendImage = out.canSendImage;
        isGemini = out.isGemini;
      } catch (netErr) {
        if (netErr.name === 'AbortError' || signal.aborted) throw new Error('ABORTED');
        this._setCooldown(entry.id, 15000);
        lastErr = netErr.message;
        continue;
      }

      if (res.status === 429) {
        const errBody = await res.text().catch(() => `Rate limited on ${entry.id}`);
        const retryHeader = Number(res.headers.get('retry-after')) || 0;
        const matchSec = errBody.match(/try again in\s+([0-9.]+)s/i);
        const waitSec = retryHeader || (matchSec ? parseFloat(matchSec[1]) : 40);

        if (canSendImage && candidates.length === 1 && waitSec > 0 && waitSec <= 5.5) {
          this.callbacks.onStep(`Waiting ${Math.ceil(waitSec)}s...`);
          await sleep(Math.ceil((waitSec + 0.35) * 1000), signal);
          i--;
          continue;
        }

        this._setCooldown(entry.id, Math.max(15, Math.min(75, waitSec)) * 1000);
        lastErr = errBody;
        if (i < candidates.length - 1) this.callbacks.onStep('Switching model');
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        this._setCooldown(entry.id, 5 * 60 * 1000);
        lastErr = `Invalid API key for ${entry.provider}`;
        if (i < candidates.length - 1) this.callbacks.onStep('Switching model');
        continue;
      }

      if (res.status === 404) {
        this._setCooldown(entry.id, 10 * 60 * 1000);
        lastErr = await res.text().catch(() => `Model ${entry.id} unavailable`);
        continue;
      }

      if (res.status >= 500) {
        this._setCooldown(entry.id, 30000);
        lastErr = await res.text().catch(() => `Server error ${res.status}`);
        if (i < candidates.length - 1) this.callbacks.onStep('Switching model');
        continue;
      }

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        this._setCooldown(entry.id, 20000);
        lastErr = `${entry.provider} (${res.status}): ${body.slice(0, 140)}`;
        continue;
      }

      const data = await res.json();
      let rawText = '';
      if (isGemini) {
        rawText = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      } else {
        rawText = data.choices?.[0]?.message?.content || '';
      }
      const content = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

      let parsed = null;
      if (content) {
        try {
          parsed = JSON.parse(content);
        } catch {
          const match = content.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              parsed = JSON.parse(match[0]);
            } catch {
              parsed = null;
            }
          }
        }
      }

      const hasValidDecision =
        parsed &&
        ((Array.isArray(parsed.actions) && parsed.actions.length > 0) ||
          Boolean(parsed.action) ||
          (typeof parsed.say === 'string' && parsed.say.trim().length > 0));

      if (!hasValidDecision) {
        logTrace({ event: 'empty_response', model: entry.id, cmd: userTranscript, raw: content.slice(0, 120) });
        lastErr = `Empty response from ${entry.id}`;
        continue;
      }

      logTrace({
        model: entry.id,
        vision: canSendImage,
        cmd: userTranscript,
        win: uiTree?.title || '',
        els: (uiTree?.elements || []).length,
        thought: parsed.thought || '',
        actions: parsed.actions || (parsed.action ? [parsed.action] : []),
      });
      parsed._usedVision = canSendImage;
      return parsed;
    }

    throw new Error(`All configured models busy or unavailable. (${String(lastErr).slice(0, 120)})`);
  }
}

module.exports = { EarthDiveBrain };
