import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { isValidTimeHHMM, parseISODate } from '@/lib/date';
import type { CalendarEvent } from '@/types/calendar';

export const DEFAULT_CHANNEL_ID = 'default';
const REMINDERS_STORAGE_KEY = '@calendario_compartido/event_reminders_v1';
const MAX_SCHEDULED_NOTIFICATIONS = 50; // Margen seguro bajo el límite de 64 notificaciones locales en iOS
const ONE_HOUR_MS = 60 * 60 * 1000;
const MIN_FUTURE_OFFSET_MS = 5 * 1000;
const MAX_TIMEOUT_MS = 2_147_483_647; // Límite de 32 bits para setTimeout (~24,8 días)

const WEB_BASE_PATH = (process.env.EXPO_PUBLIC_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '');
const WEB_SW_SCOPE = WEB_BASE_PATH ? `${WEB_BASE_PATH}/` : '/';
const WEB_SW_URL = `${WEB_BASE_PATH}/sw.js`;
const WEB_ICON_URL = `${WEB_BASE_PATH}/icon-192.png`;

type ReminderKind = 'start' | 'before' | 'all_day';

interface ScheduledItem {
  kind: ReminderKind;
  date: Date;
  title: string;
  body: string;
}

interface ReminderRecord {
  notificationIds: string[];
  signature: string;
}

type ReminderMap = Record<string, ReminderRecord>;

interface WebReminderRecord {
  timerIds: Array<ReturnType<typeof setTimeout>>;
  signature: string;
  notificationIds: string[];
}

// Configura la presentación en primer plano (banner/alerta, lista, sonido y prioridad alta) en móvil
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      priority: Notifications.AndroidNotificationPriority.HIGH,
    }),
  });
}

let reminderCache: ReminderMap | null = null;
let operationQueue: Promise<unknown> = Promise.resolve();
let initInFlight: Promise<boolean> | null = null;
let lastNotificationError: string | null = null;

export interface NotificationDiagnostics {
  granted: boolean;
  status: string;
  canAskAgain: boolean | null;
  platform: string;
  channelId: string;
}

export function getLastNotificationError(): string | null {
  return lastNotificationError;
}

export async function getNotificationDiagnostics(): Promise<NotificationDiagnostics> {
  if (Platform.OS === 'web') {
    if (!isWebNotificationSupported()) {
      return {
        granted: false,
        status: 'unsupported',
        canAskAgain: false,
        platform: 'web',
        channelId: DEFAULT_CHANNEL_ID,
      };
    }
    const perm = window.Notification.permission;
    return {
      granted: perm === 'granted',
      status: perm,
      canAskAgain: perm === 'default',
      platform: 'web',
      channelId: DEFAULT_CHANNEL_ID,
    };
  }

  try {
    const settings = await Notifications.getPermissionsAsync();
    return {
      granted: settings.status === 'granted',
      status: settings.status,
      canAskAgain: typeof settings.canAskAgain === 'boolean' ? settings.canAskAgain : null,
      platform: Platform.OS,
      channelId: DEFAULT_CHANNEL_ID,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lastNotificationError = msg;
    return {
      granted: false,
      status: `error: ${msg}`,
      canAskAgain: null,
      platform: Platform.OS,
      channelId: DEFAULT_CHANNEL_ID,
    };
  }
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: 'Recordatorios y avisos',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#6D4C41',
    sound: 'default',
    enableVibrate: true,
    showBadge: true,
  });
}

// Temporizadores en memoria para recordatorios locales en PC (Electron) / Web
const webReminders = new Map<string, WebReminderRecord>();
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let cachedSwRegistration: ServiceWorkerRegistration | null = null;

export type WebNotificationPromptState =
  | 'hidden'
  | 'prompt'
  | 'ios_install_hint'
  | 'denied';

function isIOSWeb(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandalonePWA(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return matchStandalone || iosStandalone;
}

function isServiceWorkerOriginAllowed(): boolean {
  if (Platform.OS !== 'web') return false;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!('serviceWorker' in navigator)) return false;
  const { protocol, hostname } = window.location;
  return (
    protocol === 'https:' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1'
  );
}

