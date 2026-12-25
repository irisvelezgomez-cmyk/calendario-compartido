import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { formatDayHeadingES } from '@/lib/date';
import {
  cancelEventReminder,
  scheduleEventReminder,
  showInstantLocalNotification,
  syncEventReminders,
} from '@/lib/notifications';
import type {
  CalendarEvent,
  CalendarEventInput,
  RealtimeStatus,
} from '@/types/calendar';

const LOCAL_MUTATION_TTL_MS = 15 * 1000;

function isSameMember(a: string | null | undefined, b: string | null | undefined): boolean {
  const cleanA = (a ?? '').trim().toLowerCase();
  const cleanB = (b ?? '').trim().toLowerCase();
  return Boolean(cleanA && cleanB && cleanA === cleanB);
}

function buildInsertFingerprint(input: {
  title: string;
  event_date: string;
  is_all_day: boolean;
  start_time: string | null;
}): string {
  return [
    input.title.trim().toLowerCase(),
    input.event_date,
    input.is_all_day ? '1' : '0',
    input.is_all_day ? '' : input.start_time ?? '',
  ].join('|');
}

function formatEventWhen(event: Pick<CalendarEvent, 'event_date' | 'is_all_day' | 'start_time'>): string {
  const dateLabel = formatDayHeadingES(event.event_date);
  if (event.is_all_day) {
    return `${dateLabel} · Todo el día`;
  }
  if (event.start_time) {
    return `${dateLabel} a las ${event.start_time}`;
  }
  return dateLabel;
}

function sortEvents(list: CalendarEvent[]): CalendarEvent[] {
  return [...list].sort((a, b) => {
    if (a.event_date !== b.event_date) {
      return a.event_date.localeCompare(b.event_date);
    }
    if (a.is_all_day !== b.is_all_day) {
      return a.is_all_day ? -1 : 1;
    }
    const timeA = a.start_time ?? '99:99';
    const timeB = b.start_time ?? '99:99';
    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }
    return a.created_at.localeCompare(b.created_at);
  });
}

