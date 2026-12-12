import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Image, Alert, TouchableOpacity, Pressable, StyleSheet } from 'react-native';
import { store } from '../store';
import { Ionicons } from '@expo/vector-icons';
import { Screen, Card, Field, Button } from '../component/ui';
import { colors, space, radius, type, shadow } from '../component/theme';
import { firestore } from './firebase';
import { db } from './firebase';
import {
  signInWithEmail, createEmailAccount, signInWithGoogle, signOut, currentUid,
  authErrorMessage, isGoogleConfigured,
} from '../services/auth';
import { isAdminEmail } from '../services/admin';
import { registerForUserPushTokens } from '../services/notifications';
import logo from '../assets/Househelp.png';
// import Footer from '../component/Footer';
import { Footer } from '../component/Footer';

// Looks up accounts for ONE email instead of downloading every user in the database.
// Firestore cannot search case-insensitively, so this tries the email as typed, lowercased,
// and with a capital first letter (what phone keyboards often produced for older accounts).
// Accounts stored with other capitalisation need a one-time migration that lowercases the
// stored `email` field; new signups are already saved in lowercase.
async function findProfiles(collection, typedEmail, uid) {
  const lower = typedEmail.toLowerCase();
  const capitalised = lower.charAt(0).toUpperCase() + lower.slice(1);
  const variants = Array.from(new Set([typedEmail, lower, capitalised]));
  const found = [];
  for (const v of variants) {
    const snap = await db.collection(collection).where('email', '==', v).get();
    snap.docs.forEach((d) => found.push({ id: d.id, ...d.data() }));
  }
  // Fallback: the profile may store the email differently (case, spaces) but carry the same auth uid.
  if (!found.length && uid) {
    const snap = await db.collection(collection).where('uid', '==', uid).get();
    snap.docs.forEach((d) => found.push({ id: d.id, ...d.data() }));
  }
  return found;
}

// Accounts created before Firebase Auth have the password stored in Firestore.
// They can still log in once; we then move them to Firebase Auth and delete the stored password.
const legacyMatch = async (collection, typedEmail, password) =>
  (await findProfiles(collection, typedEmail)).find((u) => u.password && u.password === password) || null;

async function migrateLegacy(matches, typedEmail, password) {
  try {
    const fbUser = await createEmailAccount(typedEmail, password);
    await Promise.all(
      matches.map(({ collection, user }) =>
        db.collection(collection).doc(user.id).update({
          uid: fbUser.uid,
          password: firestore.FieldValue.delete(),
        })
      )
    );
    matches.forEach(({ user }) => { delete user.password; user.uid = fbUser.uid; });
  } catch (e) {
    // Not fatal: the user is still let in this time and migration is retried at next login.
    console.log('Password migration skipped:', e?.code || e?.message);
  }
}

