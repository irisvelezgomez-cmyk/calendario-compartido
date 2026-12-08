import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, RADIUS, SHADOWS, SPACING } from '@/constants/theme';
import { useSession } from '@/context/SessionContext';
import { getActiveSupabaseConfig, hasEnvSupabaseConfig } from '@/lib/supabase';

type Mode = 'join' | 'create';

function generateRoomCode(): string {
  const words = ['CAFE', 'NIDO', 'LUNA', 'SOLA', 'CASA', 'AMOR', 'ALBA', 'VIDA'];
  const word = words[Math.floor(Math.random() * words.length)];
  const num = Math.floor(10 + Math.random() * 90);
  return `${word}${num}`;
}

export default function PairingScreen() {
  const router = useRouter();
  const { session, isConfigured, configureSupabase, createRoom, joinRoom } = useSession();

  const [mode, setMode] = useState<Mode>('join');
  const [memberName, setMemberName] = useState('');
  const [roomName, setRoomName] = useState('Nuestro Calendario');
  const [roomCode, setRoomCode] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Fallback opcional si el APK/IPA se compiló sin Secrets de Supabase
  const [showConfigForm, setShowConfigForm] = useState(!isConfigured);
  const [supaUrl, setSupaUrl] = useState(getActiveSupabaseConfig().url);
  const [supaKey, setSupaKey] = useState(getActiveSupabaseConfig().anonKey);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    if (session) {
      router.replace('/calendar');
    }
  }, [session, router]);

  useEffect(() => {
    if (!isConfigured) {
      setShowConfigForm(true);
    }
  }, [isConfigured]);

  const switchMode = (nextMode: Mode) => {
    Haptics.selectionAsync().catch(() => {});
    setMode(nextMode);
    setErrorMsg(null);
    if (nextMode === 'create' && !roomCode) {
      setRoomCode(generateRoomCode());
    }
  };

  const handleSaveSupabaseConfig = async () => {
    setErrorMsg(null);
    setSavingConfig(true);
    try {
      await configureSupabase(supaUrl, supaKey);
      setShowConfigForm(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al guardar la configuración.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);

    if (!isConfigured) {
      setErrorMsg('Primero configura la URL y clave pública de tu proyecto Supabase.');
      setShowConfigForm(true);
      return;
    }

    if (!memberName.trim()) {
      setErrorMsg('Escribe tu nombre (ej. Ana o Carlos).');
      return;
    }
    if (roomCode.trim().length < 4) {
      setErrorMsg('El código de sala debe tener al menos 4 caracteres.');
      return;
    }
    if (!/^\d{4,6}$/.test(pin.trim())) {
      setErrorMsg('El PIN debe contener entre 4 y 6 números.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        await createRoom({
          code: roomCode,
          pin,
          roomName,
          memberName,
        });
      } else {
        await joinRoom({
          code: roomCode,
          pin,
          memberName,
        });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.replace('/calendar');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo conectar con la sala.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Encabezado de marca */}
          <View style={styles.hero}>
            <View style={styles.logoBadge}>
              <Ionicons name="calendar-outline" size={32} color={COLORS.white} />
            </View>
            <Text style={styles.heroTitle}>Calendario Compartido</Text>
            <Text style={styles.heroSubtitle}>
              Un espacio privado y sincronizado al instante para organizar vuestros días.
            </Text>
          </View>

          {/* Tarjeta principal de vinculación */}
          <View style={styles.card}>
            {/* Selector Crear / Unirme */}
            <View style={styles.segmented}>
              <Pressable
                onPress={() => switchMode('join')}
                style={[styles.segmentBtn, mode === 'join' && styles.segmentBtnActive]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    mode === 'join' && styles.segmentTextActive,
                  ]}
                >
                  Unirme a sala
                </Text>
              </Pressable>
              <Pressable
                onPress={() => switchMode('create')}
                style={[styles.segmentBtn, mode === 'create' && styles.segmentBtnActive]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    mode === 'create' && styles.segmentTextActive,
                  ]}
                >
                  Crear sala nueva
                </Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={COLORS.danger} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Tu nombre */}
            <View style={styles.field}>
              <Text style={styles.label}>Tu nombre</Text>
              <TextInput
                value={memberName}
                onChangeText={setMemberName}
                placeholder="Ej. Laura"
                placeholderTextColor={COLORS.lightBrown}
                style={styles.input}
                maxLength={40}
                autoCapitalize="words"
              />
            </View>

            {/* Nombre del calendario solo al crear */}
            {mode === 'create' && (
              <View style={styles.field}>
                <Text style={styles.label}>Nombre del calendario</Text>
                <TextInput
                  value={roomName}
                  onChangeText={setRoomName}
                  placeholder="Nuestro Calendario"
                  placeholderTextColor={COLORS.lightBrown}
                  style={styles.input}
                  maxLength={50}
                />
              </View>
            )}

            {/* Código de sala */}
            <View style={styles.field}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Código de sala</Text>
                {mode === 'create' && (
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRoomCode(generateRoomCode());
                    }}
                    hitSlop={8}
                  >
                    <Text style={styles.generateLink}>Generar otro</Text>
                  </Pressable>
                )}
              </View>
              <TextInput
                value={roomCode}
                onChangeText={(txt) => setRoomCode(txt.toUpperCase().replace(/\s+/g, ''))}
                placeholder={mode === 'create' ? 'Ej. CASA26' : 'Código compartido'}
                placeholderTextColor={COLORS.lightBrown}
                style={[styles.input, styles.codeInput]}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={16}
              />
            </View>

            {/* PIN secreto */}
            <View style={styles.field}>
              <Text style={styles.label}>PIN de pareja (4 a 6 dígitos)</Text>
              <TextInput
                value={pin}
                onChangeText={(txt) => setPin(txt.replace(/[^0-9]/g, ''))}
                placeholder="••••"
                placeholderTextColor={COLORS.lightBrown}
                style={[styles.input, styles.codeInput]}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
              />
            </View>

            {/* Botón principal */}
            <Pressable
              onPress={handleSubmit}
              disabled={submitting}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
                submitting && styles.disabledButton,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Ionicons
                    name={mode === 'create' ? 'sparkles-outline' : 'heart-outline'}
                    size={18}
                    color={COLORS.white}
                  />
                  <Text style={styles.primaryButtonText}>
                    {mode === 'create' ? 'Crear y entrar' : 'Vincular dispositivo'}
                  </Text>
                </>
              )}
            </Pressable>
          </View>

          {/* Configuración de Supabase (visible si no viene en .env / Secrets) */}
          {!hasEnvSupabaseConfig() && (
            <View style={styles.configCard}>
              <Pressable
                onPress={() => setShowConfigForm((v) => !v)}
                style={styles.configHeader}
              >
                <View style={styles.configTitleRow}>
                  <Ionicons
                    name={isConfigured ? 'cloud-done-outline' : 'cloud-offline-outline'}
                    size={18}
                    color={COLORS.mediumBrown}
                  />
                  <Text style={styles.configTitle}>
                    {isConfigured ? 'Conexión Supabase configurada' : 'Conectar con Supabase'}
                  </Text>
                </View>
                <Ionicons
                  name={showConfigForm ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={COLORS.lightBrown}
                />
              </Pressable>

              {showConfigForm && (
                <View style={styles.configBody}>
                  <Text style={styles.configHint}>
                    Introduce las credenciales de tu proyecto Supabase si no las añadiste
                    en `.env` o GitHub Secrets.
                  </Text>
                  <TextInput
                    value={supaUrl}
                    onChangeText={setSupaUrl}
                    placeholder="https://xxxxx.supabase.co"
                    placeholderTextColor={COLORS.lightBrown}
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TextInput
                    value={supaKey}
                    onChangeText={setSupaKey}
                    placeholder="Anon / Publishable Key"
                    placeholderTextColor={COLORS.lightBrown}
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Pressable
                    onPress={handleSaveSupabaseConfig}
                    disabled={savingConfig}
                    style={styles.secondaryButton}
                  >
                    <Text style={styles.secondaryButtonText}>
                      {savingConfig ? 'Guardando...' : 'Guardar conexión'}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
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
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xxl,
    gap: SPACING.xl,
  },
  hero: {
    alignItems: 'center',
    gap: SPACING.sm,
  },
  logoBadge: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.mediumBrown,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
    ...SHADOWS.card,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.darkBrown,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontSize: 14,
    color: COLORS.lightBrown,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.sand,
    padding: SPACING.xl,
    gap: SPACING.lg,
    ...SHADOWS.card,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: COLORS.offWhite,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.sand,
    padding: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.mediumBrown,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.lightBrown,
  },
  segmentTextActive: {
    color: COLORS.white,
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
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.darkBrown,
  },
  generateLink: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.mediumBrown,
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
  codeInput: {
    fontWeight: '700',
    letterSpacing: 2,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.mediumBrown,
    borderRadius: RADIUS.md,
    paddingVertical: 15,
    marginTop: 4,
  },
  primaryButtonPressed: {
    backgroundColor: COLORS.darkBrown,
  },
  disabledButton: {
    opacity: 0.6,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.white,
  },
  configCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.sand,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  configHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  configTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  configTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.darkBrown,
  },
  configBody: {
    gap: SPACING.sm,
    marginTop: 4,
  },
  configHint: {
    fontSize: 12,
    color: COLORS.lightBrown,
    lineHeight: 17,
  },
  secondaryButton: {
    backgroundColor: COLORS.offWhite,
    borderWidth: 1,
    borderColor: COLORS.mediumBrown,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  secondaryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.mediumBrown,
  },
});
