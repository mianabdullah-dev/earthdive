const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ENV_PATH = path.resolve(__dirname, '..', '..', '.env');

function loadEnvFile() {
  if (fs.existsSync(ENV_PATH)) {
    return dotenv.parse(fs.readFileSync(ENV_PATH, 'utf8'));
  }
  return {};
}

class ConfigManager {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, 'earthdive-settings.json');
    this.config = this._load();
  }

  _load() {
    dotenv.config({ path: ENV_PATH });
    const envParsed = loadEnvFile();
    let saved = {};
    try {
      if (fs.existsSync(this.settingsPath)) {
        saved = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
      }
    } catch {
      saved = {};
    }

    return {
      groqApiKey: saved.groqApiKey || envParsed.GROQ_API_KEY || process.env.GROQ_API_KEY || '',
      openaiApiKey: saved.openaiApiKey || envParsed.OPENAI_API_KEY || process.env.OPENAI_API_KEY || '',
      geminiApiKey: saved.geminiApiKey || envParsed.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '',
      deepgramApiKey: saved.deepgramApiKey || envParsed.DEEPGRAM_API_KEY || process.env.DEEPGRAM_API_KEY || '',
      autoSwitchModels: typeof saved.autoSwitchModels === 'boolean' ? saved.autoSwitchModels : true,
      selectedModel: typeof saved.selectedModel === 'string' && saved.selectedModel.trim()
        ? saved.selectedModel.trim()
        : 'groq:qwen/qwen3.8-27b',
      ttsModel: saved.ttsModel || 'aura-asteria-en',
      ttsEnabled: typeof saved.ttsEnabled === 'boolean' ? saved.ttsEnabled : true,
      visionMode: ['off', 'auto', 'always'].includes(saved.visionMode) ? saved.visionMode : 'off',
      sttLanguage: ['multi', 'en', 'hi'].includes(saved.sttLanguage) ? saved.sttLanguage : 'multi',
      micDeviceId: typeof saved.micDeviceId === 'string' ? saved.micDeviceId : '',
    };
  }

  get() {
    return { ...this.config };
  }

  update(patch) {
    const next = {
      groqApiKey: typeof patch.groqApiKey === 'string' ? patch.groqApiKey.trim() : this.config.groqApiKey,
      openaiApiKey: typeof patch.openaiApiKey === 'string' ? patch.openaiApiKey.trim() : this.config.openaiApiKey,
      geminiApiKey: typeof patch.geminiApiKey === 'string' ? patch.geminiApiKey.trim() : this.config.geminiApiKey,
      deepgramApiKey: typeof patch.deepgramApiKey === 'string' ? patch.deepgramApiKey.trim() : this.config.deepgramApiKey,
      autoSwitchModels: typeof patch.autoSwitchModels === 'boolean' ? patch.autoSwitchModels : this.config.autoSwitchModels,
      selectedModel: typeof patch.selectedModel === 'string' && patch.selectedModel.trim()
        ? patch.selectedModel.trim()
        : this.config.selectedModel,
      ttsModel: typeof patch.ttsModel === 'string' && patch.ttsModel.trim() ? patch.ttsModel.trim() : this.config.ttsModel,
      ttsEnabled: typeof patch.ttsEnabled === 'boolean' ? patch.ttsEnabled : this.config.ttsEnabled,
      visionMode: ['off', 'auto', 'always'].includes(patch.visionMode) ? patch.visionMode : this.config.visionMode,
      sttLanguage: ['multi', 'en', 'hi'].includes(patch.sttLanguage) ? patch.sttLanguage : this.config.sttLanguage,
      micDeviceId: typeof patch.micDeviceId === 'string' ? patch.micDeviceId : this.config.micDeviceId,
    };
    this.config = next;

    try {
      fs.mkdirSync(this.userDataDir, { recursive: true });
      fs.writeFileSync(this.settingsPath, JSON.stringify(next, null, 2), 'utf8');
    } catch (err) {
      console.error('[Config] Failed saving userData settings:', err.message);
    }

    try {
      const envContent = [
        `GROQ_API_KEY=${next.groqApiKey}`,
        `OPENAI_API_KEY=${next.openaiApiKey}`,
        `GEMINI_API_KEY=${next.geminiApiKey}`,
        `DEEPGRAM_API_KEY=${next.deepgramApiKey}`,
        '',
      ].join('\n');
      fs.writeFileSync(ENV_PATH, envContent, 'utf8');
    } catch {
      // Non-fatal if .env is read-only
    }

    return this.get();
  }
}

module.exports = { ConfigManager };