async function registerWebServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerOriginAllowed()) return null;
  if (cachedSwRegistration) return cachedSwRegistration;
  if (swRegistrationPromise) return swRegistrationPromise;

  swRegistrationPromise = (async () => {
    try {
      const existing = await navigator.serviceWorker.getRegistration(WEB_SW_SCOPE);
      if (existing) {
        cachedSwRegistration = existing;
        return existing;
      }
      const registration = await navigator.serviceWorker.register(WEB_SW_URL, {
        scope: WEB_SW_SCOPE,
      });
      cachedSwRegistration = registration;
      return registration;
    } catch {
      return null;
    } finally {
      swRegistrationPromise = null;
    }
  })();

  return swRegistrationPromise;
}

async function getActiveWebServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerOriginAllowed()) return null;
  try {
    const regPromise =
      cachedSwRegistration?.active
        ? Promise.resolve(cachedSwRegistration)
        : navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), 1500);
    });
    const registration = await Promise.race([regPromise, timeoutPromise]);
    if (registration) {
      cachedSwRegistration = registration;
      return registration;
    }
    return cachedSwRegistration ?? (await registerWebServiceWorker());
  } catch {
    return null;
  }
}

export function getWebNotificationPromptState(): WebNotificationPromptState {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return 'hidden';
  }
  if (isIOSWeb() && !isStandalonePWA()) {
    return 'ios_install_hint';
  }
  if (!isWebNotificationSupported()) {
    return 'hidden';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted') return 'hidden';
  if (perm === 'denied') return 'denied';
  return 'prompt';
}

export async function requestWebNotificationPermissionFromUser(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isWebNotificationSupported()) {
    return 'unsupported';
  }
  try {
    // Llamada directa sin await previo para conservar el gesto de usuario en iOS Safari
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      await registerWebServiceWorker();
    }
    return result;
  } catch {
    return window.Notification.permission;
  }
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = operationQueue.then(task, task);
  operationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function isWebNotificationSupported(): boolean {
  return (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.Notification !== 'undefined'
  );
}

function buildEventSignature(event: CalendarEvent): string {
  // Prefijo v2 para reprogramar automáticamente eventos antiguos con la hora exacta de inicio
  return [
    'v2',
    event.title.trim(),
    event.event_date,
    event.is_all_day ? '1' : '0',
    event.start_time ?? '',
    event.notes?.trim() ?? '',
  ].join('|');
}

function clearWebReminder(eventId: string): void {
  const existing = webReminders.get(eventId);
  if (existing) {
    for (const timerId of existing.timerIds) {
      clearTimeout(timerId);
    }
    webReminders.delete(eventId);
  }
}

function scheduleLongTimeout(
  targetMs: number,
  onFire: () => void,
  onTimerUpdate: (oldId: ReturnType<typeof setTimeout>, nextId: ReturnType<typeof setTimeout>) => void
): ReturnType<typeof setTimeout> {
  const delay = Math.max(0, targetMs - Date.now());
  if (delay > MAX_TIMEOUT_MS) {
    const id = setTimeout(() => {
      const nextId = scheduleLongTimeout(targetMs, onFire, onTimerUpdate);
      onTimerUpdate(id, nextId);
    }, MAX_TIMEOUT_MS);
    return id;
  }
  return setTimeout(onFire, delay);
}

