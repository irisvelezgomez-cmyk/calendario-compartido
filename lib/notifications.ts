import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { isValidTimeHHMM, parseISODate } from '@/lib/date';
import type { CalendarEvent } from '@/types/calendar';

export const DEFAULT_CHANNEL_ID = 'default';
const REMINDERS_STORAGE_KEY = '@calendario_compartido/event_reminders_v1';
const MAX_SCHEDULED_REMINDERS = 50; // Margen seguro bajo el límite de 64 notificaciones locales en iOS
const ONE_HOUR_MS = 60 * 60 * 1000;
const MIN_FUTURE_OFFSET_MS = 5 * 1000;

interface ReminderRecord {
  notificationId: string;
  signature: string;
}

type ReminderMap = Record<string, ReminderRecord>;

// Configura la presentación en primer plano (banner/alerta, lista y sonido)
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

let reminderCache: ReminderMap | null = null;
let operationQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = operationQueue.then(task, task);
  operationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function buildEventSignature(event: CalendarEvent): string {
  return [
    event.title.trim(),
    event.event_date,
    event.is_all_day ? '1' : '0',
    event.start_time ?? '',
    event.notes?.trim() ?? '',
  ].join('|');
}

async function loadReminderMap(): Promise<ReminderMap> {
  if (reminderCache) {
    return reminderCache;
  }

  try {
    const raw = await AsyncStorage.getItem(REMINDERS_STORAGE_KEY);
    if (!raw) {
      reminderCache = {};
      return reminderCache;
    }

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const normalized: ReminderMap = {};

    for (const [eventId, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.length > 0) {
        // Retrocompatibilidad si en almacenamiento hubiera un identificador simple
        normalized[eventId] = { notificationId: value, signature: '' };
      } else if (
        value &&
        typeof value === 'object' &&
        'notificationId' in value &&
        typeof (value as { notificationId: unknown }).notificationId === 'string'
      ) {
        const record = value as Partial<ReminderRecord>;
        normalized[eventId] = {
          notificationId: record.notificationId as string,
          signature: typeof record.signature === 'string' ? record.signature : '',
        };
      }
    }

    reminderCache = normalized;
    return reminderCache;
  } catch {
    reminderCache = {};
    return reminderCache;
  }
}

async function saveReminderMap(map: ReminderMap): Promise<void> {
  reminderCache = map;
  try {
    await AsyncStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Evita romper la app si falla la persistencia local
  }
}

async function hasGrantedPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Calcula la fecha local del recordatorio:
 * - Si el evento tiene hora válida y no es todo el día: 1 hora antes del inicio.
 * - En caso contrario (todo el día o sin hora): a las 09:00 del día del evento.
 * Devuelve null si la fecha resultante ya pasó o no es válida.
 */
export function computeReminderDate(event: CalendarEvent): Date | null {
  const parsed = parseISODate(event.event_date);
  if (!parsed) return null;

  let reminderDate: Date;
  if (!event.is_all_day && event.start_time && isValidTimeHHMM(event.start_time)) {
    const [hours, minutes] = event.start_time.split(':').map(Number);
    const eventStart = new Date(
      parsed.year,
      parsed.month,
      parsed.day,
      hours,
      minutes,
      0,
      0
    );
    reminderDate = new Date(eventStart.getTime() - ONE_HOUR_MS);
  } else {
    reminderDate = new Date(parsed.year, parsed.month, parsed.day, 9, 0, 0, 0);
  }

  if (reminderDate.getTime() <= Date.now() + MIN_FUTURE_OFFSET_MS) {
    return null;
  }

  return reminderDate;
}

/**
 * Inicializa el canal de Android (importancia alta) y solicita permisos en iOS/Android
 * de forma segura, sin lanzar errores si el usuario deniega los permisos.
 * No solicita tokens APNs ni Expo Push Tokens.
 */
export async function initNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
        name: 'Recordatorios y avisos',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#6D4C41',
        sound: 'default',
        enableVibrate: true,
        showBadge: true,
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;

    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      finalStatus = requested.status;
    }

    return finalStatus === 'granted';
  } catch {
    return false;
  }
}

async function cancelReminderInternal(eventId: string, map: ReminderMap): Promise<boolean> {
  const entry = map[eventId];
  if (!entry) return false;

  try {
    await Notifications.cancelScheduledNotificationAsync(entry.notificationId);
  } catch {
    // La notificación ya pudo haberse disparado o cancelado previamente
  }

  delete map[eventId];
  return true;
}

