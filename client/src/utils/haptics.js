import { Vibration } from 'react-native';
import * as ExpoHaptics from 'expo-haptics';

export const ImpactFeedbackStyle = ExpoHaptics?.ImpactFeedbackStyle || {
  Light: 'light',
  Medium: 'medium',
  Heavy: 'heavy',
};

export const NotificationFeedbackType = ExpoHaptics?.NotificationFeedbackType || {
  Success: 'success',
  Warning: 'warning',
  Error: 'error',
};

export const impactAsync = async (style = ImpactFeedbackStyle.Medium) => {
  try {
    if (ExpoHaptics && typeof ExpoHaptics.impactAsync === 'function') {
      await ExpoHaptics.impactAsync(style).catch(() => {});
    } else {
      Vibration.vibrate(15);
    }
  } catch (e) {
    // Safe fallback
  }
};

export const notificationAsync = async (type = NotificationFeedbackType.Success) => {
  try {
    if (ExpoHaptics && typeof ExpoHaptics.notificationAsync === 'function') {
      await ExpoHaptics.notificationAsync(type).catch(() => {});
    } else {
      Vibration.vibrate(20);
    }
  } catch (e) {
    // Safe fallback
  }
};

export const selectionAsync = async () => {
  try {
    if (ExpoHaptics && typeof ExpoHaptics.selectionAsync === 'function') {
      await ExpoHaptics.selectionAsync().catch(() => {});
    } else {
      Vibration.vibrate(10);
    }
  } catch (e) {
    // Safe fallback
  }
};

export default {
  ImpactFeedbackStyle,
  NotificationFeedbackType,
  impactAsync,
  notificationAsync,
  selectionAsync,
};
