import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RoomSession } from '@/types/calendar';

const SESSION_KEY = '@calendario_compartido/session_v1';

export async function loadStoredSession(): Promise<RoomSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RoomSession>;
    if (parsed.roomId && parsed.roomCode && parsed.memberName) {
      return {
        roomId: parsed.roomId,
        roomCode: parsed.roomCode,
        roomName: parsed.roomName || 'Nuestro Calendario',
        memberName: parsed.memberName,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveStoredSession(session: RoomSession): Promise<void> {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export async function clearStoredSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_KEY);
}
