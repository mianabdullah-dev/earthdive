<div align="center">
  <img src="assets/earthdive.png" width="84" height="84" alt="EarthDive" />
  <h1>EarthDive</h1>
  <p>Voice-controlled Windows desktop agent built with Electron, Deepgram Nova-3, and native Windows UI Automation.</p>

  <p>
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="#how-it-works">How It Works</a> &middot;
    <a href="#models">Models</a> &middot;
    <a href="#controls">Controls</a> &middot;
    <a href="LICENSE">MIT License</a>
  </p>
</div>

<p align="center">
  <img src="assets/demo.gif" alt="EarthDive controlling Chrome via live voice commands" width="100%" />
</p>

## Why EarthDive

Most desktop agents take full-screen screenshots on every step, wait seconds for a vision model, and guess pixel coordinates. EarthDive reads the **Windows UI Automation (UIA) tree** directly through a persistent PowerShell/C# helper (`TreeScope.Subtree` + `CacheRequest`), so it already knows exact buttons, inputs, tabs, and DPI-aware coordinates before touching the mouse.

When you are inside canvas or design apps where UI trees do not exist (Figma, Canva, Photoshop, CapCut), you can toggle pixel-grid **Vision Mode** (`Off` / `Smart Hybrid` / `Always On`) from Settings.

---

## Core Features

- **Dynamic Island UI:** Frameless, transparent, click-through pill that floats on top of your workspace with an animated orb, 5-bar live voice waveform, minimize-to-orb mode, and tray controls.
- **Target Highlights & Input Control:** Highlights active buttons, fields, and links on screen before clicking, with smooth cursor motion, batched Unicode typing, and instant physical-mouse override if you move your cursor.
- **Multilingual Live Voice:** Streaming speech recognition powered by Deepgram Nova-3 (`multi` — English, Urdu, Hindi) with optional Deepgram Aura spoken responses (`aura-asteria-en`).
- **Mid-Task Steering & Queue:** Keep speaking while a task runs. New commands stack into an `Up Next` pill queue (cancellable with one click), or interrupt mid-flight using phrases like *"actually..."*, *"instead..."*, or *"pehle..."*.
- **Ghost Clipboard AI:** Copy any text or email and say *"Write a reply to what I copied and paste it"* or *"Fix grammar of what I copied"* — EarthDive transforms the clipboard and pastes directly into your focused app.
- **Voice Undo Stack:** Say *"Undo that"*, *"Undo last 2 actions"*, or *"Wapas karo"* to reverse recent typing, pastes, closed tabs (`Ctrl+Shift+T`), or window actions locally without an LLM call.
- **Provider Failover:** Automatically switches between Groq, Google Gemini, and OpenAI on rate limits, or stays locked on one primary model.

---

## How It Works

```mermaid
flowchart LR
    Mic["Microphone Input"] --> STT["Deepgram Nova-3 STT<br/>(deepgram-stt.js)"]
    STT --> Brain["Planner & Router<br/>(brain.js · Groq / Gemini / OpenAI)"]
    Brain --> UIA["Windows UIA Helper<br/>(uia-bridge.js → uia-helper.ps1)"]
    Brain --> Grid["Vision Grid Capture<br/>(grid-overlay.js)"]
    Brain --> TTS["Deepgram Aura TTS<br/>(deepgram-tts.js)"]
    UIA --> OS["Desktop Actions +<br/>On-Screen Highlights"]
```

```text
earthdive/
├── assets/
│   ├── demo.gif                  # Live recorded voice workflow
│   ├── earthdive.ico             # Windows app icon
│   └── earthdive.png             # App emblem
├── scripts/
│   └── ensure-electron.js        # Fallback runtime extractor for Node 24+
├── src/
│   ├── helper/
│   │   ├── launcher.cs           # Optional native launcher source
│   │   └── uia-helper.ps1        # Persistent Windows UIA tree & input worker
│   ├── main/
│   │   ├── main.js               # Electron windows, tray, IPC, global shortcuts
│   │   ├── brain.js              # Routing, failover, Ghost Clipboard, Undo stack
│   │   ├── uia-bridge.js         # Persistent bridge to uia-helper.ps1
│   │   ├── grid-overlay.js       # Screenshot & calibrated pixel grid
│   │   ├── deepgram-stt.js       # Streaming Nova-3 WebSocket client
│   │   ├── deepgram-tts.js       # Deepgram Aura audio synthesis
│   │   └── config.js             # Local .env & Settings persistence
│   ├── preload/                  # Context-isolated IPC bridges
│   └── renderer/                 # Settings panel & Dynamic Island UI
├── .env.example
├── LICENSE
└── package.json
```

---

## Models

Add keys in the Settings panel or `.env` (stored strictly on your machine):

| Provider | Models | Purpose |
| :--- | :--- | :--- |
| **Groq** | `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile` | Fast inference + Qwen visual grounding |
| **Google Gemini** | `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-2.5-pro` | Multimodal fallback & planning |
| **OpenAI** | `gpt-4o-mini`, `gpt-4.1-mini`, `gpt-4o`, `gpt-4.1` | Reliable fallback & vision tasks |
| **Deepgram** | Nova-3 (`multi`) & Aura (`aura-asteria-en`) | Live voice recognition & optional TTS |

---

## Quick Start

**Requirements:** Windows 10/11 and Node.js 18+.

```bash
git clone https://github.com/mianabdullah-dev/earthdive.git
cd earthdive
npm install
copy .env.example .env
npm start
```

You can also run `npm start` directly and paste your [Deepgram](https://console.deepgram.com/) key plus at least one AI key ([Groq](https://console.groq.com/), [Gemini](https://aistudio.google.com/), or [OpenAI](https://platform.openai.com/)) inside the **Settings** gear icon.

Syntax check:

```bash
npm run check
```

---

## Controls

| Shortcut / Action | Behavior |
| :--- | :--- |
| `Ctrl + Space` or Mic button | Toggle continuous listening on or off |
| `Esc` or Stop button | Immediately abort active actions and speech |
| Minimize (`—`) | Collapse Dynamic Island into the floating Earth orb |
| Close (`×`) | Quit EarthDive and stop the background helper |

---

## License

MIT — built by [Mian Abdullah](https://github.com/mianabdullah-dev).
