import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  Modal,
  BackHandler,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../../pages/firebase';
import { claimPayment, FlowError, notifyUser } from '../../services/jobFlow';
import { getBankName } from '../../services/banks';
import { Cmenu } from '../../component/Menu';
import { Header2 } from '../../component/Header';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useKeepAwake } from 'expo-keep-awake';
import { Card, Field, Button } from '../../component/ui';
import { colors, space, radius, type } from '../../component/theme';

const docExists = (snap) => (typeof snap.exists === 'function' ? snap.exists() : !!snap.exists);

const RATING_WORDS = ['Tap a star', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

// Picture is saved as data.url (hosted) or data.uri (local file).
const getPhoto = (h) => {
  if (!h) return null;
  const c = [h.data?.url, h.data?.uri, h.url, h.uri, h.photo?.url, h.photo?.uri, h.picture?.url, h.picture?.uri];
  const found = c.find((x) => typeof x === 'string' && x.trim().length > 0);
  return found ? found.trim() : null;
};

const initials = (name) =>
  (name || 'H').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

const HelperAvatar = ({ helper, name, size = 64 }) => {
  const uri = getPhoto(helper);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const base = { width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: colors.white };
  if (uri && !failed) {
    return <Image source={{ uri }} style={[base, { backgroundColor: colors.border }]} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[base, { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ fontSize: size * 0.34, fontWeight: '900', color: colors.primaryDark }}>{initials(name)}</Text>
    </View>
  );
};

const Star = ({ filled, onPress }) => (
  <TouchableOpacity onPress={onPress} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}>
    <Ionicons
      name={filled ? 'star' : 'star-outline'}
      size={46}
      color={filled ? '#F5B700' : colors.border}
      style={styles.star}
    />
  </TouchableOpacity>
);

