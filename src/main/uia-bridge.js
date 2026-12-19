const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

class UiaBridge {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.ready = false;
    this.readyPromise = null;
    this.nextId = 1;
    this.pending = new Map();
    this.excludePid = process.pid;
  }

  start() {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve, reject) => {
      const scriptPath = path.join(__dirname, '..', 'helper', 'uia-helper.ps1');
      this.proc = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-ExcludePid',
          String(this.excludePid),
        ],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      let settled = false;
      const startupTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('UIA helper startup timed out'));
        }
      }, 20000);

      this.rl = readline.createInterface({ input: this.proc.stdout });
      this.rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg;
        try {
          msg = JSON.parse(trimmed);
        } catch {
          return;
        }

        if (msg.ready) {
          this.ready = true;
          if (!settled) {
            settled = true;
            clearTimeout(startupTimer);
            resolve();
          }
          return;
        }

        if (msg.id != null && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer } = this.pending.get(msg.id);
          clearTimeout(timer);
          this.pending.delete(msg.id);
          if (msg.ok) {
            res(msg.result);
          } else {
            rej(new Error(msg.error || 'UIA helper error'));
          }
        }
      });

      this.proc.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8').trim();
        if (text) {
          console.error('[UIA Helper stderr]', text);
        }
      });

      this.proc.on('exit', (code) => {
        this.ready = false;
        this.readyPromise = null;
        this.proc = null;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error(`UIA helper exited (code ${code})`));
        }
        this.pending.clear();
        if (!settled) {
          settled = true;
          clearTimeout(startupTimer);
          reject(new Error(`UIA helper exited prematurely (code ${code})`));
        }
      });
    });

    return this.readyPromise;
  }

  async send(cmd, args = {}, timeoutMs = 10000) {
    if (!this.ready) {
      await this.start();
    }
    if (!this.proc || this.proc.killed) {
      this.readyPromise = null;
      await this.start();
    }

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          // Auto-recycle the helper if a command ever wedges so the next call succeeds cleanly
          this.stop();
          reject(new Error(`UIA command "${cmd}" timed out`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ id, cmd, args }) + '\n';
      this.proc.stdin.write(payload, 'utf8');
    });
  }

  async getUiTree(maxElements = 110) {
    return this.send('get_ui_tree', { maxElements }, 8000);
  }

  async captureScreen(maxWidth = 1024, quality = 68) {
    return this.send('capture_screen', { maxWidth, quality }, 6000);
  }

  async overlayGrid(base64, quality = 70) {
    return this.send('overlay_grid', { base64, quality }, 4000);
  }

  async moveMouse(x, y) {
    return this.send('move_mouse', { x, y }, 5000);
  }

  async moveAndClick(x, y, button = 'left', doubleClick = false) {
    return this.send('move_and_click', { x, y, button, doubleClick }, 5000);
  }

  async clickAndType(x, y, text, clear = false, submit = false) {
    return this.send('click_and_type', { x, y, text, clear, submit }, 8000);
  }

  async drag(x1, y1, x2, y2) {
    return this.send('drag', { x1, y1, x2, y2 }, 6000);
  }

  async typeText(text) {
    return this.send('type_text', { text }, 8000);
  }

  async pressHotkey(keys) {
    return this.send('press_hotkey', { keys }, 5000);
  }

  async scroll(dx = 0, dy = 0) {
    return this.send('scroll', { dx, dy }, 5000);
  }

  stop() {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
    this.ready = false;
    this.readyPromise = null;
  }
}

module.exports = { UiaBridge };
