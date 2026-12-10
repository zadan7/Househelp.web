import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import messaging from '@react-native-firebase/messaging';

export async function registerForUserPushTokens() {
  const tokens = {};
  try {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status === 'granted') {
      const projectId = Constants?.expoConfig?.extra?.eas?.projectId;
      const response = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
      tokens.expotoken = response.data;
    }
  } catch (e) {}

  try {
    const status = await messaging().requestPermission();
    const enabled = status === messaging.AuthorizationStatus.AUTHORIZED ||
      status === messaging.AuthorizationStatus.PROVISIONAL;
    if (enabled) tokens.fcmtoken = await messaging().getToken();
  } catch (e) {}

  return tokens;
}

export const listenForMessages = (callback) => messaging().onMessage(callback);