export function useCalendarEvents(roomId: string | undefined, memberName: string) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');

  const memberNameRef = useRef(memberName);
  memberNameRef.current = memberName;

  const localMutationsRef = useRef<Map<string, number>>(new Map());

  const markLocalMutation = useCallback((key: string) => {
    const now = Date.now();
    const map = localMutationsRef.current;
    for (const [entryKey, expiresAt] of map.entries()) {
      if (expiresAt <= now) {
        map.delete(entryKey);
      }
    }
    map.set(key, now + LOCAL_MUTATION_TTL_MS);
  }, []);

  const consumeLocalMutation = useCallback((key: string): boolean => {
    const now = Date.now();
    const map = localMutationsRef.current;
    for (const [entryKey, expiresAt] of map.entries()) {
      if (expiresAt <= now) {
        map.delete(entryKey);
      }
    }
    const expiresAt = map.get(key);
    if (expiresAt && expiresAt > now) {
      map.delete(key);
      return true;
    }
    return false;
  }, []);

  const fetchEvents = useCallback(
    async (silent = false) => {
      if (!roomId || !isSupabaseConfigured()) {
        setIsLoading(false);
        return;
      }

      if (!silent) setIsRefreshing(true);
      try {
        const supabase = getSupabase();
        const { data, error: fetchError } = await supabase
          .from('events')
          .select('*')
          .eq('room_id', roomId)
          .order('event_date', { ascending: true })
          .order('start_time', { ascending: true, nullsFirst: true });

        if (fetchError) {
          throw fetchError;
        }
        const sorted = sortEvents((data ?? []) as CalendarEvent[]);
        setEvents(sorted);
        setError(null);
        void syncEventReminders(sorted);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al cargar eventos.';
        setError(msg);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [roomId]
  );

  useEffect(() => {
    if (!roomId || !isSupabaseConfigured()) return;

    setIsLoading(true);
    fetchEvents(true);

    const supabase = getSupabase();
    setRealtimeStatus('connecting');

    const channel = supabase
      .channel(`room-events-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'events',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as CalendarEvent;
            setEvents((prev) => {
              const withoutDup = prev.filter((item) => item.id !== inserted.id);
              return sortEvents([...withoutDup, inserted]);
            });

            const matchedId = consumeLocalMutation(`INSERT_ID:${inserted.id}`);
            const matchedFp = consumeLocalMutation(
              `INSERT_FP:${buildInsertFingerprint(inserted)}`
            );
            const isLocal =
              matchedId ||
              matchedFp ||
              isSameMember(inserted.created_by, memberNameRef.current);

            if (!isLocal) {
              void showInstantLocalNotification(
                `Nuevo evento de ${inserted.created_by}`,
                `${inserted.title} · ${formatEventWhen(inserted)}`,
                {
                  eventId: inserted.id,
                  eventDate: inserted.event_date,
                  type: 'realtime_insert',
                }
              );
              void scheduleEventReminder(inserted);
            }
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as CalendarEvent;
            setEvents((prev) =>
              sortEvents(
                prev.map((item) => (item.id === updated.id ? updated : item))
              )
            );

            const matchedUpdate = consumeLocalMutation(`UPDATE:${updated.id}`);
            const isLocal =
              matchedUpdate ||
              (Boolean(updated.updated_by) &&
                isSameMember(updated.updated_by, memberNameRef.current));

            if (!isLocal) {
              const author = updated.updated_by || updated.created_by;
              void showInstantLocalNotification(
                `Evento actualizado por ${author}`,
                `${updated.title} · ${formatEventWhen(updated)}`,
                {
                  eventId: updated.id,
                  eventDate: updated.event_date,
                  type: 'realtime_update',
                }
              );
              void scheduleEventReminder(updated);
            }
          } else if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Partial<CalendarEvent> | undefined;
            const deletedId = oldRow?.id;
            if (deletedId) {
              setEvents((prev) => prev.filter((item) => item.id !== deletedId));
              void cancelEventReminder(deletedId);

              const isLocal = consumeLocalMutation(`DELETE:${deletedId}`);
              if (!isLocal) {
                const body = oldRow?.title
                  ? oldRow.event_date
                    ? `${oldRow.title} · ${formatDayHeadingES(oldRow.event_date)}`
                    : oldRow.title
                  : 'Se eliminó un evento del calendario compartido.';
                void showInstantLocalNotification('Evento eliminado', body, {
                  eventId: deletedId,
                  type: 'realtime_delete',
                });
              }
            }
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('disconnected');
        } else {
          setRealtimeStatus('connecting');
        }
      });

    // Re-sync silently whenever the app returns from background
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        fetchEvents(true);
      }
    });

    return () => {
      appStateSub.remove();
      supabase.removeChannel(channel);
    };
  }, [roomId, fetchEvents, consumeLocalMutation]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const ev of events) {
      if (!map[ev.event_date]) {
        map[ev.event_date] = [];
      }
      map[ev.event_date].push(ev);
    }
    return map;
  }, [events]);

  const createEvent = useCallback(
    async (input: CalendarEventInput) => {
      if (!roomId) throw new Error('No hay una sala activa.');
      const supabase = getSupabase();
      const fingerprint = buildInsertFingerprint(input);
      markLocalMutation(`INSERT_FP:${fingerprint}`);

      const { data, error: insertError } = await supabase
        .from('events')
        .insert({
          room_id: roomId,
          title: input.title.trim(),
          event_date: input.event_date,
          start_time: input.is_all_day ? null : input.start_time,
          end_time: input.is_all_day ? null : input.end_time,
          is_all_day: input.is_all_day,
          notes: input.notes?.trim() || null,
          created_by: input.created_by.trim() || memberName,
        })
        .select('*')
        .single();

      if (insertError) throw new Error(insertError.message);

      if (data) {
        const created = data as CalendarEvent;
        markLocalMutation(`INSERT_ID:${created.id}`);
        setEvents((prev) => {
          const withoutDup = prev.filter((item) => item.id !== created.id);
          return sortEvents([...withoutDup, created]);
        });
        void scheduleEventReminder(created);
      }
    },
    [roomId, memberName, markLocalMutation]
  );

  const updateEvent = useCallback(
    async (eventId: string, input: CalendarEventInput) => {
      const supabase = getSupabase();
      markLocalMutation(`UPDATE:${eventId}`);

      const { data, error: updateError } = await supabase
        .from('events')
        .update({
          title: input.title.trim(),
          event_date: input.event_date,
          start_time: input.is_all_day ? null : input.start_time,
          end_time: input.is_all_day ? null : input.end_time,
          is_all_day: input.is_all_day,
          notes: input.notes?.trim() || null,
          created_by: input.created_by.trim() || memberName,
          updated_by: memberName,
        })
        .eq('id', eventId)
        .select('*')
        .single();

      if (updateError) throw new Error(updateError.message);

      if (data) {
        const updated = data as CalendarEvent;
        setEvents((prev) =>
          sortEvents(prev.map((item) => (item.id === updated.id ? updated : item)))
        );
        void scheduleEventReminder(updated);
      }
    },
    [memberName, markLocalMutation]
  );

  const deleteEvent = useCallback(
    async (eventId: string) => {
      const supabase = getSupabase();
      markLocalMutation(`DELETE:${eventId}`);

      const { error: deleteError } = await supabase
        .from('events')
        .delete()
        .eq('id', eventId);

      if (deleteError) throw new Error(deleteError.message);

      setEvents((prev) => prev.filter((item) => item.id !== eventId));
      void cancelEventReminder(eventId);
    },
    [markLocalMutation]
  );

  return {
    events,
    eventsByDate,
    isLoading,
    isRefreshing,
    error,
    realtimeStatus,
    refresh: () => fetchEvents(false),
    createEvent,
    updateEvent,
    deleteEvent,
  };
}
