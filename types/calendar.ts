export interface SharedRoom {
  id: string;
  code: string;
  name: string;
}

export interface RoomSession {
  roomId: string;
  roomCode: string;
  roomName: string;
  memberName: string;
}

export interface CalendarEvent {
  id: string;
  room_id: string;
  title: string;
  event_date: string; // YYYY-MM-DD
  start_time: string | null; // HH:MM
  end_time: string | null; // HH:MM
  is_all_day: boolean;
  notes: string | null;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarEventInput {
  title: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  is_all_day: boolean;
  notes: string | null;
  created_by: string;
}

export type RealtimeStatus = 'connecting' | 'connected' | 'disconnected';
