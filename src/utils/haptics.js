import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { logWarn } from './logger';
// vibration feedback. does nothing on web or phones without it
export async function triggerHapticImpact(style = Haptics.ImpactFeedbackStyle.Light) {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await Haptics.impactAsync(style);
  } catch (err) {
    logWarn('haptics', err);
  }
}

export async function triggerHapticSelection() {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await Haptics.selectionAsync();
  } catch (err) {
    logWarn('haptics', err);
  }
}

export async function triggerHapticNotification(type = Haptics.NotificationFeedbackType.Success) {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await Haptics.notificationAsync(type);
  } catch (err) {
    logWarn('haptics', err);
  }
}