async function showWebNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<string | null> {
  if (!isWebNotificationSupported()) return null;
  if (window.Notification.permission !== 'granted') return null;

  const tag =
    typeof data?.eventId === 'string' && typeof data?.type === 'string'
      ? `${data.type}:${data.eventId}`
      : `notif:${Date.now()}`;

  // Preferir Service Worker (obligatorio en iOS Safari PWA y más fiable en navegadores modernos)
  const registration = await getActiveWebServiceWorkerRegistration();
  if (registration && typeof registration.showNotification === 'function') {
    try {
      await registration.showNotification(title, {
        body,
        icon: WEB_ICON_URL,
        badge: WEB_ICON_URL,
        tag,
        data: data ?? {},
      });
      return tag;
    } catch {
      // Continuar con fallback a Notification directa
    }
  }

  // Fallback para Electron (app://calendario) o navegadores sin SW activo
  try {
    const notification = new window.Notification(title, {
      body,
      icon: WEB_ICON_URL,
      tag,
    });
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch {
        // Ignora errores de foco en navegadores restrictivos
      }
    };
    return tag;
  } catch {
    return null;
  }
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
        // Retrocompatibilidad con identificador simple
        normalized[eventId] = { notificationIds: [value], signature: '' };
      } else if (value && typeof value === 'object') {
        const record = value as {
          notificationIds?: unknown;
          notificationId?: unknown;
          signature?: unknown;
        };
        const ids: string[] = [];

        if (Array.isArray(record.notificationIds)) {
          for (const item of record.notificationIds) {
            if (typeof item === 'string' && item.length > 0) {
              ids.push(item);
            }
          }
        } else if (typeof record.notificationId === 'string' && record.notificationId.length > 0) {
          // Retrocompatibilidad con { notificationId, signature }
          ids.push(record.notificationId);
        }

        if (ids.length > 0) {
          normalized[eventId] = {
            notificationIds: ids,
            signature: typeof record.signature === 'string' ? record.signature : '',
          };
        }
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
  if (Platform.OS === 'web') {
    return isWebNotificationSupported() && window.Notification.permission === 'granted';
  }
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Construye la lista de notificaciones locales futuras para un evento:
 * - Si tiene hora válida y no es todo el día:
 *   1) Aviso exacto a la hora de inicio.
 *   2) Recordatorio 1 hora antes (solo si todavía está en el futuro).
 * - Si es todo el día o no tiene hora:
 *   1) Recordatorio a las 09:00 del día del evento.
 */
function buildScheduledItems(event: CalendarEvent): ScheduledItem[] {
  const parsed = parseISODate(event.event_date);
  if (!parsed) return [];

  const nowThreshold = Date.now() + MIN_FUTURE_OFFSET_MS;
  const notes = event.notes?.trim();
  const title = event.title.trim();
  const items: ScheduledItem[] = [];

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

    if (eventStart.getTime() > nowThreshold) {
      items.push({
        kind: 'start',
        date: eventStart,
        title,
        body: `Empieza ahora (${event.start_time})${notes ? ` · ${notes}` : ''}`,
      });
    }

    const oneHourBefore = new Date(eventStart.getTime() - ONE_HOUR_MS);
    if (oneHourBefore.getTime() > nowThreshold) {
      items.push({
        kind: 'before',
        date: oneHourBefore,
        title: `Recordatorio: ${title}`,
        body: `Empieza en 1 hora (${event.start_time})${notes ? ` · ${notes}` : ''}`,
      });
    }
  } else {
    const morningReminder = new Date(parsed.year, parsed.month, parsed.day, 9, 0, 0, 0);
    if (morningReminder.getTime() > nowThreshold) {
      items.push({
        kind: 'all_day',
        date: morningReminder,
        title: `Recordatorio: ${title}`,
        body: `Hoy tienes "${title}"${notes ? ` · ${notes}` : ''}`,
      });
    }
  }

  return items;
}

/**
 * Devuelve la próxima fecha local futura programable para el evento
 * (hora de inicio si tiene hora, o 09:00 si es todo el día), o null si ya pasó.
 */
export function computeReminderDate(event: CalendarEvent): Date | null {
  const items = buildScheduledItems(event);
  if (items.length === 0) return null;
  items.sort((a, b) => a.date.getTime() - b.date.getTime());
  return items[0].date;
}

/**
 * Inicializa el canal de Android (importancia máxima) y solicita permisos en
 * iOS/Android/PC(Web/Electron) de forma segura, sin lanzar errores si el usuario
 * los deniega. No solicita tokens APNs ni Expo Push Tokens.
 */
