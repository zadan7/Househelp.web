import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import { Screen, ScreenHeader, Card, Field, Button } from '../../../component/ui';
import { adjustChores, helpersNeeded } from '../../../services/pricing';
import { postPartimeRequest } from '../../../services/requests';
import { startGuestSession } from '../../../services/guest';
import NigerianStateAndLGASelector from '../../../component/NigerianStateAndLGASelector';

function PartDetails({ navigation, route }) {
  const { chores = [], apartment = '', fulltimeRoute = null, mode = '', startDate = '' } = route?.params || {};
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState('');
  const [LGA, setLga] = useState('');
  const [errors, setErrors] = useState({});
  const priced = adjustChores(chores, { state, lga: LGA, apartment });
  const team = fulltimeRoute || mode === 'quick' ? 1 : helpersNeeded(apartment, chores.length);
  const pricedTotal = priced.reduce((s, c) => s + (Number(c.price) || 0), 0);

  const clear = (k) => errors[k] && setErrors((p) => ({ ...p, [k]: undefined }));

  const validate = () => {
    const e = {};
    if (!name.trim()) e.name = 'Name is required.';
    if (!/^\d{10,15}$/.test(phone.trim())) e.phone = 'Phone number must be 10-15 digits.';
    if (!address.trim()) e.address = 'Address is required.';
    if (!/\S+@\S+\.\S+/.test(email.trim())) e.email = 'Invalid email format.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const done = async () => {
    if (loading) return;
    if (!validate()) return Alert.alert('Check your details', 'Please correct the highlighted fields.');
    if (!state || !LGA) return Alert.alert('Location needed', 'Please select your state and LGA.');
    if (!fulltimeRoute && !chores.length) {
      return Alert.alert('No chores selected', 'Please choose your chores first.', [
        { text: 'OK', onPress: () => navigation.navigate('partime') },
      ]);
    }
    setLoading(true);
    try {
      const user = await startGuestSession({ name, phone, email, address, state, lga: LGA, apartment });

      // Full-time: the guest session is all that is needed; continue to the full-time form.
      if (fulltimeRoute) {
        return navigation.reset({ index: 1, routes: [{ name: 'cdashboard' }, { name: fulltimeRoute }] });
      }

      // Part-time: post the job in the same collection/shape the househelps already listen to.
      const requestData = await postPartimeRequest(user, priced, apartment, { startDate, mode });

      // Straight to the map, where nearby househelps are shown and notified.
      navigation.reset({
        index: 1,
        routes: [{ name: 'cdashboard' }, { name: 'cmappage', params: { clientId: user.id, jobId: requestData.id } }],
      });
    } catch (e) {
      Alert.alert('Error', 'Could not send your request. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Your information" subtitle="No account needed. Tell us how to reach you." onBack={() => navigation.goBack()} />
      <Card>
        <Field label="Full name" value={name} onChangeText={(t) => { setName(t); clear('name'); }} error={errors.name} />
        <Field label="Phone number" value={phone} onChangeText={(t) => { setPhone(t); clear('phone'); }} error={errors.phone} keyboardType="phone-pad" />
        <NigerianStateAndLGASelector state={state} lga={LGA} onStateChange={setState} onLGAChange={setLga} />
        <Field label="Address" value={address} onChangeText={(t) => { setAddress(t); clear('address'); }} error={errors.address} />
        <Field label="Email" value={email} onChangeText={(t) => { setEmail(t); clear('email'); }} error={errors.email} keyboardType="email-address" autoCapitalize="none" />
      </Card>
      {team > 1 ? (
        <Text style={{ color: '#0a7a22', fontWeight: '700', marginTop: 8 }}>
          Your home needs {team} househelps for these chores. We will split the work and you will choose each househelp.
        </Text>
      ) : null}
      {!fulltimeRoute ? (
        <Text style={{ fontWeight: '800', fontSize: 18, marginVertical: 12 }}>Total: ₦{pricedTotal.toLocaleString()}</Text>
      ) : null}
      <Button title={fulltimeRoute ? 'Continue' : 'Find a househelp'} onPress={done} loading={loading} disabled={loading} />
    </Screen>
  );
}

export { PartDetails };
