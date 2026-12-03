// Daily check-in reminder.
// a local notification scheduled on the phone (expo-notifications), no server needed.
// works on Android and iOS, not on web.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { logWarn } from '../utils/logger';

const REMINDER_ID = 'pulsecorp-daily-checkin';
const CHANNEL_ID = 'daily-reminders';

// "12:30 PM" -> { hour: 12, minute: 30 }, or null if the format is wrong
export function parseReminderTime(label) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(label || '').trim());
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  const minute = Number(match[2]);
  if (match[3].toUpperCase() === 'PM') hour += 12;
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

let handlerInstalled = false;
function installForegroundHandler() {
  if (handlerInstalled || typeof Notifications.setNotificationHandler !== 'function') return;
  handlerInstalled = true;
  // show it even when the app is open
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

// schedule or cancel the reminder based on settings.
// returns { status: 'scheduled' | 'cancelled' | 'permission_denied' | 'unsupported' | 'error' }
export async function syncDailyReminder({ enabled, timeLabel, askPermission = false }) {
  if (Platform.OS === 'web' || typeof Notifications.scheduleNotificationAsync !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
    if (!enabled) return { status: 'cancelled' };

    const time = parseReminderTime(timeLabel);
    if (!time) return { status: 'error', message: `Unknown reminder time "${timeLabel}".` };

    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && askPermission && perm.canAskAgain !== false) {
      perm = await Notifications.requestPermissionsAsync();
    }
    if (!perm.granted) return { status: 'permission_denied' };

    installForegroundHandler();
    if (Platform.OS === 'android' && typeof Notifications.setNotificationChannelAsync === 'function') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Daily check-in reminders',
        importance: Notifications.AndroidImportance?.DEFAULT ?? 3,
      });
    }

    await Notifications.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: {
        title: 'Time for a quick wellness check-in',
        body: 'A glass of water, a 2-minute breathing pause or a short walk all count.',
        data: { targetTab: 'calm' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: time.hour,
        minute: time.minute,
        channelId: CHANNEL_ID,
      },
    });
    return { status: 'scheduled', ...time };
  } catch (err) {
    logWarn('reminders', err);
    return { status: 'error', message: err?.message };
  }
}
