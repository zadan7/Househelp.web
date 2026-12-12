import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../../pages/firebase';
import { CommissionCard } from '../../component/CommissionCard';
import { confirmPayment, disputePayment, FlowError } from '../../services/jobFlow';
import { COMMISSION_RATE, percentLabel, splitJobPay } from '../../services/fees';
import { Hmenu } from '../../component/Menu';
import { Header2 } from '../../component/Header';
import { Card, InfoRow, Button, StatusPill } from '../../component/ui';
import { colors, space, radius, type, shadow } from '../../component/theme';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

const Star = ({ filled, onPress, disabled }) => (
  <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityLabel="Rate">
    <Ionicons name={filled ? 'star' : 'star-outline'} size={36} color={filled ? '#F5A524' : colors.border} />
  </TouchableOpacity>
);

const HStartJob = ({ navigation, route }) => {
  const { job } = route.params;
  const [jobData, setJobData] = useState(job);
  const [loading, setLoading] = useState(true);
  const [documentId, setDocumentId] = useState(job?.id || job?.jobid || null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const leftRef = React.useRef(false);
  const seenOpenRef = React.useRef(false);
  const completedRef = React.useRef(false);

  // Fixed: this screen used to load whichever job id was last stored on the phone, so a househelp
  // who had applied to several jobs could be shown the wrong one. The job it was opened for wins;
  // the stored id is only a fallback.
  useEffect(() => {
    if (documentId) return;
    AsyncStorage.getItem('jobId')
      .then((id) => (id ? setDocumentId(id) : setLoading(false)))
      .catch(() => setLoading(false));
  }, [documentId]);

  useEffect(() => {
    if (!documentId) return;
    const unsubscribe = db
      .collection('partimeRequest')
      .doc(documentId)
      .onSnapshot(
        (snap) => {
          if (snap.exists) {
            const next = { id: snap.id, ...snap.data() };
            setJobData(next);
            // Job finished while this screen was open: clear the stack and go home, unless the
            // platform fee still has to be paid from this screen. A job that was already
            // completed when opened is just being viewed, so no redirect.
            const feeDue = next.commissionStatus && !['claimed', 'confirmed'].includes(next.commissionStatus);
            if (seenOpenRef.current && next.status === 'completed' && !feeDue && !completedRef.current) {
              completedRef.current = true;
              Alert.alert('Job completed', 'Payment confirmed. Well done!', [
                { text: 'OK', onPress: () => navigation.reset({ index: 0, routes: [{ name: 'hdashboard' }] }) },
              ], { cancelable: false });
            }
            if (next.status !== 'completed') seenOpenRef.current = true;
            // The client cancelled while the househelp was on this screen.
            if (next.status === 'cancelled' && !leftRef.current) {
              leftRef.current = true;
              Alert.alert('Job cancelled', 'The client cancelled this job.', [
                { text: 'OK', onPress: () => navigation.reset({ index: 0, routes: [{ name: 'hdashboard' }] }) },
              ], { cancelable: false });
            }
          }
          setLoading(false);
        },
        () => setLoading(false)
      );
    return () => unsubscribe();
  }, [documentId]);

  const chores = Array.isArray(jobData?.chores) ? jobData.chores : [];
  const doneCount = chores.filter((c) => c.completed).length;
  const allDone = chores.length > 0 && doneCount === chores.length;
  const review = jobData?.househelpReview;
  const payStatus = jobData?.paymentStatus || '';
  const [payBusy, setPayBusy] = useState(false);
  const myId = jobData?.househelpId;
  const amountDue = Number(jobData?.amountClaimed || jobData?.totalCost || 0);

  const confirmReceived = () =>
    Alert.alert('Money received?', `Only confirm if ₦${amountDue.toLocaleString()} is in your account. This completes the job.`, [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'Yes, received',
        onPress: async () => {
          setPayBusy(true);
          try {
            await confirmPayment(documentId, myId, COMMISSION_RATE);
          } catch (e) {
            Alert.alert('Could not confirm', e instanceof FlowError ? e.message : 'Check your connection and try again.');
          } finally {
            setPayBusy(false);
          }
        },
      },
    ]);

  const notReceived = () =>
    Alert.alert('Money not received?', 'The client will be told to check their transfer and try again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Not received',
        style: 'destructive',
        onPress: async () => {
          setPayBusy(true);
          try {
            await disputePayment(documentId, myId, '');
          } catch (e) {
            Alert.alert('Could not update', e instanceof FlowError ? e.message : 'Check your connection and try again.');
          } finally {
            setPayBusy(false);
          }
        },
      },
    ]);

  // The old "Process Payment" button only showed a made-up "payment processed" message and the
  // rating was never saved. The review is now saved on the job.
  const submitReview = async () => {
    if (!documentId || rating < 1 || !comment.trim()) return;
    setSubmitting(true);
    try {
      await db
        .collection('partimeRequest')
        .doc(documentId)
        .update({ househelpReview: { rating, comment: comment.trim(), at: new Date().toISOString() } });
      Alert.alert('Thank you', 'Your review has been submitted.');
    } catch (e) {
      Alert.alert('Could not submit', 'Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <Header2 />
      {loading || !jobData ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.muted}>Loading job details…</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={type.h1}>Job in progress</Text>
          <Text style={styles.muted2}>Chores update here as the client marks them complete.</Text>

          <Card style={{ marginTop: space.lg }}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>{jobData.clientName}</Text>
              <StatusPill status={jobData.status} />
            </View>
            <InfoRow label="Client" value={jobData.clientName} />
            <InfoRow label="Househelp" value={jobData.househelpName} last />
          </Card>

          <Card title={`Chores (${doneCount}/${chores.length})`} icon="checkbox-outline">
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${chores.length ? (doneCount / chores.length) * 100 : 0}%` }]} />
            </View>
            {chores.map((c, i) => (
              <View key={i} style={[styles.chore, c.completed && styles.choreDone]}>
                <Ionicons
                  name={c.completed ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={c.completed ? colors.primary : colors.muted}
                />
                <Text style={[styles.choreText, c.completed && { color: colors.primary }]}>{c.chore}</Text>
                <Text style={styles.choreText}>{naira(c.price)}</Text>
              </View>
            ))}
          </Card>

          {payStatus === 'claimed' ? (
            <Card title="Confirm your payment" icon="cash-outline">
              <Text style={styles.reviewText}>
                {jobData.clientName} says they transferred ₦{amountDue.toLocaleString()} to your account.
              </Text>
              <Text style={styles.muted2}>
                Check your bank app. After the {percentLabel} platform fee you keep ₦{splitJobPay(amountDue).earnings.toLocaleString()}.
              </Text>
              <Button title="Yes, I received it" onPress={confirmReceived} loading={payBusy} style={{ marginTop: space.md }} />
              <Button title="I have not received it" variant="secondary" onPress={notReceived} disabled={payBusy} style={{ marginTop: space.sm }} />
            </Card>
          ) : null}
          {payStatus === 'disputed' ? (
            <Card title="Payment not received" icon="alert-circle-outline">
              <Text style={styles.muted2}>You told the client the money has not arrived. We have asked them to check and try again.</Text>
            </Card>
          ) : null}
          {jobData.status === 'completed' ? (
            <Card title="Job completed" icon="checkmark-done-outline">
              <Text style={styles.reviewText}>Payment confirmed. You earned ₦{Number(jobData.househelpEarnings || 0).toLocaleString()}.</Text>
            </Card>
          ) : null}
          {jobData.status === 'completed' ? <CommissionCard job={jobData} househelpId={myId} /> : null}

          {allDone ? (
            <Card title="Review the client" icon="star-outline">
              {review ? (
                <>
                  <View style={styles.stars}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} filled={n <= review.rating} disabled />
                    ))}
                  </View>
                  <Text style={styles.reviewText}>“{review.comment}”</Text>
                  <Text style={styles.muted2}>Review submitted. Thank you.</Text>
                </>
              ) : (
                <>
                  <Text style={styles.muted2}>How was your experience at this home?</Text>
                  <View style={styles.stars}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} filled={n <= rating} onPress={() => setRating(n)} />
                    ))}
                  </View>
                  <TextInput
                    style={styles.comment}
                    placeholder="Leave a comment…"
                    placeholderTextColor="#9AABA2"
                    value={comment}
                    onChangeText={setComment}
                    multiline
                  />
                  <Button title="Submit review" onPress={submitReview} loading={submitting} disabled={rating < 1 || !comment.trim()} />
                </>
              )}
            </Card>
          ) : null}
        </ScrollView>
      )}
      <Hmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 110 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted, marginTop: space.sm },
  muted2: { color: colors.muted, marginTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, flex: 1 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  bar: { height: 8, backgroundColor: colors.primary },
  chore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  choreDone: { backgroundColor: colors.primarySoft },
  choreText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: space.sm, marginVertical: space.sm },
  comment: {
    minHeight: 90,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    padding: space.md,
    textAlignVertical: 'top',
    color: colors.text,
    fontSize: 15,
  },
  reviewText: { fontSize: 15, fontStyle: 'italic', color: colors.text, textAlign: 'center' },
});

export { HStartJob };
