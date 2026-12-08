import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import type {
  CalendarEvent,
  CalendarEventInput,
  RealtimeStatus,
} from '@/types/calendar';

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
        setEvents(sortEvents((data ?? []) as CalendarEvent[]));
        setError(null);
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
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as CalendarEvent;
            setEvents((prev) =>
              sortEvents(
                prev.map((item) => (item.id === updated.id ? updated : item))
              )
            );
          } else if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as Partial<CalendarEvent>)?.id;
            if (deletedId) {
              setEvents((prev) => prev.filter((item) => item.id !== deletedId));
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
  }, [roomId, fetchEvents]);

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
        setEvents((prev) => {
          const withoutDup = prev.filter((item) => item.id !== created.id);
          return sortEvents([...withoutDup, created]);
        });
      }
    },
    [roomId, memberName]
  );

  const updateEvent = useCallback(
    async (eventId: string, input: CalendarEventInput) => {
      const supabase = getSupabase();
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
      }
    },
    [memberName]
  );

  const deleteEvent = useCallback(async (eventId: string) => {
    const supabase = getSupabase();
    const { error: deleteError } = await supabase
      .from('events')
      .delete()
      .eq('id', eventId);

    if (deleteError) throw new Error(deleteError.message);

    setEvents((prev) => prev.filter((item) => item.id !== eventId));
  }, []);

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
