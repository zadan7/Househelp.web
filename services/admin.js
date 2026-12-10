import { auth } from '../pages/firebase';

// The owner's account. The PASSWORD is not in the app: this admin is a normal Firebase
// Authentication user, so create it in Firebase console > Authentication > Users.
export const ADMIN_EMAIL = 'househelporg@gmail.com';

export const isAdminEmail = (email) => String(email || '').trim().toLowerCase() === ADMIN_EMAIL;
export const isAdminUser = (user = auth.currentUser) => isAdminEmail(user?.email);
