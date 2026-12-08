import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, RADIUS, SHADOWS, SPACING } from '@/constants/theme';
import {
  WEEKDAYS_SHORT_ES,
  buildMonthGrid,
  formatMonthTitleES,
  getTodayISO,
} from '@/lib/date';
import type { CalendarEvent } from '@/types/calendar';

interface MonthCalendarProps {
  year: number;
  monthIndex: number;
  selectedDate: string;
  currentMemberName: string;
  eventsByDate: Record<string, CalendarEvent[]>;
  onSelectDate: (iso: string) => void;
  onChangeMonth: (delta: number) => void;
}

export function MonthCalendar({
  year,
  monthIndex,
  selectedDate,
  currentMemberName,
  eventsByDate,
  onSelectDate,
  onChangeMonth,
}: MonthCalendarProps) {
  const todayISO = getTodayISO();

  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);
  const rows = useMemo(() => {
    const chunked = [];
    for (let i = 0; i < cells.length; i += 7) {
      chunked.push(cells.slice(i, i + 7));
    }
    return chunked;
  }, [cells]);

  const handleMonthStep = (delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    onChangeMonth(delta);
  };

  const handleSelectDay = (iso: string) => {
    Haptics.selectionAsync().catch(() => {});
    onSelectDate(iso);
  };

  const normalizedMe = currentMemberName.trim().toLowerCase();

  return (
    <View style={styles.card}>
      {/* Cabecera del mes */}
      <View style={styles.header}>
        <Pressable
          onPress={() => handleMonthStep(-1)}
          hitSlop={10}
          style={({ pressed }) => [styles.navButton, pressed && styles.navButtonPressed]}
          accessibilityLabel="Mes anterior"
        >
          <Ionicons name="chevron-back" size={20} color={COLORS.darkBrown} />
        </Pressable>

        <Text style={styles.monthTitle}>{formatMonthTitleES(year, monthIndex)}</Text>

        <Pressable
          onPress={() => handleMonthStep(1)}
          hitSlop={10}
          style={({ pressed }) => [styles.navButton, pressed && styles.navButtonPressed]}
          accessibilityLabel="Mes siguiente"
        >
          <Ionicons name="chevron-forward" size={20} color={COLORS.darkBrown} />
        </Pressable>
      </View>

      {/* Días de la semana */}
      <View style={styles.weekdayRow}>
        {WEEKDAYS_SHORT_ES.map((label) => (
          <View key={label} style={styles.weekdayCell}>
            <Text style={styles.weekdayText}>{label}</Text>
          </View>
        ))}
      </View>

      {/* Cuadrícula de días */}
      <View style={styles.grid}>
        {rows.map((week, rowIdx) => (
          <View key={`week-${rowIdx}`} style={styles.weekRow}>
            {week.map((cell) => {
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === todayISO;
              const dayEvents = eventsByDate[cell.iso] ?? [];
              const visibleDots = dayEvents.slice(0, 3);

              return (
                <Pressable
                  key={cell.iso}
                  onPress={() => handleSelectDay(cell.iso)}
                  style={styles.dayTouchArea}
                  accessibilityRole="button"
                  accessibilityLabel={`Día ${cell.day}`}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      isToday && !isSelected && styles.dayCircleToday,
                      isSelected && styles.dayCircleSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayNumber,
                        !cell.inCurrentMonth && styles.dayNumberOutside,
                        isToday && !isSelected && styles.dayNumberToday,
                        isSelected && styles.dayNumberSelected,
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </View>

                  {/* Puntos indicadores de eventos */}
                  <View style={styles.dotsRow}>
                    {visibleDots.map((ev) => {
                      const isMine =
                        ev.created_by.trim().toLowerCase() === normalizedMe;
                      return (
                        <View
                          key={ev.id}
                          style={[
                            styles.dot,
                            {
                              backgroundColor: isSelected
                                ? COLORS.mediumBrown
                                : isMine
                                ? COLORS.mediumBrown
                                : COLORS.lightBrown,
                              opacity: cell.inCurrentMonth ? 1 : 0.45,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.lg,
    ...SHADOWS.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  monthTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.darkBrown,
    letterSpacing: 0.2,
  },
  navButton: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButtonPressed: {
    backgroundColor: COLORS.softTint,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: SPACING.sm,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.lightBrown,
    letterSpacing: 0.6,
  },
  grid: {
    gap: 2,
  },
  weekRow: {
    flexDirection: 'row',
  },
  dayTouchArea: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 3,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleToday: {
    backgroundColor: COLORS.offWhite,
    borderWidth: 1.5,
    borderColor: COLORS.lightBrown,
  },
  dayCircleSelected: {
    backgroundColor: COLORS.mediumBrown,
  },
  dayNumber: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.darkBrown,
  },
  dayNumberOutside: {
    color: COLORS.sand,
    fontWeight: '400',
  },
  dayNumberToday: {
    color: COLORS.mediumBrown,
    fontWeight: '700',
  },
  dayNumberSelected: {
    color: COLORS.white,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 8,
    gap: 3,
    marginTop: 2,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: RADIUS.full,
  },
});
