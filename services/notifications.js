import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import messaging from '@react-native-firebase/messaging';

export async function registerForUserPushTokens() {
  const tokens = {};
  try {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') console.warn('Expo push disabled: notification permission is', status);
    if (status === 'granted') {
      const projectId = Constants?.expoConfig?.extra?.eas?.projectId;
      const response = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
      tokens.expotoken = response.data;
    }
  } catch (e) {
    console.warn('Expo push token failed:', e?.code || e?.message);
  }

  try {
    const status = await messaging().requestPermission();
    const enabled = status === messaging.AuthorizationStatus.AUTHORIZED ||
      status === messaging.AuthorizationStatus.PROVISIONAL;
    if (enabled) tokens.fcmtoken = await messaging().getToken();
    else console.warn('FCM disabled: permission status is', status);
  } catch (e) {
    console.warn('FCM token failed:', e?.code || e?.message);
  }

  return tokens;
}

// Show alerts/sounds while the app is open (otherwise iOS/Android hide them in the foreground).
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// Returns a Promise of the unsubscribe function, same as the web version, so App.js can treat both alike.
export const listenForMessages = async (callback) => {
  try {
    return messaging().onMessage(callback);
  } catch (e) {
    return () => {};
  }
};

// FCM does not display messages that arrive while the app is open, so show them locally.
export const showForegroundNotification = async (remoteMessage) => {
  try {
    const { title, body } = remoteMessage?.notification || {};
    await Notifications.scheduleNotificationAsync({
      content: { title: title || 'Notification', body: body || 'New message received', data: remoteMessage?.data || {} },
      trigger: null,
    });
  } catch (e) {}
};