export async function initNotifications(): Promise<boolean> {
  if (initInFlight) {
    return initInFlight;
  }

  const run = async (): Promise<boolean> => {
    if (Platform.OS === 'web') {
      void registerWebServiceWorker();
      if (!isWebNotificationSupported()) return false;
      try {
        if (window.Notification.permission === 'granted') return true;
        if (window.Notification.permission === 'denied') return false;
        const result = await window.Notification.requestPermission();
        return result === 'granted';
      } catch {
        return false;
      }
    }

    try {
      await ensureAndroidChannel();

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

      if (finalStatus !== 'granted') {
        lastNotificationError = `Permiso de notificaciones no concedido (estado: ${finalStatus}). Actívalo en Ajustes del sistema.`;
      } else {
        lastNotificationError = null;
      }

      return finalStatus === 'granted';
    } catch (err) {
      lastNotificationError = err instanceof Error ? err.message : String(err);
      return false;
    }
  };

  initInFlight = run().finally(() => {
    initInFlight = null;
  });

  return initInFlight;
}

function scheduleWebReminder(event: CalendarEvent): string | null {
  clearWebReminder(event.id);
  if (!isWebNotificationSupported()) return null;
  if (window.Notification.permission !== 'granted') return null;

  const items = buildScheduledItems(event);
  if (items.length === 0) return null;

  const signature = buildEventSignature(event);
  const timerIds: Array<ReturnType<typeof setTimeout>> = [];
  const notificationIds: string[] = [];

  for (const item of items) {
    const notificationId = `web-reminder:${event.id}:${item.kind}`;
    notificationIds.push(notificationId);

    const timerId = scheduleLongTimeout(
      item.date.getTime(),
      () => {
        void showWebNotification(item.title, item.body, {
          eventId: event.id,
          eventDate: event.event_date,
          type: `reminder_${item.kind}`,
        });
      },
      (oldId, nextId) => {
        const current = webReminders.get(event.id);
        if (current && current.signature === signature) {
          const idx = current.timerIds.indexOf(oldId);
          if (idx >= 0) {
            current.timerIds[idx] = nextId;
          }
        }
      }
    );

    timerIds.push(timerId);
  }

  webReminders.set(event.id, { timerIds, signature, notificationIds });
  return notificationIds[0] ?? null;
}

async function cancelReminderInternal(eventId: string, map: ReminderMap): Promise<boolean> {
  const entry = map[eventId];
  if (!entry) return false;

  for (const notificationId of entry.notificationIds) {
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch {
      // La notificación ya pudo haberse disparado o cancelado previamente
    }
  }

  delete map[eventId];
  return true;
}

async function scheduleReminderInternal(
  event: CalendarEvent,
  map: ReminderMap
): Promise<{ notificationId: string | null; dirty: boolean }> {
  let dirty = await cancelReminderInternal(event.id, map);

  await ensureAndroidChannel().catch(() => {});

  let granted = await hasGrantedPermissions();
  if (!granted) {
    granted = await initNotifications();
  }
  if (!granted) {
    return { notificationId: null, dirty };
  }

  const items = buildScheduledItems(event);
  if (items.length === 0) {
    return { notificationId: null, dirty };
  }

  const scheduledIds: string[] = [];

  for (const item of items) {
    try {
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          sound: 'default',
          data: {
            eventId: event.id,
            eventDate: event.event_date,
            type: `reminder_${item.kind}`,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: item.date,
          ...(Platform.OS === 'android' ? { channelId: DEFAULT_CHANNEL_ID } : {}),
        },
      });
      scheduledIds.push(notificationId);
    } catch (err) {
      lastNotificationError = err instanceof Error ? err.message : String(err);
    }
  }

  if (scheduledIds.length > 0) {
    map[event.id] = {
      notificationIds: scheduledIds,
      signature: buildEventSignature(event),
    };
    return { notificationId: scheduledIds[0], dirty: true };
  }

  return { notificationId: null, dirty };
}

/**
 * Programa las notificaciones locales para un evento (hora exacta de inicio y
 * recordatorio 1h antes si aplica, o 09:00 si es todo el día). Cancela primero
 * cualquier aviso previo del mismo evento para evitar duplicados al editar.
 */
