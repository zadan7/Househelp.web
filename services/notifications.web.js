import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { firebase } from '../pages/firebase';

const messagingSupported = async () =>
  typeof window !== 'undefined' && 'Notification' in window && isSupported();

export async function registerForUserPushTokens() {
  try {
    if (!(await messagingSupported())) {
      console.warn('Web push disabled: this browser/page does not support Firebase messaging (needs https, service workers, and on iPhone an installed home-screen app).');
      return {};
    }
    const permission = Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
    const vapidKey = process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY;
    if (!vapidKey) console.warn('Web push disabled: EXPO_PUBLIC_FIREBASE_VAPID_KEY is not set in this build.');
    if (permission !== 'granted') console.warn('Web push disabled: notification permission is', permission);
    if (permission !== 'granted' || !vapidKey) return {};

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const webPushToken = await getToken(getMessaging(firebase.app()), {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    return webPushToken ? { webPushToken } : {};
  } catch (e) {
    console.warn('Web push token failed:', e?.code || e?.message);
    return {};
  }
}

export async function listenForMessages(callback) {
  try {
    if (!(await messagingSupported())) return () => {};
    return onMessage(getMessaging(firebase.app()), callback);
  } catch (e) {
    return () => {};
  }
}
export const showForegroundNotification = () => {};
