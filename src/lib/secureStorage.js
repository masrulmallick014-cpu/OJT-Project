// Encrypted storage for secrets (login token, offline password hash).
// phone: expo-secure-store (Keystore / Keychain). web: localStorage (no secure option there).
// never put secrets in AsyncStorage, it is not encrypted.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { logWarn } from '../utils/logger';

const memoryFallback = new Map();

const webStorage = () => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

// SecureStore keys can only have letters, numbers, ".", "-" and "_"
const safeKey = (key) => key.replace(/[^A-Za-z0-9._-]/g, '_');

export async function getSecret(key) {
  const k = safeKey(key);
  try {
    if (Platform.OS === 'web') return webStorage()?.getItem(k) ?? memoryFallback.get(k) ?? null;
    if (typeof SecureStore.getItemAsync !== 'function') return memoryFallback.get(k) ?? null;
    return await SecureStore.getItemAsync(k);
  } catch (err) {
    logWarn('secureStorage.get', err);
    return null;
  }
}

export async function setSecret(key, value) {
  const k = safeKey(key);
  try {
    if (Platform.OS === 'web') {
      const ws = webStorage();
      if (ws) ws.setItem(k, value);
      else memoryFallback.set(k, value);
      return;
    }
    if (typeof SecureStore.setItemAsync !== 'function') {
      memoryFallback.set(k, value);
      return;
    }
    await SecureStore.setItemAsync(k, value);
  } catch (err) {
    logWarn('secureStorage.set', err);
  }
}

export async function deleteSecret(key) {
  const k = safeKey(key);
  memoryFallback.delete(k);
  try {
    if (Platform.OS === 'web') {
      webStorage()?.removeItem(k);
      return;
    }
    if (typeof SecureStore.deleteItemAsync === 'function') await SecureStore.deleteItemAsync(k);
  } catch (err) {
    logWarn('secureStorage.delete', err);
  }
}