export async function scheduleEventReminder(event: CalendarEvent): Promise<string | null> {
  if (initInFlight) {
    await initInFlight;
  }

  if (Platform.OS === 'web') {
    return scheduleWebReminder(event);
  }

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
 * Cancela todas las notificaciones locales asociadas a un evento (si existen).
 */
export async function cancelEventReminder(eventId: string): Promise<void> {
  if (!eventId) return;

  if (Platform.OS === 'web') {
    clearWebReminder(eventId);
    return;
  }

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
  if (Platform.OS === 'web') {
    for (const eventId of Array.from(webReminders.keys())) {
      clearWebReminder(eventId);
    }
    return;
  }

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
  if (initInFlight) {
    await initInFlight;
  }

  const withItems = events
    .map((event) => {
      const items = buildScheduledItems(event);
      const nextDate = items.length > 0
        ? Math.min(...items.map((item) => item.date.getTime()))
        : null;
      return { event, items, nextDate };
    })
    .filter(
      (entry): entry is { event: CalendarEvent; items: ScheduledItem[]; nextDate: number } =>
        entry.nextDate !== null
    )
    .sort((a, b) => a.nextDate - b.nextDate);

  // Respeta un presupuesto total de notificaciones programadas (seguro bajo el límite de 64 de iOS)
  const upcoming: CalendarEvent[] = [];
  let budget = MAX_SCHEDULED_NOTIFICATIONS;
  for (const entry of withItems) {
    if (budget <= 0) break;
    upcoming.push(entry.event);
    budget -= entry.items.length;
  }

  const activeIds = new Set(upcoming.map((event) => event.id));

  if (Platform.OS === 'web') {
    for (const storedEventId of Array.from(webReminders.keys())) {
      if (!activeIds.has(storedEventId)) {
        clearWebReminder(storedEventId);
      }
    }

    if (!(await hasGrantedPermissions())) return;

    for (const event of upcoming) {
      const signature = buildEventSignature(event);
      const existing = webReminders.get(event.id);
      if (!existing || existing.signature !== signature) {
        scheduleWebReminder(event);
      }
    }
    return;
  }

  return enqueue(async () => {
    const map = await loadReminderMap();
    let dirty = false;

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

    for (const event of upcoming) {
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
 * Dispara de inmediato una notificación local nativa del sistema:
 * - En Android: usa explícitamente el canal `default` de importancia máxima.
 * - En iOS: usa `trigger: null`.
 * - En PC (Electron) / Web: usa la API nativa `Notification` del sistema.
 */
export async function showInstantLocalNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<string | null> {
  lastNotificationError = null;

  if (initInFlight) {
    await initInFlight;
  }

  if (Platform.OS === 'web') {
    if (!isWebNotificationSupported()) {
      lastNotificationError = 'Este entorno web no soporta la API Notification.';
      return null;
    }
    if (window.Notification.permission !== 'granted') {
      const granted = await initNotifications();
      if (!granted) {
        lastNotificationError = `Permiso de notificaciones no concedido en web/PC (estado: ${window.Notification.permission}).`;
        return null;
      }
    }
    const id = await showWebNotification(title, body, data);
    if (!id) {
      lastNotificationError = 'No se pudo mostrar la notificación nativa en web/PC.';
    }
    return id;
  }

  try {
    await ensureAndroidChannel();

    let granted = await hasGrantedPermissions();
    if (!granted) {
      granted = await initNotifications();
    }

    if (!granted) {
      const diag = await getNotificationDiagnostics();
      lastNotificationError = `Permiso de notificaciones no concedido (estado: ${diag.status}). Actívalo en Ajustes del sistema.`;
      return null;
    }

    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: data ?? {},
      },
      trigger: Platform.OS === 'android' ? { channelId: DEFAULT_CHANNEL_ID } : null,
    });
  } catch (err) {
    lastNotificationError = err instanceof Error ? err.message : String(err);
    return null;
  }
}
