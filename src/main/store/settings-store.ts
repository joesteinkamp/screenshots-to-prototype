import { safeStorage } from 'electron';
import Store from 'electron-store';
import type { AIProviderType, Settings } from '../../shared/types';

interface StoreSchema {
  activeProvider: AIProviderType;
  // API keys stored as encrypted base64 strings
  encryptedApiKeys: Partial<Record<AIProviderType, string>>;
  models: Partial<Record<AIProviderType, string>>;
}

const store = new Store<StoreSchema>({
  name: 'settings',
  defaults: {
    activeProvider: 'gemini',
    encryptedApiKeys: {},
    models: {},
  },
});

/**
 * Check whether safeStorage encryption is available.
 * On Linux without a keyring, encryption may not be available.
 */
export function isEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable();
}

/**
 * Encrypt an API key string using Electron's safeStorage.
 * Falls back to base64 encoding if encryption is unavailable (Linux without keyring).
 */
function encryptKey(plaintext: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.encryptString(plaintext).toString('base64');
  }
  // Fallback: base64 only (not secure, but functional)
  return Buffer.from(plaintext).toString('base64');
}

/**
 * Decrypt an API key from stored encrypted string.
 */
function decryptKey(encrypted: string): string {
  const buffer = Buffer.from(encrypted, 'base64');
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(buffer);
  }
  // Fallback: was stored as plain base64
  return buffer.toString();
}

/**
 * Get current settings with decrypted API keys.
 */
export function getSettings(): Settings {
  const encrypted = store.get('encryptedApiKeys');
  const apiKeys: Partial<Record<AIProviderType, string>> = {};

  for (const [provider, encryptedKey] of Object.entries(encrypted)) {
    if (encryptedKey) {
      try {
        apiKeys[provider as AIProviderType] = decryptKey(encryptedKey);
      } catch {
        // Key was stored with a different encryption context; clear it
        delete encrypted[provider as AIProviderType];
        store.set('encryptedApiKeys', encrypted);
      }
    }
  }

  return {
    activeProvider: store.get('activeProvider'),
    apiKeys,
    models: store.get('models'),
  };
}

/**
 * Store an API key, encrypted via safeStorage.
 */
export function setApiKey(provider: AIProviderType, key: string): void {
  const encrypted = store.get('encryptedApiKeys');
  if (key) {
    encrypted[provider] = encryptKey(key);
  } else {
    delete encrypted[provider];
  }
  store.set('encryptedApiKeys', encrypted);
}

/**
 * Set the active AI provider.
 */
export function setActiveProvider(provider: AIProviderType): void {
  store.set('activeProvider', provider);
}

/**
 * Set model override for a provider.
 */
export function setModel(provider: AIProviderType, model: string): void {
  const models = store.get('models');
  models[provider] = model;
  store.set('models', models);
}
