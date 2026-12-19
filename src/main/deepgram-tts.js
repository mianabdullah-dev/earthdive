class DeepgramTTS {
  constructor() {
    this.currentController = null;
  }

  abort() {
    if (this.currentController) {
      try {
        this.currentController.abort();
      } catch {
        // ignore
      }
      this.currentController = null;
    }
  }

  async synthesize(text, apiKey, model = 'aura-asteria-en') {
    const clean = (text || '').trim();
    if (!clean || !apiKey) return null;

    this.abort();
    const controller = new AbortController();
    this.currentController = controller;

    const url = `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(model)}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Token ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: clean }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Deepgram TTS failed (${res.status}): ${errText.slice(0, 160)}`);
      }

      const arrayBuf = await res.arrayBuffer();
      if (this.currentController === controller) {
        this.currentController = null;
      }
      return {
        mimeType: res.headers.get('content-type') || 'audio/mpeg',
        base64: Buffer.from(arrayBuf).toString('base64'),
      };
    } catch (err) {
      if (err.name === 'AbortError') return null;
      throw err;
    }
  }
}

module.exports = { DeepgramTTS };