const CStartJob = ({ navigation, route }) => {
  useKeepAwake();
  const { job } = route.params || {};
  const routeJobId = route.params?.jobId || job?.id || null;
  const [jobData, setJobData] = useState(job);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [documentId, setDocumentId] = useState(routeJobId);
  const cancelledRef = React.useRef(false);
  const seenOpenRef = React.useRef(false);
  const completedRef = React.useRef(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [bankName, setBankName] = useState('');
  const [reference, setReference] = useState('');


  useEffect(() => {
    if (routeJobId) {
      setDocumentId(routeJobId);
      return;
    }
    (async () => {
      try {
        const storedJobId = await AsyncStorage.getItem('jobId');
        if (storedJobId) setDocumentId(storedJobId);
        else setLoading(false);
      } catch (e) {
        setLoading(false);
      }
    })();
  }, [routeJobId]);

  useEffect(() => {
    if (!documentId) return;
    const unsubscribe = db
      .collection('partimeRequest')
      .doc(documentId)
      .onSnapshot(
        (docSnap) => {
          if (docExists(docSnap)) {
            const next = docSnap.data();
            setJobData(next);
            // Job finished while this screen was open (paid + all chores done): clear the stack and go home.
            // A job that was already completed when opened is just being viewed, so no redirect.
            if (seenOpenRef.current && next.status === 'completed' && !completedRef.current) {
              completedRef.current = true;
              Alert.alert('Job completed', 'All chores are done and payment is confirmed. Thank you!', [
                { text: 'OK', onPress: () => navigation.reset({ index: 0, routes: [{ name: 'cdashboard' }] }) },
              ], { cancelable: false });
            }
            if (next.status !== 'completed') seenOpenRef.current = true;
            if (next.status === 'cancelled' && !cancelledRef.current) {
              cancelledRef.current = true;
              Alert.alert('Job cancelled', 'This job was cancelled.', [
                { text: 'OK', onPress: () => navigation.reset({ index: 0, routes: [{ name: 'cdashboard' }] }) },
              ], { cancelable: false });
            }
          }
          setLoading(false);
        },
        () => setLoading(false)
      );
    return () => unsubscribe();
  }, [documentId]);

  const chores = jobData?.chores || [];
  const doneCount = chores.filter((c) => c.completed).length;
  const total = chores.reduce((sum, c) => sum + Number(c.price || 0), 0);
  const isCompleted = chores.length > 0 && doneCount === chores.length;
  const alreadyPaid = jobData?.status === 'completed' || jobData?.isjobcompleted === true;
  const progress = chores.length ? doneCount / chores.length : 0;
  const paymentEnabled = rating > 0 && comment.trim() !== '';

  const notifyHousehelpOfEndRequest = async () => {
    if (!documentId || !jobData) return;

    await db.collection('partimeRequest').doc(documentId).update({
      endRequestedBy: 'client',
      endRequestedAt: new Date().toISOString(),
    }).catch(() => {});

    notifyUser(
      jobData.househelpdata,
      'Client wants to end the job process',
      `${jobData.clientName || 'The client'} wants to end the job process. Please check the app for next steps.`,
      documentId,
      'hcurrentjob'
    );
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // Once the job is paid or completed there is nothing to end: just leave.
      if (alreadyPaid || jobData?.paymentStatus === 'claimed') {
        navigation.goBack();
        return true;
      }

      Alert.alert(
        'Close this page?',
        'Do you want to close this page and end the job process?',
        [
          { text: 'Keep page', style: 'cancel' },
          {
            text: 'Close page',
            style: 'destructive',
            onPress: () => {
              notifyHousehelpOfEndRequest();
              navigation.goBack();
            },
          },
        ],
        { cancelable: false }
      );
      return true;
    });

    return () => subscription.remove();
  }, [navigation, documentId, jobData, alreadyPaid]);

  const toggleChore = (index) => {
    if (!jobData || !documentId || alreadyPaid) return;
    if (chores[index].completed) {
      Alert.alert('Notice', 'This chore has already been completed.');
      return;
    }
    Alert.alert('Mark as done?', `Confirm that "${chores[index].chore}" has been finished.`, [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'Yes, done',
        onPress: async () => {
          const updated = chores.map((c, i) => (i === index ? { ...c, completed: true } : { ...c }));
          try {
            await db.collection('partimeRequest').doc(documentId).update({ chores: updated });
            setJobData((prev) => ({ ...prev, chores: updated }));
          } catch (error) {
            Alert.alert('Error', 'Failed to update chore status.');
          }
        },
      },
    ]);
  };

  const househelpAcct = jobData?.househelpdata || {};
  const acctNumber = String(househelpAcct.accountnumber || househelpAcct.haccountnumber || '');
  const payStatus = jobData?.paymentStatus || '';

  useEffect(() => {
    getBankName(househelpAcct.bankcode).then(setBankName);
  }, [househelpAcct.bankcode]);

  // The client has transferred the money to the househelp's own account.
  const handlePayment = () => {
    if (!jobData || !documentId || alreadyPaid || processingPayment) return;
    Alert.alert(
      'Have you sent the money?',
      `Only continue after you transferred ₦${total.toLocaleString()} to ${jobData.househelpName || 'the househelp'}. They will be asked to confirm it arrived.`,
      [
        { text: 'Not yet', style: 'cancel' },
        {
          text: 'Yes, I have paid',
          onPress: async () => {
            setProcessingPayment(true);
            try {
              await claimPayment(documentId, { rating, comment: comment.trim(), reference: reference.trim() });
            } catch (e) {
              Alert.alert('Cannot continue', e instanceof FlowError ? e.message : 'Check your connection and try again.');
            } finally {
              setProcessingPayment(false);
            }
          },
        },
      ]
    );
  };

  if (loading || !jobData) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.muted}>Loading job details...</Text>
      </View>
    );
  }

  const heroTitle = alreadyPaid ? 'Job complete' : isCompleted ? 'All chores done!' : 'Job in progress';
  const heroSub = alreadyPaid
    ? 'Payment received. Thank you!'
    : isCompleted
    ? 'Rate the service below to pay.'
    : 'Tap each chore once it is finished.';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={styles.container}>
          <Header2 />

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* HERO */}
            <View style={styles.hero}>
              <View style={styles.heroTop}>
                <HelperAvatar helper={jobData.househelpdata} name={jobData.househelpName} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroLabel}>YOUR HOUSEHELP</Text>
                  <Text style={styles.heroName} numberOfLines={1}>{jobData.househelpName || 'Househelp'}</Text>
                </View>
                <View style={styles.heroBadge}>
                  <Ionicons
                    name={alreadyPaid || isCompleted ? 'checkmark-done' : 'construct'}
                    size={22}
                    color={colors.primaryDark}
                  />
                </View>
              </View>

              <Text style={styles.heroTitle}>{heroTitle}</Text>
              <Text style={styles.heroSub}>{heroSub}</Text>

              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.round((alreadyPaid ? 1 : progress) * 100)}%` }]} />
              </View>
              <View style={styles.heroBottom}>
                <Text style={styles.heroStat}>{doneCount} of {chores.length} chores</Text>
                <Text style={styles.heroTotal}>₦{total.toLocaleString()}</Text>
              </View>
            </View>

            {/* CHORES */}
            <Text style={styles.sectionTitle}>Chores</Text>
            {chores.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="clipboard-outline" size={36} color={colors.muted} />
                <Text style={styles.muted}>No chores on this job yet.</Text>
              </View>
            ) : null}
            {chores.map((chore, index) => (
              <Pressable
                key={index}
                style={({ pressed }) => [
                  styles.choreItem,
                  chore.completed ? styles.choreCompleted : styles.chorePending,
                  pressed && !chore.completed && { opacity: 0.8 },
                ]}
                onPress={() => toggleChore(index)}
              >
                <View style={[styles.checkCircle, chore.completed && styles.checkCircleOn]}>
                  {chore.completed ? <Ionicons name="checkmark" size={20} color={colors.white} /> : null}
                </View>
                <Text style={[styles.choreText, chore.completed && styles.choreTextDone]}>{chore.chore}</Text>
                <Text style={styles.chorePrice}>₦{Number(chore.price || 0).toLocaleString()}</Text>
              </Pressable>
            ))}

            {/* RATING + PAYMENT */}
            {isCompleted && !alreadyPaid ? (
              <View style={styles.rateCard}>
                <Text style={styles.rateTitle}>How was {jobData.househelpName?.split(' ')[0] || 'the service'}?</Text>
                <View style={styles.starsContainer}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} filled={star <= rating} onPress={() => setRating(star)} />
                  ))}
                </View>
                <Text style={styles.ratingWord}>{RATING_WORDS[rating]}</Text>

                <Field
                  placeholder="Leave a comment..."
                  value={comment}
                  onChangeText={setComment}
                  multiline
                  inputStyle={styles.commentBox}
                />

                {payStatus === 'claimed' ? (
                  <View style={styles.receipt}>
                    <Ionicons name="time-outline" size={26} color={colors.primaryDark} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.receiptTitle}>Waiting for {jobData.househelpName || 'the househelp'} to confirm</Text>
                      <Text style={styles.muted}>They will confirm once the ₦{total.toLocaleString()} reaches their account.</Text>
                    </View>
                  </View>
                ) : (
                  <>
                    {payStatus === 'disputed' ? (
                      <Text style={[styles.hint, { color: colors.danger, fontWeight: '700' }]}>
                        {jobData.househelpName || 'The househelp'} says the money has not arrived. Please check your transfer and try again.
                      </Text>
                    ) : null}
                    <View style={styles.acctBox}>
                      <Text style={styles.rateTitle}>Pay {jobData.househelpName?.split(' ')[0] || 'your househelp'} directly</Text>
                      {acctNumber ? (
                        <>
                          <Text style={styles.muted}>Transfer exactly</Text>
                          <Text style={styles.acctAmount}>₦{total.toLocaleString()}</Text>
                          <Text style={styles.acctLine}>{bankName || 'Bank code ' + (househelpAcct.bankcode || '')}</Text>
                          <Text style={styles.acctNumber} selectable>{acctNumber}</Text>
                          <Text style={styles.muted}>Press and hold the number to copy it</Text>
                          <Text style={styles.acctLine}>{jobData.househelpName}</Text>
                        </>
                      ) : (
                        <Text style={styles.hint}>This househelp has no account details saved. Please ask them for their account number.</Text>
                      )}
                    </View>
                    <Field placeholder="Transfer reference or note (optional)" value={reference} onChangeText={setReference} />
                    <TouchableOpacity
                      style={[styles.payBtn, (!paymentEnabled || !acctNumber) && styles.payBtnOff]}
                      onPress={handlePayment}
                      disabled={!paymentEnabled || !acctNumber || processingPayment}
                      activeOpacity={0.85}
                    >
                      {processingPayment ? (
                        <ActivityIndicator color={colors.white} />
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle" size={18} color={paymentEnabled ? colors.white : colors.muted} />
                          <Text style={[styles.payText, !paymentEnabled && { color: colors.muted }]}>I have paid ₦{total.toLocaleString()}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    {!paymentEnabled ? (
                      <Text style={styles.hint}>Add a star rating and a comment to continue.</Text>
                    ) : null}
                  </>
                )}
              </View>
            ) : null}

            {/* RECEIPT */}
            {alreadyPaid ? (
              <View style={styles.receipt}>
                <Ionicons name="receipt-outline" size={26} color={colors.primaryDark} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.receiptTitle}>Paid ₦{Number(jobData.amountPaid || total).toLocaleString()} · confirmed</Text>
                  {jobData.paymentRef ? <Text style={styles.muted} numberOfLines={1}>Ref: {jobData.paymentRef}</Text> : null}
                  {jobData.rating ? <Text style={styles.muted}>Your rating: {jobData.rating} / 5</Text> : null}
                </View>
              </View>
            ) : null}
          </ScrollView>

          <Cmenu navigation={navigation} />
        </View>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  acctBox: { backgroundColor: colors.primarySoft, borderRadius: 16, padding: 16, alignItems: 'center', gap: 4, marginTop: 12, marginBottom: 12 },
  acctAmount: { fontSize: 28, fontWeight: '900', color: colors.primaryDark },
  acctNumber: { fontSize: 24, fontWeight: '900', letterSpacing: 1.5, color: colors.text, marginVertical: 4 },
  acctLine: { fontSize: 15, fontWeight: '700', color: colors.text },
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 120 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg, gap: space.md },

  // Hero
  hero: {
    backgroundColor: colors.primary,
    borderRadius: 24,
    padding: space.lg,
    marginBottom: space.lg,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  heroName: { color: colors.white, fontSize: 20, fontWeight: '900', marginTop: 2 },
  heroBadge: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: colors.white, fontSize: 28, fontWeight: '900', marginTop: space.lg },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 14, marginTop: 4 },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.3)', marginTop: space.lg, overflow: 'hidden' },
  progressFill: { height: 10, borderRadius: 5, backgroundColor: colors.white },
  heroBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: space.md },
  heroStat: { color: 'rgba(255,255,255,0.9)', fontSize: 14, fontWeight: '700' },
  heroTotal: { color: colors.white, fontSize: 26, fontWeight: '900' },

  // Chores
  sectionTitle: { fontSize: 20, fontWeight: '900', color: colors.text, marginBottom: space.sm },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  choreItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    padding: space.md,
    borderRadius: 18,
    borderWidth: 2,
    marginBottom: space.sm,
  },
  choreCompleted: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chorePending: { backgroundColor: colors.white, borderColor: colors.border },
  checkCircle: { width: 32, height: 32, borderRadius: 16, borderWidth: 2.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkCircleOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  choreText: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.text },
  choreTextDone: { color: colors.primaryDark },
  chorePrice: { fontSize: 15, fontWeight: '900', color: colors.text },

  // Rating + pay
  rateCard: { backgroundColor: colors.white, borderRadius: 24, padding: space.lg, marginTop: space.md, borderWidth: 2, borderColor: colors.primary },
  rateTitle: { fontSize: 22, fontWeight: '900', color: colors.text, textAlign: 'center' },
  starsContainer: { flexDirection: 'row', justifyContent: 'center', marginTop: space.md },
  star: { marginHorizontal: 2 },
  ratingWord: { textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.primaryDark, marginTop: 4, marginBottom: space.md },
  commentBox: { minHeight: 90, textAlignVertical: 'top' },
  payBtn: {
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: space.md,
  },
  payBtnOff: { backgroundColor: colors.border },
  payText: { color: colors.white, fontSize: 18, fontWeight: '900' },
  hint: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space.sm },

  // Receipt
  receipt: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.primarySoft, borderRadius: 20, padding: space.lg, marginTop: space.md },
  receiptTitle: { fontSize: 18, fontWeight: '900', color: colors.primaryDark },

  // Checkout modal
  webviewHeader: { minHeight: 52, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, justifyContent: 'space-between' },
  closeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 },
  closeText: { color: colors.danger, fontSize: 15, fontWeight: '700' },
  webviewTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
});

export { CStartJob };
