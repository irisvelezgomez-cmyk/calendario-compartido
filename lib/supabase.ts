import { Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { webSafeStorage } from '@/lib/webSafeStorage';

if (Platform.OS !== 'web') {
  require('react-native-url-polyfill/auto');
}

const DEFAULT_SUPABASE_URL = 'https://ynqixtdkfllnvbsvgdav.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_BYZErRyKf0oIHCvkGIwFYg__GwhlGvV';

const ENV_SUPABASE_URL =
  (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim() || DEFAULT_SUPABASE_URL;
const ENV_SUPABASE_ANON_KEY =
  (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim() || DEFAULT_SUPABASE_ANON_KEY;

const CUSTOM_CONFIG_KEY = '@calendario_compartido/supabase_config';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

let activeUrl = ENV_SUPABASE_URL;
let activeAnonKey = ENV_SUPABASE_ANON_KEY;
let clientInstance: SupabaseClient | null = null;

function buildClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      storage: webSafeStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

export function isSupabaseConfigured(): boolean {
  return Boolean(activeUrl && activeAnonKey && activeUrl.startsWith('http'));
}

export function hasEnvSupabaseConfig(): boolean {
  return Boolean(
    ENV_SUPABASE_URL && ENV_SUPABASE_ANON_KEY && ENV_SUPABASE_URL.startsWith('http')
  );
}

export function getActiveSupabaseConfig(): SupabaseConfig {
  return { url: activeUrl, anonKey: activeAnonKey };
}

export async function hydrateSupabaseConfig(): Promise<boolean> {
  if (hasEnvSupabaseConfig()) {
    activeUrl = ENV_SUPABASE_URL;
    activeAnonKey = ENV_SUPABASE_ANON_KEY;
    clientInstance = buildClient(activeUrl, activeAnonKey);
    return true;
  }

  try {
    const raw = await webSafeStorage.getItem(CUSTOM_CONFIG_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
    if (parsed.url && parsed.anonKey && parsed.url.startsWith('http')) {
      activeUrl = parsed.url.trim();
      activeAnonKey = parsed.anonKey.trim();
      clientInstance = buildClient(activeUrl, activeAnonKey);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function saveCustomSupabaseConfig(
  url: string,
  anonKey: string
): Promise<void> {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();
  if (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://')) {
    throw new Error('La URL de Supabase debe empezar por https://');
  }
  if (cleanKey.length < 20) {
    throw new Error('La clave pública (anon key) no parece válida.');
  }

  activeUrl = cleanUrl;
  activeAnonKey = cleanKey;
  clientInstance = buildClient(activeUrl, activeAnonKey);
  await webSafeStorage.setItem(
    CUSTOM_CONFIG_KEY,
    JSON.stringify({ url: activeUrl, anonKey: activeAnonKey })
  );
}

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error(
      'Supabase no está configurado. Añade EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY en .env o configúralo desde la app.'
    );
  }
  if (!clientInstance) {
    clientInstance = buildClient(activeUrl, activeAnonKey);
  }
  return clientInstance;
}
