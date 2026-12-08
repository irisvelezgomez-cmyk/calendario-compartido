import { Platform, type ViewStyle } from 'react-native';

export const COLORS = {
  // Fondos principales y tarjetas (obligatorios)
  white: '#FFFFFF',
  offWhite: '#FAF8F5',

  // Tonos marrones cálidos y elegantes (obligatorios)
  darkBrown: '#3E2723',
  mediumBrown: '#6D4C41',
  lightBrown: '#A1887F',
  sand: '#D7CCC8',

  // Variaciones sutiles derivadas de la misma paleta cálida
  softTint: '#F4EFEA',
  partnerAccent: '#8D6E63',
  danger: '#A64B3C',
  dangerSoft: '#FBF0EE',
  overlay: 'rgba(62, 39, 35, 0.42)',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const RADIUS = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  full: 999,
} as const;

export const SHADOWS: Record<'card' | 'fab' | 'soft', ViewStyle> = {
  soft: Platform.select({
    ios: {
      shadowColor: '#3E2723',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
    },
    android: {
      elevation: 2,
    },
    default: {},
  }) as ViewStyle,
  card: Platform.select({
    ios: {
      shadowColor: '#3E2723',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.07,
      shadowRadius: 16,
    },
    android: {
      elevation: 3,
    },
    default: {},
  }) as ViewStyle,
  fab: Platform.select({
    ios: {
      shadowColor: '#3E2723',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.24,
      shadowRadius: 14,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }) as ViewStyle,
};
