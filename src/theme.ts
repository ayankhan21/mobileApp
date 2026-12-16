import { Dimensions, Platform, StatusBar } from 'react-native';

export const colors = {
  bg: '#F4F5F7',
  card: '#FFFFFF',
  text: '#111827',
  textMuted: '#6B7280',
  textFaint: '#9CA3AF',
  border: '#E5E7EB',
  primary: '#4F46E5',
  primarySoft: '#EEF2FF',
  like: '#059669',
  likeSoft: '#D1FAE5',
  dislike: '#DC2626',
  dislikeSoft: '#FEE2E2',
  danger: '#DC2626',
  white: '#FFFFFF',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

// No safe-area library in this project: approximate insets with platform constants.
const { height, width } = Dimensions.get('window');
const iosHasNotch = Platform.OS === 'ios' && Math.max(height, width) >= 812;

export const insets = {
  top: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : iosHasNotch ? 50 : 20,
  bottom: Platform.OS === 'ios' ? (iosHasNotch ? 24 : 0) : 12,
};

export const shadow = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  default: { elevation: 1 },
});