function Login({ navigation }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rememberFor30Days, setRememberFor30Days] = useState(false);
  const [notificationTokens, setNotificationTokens] = useState({});

  // Browsers only show the "Allow notifications" prompt reliably (and Safari only at all) when it
  // is triggered by a tap, so it is requested again from the Log in button as well as on load.
  const tokensRef = useRef(null);
  useEffect(() => {
    tokensRef.current = registerForUserPushTokens().then((t) => { setNotificationTokens(t); return t; });
  }, []);

  const enter = async (role, user) => {
    setLoading(true);
    try {
      const isClient = role === 'client';
      const { password: _legacyPassword, ...safeUser } = user;
      const userData = { ...safeUser, id: user.id };

      // Only overwrite saved push tokens when we actually have new ones.
      const fresh = (await tokensRef.current?.catch(() => null)) || {};
      const tokens = { ...notificationTokens, ...fresh };
      // Each device type keeps its own field: webPushToken (browser), fcmtoken (native FCM),
      // expotoken (Expo). Clear a junk expotoken (e.g. "browser-notifications-enabled") left by
      // older versions; leave the other fields alone so a user's other devices keep working.
      if (!tokens.expotoken && user.expotoken && !/^Expo(nent)?PushToken\[.+\]$/.test(String(user.expotoken))) {
        tokens.expotoken = null;
        userData.expotoken = null;
      }
      const uid = currentUid();
      if (uid && user.uid !== uid) {
        tokens.uid = uid;
        userData.uid = uid;
      }

      await Promise.all([
        store.login(role, userData, { rememberForDays: rememberFor30Days ? 30 : 1 }),
        Object.keys(tokens).length
          ? db.collection(isClient ? 'clients' : 'househelps').doc(user.id).update(tokens)
          : Promise.resolve(),
      ]);

      navigation.reset({
        index: 0,
        routes: [
          isClient
            ? { name: 'cdashboard', params: { clientdata: userData } }
            : { name: 'hdashboard', params: { househelpdata: userData } },
        ],
      });
    } catch (e) {
      Alert.alert('Login error', 'We could not finish signing you in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async () => {
    // Must be the first thing in the tap handler so the browser counts it as a user gesture.
    tokensRef.current = registerForUserPushTokens().then((t) => { setNotificationTokens(t); return t; });
    const typed = email.trim();
    if (!typed || !password) {
      setError('Enter your email and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      let hh = null;
      let cl = null;
      try {
        const fbUser = await signInWithEmail(typed, password);
        // The owner's account goes straight to the admin page.
        if (isAdminEmail(fbUser?.email)) {
          navigation.reset({ index: 0, routes: [{ name: 'admin' }] });
          return;
        }
        [hh, cl] = await Promise.all([
          findProfiles('househelps', typed, fbUser?.uid).then((l) => l[0] || null),
          findProfiles('clients', typed, fbUser?.uid).then((l) => l[0] || null),
        ]);
        if (!hh && !cl) {
          await signOut();
          setError('No Househelp profile is linked to this email.');
          return;
        }
      } catch (authErr) {
        if (authErr?.code === 'auth/network-request-failed') throw authErr;
        // Not a Firebase Auth user (yet): check the old Firestore password, then migrate.
        [hh, cl] = await Promise.all([
          legacyMatch('househelps', typed, password),
          legacyMatch('clients', typed, password),
        ]);
        if (!hh && !cl) {
          setError('Incorrect email or password.');
          return;
        }
        await migrateLegacy(
          [hh && { collection: 'househelps', user: hh }, cl && { collection: 'clients', user: cl }].filter(Boolean),
          typed,
          password
        );
      }
      await chooseAndEnter(hh, cl);
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const chooseAndEnter = async (hh, cl) => {
    if (hh && cl) {
      setLoading(false);
      Alert.alert('Which account?', 'This email has both a client and a househelp account.', [
        { text: 'Client', onPress: () => enter('client', cl) },
        { text: 'Househelp', onPress: () => enter('househelp', hh) },
      ]);
    } else if (cl) {
      await enter('client', cl);
    } else if (hh) {
      await enter('househelp', hh);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      const result = await signInWithGoogle();
      if (!result) return; // user closed the Google picker
      const { email: gEmail } = result.profile;
      const [hh, cl] = await Promise.all([
        findProfiles('househelps', gEmail).then((l) => l[0] || null),
        findProfiles('clients', gEmail).then((l) => l[0] || null),
      ]);
      if (!hh && !cl) {
        await signOut();
        Alert.alert('No account yet', `There is no Househelp account for ${gEmail}. Create one with Google?`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign up', onPress: () => navigation.navigate('Signup') },
        ]);
        return;
      }
      await chooseAndEnter(hh, cl);
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      {navigation.canGoBack() ? (
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
      ) : null}

      <View style={styles.hero}>
        <View style={styles.logoWrap}>
          <Image source={logo} style={styles.logo} resizeMode="contain" />
        </View>
        <Text style={styles.title}>Welcome back</Text>
        <Text style={styles.sub}>Log in to continue to Househelp.</Text>
      </View>

      <Card>
        <Field
          label="Email"
          value={email}
          onChangeText={(t) => { setEmail(t); setError(''); }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          placeholder="you@example.com"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={(t) => { setPassword(t); setError(''); }}
          secure
          autoCapitalize="none"
          editable={!loading}
          onSubmitEditing={handleLogin}
        />
        <Pressable
          style={styles.rememberRow}
          onPress={() => setRememberFor30Days((remember) => !remember)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: rememberFor30Days }}
          disabled={loading}
        >
          <View style={[styles.rememberBox, rememberFor30Days && styles.rememberBoxOn]}>
            {rememberFor30Days ? <Ionicons name="checkmark" size={15} color={colors.white} /> : null}
          </View>
          <Text style={styles.rememberText}>Keep me signed in for 30 days</Text>
        </Pressable>
        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        <Button title="Log in" onPress={handleLogin} loading={loading} />
        {isGoogleConfigured() ? (
          <Button title="Continue with Google" variant="secondary" onPress={handleGoogle} disabled={loading} />
        ) : null}
      </Card>

      <TouchableOpacity onPress={() => navigation.navigate('Signup')} style={styles.linkRow}>
        <Text style={{ color: colors.muted }}>
          New to Househelp? <Text style={styles.link}>Create an account</Text>
        </Text>
      </TouchableOpacity>

      
      <Footer/>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  hero: { alignItems: 'center', paddingVertical: space.xl },
  logoWrap: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  logo: { width: 64, height: 64 },
  title: { ...type.h1, marginTop: space.lg },
  sub: { color: colors.muted, marginTop: space.xs },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  rememberBox: { width: 20, height: 20, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  rememberBoxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  rememberText: { color: colors.text, fontSize: 13 },
  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md,
    borderRadius: radius.md, backgroundColor: colors.dangerSoft,
  },
  errorText: { color: colors.danger, flex: 1, fontSize: 13 },
  linkRow: { alignSelf: 'center', padding: space.lg },
  link: { color: colors.primary, fontWeight: '700' },
});

export { Login };
