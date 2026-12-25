import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export interface KeyValueStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

function getWebStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

const webStorage: KeyValueStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      const storage = getWebStorage();
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      const storage = getWebStorage();
      if (storage) {
        storage.setItem(key, value);
      }
    } catch {
      // Ignora errores de cuota o almacenamiento restringido en navegador
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      const storage = getWebStorage();
      if (storage) {
        storage.removeItem(key);
      }
    } catch {
      // Ignora errores al limpiar clave en navegador
    }
  },
};

export const webSafeStorage: KeyValueStorage =
  Platform.OS === 'web' ? webStorage : AsyncStorage;
