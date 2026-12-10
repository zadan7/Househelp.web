import React, { useState } from 'react';
import { View, Text, Alert, StyleSheet } from 'react-native';
import { Card, Field, Button } from './ui';
import { colors, space } from './theme';
import { COMPANY_ACCOUNT, percentLabel } from '../services/fees';
import { claimCommission, FlowError } from '../services/jobFlow';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

/** The househelp's platform fee for ONE completed job: pay it, say so, wait for admin to confirm. */
export const CommissionCard = ({ job, househelpId }) => {
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const status = job.commissionStatus;
  if (job.status !== 'completed' || !status) return null;

  if (status === 'confirmed') {
    return (
      <Card title="Platform fee settled" icon="checkmark-done-outline">
        <Text style={styles.text}>Your {percentLabel} fee of {naira(job.commission)} for this job was received. Thank you.</Text>
      </Card>
    );
  }
  if (status === 'claimed') {
    return (
      <Card title="Platform fee: waiting" icon="time-outline">
        <Text style={styles.text}>You said you paid {naira(job.commission)}. We will confirm once we see it in our account.</Text>
      </Card>
    );
  }

  const pay = async () => {
    setBusy(true);
    try {
      await claimCommission(job.id, househelpId, reference.trim());
      Alert.alert('Thank you', 'We will confirm your payment shortly.');
    } catch (e) {
      Alert.alert('Could not continue', e instanceof FlowError ? e.message : 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={`Pay our ${percentLabel} platform fee`} icon="cash-outline">
      {job.commissionRejectNote ? (
        <Text style={[styles.text, { color: colors.danger, fontWeight: '700' }]}>
          Your last payment was not received. Please check and pay again.
        </Text>
      ) : null}
      <Text style={styles.text}>You received {naira(job.amountPaid)} for this job. Please transfer our fee of</Text>
      <Text style={styles.amount}>{naira(job.commission)}</Text>
      <View style={styles.box}>
        <Text style={styles.bank}>{COMPANY_ACCOUNT.bankName}</Text>
        <Text style={styles.acct} selectable>{COMPANY_ACCOUNT.accountNumber}</Text>
        <Text style={styles.bank}>{COMPANY_ACCOUNT.accountName}</Text>
        <Text style={styles.small}>Press and hold the number to copy it</Text>
      </View>
      <Field placeholder="Transfer reference (optional)" value={reference} onChangeText={setReference} />
      <Button title="I have paid the fee" onPress={pay} loading={busy} />
    </Card>
  );
};

const styles = StyleSheet.create({
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  amount: { fontSize: 28, fontWeight: '900', color: colors.primaryDark, marginVertical: space.sm },
  box: { backgroundColor: colors.primarySoft, borderRadius: 14, padding: 14, alignItems: 'center', gap: 4, marginBottom: space.md },
  bank: { fontSize: 15, fontWeight: '700', color: colors.text },
  acct: { fontSize: 24, fontWeight: '900', letterSpacing: 1.5, color: colors.text },
  small: { fontSize: 12, color: colors.muted },
});
