import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { Hmenu } from '../../component/Menu';
import { Header2 } from '../../component/Header';
import BankPicker from '../../component/Banks';
import { Card, Field, Button, ErrorText } from '../../component/ui';
import { colors, space, radius, type } from '../../component/theme';
import { useUser, useIsHydrated, useActions } from '../../store';
import { db } from '../../pages/firebase';

const Hsettings = ({ navigation }) => {
  const user = useUser();
  const loaded = useIsHydrated();
  const { updateUser } = useActions();

  const [location, setLocation] = useState(null);
  const [locStatus, setLocStatus] = useState('idle'); // idle | loading | ok | denied
  const [accountnumber, setAccountnumber] = useState('');
  const [bankcode, setBankcode] = useState('');
  const [errors, setErrors] = useState({});
  const [savingLoc, setSavingLoc] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Seed the forms once from the saved househelp.
  useEffect(() => {
    if (!user) return;
    setLocation((prev) => prev || (user.location && user.location.latitude != null ? user.location : null));
    setAccountnumber((prev) => prev || (user.accountnumber ? String(user.accountnumber) : ''));
    setBankcode((prev) => prev || (user.bankcode ? String(user.bankcode) : ''));
  }, [user]);

  const savedLoc = user?.location && user.location.latitude != null ? user.location : null;
  const locChanged = location && (!savedLoc || location.latitude !== savedLoc.latitude || location.longitude !== savedLoc.longitude);

  const fetchLocation = async () => {
    setLocStatus('loading');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setLocStatus('denied'); return; }
      const pos = await Location.getCurrentPositionAsync({});
      const c = pos.coords;
      setLocation({ latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy ?? null });
      setLocStatus('ok');
    } catch (e) {
      setLocStatus('denied');
    }
  };

  const persist = async (patch) => {
    if (!user?.id) throw new Error('no-user');
    await db.collection('househelps').doc(user.id).update(patch);
    await updateUser(patch);
  };

  const saveLocation = async () => {
    if (!location) return;
    setSavingLoc(true);
    try {
      await persist({ location });
      Alert.alert('Saved', 'Your location has been updated.');
    } catch (e) {
      Alert.alert('Error', 'Could not save your location. Check your connection and try again.');
    } finally {
      setSavingLoc(false);
    }
  };

  const saveBank = async () => {
    const e = {};
    if (!/^\d{10}$/.test(accountnumber.trim())) e.accountnumber = 'Enter your 10-digit account number.';
    if (!bankcode) e.bankcode = 'Select your bank.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSavingBank(true);
    try {
      await persist({ accountnumber: accountnumber.trim(), bankcode });
      Alert.alert('Saved', 'Your bank details have been updated.');
    } catch (err) {
      Alert.alert('Error', 'Could not save your bank details. Check your connection and try again.');
    } finally {
      setSavingBank(false);
    }
  };

  return (
    <View style={styles.root}>
      <Header2 />
      {!loaded ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: space.xxl }} />
      ) : !user ? (
        <Text style={styles.empty}>We could not load your account. Please log in again.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={[type.h1, { marginBottom: space.lg }]}>Settings</Text>

          <Card title="Location" icon="locate-outline">
            <Text style={styles.hint}>
              {savedLoc ? 'Your location is used to match you with nearby jobs.' : 'No location saved yet. Add it to see nearby jobs.'}
            </Text>
            <Field
              label="Current location"
              value={location ? `Lat: ${Number(location.latitude).toFixed(5)}, Lon: ${Number(location.longitude).toFixed(5)}` : ''}
              placeholder="Not set"
              editable={false}
            />
            {locStatus === 'denied' ? (
              <View style={styles.row}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.denied}>Location permission is off. Allow it in your device settings and try again.</Text>
              </View>
            ) : null}
            <TouchableOpacity style={styles.action} onPress={fetchLocation} disabled={locStatus === 'loading'} activeOpacity={0.85}>
              {locStatus === 'loading' ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="locate" size={22} color={colors.primary} />}
              <Text style={styles.actionText}>{location ? 'Update to my current location' : 'Use my current location'}</Text>
            </TouchableOpacity>
            <Button title="Save location" onPress={saveLocation} loading={savingLoc} disabled={!locChanged} />
          </Card>

          <Card title="Bank details" icon="wallet-outline">
            <Text style={styles.hint}>Your pay is sent to this account, so double-check the details.</Text>
            <Field
              label="Account number"
              value={accountnumber}
              onChangeText={(t) => { setAccountnumber(t.replace(/\D/g, '')); setErrors((x) => ({ ...x, accountnumber: undefined })); }}
              error={errors.accountnumber}
              keyboardType="number-pad"
              maxLength={10}
            />
            {/* Wait for the saved user so the picker starts on the saved bank. */}
            <BankPicker
              initialValue={user.bankcode}
              onBankSelect={(v) => { setBankcode(v); setErrors((x) => ({ ...x, bankcode: undefined })); }}
            />
            <ErrorText>{errors.bankcode}</ErrorText>
            <Button title="Save bank details" onPress={saveBank} loading={savingBank} />
          </Card>
        </ScrollView>
      )}
      <Hmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 110 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: space.xxl },
  hint: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  denied: { flex: 1, color: colors.danger, fontSize: 13 },
  action: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52,
    paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.primarySoft,
  },
  actionText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
});

export { Hsettings };
