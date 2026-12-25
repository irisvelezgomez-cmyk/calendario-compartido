import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { confirmAction, showAlert } from '@/lib/dialog';
import {
  getLastNotificationError,
  getNotificationDiagnostics,
  showInstantLocalNotification,
} from '@/lib/notifications';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import type { RealtimeStatus, RoomSession } from '@/types/calendar';

interface RoomSettingsModalProps {
  visible: boolean;
  session: RoomSession;
  realtimeStatus: RealtimeStatus;
  onClose: () => void;
  onUpdateMemberName: (name: string) => Promise<void>;
  onUpdateRoomName: (name: string) => Promise<void>;
  onLeaveRoom: () => Promise<void>;
}

export function RoomSettingsModal({
  visible,
  session,
  realtimeStatus,
  onClose,
  onUpdateMemberName,
  onUpdateRoomName,
  onLeaveRoom,
}: RoomSettingsModalProps) {
  const [memberName, setMemberName] = useState(session.memberName);
  const [roomName, setRoomName] = useState(session.roomName);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingNotification, setTestingNotification] = useState(false);
  const [testNotificationStatus, setTestNotificationStatus] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setMemberName(session.memberName);
      setRoomName(session.roomName);
      setCopied(false);
      setTestNotificationStatus(null);
    }
  }, [visible, session]);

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

  const handleCopyCode = async () => {
    await Clipboard.setStringAsync(session.roomCode);
    hapticSelection();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShareCode = async () => {
    const message = `Únete a nuestro calendario compartido "${session.roomName}". Código de sala: ${session.roomCode} (usa nuestro PIN secreto).`;
    if (Platform.OS === 'web') {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({ text: message });
          return;
        }
      } catch {
        // Fallback a copiar al portapapeles si el usuario cancela o no está soportado
      }
      await Clipboard.setStringAsync(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }

    await Share.share({ message });
  };

  const handleTestNotification = async () => {
    hapticSelection();
    setTestingNotification(true);
    setTestNotificationStatus(null);
    try {
      const id = await showInstantLocalNotification(
        'Prueba de notificación',
        'Si ves esto, Android permite mostrar los avisos de la app.'
      );
      if (!id) {
        const diag = await getNotificationDiagnostics();
        const reason = getLastNotificationError() ?? 'La función devolvió null sin error.';
        const details = `${reason}\n\nPlataforma: ${diag.platform}\nPermiso: ${diag.status}\nPuede volver a pedir: ${diag.canAskAgain ?? 'desconocido'}\nCanal: ${diag.channelId}\nRealtime: ${realtimeStatus}`;
        setTestNotificationStatus(`Error: ${reason}`);
        showAlert('No se pudo mostrar la notificación', details);
        return;
      }
      setTestNotificationStatus(`Enviada correctamente (Realtime: ${realtimeStatus})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestNotificationStatus(`Error: ${msg}`);
      showAlert('Error al probar notificación', msg);
    } finally {
      setTestingNotification(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (memberName.trim() && memberName.trim() !== session.memberName) {
        await onUpdateMemberName(memberName.trim());
      }
      if (roomName.trim() && roomName.trim() !== session.roomName) {
        await onUpdateRoomName(roomName.trim());
      }
      hapticSuccess();
      onClose();
    } catch (err) {
      showAlert(
        'Error',
        err instanceof Error ? err.message : 'No se pudieron guardar los cambios.'
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmLeave = () => {
    confirmAction({
      title: 'Salir de la sala',
      message:
        'Tus eventos seguirán guardados en la nube y podrás volver a entrar con el código y el PIN.',
      confirmText: 'Salir',
      cancelText: 'Cancelar',
      destructive: true,
      onConfirm: async () => {
        onClose();
        await onLeaveRoom();
      },
    });
  };

  const statusText =
    realtimeStatus === 'connected'
      ? 'Sincronizado en tiempo real'
      : realtimeStatus === 'connecting'
      ? 'Conectando con Supabase...'
      : 'Sin conexión en vivo (desliza para actualizar)';

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />

        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Sala compartida</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={COLORS.darkBrown} />
            </Pressable>
          </View>

          {/* Tarjeta de código de sala */}
          <View style={styles.codeBox}>
            <Text style={styles.codeLabel}>CÓDIGO DE INVITACIÓN</Text>
            <Text style={styles.codeValue}>{session.roomCode}</Text>
            <View style={styles.codeActions}>
              <Pressable onPress={handleCopyCode} style={styles.codeActionBtn}>
                <Ionicons
                  name={copied ? 'checkmark' : 'copy-outline'}
                  size={15}
                  color={COLORS.mediumBrown}
                />
                <Text style={styles.codeActionText}>
                  {copied ? 'Copiado' : 'Copiar'}
                </Text>
              </Pressable>
              <Pressable onPress={handleShareCode} style={styles.codeActionBtn}>
                <Ionicons name="share-outline" size={15} color={COLORS.mediumBrown} />
                <Text style={styles.codeActionText}>Compartir</Text>
              </Pressable>
            </View>
          </View>

          {/* Estado Realtime */}
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    realtimeStatus === 'connected'
                      ? COLORS.mediumBrown
                      : COLORS.lightBrown,
                },
              ]}
            />
            <Text style={styles.statusText}>{statusText}</Text>
          </View>

          {/* Botón temporal de prueba de notificaciones */}
          <View style={styles.testNotifBlock}>
            <Pressable
              onPress={handleTestNotification}
              disabled={testingNotification}
              style={({ pressed }) => [
                styles.testNotifBtn,
                pressed && { backgroundColor: COLORS.softTint },
                testingNotification && { opacity: 0.65 },
              ]}
            >
              <Ionicons
                name="notifications-outline"
                size={16}
                color={COLORS.mediumBrown}
              />
              <Text style={styles.testNotifBtnText}>
                {testingNotification ? 'Enviando prueba...' : 'Probar notificación'}
              </Text>
            </Pressable>
            {testNotificationStatus ? (
              <Text style={styles.testNotifStatus}>{testNotificationStatus}</Text>
            ) : null}
          </View>

          {/* Campos editables */}
          <View style={styles.field}>
            <Text style={styles.label}>Tu nombre</Text>
            <TextInput
              value={memberName}
              onChangeText={setMemberName}
              style={styles.input}
              placeholder="Ej. Ana"
              placeholderTextColor={COLORS.lightBrown}
              maxLength={40}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Nombre del calendario</Text>
            <TextInput
              value={roomName}
              onChangeText={setRoomName}
              style={styles.input}
              placeholder="Nuestro Calendario"
              placeholderTextColor={COLORS.lightBrown}
              maxLength={50}
            />
          </View>

          <Pressable
            onPress={handleSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.saveBtn,
              pressed && { backgroundColor: COLORS.darkBrown },
            ]}
          >
            <Text style={styles.saveBtnText}>
              {saving ? 'Guardando...' : 'Guardar ajustes'}
            </Text>
          </Pressable>

          <Pressable onPress={confirmLeave} style={styles.leaveBtn}>
            <Ionicons name="log-out-outline" size={17} color={COLORS.danger} />
            <Text style={styles.leaveBtnText}>Desvincular este dispositivo</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    gap: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.sand,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.darkBrown,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.offWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBox: {
    backgroundColor: COLORS.offWhite,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.sand,
    padding: SPACING.lg,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  codeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.lightBrown,
    letterSpacing: 1.2,
  },
  codeValue: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.darkBrown,
    letterSpacing: 4,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  codeActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: 4,
  },
  codeActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.sand,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
  },
  codeActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.mediumBrown,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.full,
  },
  statusText: {
    fontSize: 12,
    color: COLORS.lightBrown,
    fontWeight: '500',
  },
  testNotifBlock: {
    gap: 4,
  },
  testNotifBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: SPACING.md,
  },
  testNotifBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.mediumBrown,
  },
  testNotifStatus: {
    fontSize: 11,
    color: COLORS.lightBrown,
    textAlign: 'center',
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.darkBrown,
  },
  input: {
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.sand,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.darkBrown,
  },
  saveBtn: {
    backgroundColor: COLORS.mediumBrown,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  saveBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 15,
  },
  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  leaveBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.danger,
  },
});
