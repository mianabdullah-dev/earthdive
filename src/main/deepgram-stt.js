const EventEmitter = require('events');
const WebSocket = require('ws');

class DeepgramSTT extends EventEmitter {
  constructor() {
    super();
    this.ws = null;
    this.apiKey = '';
    this.language = 'multi';
    this.isActive = false;
    this.isMuted = false;
    this.finalBuffer = [];
    this.latestInterim = '';
    this.keepAliveTimer = null;
    this.reconnectTimer = null;
    this.commitTimer = null;
  }

  start(apiKey, language = 'multi') {
    this.stop();
    if (!apiKey) {
      this.emit('error', new Error('Deepgram API key is missing. Open Settings to add it.'));
      return;
    }

    this.apiKey = apiKey;
    this.language = ['multi', 'en', 'hi'].includes(language) ? language : 'multi';
    this.isActive = true;
    this.isMuted = false;
    this.finalBuffer = [];
    this.latestInterim = '';
    this._connect();
  }

  _connect() {
    if (!this.isActive || !this.apiKey) return;

    // Nova-3 supports real-time multilingual code-switching (English + Hindi/Urdu);
    // Nova-2 supports dedicated Hindi/Urdu ('hi') when selected explicitly.
    const model = this.language === 'hi' ? 'nova-2' : 'nova-3';
    const langParam = this.language === 'en' ? 'en' : this.language === 'hi' ? 'hi' : 'multi';

    const url =
      'wss://api.deepgram.com/v1/listen' +
      `?model=${model}` +
      `&language=${langParam}` +
      '&smart_format=true' +
      '&interim_results=true' +
      '&endpointing=650' +
      '&utterance_end_ms=1150' +
      '&encoding=linear16' +
      '&sample_rate=16000' +
      '&channels=1';

    const ws = new WebSocket(url, {
      headers: {
        Authorization: `Token ${this.apiKey}`,
      },
    });
    this.ws = ws;

    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.emit('open');
      if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 5000);
    });

    ws.on('message', (raw) => {
      if (this.ws !== ws || !this.isActive || this.isMuted) return;
      let data;
      try {
        data = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }

      if (data.type === 'Results') {
        const alt = data.channel?.alternatives?.[0];
        const transcript = (alt?.transcript || '').trim();
        const isFinal = Boolean(data.is_final);
        const speechFinal = Boolean(data.speech_final);

        if (transcript) {
          // User kept speaking — cancel any pending commit so the full sentence merges!
          this._clearCommitTimer();

          if (isFinal) {
            this.finalBuffer.push(transcript);
            this.latestInterim = '';
          } else {
            this.latestInterim = transcript;
          }

          const combined = [...this.finalBuffer, this.latestInterim].filter(Boolean).join(' ').trim();
          this.emit('transcript', {
            text: combined,
            isFinal: isFinal && !this.latestInterim,
          });
        }

        if (speechFinal && this.finalBuffer.length > 0) {
          // Snappy 220ms merge window so brief pauses merge without feeling sluggish
          this._scheduleCommit(220);
        }
      } else if (data.type === 'UtteranceEnd') {
        const combined = [...this.finalBuffer, this.latestInterim].filter(Boolean).join(' ').trim();
        if (combined) {
          this._clearCommitTimer();
          this._commitUtterance();
        }
      }
    });

    ws.on('error', (err) => {
      if (this.ws !== ws) return;
      this.emit('error', err);
    });

    ws.on('close', () => {
      if (this.ws !== ws) return;
      this._cleanupSocket();
      if (this.isActive) {
        this.reconnectTimer = setTimeout(() => {
          if (this.isActive) this._connect();
        }, 700);
      } else {
        this.emit('close');
      }
    });
  }

  _clearCommitTimer() {
    if (this.commitTimer) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
  }

  _scheduleCommit(delayMs) {
    this._clearCommitTimer();
    this.commitTimer = setTimeout(() => {
      this.commitTimer = null;
      if (this.isActive && !this.isMuted) {
        this._commitUtterance();
      }
    }, delayMs);
  }

  _commitUtterance() {
    this._clearCommitTimer();
    const text = [...this.finalBuffer, this.latestInterim].filter(Boolean).join(' ').trim();
    this.finalBuffer = [];
    this.latestInterim = '';
    if (!text) return;
    this.emit('utterance', text);
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (this.isMuted) {
      this._clearCommitTimer();
      this.finalBuffer = [];
      this.latestInterim = '';
    }
  }

  sendAudio(buffer) {
    if (!this.isActive || this.isMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(buffer);
    } catch {
      // ignore transient socket errors
    }
  }

  finalizeAndStop() {
    this._clearCommitTimer();
    const text = [...this.finalBuffer, this.latestInterim].filter(Boolean).join(' ').trim();
    this.stop();
    return text;
  }

  stop() {
    this.isActive = false;
    this.isMuted = false;
    this._clearCommitTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.ws;
    this._cleanupSocket();
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'CloseStream' }));
        }
        ws.close();
      } catch {
        // ignore
      }
    }
  }

  _cleanupSocket() {
    this._clearCommitTimer();
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    this.ws = null;
    this.finalBuffer = [];
    this.latestInterim = '';
  }
}

module.exports = { DeepgramSTT };
