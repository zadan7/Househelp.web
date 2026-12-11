import React, { useEffect, useState, useRef } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, Vibration, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../../pages/firebase';
import { LIMITS, withdrawAcceptance } from '../../services/jobFlow';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useKeepAwake } from 'expo-keep-awake';
import { Header2 } from '../../component/Header';
import { Hmenu } from '../../component/Menu';
import { colors, space, radius, shadow, type } from '../../component/theme';

const AwaitingConfirmationScreen = ({ route, navigation }) => {
  useKeepAwake(); // Keep the screen on while this component is active
  const { jobId } = route.params;
  const [status, setStatus] = useState('');
  const hasNavigatedRef = useRef(false);

  // Leaves this screen with a clear message when the job moves on without this househelp.
  const leave = (title, message) => {
    if (hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;
    Alert.alert(title, message, [{ text: 'See other jobs', onPress: () => navigation.replace('hpartime') }], { cancelable: false });
  };

  useEffect(() => {
    if (!jobId) return;
    let unsubscribe = () => {};
    let timer = null;
    let alive = true;

    (async () => {
      let myId = null;
      try {
        myId = JSON.parse((await AsyncStorage.getItem('househelpdata')) || '{}').id || null;
      } catch (e) {}
      if (!alive) return;

      unsubscribe = db
        .collection('partimeRequest')
        .doc(jobId)
        .onSnapshot(
          async (docSnap) => {
            if (!docSnap.exists) return leave('Request removed', 'The client removed this request.');
            const jobData = docSnap.data();
            const currentStatus = jobData?.status || '';
            setStatus(currentStatus);

            if (currentStatus === 'cancelled') return leave('Job cancelled', 'The client cancelled this request.');
            if (currentStatus === 'completed') return leave('Job closed', 'This job is already completed.');
            // Someone else was chosen: this househelp must not be sent into the job.
            if (jobData.househelpId && jobData.househelpId !== myId) {
              return leave('Another househelp was chosen', 'The client chose a different househelp for this job.');
            }
            // The client dropped this househelp from the applicants. Skip snapshots served from the
            // local cache: right after accepting, the cache can still hold the job from before the
            // accept, which made this screen wrongly say "not on the applicant list".
            if (!docSnap.metadata?.fromCache && myId && !(jobData.acceptedHelpers || []).some((h) => h.househelpId === myId) && jobData.househelpId !== myId) {
              return leave('No longer on this job', 'You are not on the applicant list for this job any more.');
            }

            if (['confirmed', 'in-progress'].includes(currentStatus) && jobData.househelpId === myId && !hasNavigatedRef.current) {
              hasNavigatedRef.current = true;
              Vibration.vibrate(1000);
              try {
                const fullJobPayload = { id: docSnap.id, ...jobData };
                await AsyncStorage.setItem('jobdata', JSON.stringify(fullJobPayload));
                await AsyncStorage.setItem('jobId', jobId);
                navigation.replace('hcurrentjob', { job: fullJobPayload });
              } catch (error) {
                console.error('Storage error:', error);
              }
            }
          },
          (error) => console.error('Snapshot error:', error)
        );

      // The client has gone quiet: let the househelp stop waiting instead of being stuck here.
      timer = setTimeout(() => {
        if (hasNavigatedRef.current) return;
        Alert.alert(
          'Still waiting',
          'The client has not chosen a househelp yet. You can keep waiting or step aside and look at other jobs.',
          [
            { text: 'Keep waiting', style: 'cancel' },
            {
              text: 'Step aside',
              onPress: async () => {
                try {
                  if (myId) await withdrawAcceptance(jobId, myId);
                } catch (e) {}
                hasNavigatedRef.current = true;
                navigation.replace('hpartime');
              },
            },
          ]
        );
      }, LIMITS.AWAIT_CONFIRM);
    })();

    return () => {
      alive = false;
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);

  return (
    <View style={styles.root}>
      <Header2 />
      <View style={styles.center}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name="hourglass-outline" size={34} color={colors.primary} />
          </View>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[type.h2, { textAlign: 'center' }]}>Waiting for client confirmation...</Text>
          <Text style={styles.hint}>Keep this screen open. We will take you to the job as soon as the client confirms.</Text>
          {status ? (
            <View style={styles.pill}>
              <Text style={styles.pillText}>Current Status: {status}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <Hmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, justifyContent: 'center', padding: space.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.xl, alignItems: 'center', gap: space.lg, ...shadow },
  iconWrap: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  hint: { color: colors.muted, textAlign: 'center', fontSize: 14 },
  pill: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 6 },
  pillText: { color: colors.text, fontWeight: '700', fontSize: 12 },
});

export { AwaitingConfirmationScreen };