async function scheduleReminderInternal(
  event: CalendarEvent,
  map: ReminderMap
): Promise<{ notificationId: string | null; dirty: boolean }> {
  let dirty = await cancelReminderInternal(event.id, map);

  const granted = await hasGrantedPermissions();
  if (!granted) {
    return { notificationId: null, dirty };
  }

  const reminderDate = computeReminderDate(event);
  if (!reminderDate) {
    return { notificationId: null, dirty };
  }

  const notes = event.notes?.trim();
  const hasTime = !event.is_all_day && Boolean(event.start_time) && isValidTimeHHMM(event.start_time ?? '');
  const body = hasTime
    ? `Empieza en 1 hora (${event.start_time})${notes ? ` · ${notes}` : ''}`
    : `Hoy tienes "${event.title}"${notes ? ` · ${notes}` : ''}`;

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Recordatorio: ${event.title}`,
        body,
        sound: 'default',
        data: {
          eventId: event.id,
          eventDate: event.event_date,
          type: 'reminder',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: reminderDate,
        ...(Platform.OS === 'android' ? { channelId: DEFAULT_CHANNEL_ID } : {}),
      },
    });

    map[event.id] = {
      notificationId,
      signature: buildEventSignature(event),
    };
    return { notificationId, dirty: true };
  } catch {
    return { notificationId: null, dirty };
  }
}

/**
 * Programa un recordatorio local para un evento y guarda su identificador
 * para poder cancelarlo si se edita o elimina.
 */
export async function scheduleEventReminder(event: CalendarEvent): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  return enqueue(async () => {
    const map = await loadReminderMap();
    const { notificationId, dirty } = await scheduleReminderInternal(event, map);
    if (dirty) {
      await saveReminderMap(map);
    }
    return notificationId;
  });
}

/**
 * Cancela el recordatorio local asociado a un evento (si existe).
 */
export async function cancelEventReminder(eventId: string): Promise<void> {
  if (Platform.OS === 'web' || !eventId) return;

  return enqueue(async () => {
    const map = await loadReminderMap();
    const changed = await cancelReminderInternal(eventId, map);
    if (changed) {
      await saveReminderMap(map);
    }
  });
}

/**
 * Cancela todos los recordatorios locales guardados (p. ej. al desvincular la sala).
 */
export async function cancelAllEventReminders(): Promise<void> {
  if (Platform.OS === 'web') return;

  return enqueue(async () => {
    const map = await loadReminderMap();
    const ids = Object.keys(map);
    for (const eventId of ids) {
      await cancelReminderInternal(eventId, map);
    }
    await saveReminderMap({});
  });
}

/**
 * Sincroniza los recordatorios locales con la lista actual de eventos de la sala:
 * cancela eventos borrados o pasados, mantiene los que no han cambiado y programa
 * los más próximos respetando el límite de notificaciones programadas de iOS.
 */
export async function syncEventReminders(events: CalendarEvent[]): Promise<void> {
  if (Platform.OS === 'web') return;

  return enqueue(async () => {
    const map = await loadReminderMap();
    let dirty = false;

    const upcoming = events
      .map((event) => ({ event, reminderDate: computeReminderDate(event) }))
      .filter((item): item is { event: CalendarEvent; reminderDate: Date } => item.reminderDate !== null)
      .sort((a, b) => a.reminderDate.getTime() - b.reminderDate.getTime())
      .slice(0, MAX_SCHEDULED_REMINDERS);

    const activeIds = new Set(upcoming.map((item) => item.event.id));

    for (const storedEventId of Object.keys(map)) {
      if (!activeIds.has(storedEventId)) {
        const changed = await cancelReminderInternal(storedEventId, map);
        dirty = dirty || changed;
      }
    }

    const granted = await hasGrantedPermissions();
    if (!granted) {
      if (dirty) {
        await saveReminderMap(map);
      }
      return;
    }

    for (const { event } of upcoming) {
      const signature = buildEventSignature(event);
      const existing = map[event.id];
      if (!existing || existing.signature !== signature) {
        const result = await scheduleReminderInternal(event, map);
        dirty = dirty || result.dirty;
      }
    }

    if (dirty) {
      await saveReminderMap(map);
    }
  });
}

/**
 * Dispara de inmediato una notificación local nativa del sistema (trigger: null).
 */
export async function showInstantLocalNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  const granted = await hasGrantedPermissions();
  if (!granted) return null;

  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: data ?? {},
      },
      trigger: null,
    });
  } catch {
    return null;
  }
}
