import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { confirmAction } from '@/lib/dialog';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import {
  formatDayHeadingES,
  isValidTimeHHMM,
  parseISODate,
  shiftISODate,
} from '@/lib/date';
import type { CalendarEvent, CalendarEventInput } from '@/types/calendar';

const QUICK_HOURS = ['09:00', '11:00', '14:00', '17:00', '19:30', '21:00'] as const;

interface EventFormModalProps {
  visible: boolean;
  initialDate: string;
  editingEvent: CalendarEvent | null;
  defaultCreator: string;
  onClose: () => void;
  onSave: (input: CalendarEventInput, editingId?: string) => Promise<void>;
  onDelete?: (eventId: string) => Promise<void>;
}

function addOneHour(hhmm: string): string {
  if (!isValidTimeHHMM(hhmm)) return '20:00';
  const [h, m] = hhmm.split(':').map(Number);
  const nextH = (h + 1) % 24;
  return `${nextH < 10 ? '0' : ''}${nextH}:${m < 10 ? '0' : ''}${m}`;
}

export function EventFormModal({
  visible,
  initialDate,
  editingEvent,
  defaultCreator,
  onClose,
  onSave,
  onDelete,
}: EventFormModalProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;

  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(initialDate);
  const [isAllDay, setIsAllDay] = useState(false);
  const [startTime, setStartTime] = useState('19:00');
  const [endTime, setEndTime] = useState('20:00');
  const [notes, setNotes] = useState('');
  const [createdBy, setCreatedBy] = useState(defaultCreator);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setFormError(null);
    if (editingEvent) {
      setTitle(editingEvent.title);
      setEventDate(editingEvent.event_date);
      setIsAllDay(editingEvent.is_all_day);
      setStartTime(editingEvent.start_time ?? '19:00');
      setEndTime(editingEvent.end_time ?? '20:00');
      setNotes(editingEvent.notes ?? '');
      setCreatedBy(editingEvent.created_by);
    } else {
      setTitle('');
      setEventDate(initialDate);
      setIsAllDay(false);
      setStartTime('19:00');
      setEndTime('20:00');
      setNotes('');
      setCreatedBy(defaultCreator);
    }
  }, [visible, editingEvent, initialDate, defaultCreator]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose]);

  const handleSubmit = async () => {
    setFormError(null);

    if (!title.trim()) {
      setFormError('Añade un título para el evento.');
      return;
    }
    if (!parseISODate(eventDate)) {
      setFormError('La fecha debe tener el formato AAAA-MM-DD (ej. 2026-12-24).');
      return;
    }

    const cleanStart = startTime.trim();
    const cleanEnd = endTime.trim();

    if (!isAllDay) {
      if (cleanStart && !isValidTimeHHMM(cleanStart)) {
        setFormError('La hora de inicio debe tener formato HH:MM (ej. 19:30).');
        return;
      }
      if (cleanEnd && !isValidTimeHHMM(cleanEnd)) {
        setFormError('La hora de fin debe tener formato HH:MM (ej. 21:00).');
        return;
      }
      if (cleanStart && cleanEnd && cleanEnd < cleanStart) {
        setFormError('La hora de fin no puede ser anterior a la de inicio.');
        return;
      }
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          title: title.trim(),
          event_date: eventDate.trim(),
          is_all_day: isAllDay,
          start_time: isAllDay ? null : cleanStart || null,
          end_time: isAllDay ? null : cleanEnd || null,
          notes: notes.trim() || null,
          created_by: createdBy.trim() || defaultCreator,
        },
        editingEvent?.id
      );
      hapticSuccess();
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo guardar el evento.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = () => {
    if (!editingEvent || !onDelete) return;
    confirmAction({
      title: 'Eliminar evento',
      message: `¿Seguro que quieres borrar "${editingEvent.title}" para ambos?`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      destructive: true,
      onConfirm: async () => {
        setSubmitting(true);
        try {
          await onDelete(editingEvent.id);
          hapticWarning();
          onClose();
        } catch (err) {
          setFormError(
            err instanceof Error ? err.message : 'No se pudo eliminar el evento.'
          );
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, isDesktop && styles.backdropDesktop]}
      >
        <Pressable style={styles.backdropDismiss} onPress={onClose} />

        <View style={[styles.sheet, isDesktop && styles.sheetDesktop]}>
          {!isDesktop && <View style={styles.handle} />}

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {editingEvent ? 'Editar evento' : 'Nuevo evento'}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={COLORS.darkBrown} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.formBody}
          >
            {formError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={COLORS.danger} />
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}

            {/* Título */}
            <View style={styles.field}>
              <Text style={styles.label}>Título</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="Ej. Cena en el italiano, cita médica..."
                placeholderTextColor={COLORS.lightBrown}
                style={styles.input}
                maxLength={100}
                autoFocus={!editingEvent}
              />
            </View>

            {/* Fecha */}
            <View style={styles.field}>
              <Text style={styles.label}>Fecha</Text>
              <View style={styles.dateStepperRow}>
                <Pressable
                  onPress={() => setEventDate(shiftISODate(eventDate, -1))}
                  style={styles.stepButton}
                >
                  <Ionicons name="chevron-back" size={18} color={COLORS.darkBrown} />
                </Pressable>
                <TextInput
                  value={eventDate}
                  onChangeText={setEventDate}
                  placeholder="AAAA-MM-DD"
                  placeholderTextColor={COLORS.lightBrown}
                  style={[styles.input, styles.dateInput]}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                />
                <Pressable
                  onPress={() => setEventDate(shiftISODate(eventDate, 1))}
                  style={styles.stepButton}
                >
                  <Ionicons name="chevron-forward" size={18} color={COLORS.darkBrown} />
                </Pressable>
              </View>
              {parseISODate(eventDate) ? (
                <Text style={styles.datePreview}>{formatDayHeadingES(eventDate)}</Text>
              ) : null}
            </View>

            {/* Todo el día */}
            <View style={styles.switchRow}>
              <View>
                <Text style={styles.label}>Todo el día</Text>
                <Text style={styles.helperText}>Sin hora específica</Text>
              </View>
              <Switch
                value={isAllDay}
                onValueChange={setIsAllDay}
                trackColor={{ false: COLORS.sand, true: COLORS.mediumBrown }}
                thumbColor={COLORS.white}
              />
            </View>

            {/* Hora inicio / fin */}
            {!isAllDay && (
              <View style={styles.field}>
                <View style={styles.timeRow}>
                  <View style={styles.timeCol}>
                    <Text style={styles.label}>Hora inicio</Text>
                    <TextInput
                      value={startTime}
                      onChangeText={setStartTime}
                      placeholder="19:00"
                      placeholderTextColor={COLORS.lightBrown}
                      style={styles.input}
                      keyboardType="numbers-and-punctuation"
                      maxLength={5}
                    />
                  </View>
                  <View style={styles.timeCol}>
                    <Text style={styles.label}>Hora fin</Text>
                    <TextInput
                      value={endTime}
                      onChangeText={setEndTime}
                      placeholder="20:00"
                      placeholderTextColor={COLORS.lightBrown}
                      style={styles.input}
                      keyboardType="numbers-and-punctuation"
                      maxLength={5}
                    />
                  </View>
                </View>

                {/* Accesos rápidos de hora */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickHoursRow}
                >
                  {QUICK_HOURS.map((hour) => {
                    const active = startTime === hour;
                    return (
                      <Pressable
                        key={hour}
                        onPress={() => {
                          setStartTime(hour);
                          setEndTime(addOneHour(hour));
                        }}
                        style={[
                          styles.hourChip,
                          active && styles.hourChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.hourChipText,
                            active && styles.hourChipTextActive,
                          ]}
                        >
                          {hour}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Nota */}
            <View style={styles.field}>
              <Text style={styles.label}>Nota (opcional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Dirección, recordatorios o detalles..."
                placeholderTextColor={COLORS.lightBrown}
                style={[styles.input, styles.notesInput]}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                maxLength={400}
              />
            </View>

            {/* Creado por */}
            <View style={styles.field}>
              <Text style={styles.label}>Creado por</Text>
              <TextInput
                value={createdBy}
                onChangeText={setCreatedBy}
                placeholder="Tu nombre"
                placeholderTextColor={COLORS.lightBrown}
                style={styles.input}
                maxLength={40}
              />
            </View>

            {/* Botones de acción */}
            <View style={styles.actions}>
              <Pressable
                onPress={handleSubmit}
                disabled={submitting}
                style={({ pressed }) => [
                  styles.saveButton,
                  pressed && styles.saveButtonPressed,
                  submitting && styles.disabledButton,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={19} color={COLORS.white} />
                    <Text style={styles.saveButtonText}>
                      {editingEvent ? 'Guardar cambios' : 'Añadir al calendario'}
                    </Text>
                  </>
                )}
              </Pressable>

              {editingEvent && onDelete && (
                <Pressable
                  onPress={confirmDelete}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.deleteButton,
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                  <Text style={styles.deleteButtonText}>Eliminar evento</Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'flex-end',
  },
  backdropDesktop: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    maxHeight: '90%',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: Platform.OS === 'ios' ? SPACING.xxl : SPACING.xl,
  },
  sheetDesktop: {
    width: '100%',
    maxWidth: 540,
    maxHeight: '88%',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xl,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.sand,
    alignSelf: 'center',
    marginBottom: SPACING.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.darkBrown,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.offWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formBody: {
    gap: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: '#E8C5BF',
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.danger,
    fontWeight: '500',
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.darkBrown,
  },
  helperText: {
    fontSize: 12,
    color: COLORS.lightBrown,
  },
  input: {
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.darkBrown,
  },
  dateStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  dateInput: {
    flex: 1,
    textAlign: 'center',
    fontWeight: '600',
  },
  stepButton: {
    width: 44,
    height: 46,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePreview: {
    fontSize: 12,
    color: COLORS.lightBrown,
    marginLeft: 2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
  },
  timeRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  timeCol: {
    flex: 1,
    gap: 6,
  },
  quickHoursRow: {
    gap: SPACING.sm,
    paddingTop: 6,
  },
  hourChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
  },
  hourChipActive: {
    backgroundColor: COLORS.mediumBrown,
    borderColor: COLORS.mediumBrown,
  },
  hourChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.mediumBrown,
  },
  hourChipTextActive: {
    color: COLORS.white,
  },
  notesInput: {
    minHeight: 84,
  },
  actions: {
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.mediumBrown,
    borderRadius: RADIUS.md,
    paddingVertical: 15,
  },
  saveButtonPressed: {
    backgroundColor: COLORS.darkBrown,
  },
  disabledButton: {
    opacity: 0.6,
  },
  saveButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.white,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: '#E8C5BF',
    borderRadius: RADIUS.md,
    paddingVertical: 13,
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.danger,
  },
});
