import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { hapticLightImpact, hapticSelection } from '@/lib/haptics';
import { COLORS, RADIUS, SHADOWS, SPACING } from '@/constants/theme';
import { useSession } from '@/context/SessionContext';
import { useCalendarEvents } from '@/hooks/useCalendarEvents';
import { MonthCalendar } from '@/components/MonthCalendar';
import { EventCard } from '@/components/EventCard';
import { EventFormModal } from '@/components/EventFormModal';
import { RoomSettingsModal } from '@/components/RoomSettingsModal';
import {
  formatDayHeadingES,
  getTodayISO,
  parseISODate,
  shiftISODate,
} from '@/lib/date';
import {
  getWebNotificationPromptState,
  requestWebNotificationPermissionFromUser,
  showInstantLocalNotification,
  syncEventReminders,
  type WebNotificationPromptState,
} from '@/lib/notifications';
import type { CalendarEvent, CalendarEventInput } from '@/types/calendar';

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;
  const { session, updateMemberName, updateRoomName, leaveRoom } = useSession();

  const todayISO = getTodayISO();
  const todayParts = parseISODate(todayISO) ?? {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    day: new Date().getDate(),
  };

  const [visibleYear, setVisibleYear] = useState(todayParts.year);
  const [visibleMonth, setVisibleMonth] = useState(todayParts.month);
  const [selectedDate, setSelectedDate] = useState(todayISO);

  const [formVisible, setFormVisible] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [webNotifState, setWebNotifState] = useState<WebNotificationPromptState>(() =>
    getWebNotificationPromptState()
  );
  const [webNotifDismissed, setWebNotifDismissed] = useState(false);
  const [requestingWebNotif, setRequestingWebNotif] = useState(false);

  const {
    events,
    eventsByDate,
    isLoading,
    isRefreshing,
    error,
    realtimeStatus,
    refresh,
    createEvent,
    updateEvent,
    deleteEvent,
  } = useCalendarEvents(session?.roomId, session?.memberName ?? '');

  const selectedDayEvents = useMemo(
    () => eventsByDate[selectedDate] ?? [],
    [eventsByDate, selectedDate]
  );

  const handleChangeMonth = useCallback((delta: number) => {
    const next = new Date(visibleYear, visibleMonth + delta, 1);
    setVisibleYear(next.getFullYear());
    setVisibleMonth(next.getMonth());
  }, [visibleYear, visibleMonth]);

  const handleSelectDate = useCallback(
    (iso: string) => {
      setSelectedDate(iso);
      const parsed = parseISODate(iso);
      if (parsed && (parsed.year !== visibleYear || parsed.month !== visibleMonth)) {
        setVisibleYear(parsed.year);
        setVisibleMonth(parsed.month);
      }
    },
    [visibleYear, visibleMonth]
  );

  const handleJumpToday = useCallback(() => {
    hapticSelection();
    const nowISO = getTodayISO();
    const parts = parseISODate(nowISO);
    if (parts) {
      setVisibleYear(parts.year);
      setVisibleMonth(parts.month);
    }
    setSelectedDate(nowISO);
  }, []);

  const handleOpenNewEvent = useCallback(() => {
    hapticLightImpact();
    setEditingEvent(null);
    setFormVisible(true);
  }, []);

  const handleEditEvent = useCallback((ev: CalendarEvent) => {
    hapticSelection();
    setEditingEvent(ev);
    setFormVisible(true);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const syncState = () => setWebNotifState(getWebNotificationPromptState());
    const timerId = setTimeout(syncState, 800);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncState();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const handleEnableWebNotifications = useCallback(async () => {
    if (requestingWebNotif) return;
    setRequestingWebNotif(true);
    try {
      const result = await requestWebNotificationPermissionFromUser();
      setWebNotifState(getWebNotificationPromptState());
      if (result === 'granted') {
        void syncEventReminders(events);
        void showInstantLocalNotification(
          'Notificaciones activadas',
          'Recibirás avisos de tus eventos compartidos en este dispositivo.'
        );
      }
    } finally {
      setRequestingWebNotif(false);
    }
  }, [events, requestingWebNotif]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (formVisible) {
          setFormVisible(false);
        } else if (settingsVisible) {
          setSettingsVisible(false);
        }
        return;
      }

      if (formVisible || settingsVisible) return;

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toUpperCase();
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSelectDate(shiftISODate(selectedDate, -1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSelectDate(shiftISODate(selectedDate, 1));
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        handleChangeMonth(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        handleChangeMonth(1);
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        handleJumpToday();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        handleOpenNewEvent();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    formVisible,
    settingsVisible,
    selectedDate,
    handleSelectDate,
    handleChangeMonth,
    handleJumpToday,
    handleOpenNewEvent,
  ]);

  if (!session) {
    return <Redirect href="/pairing" />;
  }

  const handleSaveEvent = async (input: CalendarEventInput, editingId?: string) => {
    if (editingId) {
      await updateEvent(editingId, input);
    } else {
      await createEvent(input);
    }
    // Keep calendar focused on the saved event's date
    handleSelectDate(input.event_date);
  };

  const agendaSection = (
    <View style={isDesktop ? styles.agendaColumn : styles.agendaStack}>
      {/* Banner de error si hay fallo de red */}
      {error ? (
        <Pressable onPress={refresh} style={styles.errorBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color={COLORS.danger} />
          <Text style={styles.errorBannerText}>
            {error} · Pulsa para reintentar
          </Text>
        </Pressable>
      ) : null}

      {/* Cabecera de la agenda del día seleccionado */}
      <View style={styles.agendaHeader}>
        <Text style={styles.agendaDate}>{formatDayHeadingES(selectedDate)}</Text>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>
            {selectedDayEvents.length === 1
              ? '1 evento'
              : `${selectedDayEvents.length} eventos`}
          </Text>
        </View>
      </View>

      {/* Lista de eventos del día */}
      {isLoading ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.mediumBrown} />
          <Text style={styles.loadingText}>Cargando calendario...</Text>
        </View>
      ) : selectedDayEvents.length === 0 ? (
        <Pressable
          onPress={handleOpenNewEvent}
          style={({ pressed }) => [
            styles.emptyCard,
            pressed && { backgroundColor: COLORS.softTint },
          ]}
        >
          <View style={styles.emptyIconCircle}>
            <Ionicons name="calendar-clear-outline" size={24} color={COLORS.lightBrown} />
          </View>
          <Text style={styles.emptyTitle}>Sin eventos para este día</Text>
          <Text style={styles.emptySubtitle}>
            Toca aquí o pulsa el botón + para añadir un plan compartido.
          </Text>
        </Pressable>
      ) : (
        <View style={styles.eventsList}>
          {selectedDayEvents.map((ev) => (
            <EventCard
              key={ev.id}
              event={ev}
              currentMemberName={session.memberName}
              onPress={handleEditEvent}
            />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/* Cabecera superior */}
      <View style={[styles.topBar, isDesktop && styles.topBarDesktop]}>
        <View style={styles.topLeft}>
          <Text style={styles.roomTitle} numberOfLines={1}>
            {session.roomName}
          </Text>
          <View style={styles.syncRow}>
            <View
              style={[
                styles.syncDot,
                {
                  backgroundColor:
                    realtimeStatus === 'connected'
                      ? COLORS.mediumBrown
                      : COLORS.sand,
                },
              ]}
            />
            <Text style={styles.syncLabel}>
              {session.memberName} ·{' '}
              {realtimeStatus === 'connected' ? 'En vivo' : 'Sincronizando'}
            </Text>
          </View>
        </View>

        <View style={styles.topActions}>
          {isDesktop ? (
            <>
              <Pressable
                onPress={handleOpenNewEvent}
                style={({ pressed }) => [
                  styles.newEventTopBtn,
                  pressed && styles.newEventTopBtnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Añadir nuevo evento"
              >
                <Ionicons name="add" size={18} color={COLORS.white} />
                <Text style={styles.newEventTopText}>Nuevo</Text>
              </Pressable>

              <Pressable
                onPress={refresh}
                disabled={isRefreshing}
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.pillPressed,
                ]}
                accessibilityLabel="Actualizar calendario"
              >
                {isRefreshing ? (
                  <ActivityIndicator size="small" color={COLORS.mediumBrown} />
                ) : (
                  <Ionicons name="refresh-outline" size={19} color={COLORS.darkBrown} />
                )}
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={handleJumpToday}
            style={({ pressed }) => [
              styles.todayPill,
              pressed && styles.pillPressed,
            ]}
          >
            <Text style={styles.todayText}>Hoy</Text>
          </Pressable>

          <Pressable
            onPress={() => setSettingsVisible(true)}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && styles.pillPressed,
            ]}
            accessibilityLabel="Ajustes de sala compartida"
          >
            <Ionicons name="people-outline" size={20} color={COLORS.darkBrown} />
          </Pressable>
        </View>
      </View>

      {/* Contenido principal */}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.scrollContentDesktop,
          { paddingBottom: Math.max(insets.bottom, 16) + (isDesktop ? 40 : 96) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refresh}
            tintColor={COLORS.mediumBrown}
            colors={[COLORS.mediumBrown]}
          />
        }
      >
        {Platform.OS === 'web' && !webNotifDismissed && webNotifState !== 'hidden' ? (
          <View style={styles.webNotifBanner}>
            <Ionicons
              name={
                webNotifState === 'ios_install_hint'
                  ? 'share-outline'
                  : webNotifState === 'denied'
                    ? 'notifications-off-outline'
                    : 'notifications-outline'
              }
              size={18}
              color={COLORS.mediumBrown}
            />
            <Text style={styles.webNotifText}>
              {webNotifState === 'ios_install_hint'
                ? 'En iPhone: pulsa Compartir → Añadir a pantalla de inicio para instalar la app y activar notificaciones.'
                : webNotifState === 'denied'
                  ? 'Notificaciones bloqueadas en este navegador. Puedes activarlas en los ajustes del sitio.'
                  : 'Activa las notificaciones para recibir avisos y recordatorios.'}
            </Text>
            {webNotifState === 'prompt' ? (
              <Pressable
                onPress={handleEnableWebNotifications}
                disabled={requestingWebNotif}
                style={({ pressed }) => [
                  styles.webNotifButton,
                  pressed && styles.webNotifButtonPressed,
                  requestingWebNotif && styles.webNotifButtonDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Activar notificaciones"
              >
                <Text style={styles.webNotifButtonText}>
                  {requestingWebNotif ? 'Activando...' : 'Activar'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setWebNotifDismissed(true)}
              style={({ pressed }) => [
                styles.webNotifClose,
                pressed && styles.pillPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Cerrar aviso de notificaciones"
            >
              <Ionicons name="close-outline" size={18} color={COLORS.lightBrown} />
            </Pressable>
          </View>
        ) : null}

        {isDesktop ? (
          <View style={styles.desktopGrid}>
            <View style={styles.calendarColumn}>
              <MonthCalendar
                year={visibleYear}
                monthIndex={visibleMonth}
                selectedDate={selectedDate}
                currentMemberName={session.memberName}
                eventsByDate={eventsByDate}
                onSelectDate={handleSelectDate}
                onChangeMonth={handleChangeMonth}
              />
            </View>
            {agendaSection}
          </View>
        ) : (
          <>
            <MonthCalendar
              year={visibleYear}
              monthIndex={visibleMonth}
              selectedDate={selectedDate}
              currentMemberName={session.memberName}
              eventsByDate={eventsByDate}
              onSelectDate={handleSelectDate}
              onChangeMonth={handleChangeMonth}
            />
            {agendaSection}
          </>
        )}
      </ScrollView>

      {/* Botón flotante (+) marrón en móvil */}
      {!isDesktop && (
        <Pressable
          onPress={handleOpenNewEvent}
          style={({ pressed }) => [
            styles.fab,
            { bottom: Math.max(insets.bottom, 16) + 14 },
            pressed && styles.fabPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Añadir nuevo evento"
        >
          <Ionicons name="add" size={30} color={COLORS.white} />
        </Pressable>
      )}

      {/* Modal crear / editar evento */}
      <EventFormModal
        visible={formVisible}
        initialDate={selectedDate}
        editingEvent={editingEvent}
        defaultCreator={session.memberName}
        onClose={() => setFormVisible(false)}
        onSave={handleSaveEvent}
        onDelete={deleteEvent}
      />

      {/* Modal ajustes de sala compartida */}
      <RoomSettingsModal
        visible={settingsVisible}
        session={session}
        realtimeStatus={realtimeStatus}
        onClose={() => setSettingsVisible(false)}
        onUpdateMemberName={updateMemberName}
        onUpdateRoomName={updateRoomName}
        onLeaveRoom={leaveRoom}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.offWhite,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
    gap: SPACING.md,
    width: '100%',
    maxWidth: 1040,
    alignSelf: 'center',
  },
  topBarDesktop: {
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.lg,
  },
  topLeft: {
    flex: 1,
    gap: 2,
  },
  roomTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.darkBrown,
    letterSpacing: -0.3,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: RADIUS.full,
  },
  syncLabel: {
    fontSize: 12,
    color: COLORS.lightBrown,
    fontWeight: '500',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  todayPill: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    ...SHADOWS.soft,
  },
  newEventTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.mediumBrown,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    ...SHADOWS.soft,
  },
  newEventTopBtnPressed: {
    backgroundColor: COLORS.darkBrown,
  },
  newEventTopText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  todayText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.mediumBrown,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.sand,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.soft,
  },
  pillPressed: {
    backgroundColor: COLORS.softTint,
  },
  scrollContent: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xs,
    gap: SPACING.lg,
    width: '100%',
    maxWidth: 1040,
    alignSelf: 'center',
  },
  scrollContentDesktop: {
    paddingTop: SPACING.sm,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.xl,
  },
  calendarColumn: {
    flex: 1.15,
  },
  agendaColumn: {
    flex: 0.85,
    gap: SPACING.md,
  },
  agendaStack: {
    gap: SPACING.lg,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: '#E8C5BF',
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.danger,
    fontWeight: '600',
  },
  agendaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
    gap: SPACING.sm,
  },
  agendaDate: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.darkBrown,
  },
  countBadge: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.lightBrown,
  },
  eventsList: {
    gap: SPACING.md,
  },
  loadingCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  loadingText: {
    fontSize: 13,
    color: COLORS.lightBrown,
  },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.sand,
    paddingVertical: SPACING.xxl,
    paddingHorizontal: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.offWhite,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.darkBrown,
  },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.lightBrown,
    textAlign: 'center',
    lineHeight: 19,
  },
  fab: {
    position: 'absolute',
    right: SPACING.xl,
    width: 60,
    height: 60,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.mediumBrown,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.fab,
  },
  fabPressed: {
    backgroundColor: COLORS.darkBrown,
    transform: [{ scale: 0.96 }],
  },
  webNotifBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.sand,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    ...SHADOWS.soft,
  },
  webNotifText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.darkBrown,
    fontWeight: '500',
  },
  webNotifButton: {
    backgroundColor: COLORS.mediumBrown,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  webNotifButtonPressed: {
    backgroundColor: COLORS.darkBrown,
  },
  webNotifButtonDisabled: {
    opacity: 0.6,
  },
  webNotifButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  webNotifClose: {
    width: 26,
    height: 26,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
