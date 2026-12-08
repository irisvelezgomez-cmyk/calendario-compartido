import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS, SHADOWS, SPACING } from '@/constants/theme';
import type { CalendarEvent } from '@/types/calendar';

interface EventCardProps {
  event: CalendarEvent;
  currentMemberName: string;
  onPress: (event: CalendarEvent) => void;
}

export function EventCard({ event, currentMemberName, onPress }: EventCardProps) {
  const isMine =
    event.created_by.trim().toLowerCase() === currentMemberName.trim().toLowerCase();

  const timeLabel = event.is_all_day
    ? 'Todo el día'
    : event.start_time && event.end_time
    ? `${event.start_time} – ${event.end_time}`
    : event.start_time
    ? event.start_time
    : 'Sin hora';

  return (
    <Pressable
      onPress={() => onPress(event)}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Editar evento ${event.title}`}
    >
      <View
        style={[
          styles.accentBar,
          { backgroundColor: isMine ? COLORS.mediumBrown : COLORS.lightBrown },
        ]}
      />

      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.timeBadge}>
            <Ionicons
              name={event.is_all_day ? 'sunny-outline' : 'time-outline'}
              size={13}
              color={COLORS.mediumBrown}
            />
            <Text style={styles.timeText}>{timeLabel}</Text>
          </View>

          <View style={styles.creatorTag}>
            <Ionicons name="person-outline" size={11} color={COLORS.mediumBrown} />
            <Text style={styles.creatorText} numberOfLines={1}>
              {event.created_by}
            </Text>
          </View>
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {event.title}
        </Text>

        {Boolean(event.notes) && (
          <Text style={styles.notes} numberOfLines={2}>
            {event.notes}
          </Text>
        )}
      </View>

      <Ionicons
        name="chevron-forward"
        size={18}
        color={COLORS.sand}
        style={styles.chevron}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.sand,
    overflow: 'hidden',
    ...SHADOWS.soft,
  },
  cardPressed: {
    backgroundColor: COLORS.offWhite,
  },
  accentBar: {
    width: 5,
    alignSelf: 'stretch',
  },
  content: {
    flex: 1,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    gap: 5,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.mediumBrown,
  },
  creatorTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    maxWidth: 130,
  },
  creatorText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.mediumBrown,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.darkBrown,
    lineHeight: 21,
  },
  notes: {
    fontSize: 13,
    color: COLORS.lightBrown,
    lineHeight: 18,
  },
  chevron: {
    marginRight: SPACING.md,
  },
});
