import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { adjustChores, helpersNeeded } from '../../../services/pricing';
import { postPartimeRequest } from '../../../services/requests';
import { QUICK_TASKS, MIN_CUSTOM_PRICE, WHEN_OPTIONS } from '../../../services/catalog';
import { Screen, ScreenHeader, Button, Field, Card } from '../../../component/ui';
import { colors, space, radius, type, shadow } from '../../../component/theme';

const CHORES = [
  { id: 1, chore: 'Clean Living Room', price: 800 },
  { id: 2, chore: 'Wash Bathroom', price: 800 },
  { id: 3, chore: 'Clean Personal Room', price: 700 },
  { id: 4, chore: 'Clean Kitchen', price: 800 },
  { id: 5, chore: 'Wash Dishes', price: 1000 },
  { id: 6, chore: 'Wash Car', price: 2000 },
  { id: 7, chore: 'Wash Clothes', price: 3000 },
];

function SelectChores({ navigation, route }) {
  const quick = route?.params?.mode === 'quick';
  const [selected, setSelected] = useState([]);
  const [extra, setExtra] = useState([]); // tasks the client added themselves
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [when, setWhen] = useState('Now');
  const [whenText, setWhenText] = useState('');
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState(null);
  const [apartment, setApartment] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const data = await AsyncStorage.getItem('clientdata');
        if (data) setUser(JSON.parse(data));
        // Quick tasks do not depend on the size of the home.
        if (!quick) {
          const a = await AsyncStorage.getItem('apartmenttype');
          if (a) setApartment(a);
        }
      } catch (e) {}
    })();
  }, [quick]);

  const base = quick ? QUICK_TASKS : CHORES;
  // Logged-in clients: prices reflect their region and home size. Guests give their location
  // on the next screen, so they see base prices here and the final total there.
  const ctx = useMemo(() => ({ state: user?.state, lga: user?.lga, apartment: apartment || user?.apartmentsize }), [user, apartment]);
  const chores = useMemo(() => [...(user ? adjustChores(base, ctx) : base), ...extra], [user, ctx, base, extra]);
  const team = quick ? 1 : helpersNeeded(apartment || user?.apartmentsize, selected.length);
  const total = useMemo(() => selected.reduce((s, c) => s + c.price, 0), [selected]);
  const startDate = when === 'Pick a time' ? whenText.trim() : when;

  const toggle = (chore) =>
    setSelected((prev) => (prev.some((c) => c.id === chore.id) ? prev.filter((c) => c.id !== chore.id) : [...prev, chore]));
  // If the loaded user changes the prices after chores were ticked, keep the totals in sync.
  useEffect(() => {
    setSelected((prev) => prev.map((p) => chores.find((c) => c.id === p.id) || p));
  }, [chores]);

  const addCustom = () => {
    const price = parseInt(customPrice, 10);
    if (!customName.trim()) return Alert.alert('Add a task', 'Describe the task first.');
    if (isNaN(price) || price < MIN_CUSTOM_PRICE) {
      return Alert.alert('Price too low', `The lowest price for a task is ₦${MIN_CUSTOM_PRICE}.`);
    }
    const task = { id: Date.now(), chore: customName.trim(), price, custom: true };
    setExtra((p) => [...p, task]);
    setSelected((p) => [...p, task]);
    setCustomName('');
    setCustomPrice('');
  };

  const submit = async () => {
    if (selected.length === 0) return Alert.alert('Select tasks', 'Please select at least one task.');
    if (when === 'Pick a time' && !whenText.trim()) {
      return Alert.alert('When?', 'Tell us the day and time you need the househelp.');
    }
    if (!user) {
      // Guests can order without an account: collect contact details, then submit.
      return navigation.navigate('Partdetails', {
        chores: selected, total, apartment: quick ? '' : apartment, mode: quick ? 'quick' : '', startDate,
      });
    }
    setLoading(true);
    try {
      const requestData = await postPartimeRequest(user, selected, apartment, { startDate, mode: quick ? 'quick' : '' });
      navigation.reset({
        index: 1,
        routes: [{ name: 'cdashboard' }, { name: 'cmappage', params: { clientId: user.id, jobId: requestData.id } }],
      });
    } catch (e) {
      Alert.alert('Error', 'Failed to submit request. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader
        title={quick ? 'Quick tasks' : 'Select chores'}
        subtitle={quick ? 'Tap the tasks you need, or add your own.' : apartment ? `${apartment} · tap the chores you need` : 'Tap the chores you need'}
        onBack={() => navigation.goBack()}
        step={quick ? undefined : 2}
        totalSteps={quick ? undefined : 2}
      />
      {chores.map((c) => {
        const on = selected.some((x) => x.id === c.id);
        return (
          <TouchableOpacity key={c.id} style={[styles.row, on && styles.rowOn]} activeOpacity={0.85} onPress={() => toggle(c)}>
            <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? colors.primary : colors.muted} />
            <Text style={styles.label}>{c.chore}</Text>
            <Text style={styles.price}>₦{c.price}</Text>
          </TouchableOpacity>
        );
      })}

      <Card title="Add your own task" icon="add-circle-outline">
        <Field label="What do you need done?" placeholder="e.g. Buy provisions from the market" value={customName} onChangeText={setCustomName} />
        <Field label={`Your price (₦${MIN_CUSTOM_PRICE} or more)`} placeholder="500" value={customPrice} onChangeText={setCustomPrice} keyboardType="number-pad" />
        <Button title="Add task" variant="secondary" onPress={addCustom} />
      </Card>

      <Card title="When do you need the househelp?" icon="time-outline">
        <View style={styles.whenRow}>
          {WHEN_OPTIONS.map((o) => (
            <TouchableOpacity key={o} style={[styles.whenChip, when === o && styles.whenOn]} onPress={() => setWhen(o)}>
              <Text style={[styles.whenText, when === o && { color: colors.white }]}>{o}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {when === 'Pick a time' ? (
          <Field label="Day and time" placeholder="e.g. Saturday 10am" value={whenText} onChangeText={setWhenText} />
        ) : null}
      </Card>

      <View style={styles.totalBar}>
        <Text style={type.h2}>{user ? 'Total' : 'Estimated total'}</Text>
        <Text style={styles.total}>₦{total}</Text>
      </View>
      {team > 1 ? (
        <Text style={{ color: colors.primary, fontWeight: '700', marginBottom: space.sm }}>
          Your home needs {team} househelps for these chores. We will split the work and you will choose each househelp.
        </Text>
      ) : null}
      {!user && !quick ? (
        <Text style={{ color: colors.muted, fontSize: 12, marginBottom: space.md }}>
          Final price depends on your location and home size and is shown on the next screen.
        </Text>
      ) : null}
      <Button title="Confirm request" onPress={submit} loading={loading} disabled={loading} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white,
    borderRadius: radius.lg, padding: space.md, marginBottom: space.sm, borderWidth: 1.5, borderColor: 'transparent', ...shadow,
  },
  rowOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  label: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  price: { fontWeight: '700', color: colors.primary },
  totalBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: space.md },
  total: { fontSize: 22, fontWeight: '800', color: colors.primary },
  whenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  whenChip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white },
  whenOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  whenText: { fontWeight: '700', color: colors.text, fontSize: 13 },
});

export { SelectChores };
