import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../../pages/firebase';
import { Cmenu } from '../../component/Menu';
import { Header2 } from '../../component/Header';
import { Card, InfoRow, Button } from '../../component/ui';
import { colors, space, radius, type } from '../../component/theme';
import { periodLabel } from '../../services/salary';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

const timestampText = (value) => {
  if (!value) return 'Not recorded';
  const date = typeof value?.toDate === 'function'
    ? value.toDate()
    : new Date(typeof value === 'number' ? value : value.seconds * 1000);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
};

const statusText = (status) => ({
  claimed: 'Waiting for househelp confirmation',
  confirmed: 'Confirmed receipt',
  disputed: 'Househelp disputed receipt',
}[status] || 'Unknown');

const CSalaryHistory = ({ navigation, route }) => {
  const requestId = route?.params?.requestId;
  const [request, setRequest] = useState(null);

  useEffect(() => {
    if (!requestId) return undefined;
    return db.collection('fulltimeRequest').doc(requestId).onSnapshot(
      (snap) => setRequest(snap.exists ? { id: snap.id, ...snap.data() } : null),
      () => setRequest(null)
    );
  }, [requestId]);

  const payments = Array.isArray(request?.salaryPayments)
    ? [...request.salaryPayments].sort((a, b) => String(b.period).localeCompare(String(a.period)))
    : [];

  return (
    <View style={styles.root}>
      <Header2 />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={type.h1}>Salary history</Text>
        <Text style={styles.meta}>Payment records and receipts for this full-time employment.</Text>

        {!requestId ? (
          <View style={styles.empty}>
            <Text style={styles.meta}>Select an employment to view its salary history.</Text>
            <Button title="Back to full-time requests" onPress={() => navigation.navigate('cmyfulltime')} />
          </View>
        ) : !request ? (
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={44} color={colors.muted} />
            <Text style={styles.meta}>Salary records are unavailable.</Text>
          </View>
        ) : (
          <>
            <Card title="Employment" icon="briefcase-outline">
              <InfoRow label="Househelp" value={[request.employment?.helper?.firstname, request.employment?.helper?.lastname].filter(Boolean).join(' ')} />
              <InfoRow label="Monthly salary" value={naira(request.employment?.amount)} />
              <InfoRow label="Salary day" value={request.employment?.payDay ? `Day ${request.employment.payDay}` : null} last />
            </Card>

            {payments.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={44} color={colors.muted} />
                <Text style={styles.meta}>No salary payments have been recorded yet.</Text>
              </View>
            ) : payments.map((payment) => (
              <View key={payment.receiptNo || payment.period} style={styles.payment}>
                <View style={styles.paymentHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={type.h2}>{periodLabel(payment.period)}</Text>
                    <Text style={styles.meta}>{payment.receiptNo || 'Receipt pending'}</Text>
                  </View>
                  <View style={[styles.status, payment.status === 'disputed' ? styles.statusBad : payment.status === 'confirmed' ? styles.statusConfirmed : styles.statusPending]}>
                    <Text style={styles.statusText}>{payment.status === 'confirmed' ? 'Confirmed' : payment.status === 'disputed' ? 'Disputed' : 'Pending'}</Text>
                  </View>
                </View>
                <InfoRow label="Amount" value={naira(payment.amount)} />
                <InfoRow label="Status" value={statusText(payment.status)} />
                <InfoRow label="Method" value={payment.method === 'transfer' ? 'Bank transfer' : payment.method} />
                <InfoRow label="Reference" value={payment.reference || 'Not provided'} />
                <InfoRow label="Recorded" value={timestampText(payment.claimedAt)} />
                <InfoRow
                  label={payment.status === 'disputed' ? 'Disputed' : 'Confirmed'}
                  value={payment.status === 'disputed' ? timestampText(payment.disputedAt) : timestampText(payment.confirmedAt)}
                  last
                />
                {payment.status === 'disputed' && payment.disputeNote ? (
                  <Text style={styles.disputeNote}>Reason: {payment.disputeNote}</Text>
                ) : null}
              </View>
            ))}
          </>
        )}
      </ScrollView>
      <Cmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 110 },
  meta: { color: colors.muted, fontSize: 13 },
  empty: { alignItems: 'center', gap: space.md, marginTop: space.xl },
  payment: { backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, marginTop: space.lg, gap: space.sm },
  paymentHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  status: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  statusConfirmed: { backgroundColor: '#DCFCE7' },
  statusPending: { backgroundColor: '#FEF3C7' },
  statusBad: { backgroundColor: '#FEE2E2' },
  statusText: { fontSize: 12, fontWeight: '800', color: colors.text },
  disputeNote: { color: '#B91C1C', fontSize: 13, marginTop: space.xs },
});

export { CSalaryHistory };
