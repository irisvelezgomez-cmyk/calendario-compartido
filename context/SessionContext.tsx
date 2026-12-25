import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getSupabase,
  hydrateSupabaseConfig,
  isSupabaseConfigured,
  saveCustomSupabaseConfig,
} from '@/lib/supabase';
import {
  clearStoredSession,
  loadStoredSession,
  saveStoredSession,
} from '@/lib/storage';
import { cancelAllEventReminders } from '@/lib/notifications';
import type { RoomSession, SharedRoom } from '@/types/calendar';

interface SessionContextValue {
  session: RoomSession | null;
  isLoading: boolean;
  isConfigured: boolean;
  configureSupabase: (url: string, anonKey: string) => Promise<void>;
  createRoom: (params: {
    code: string;
    pin: string;
    roomName: string;
    memberName: string;
  }) => Promise<void>;
  joinRoom: (params: {
    code: string;
    pin: string;
    memberName: string;
  }) => Promise<void>;
  updateMemberName: (newName: string) => Promise<void>;
  updateRoomName: (newRoomName: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<RoomSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isConfigured, setIsConfigured] = useState(isSupabaseConfigured());

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const configured = await hydrateSupabaseConfig();
        const stored = await loadStoredSession();
        if (mounted) {
          setIsConfigured(configured);
          setSession(stored);
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const configureSupabase = useCallback(async (url: string, anonKey: string) => {
    await saveCustomSupabaseConfig(url, anonKey);
    setIsConfigured(true);
  }, []);

  const createRoom = useCallback(
    async ({
      code,
      pin,
      roomName,
      memberName,
    }: {
      code: string;
      pin: string;
      roomName: string;
      memberName: string;
    }) => {
      const cleanMember = memberName.trim();
      if (!cleanMember) {
        throw new Error('Escribe tu nombre para identificarte en los eventos.');
      }

      const supabase = getSupabase();
      const { data, error } = await supabase.rpc('create_shared_room', {
        p_code: code.trim().toUpperCase(),
        p_pin: pin.trim(),
        p_name: roomName.trim() || 'Nuestro Calendario',
      });

      if (error) {
        throw new Error(error.message || 'No se pudo crear la sala compartida.');
      }

      const row = (Array.isArray(data) ? data[0] : data) as SharedRoom | undefined;
      if (!row?.id) {
        throw new Error('Respuesta inesperada al crear la sala.');
      }

      const nextSession: RoomSession = {
        roomId: row.id,
        roomCode: row.code,
        roomName: row.name,
        memberName: cleanMember,
      };
      await saveStoredSession(nextSession);
      setSession(nextSession);
    },
    []
  );

  const joinRoom = useCallback(
    async ({
      code,
      pin,
      memberName,
    }: {
      code: string;
      pin: string;
      memberName: string;
    }) => {
      const cleanMember = memberName.trim();
      if (!cleanMember) {
        throw new Error('Escribe tu nombre para identificarte en los eventos.');
      }

      const supabase = getSupabase();
      const { data, error } = await supabase.rpc('join_shared_room', {
        p_code: code.trim().toUpperCase(),
        p_pin: pin.trim(),
      });

      if (error) {
        throw new Error(error.message || 'Error al comprobar el código y PIN.');
      }

      const row = (Array.isArray(data) ? data[0] : data) as SharedRoom | undefined;
      if (!row?.id) {
        throw new Error('Código de sala o PIN incorrectos. Verifica los datos con tu pareja.');
      }

      const nextSession: RoomSession = {
        roomId: row.id,
        roomCode: row.code,
        roomName: row.name,
        memberName: cleanMember,
      };
      await saveStoredSession(nextSession);
      setSession(nextSession);
    },
    []
  );

  const updateMemberName = useCallback(
    async (newName: string) => {
      if (!session) return;
      const clean = newName.trim();
      if (!clean) throw new Error('El nombre no puede estar vacío.');
      const updated: RoomSession = { ...session, memberName: clean };
      await saveStoredSession(updated);
      setSession(updated);
    },
    [session]
  );

  const updateRoomName = useCallback(
    async (newRoomName: string) => {
      if (!session) return;
      const clean = newRoomName.trim() || 'Nuestro Calendario';
      const supabase = getSupabase();
      const { error } = await supabase.rpc('update_room_name', {
        p_room_id: session.roomId,
        p_name: clean,
      });
      if (error) {
        throw new Error(error.message || 'No se pudo actualizar el nombre de la sala.');
      }
      const updated: RoomSession = { ...session, roomName: clean };
      await saveStoredSession(updated);
      setSession(updated);
    },
    [session]
  );

  const leaveRoom = useCallback(async () => {
    await cancelAllEventReminders().catch(() => {});
    await clearStoredSession();
    setSession(null);
  }, []);

  return (
    <SessionContext.Provider
      value={{
        session,
        isLoading,
        isConfigured,
        configureSupabase,
        createRoom,
        joinRoom,
        updateMemberName,
        updateRoomName,
        leaveRoom,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession debe utilizarse dentro de SessionProvider.');
  }
  return ctx;
}
