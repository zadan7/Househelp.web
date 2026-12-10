import * as Location from 'expo-location';
import { auth, db } from '../pages/firebase';
import { store } from '../store';
import { registerForUserPushTokens } from './notifications';

/**
 * Creates a guest client session so someone can order without registering.
 * The guest is saved exactly like a normal client ('clientdata' + a clients/ document),
 * so every client screen (map, arriving, job, payment, history) works unchanged.
 * Later they can create a full account from the sign-up screen.
 */
export const startGuestSession = async ({ name, phone, email, address, state, lga, apartment }) => {
  // Anonymous sign-in gives a real Firebase uid (enable Anonymous in Firebase Authentication).
  let uid = null;
  try {
    uid = auth.currentUser?.uid || (await auth.signInAnonymously()).user.uid;
  } catch (e) {}

  // Location lets the map show nearby househelps. Not fatal if the guest declines.
  let location = null;
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') location = (await Location.getCurrentPositionAsync({})).coords;
  } catch (e) {}

  const notificationTokens = await registerForUserPushTokens();

  const [firstname, ...rest] = name.trim().split(/\s+/);
  const user = {
    id: `guest_${uid || Date.now()}`,
    uid,
    isGuest: true,
    firstname,
    lastname: rest.join(' '),
    email: email.trim().toLowerCase(),
    phone: phone.trim(),
    address: address.trim(),
    state: state || '',
    lga: lga || '',
    apartmentsize: apartment || '',
    location,
    ...notificationTokens,
    createdAt: new Date().toISOString(),
  };

  // Saved for the notification/job screens that look the client up by id (best effort).
  await db.collection('clients').doc(user.id).set(user).catch(() => {});
  await store.login('client', user);
  return user;
};
