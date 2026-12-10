import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../../pages/firebase';
import { authFetch } from '../../services/authFetch';
import { ProcessChips } from '../../component/ProcessChips';
import { cancelJob as flowCancel, FlowError } from '../../services/jobFlow';

import { Header2 } from '../../component/Header';
import { Cmenu } from '../../component/Menu';
import { Card, InfoRow, Button } from '../../component/ui';
import { colors, space, radius, type } from '../../component/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useKeepAwake } from 'expo-keep-awake';

const NOTIFY_URL = 'https://househelp-app-h28t.vercel.app/sendNotificationToUser';

// One list of statuses used everywhere on this screen.
const STATUS = {
  pending: { label: 'Pending', bg: colors.accent, fg: colors.text },
  accepted: { label: 'Accepted', bg: colors.primarySoft, fg: colors.primaryDark },
  confirmed: { label: 'Confirmed', bg: colors.primarySoft, fg: colors.primaryDark },
  'in-progress': { label: 'In progress', bg: colors.primarySoft, fg: colors.primaryDark },
  completed: { label: 'Completed', bg: colors.primarySoft, fg: colors.primaryDark },
  cancelled: { label: 'Cancelled', bg: '#FDE8E8', fg: '#B42318' },
};
const ACTIVE = ['pending', 'accepted', 'confirmed', 'in-progress'];
// The client may cancel until the work has started.
const CANCELLABLE = ['pending', 'accepted', 'confirmed'];
const HISTORY = ['completed', 'cancelled'];

// Older documents may have no status; fall back to the old isjobcompleted flag.
const getStatus = (job) => {
  if (STATUS[job.status]) return job.status;
  return job.isjobcompleted === true ? 'completed' : 'pending';
};

const toMillis = (v) => (v?.toDate ? v.toDate().getTime() : Number(v || 0));
const formatDate = (v) => {
  const ms = toMillis(v);
  return ms ? new Date(ms).toLocaleString() : '—';
};

// Picture is saved as data.url (hosted) or data.uri (local file).
const getPhoto = (h) => {
  if (!h) return null;
  const c = [h.data?.url, h.data?.uri, h.url, h.uri, h.photo?.url, h.photo?.uri, h.picture?.url, h.picture?.uri];
  const found = c.find((x) => typeof x === 'string' && x.trim().length > 0);
  return found ? found.trim() : null;
};

const initials = (name) =>
  (name || 'H').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

const HelperAvatar = ({ helper, name, size = 44 }) => {
  const uri = getPhoto(helper);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const base = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return <Image source={{ uri }} style={[base, { backgroundColor: colors.border }]} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[base, styles.avatarFallback]}>
      <Text style={{ fontSize: size * 0.36, fontWeight: '800', color: colors.text }}>{initials(name)}</Text>
    </View>
  );
};

const RequestConfirmation = ({ navigation }) => {
  useKeepAwake();
  const [clientId, setClientId] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [tab, setTab] = useState('active'); // 'active' | 'history'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null); // job being cancelled/deleted
  const [reloadKey, setReloadKey] = useState(0);

  // 1. Who is the client?
  useEffect(() => {
    (async () => {
      try {
        const user = await AsyncStorage.getItem('clientdata');
        const parsed = user ? JSON.parse(user) : null;
        if (parsed?.id) {
          setClientId(parsed.id);
        } else {
          setError('Please log in again to see your requests.');
          setLoading(false);
        }
      } catch (e) {
        setError('We could not read your account. Please log in again.');
        setLoading(false);
      }
    })();
  }, []);

  // 2. Live list of this client's requests
  useEffect(() => {
    if (!clientId) return;
    setLoading(true);
    setError('');
    const unsubscribe = db
      .collection('partimeRequest')
      .where('clientId', '==', clientId)
      .onSnapshot(
        (snapshot) => {
          const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setJobs(list);
          setLoading(false);
        },
        (e) => {
          console.error('Error loading requests:', e);
          setError('We could not load your requests. Check your connection and try again.');
          setLoading(false);
        }
      );
    return () => unsubscribe();
  }, [clientId, reloadKey]);

  const { activeJobs, historyJobs } = useMemo(() => {
    const a = [];
    const h = [];
    jobs.forEach((j) => (HISTORY.includes(getStatus(j)) ? h : a).push(j));
    return { activeJobs: a, historyJobs: h };
  }, [jobs]);

  const list = tab === 'active' ? activeJobs : historyJobs;

  const openJob = async (job) => {
    try {
      await AsyncStorage.setItem('jobId', job.id);
      await AsyncStorage.setItem('requestdata', JSON.stringify(job));
      const st = getStatus(job);
      if (st === 'in-progress') {
        navigation.navigate('cstartjob', { job });
      } else if (st === 'confirmed') {
        navigation.navigate('arriving', { clientId: job.clientId, jobId: job.id });
      } else {
        navigation.navigate('cmappage', { jobId: job.id });
      }
    } catch (e) {
      Alert.alert('Error', 'Could not open this job. Try again.');
    }
  };

  // Soft cancel: keeps the record for disputes and payments; tells the househelp if there is one.
  const cancelJob = (job) => {
    Alert.alert(
      'Cancel this request?',
      'This cannot be undone. Any househelp already on this job will be told.',
      [
        { text: 'Keep job', style: 'cancel' },
        {
          text: 'Cancel job',
          style: 'destructive',
          onPress: async () => {
            try {
              setBusyId(job.id);
              await flowCancel(job.id);
            } catch (e) {
              Alert.alert('Cannot cancel', e instanceof FlowError ? e.message : 'We could not cancel this job. Try again.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  // Permanent delete: only offered for cancelled jobs in History.
  const removeJobFromHistory = async (job) => {
    try {
      setBusyId(job.id);
      await db.collection('partimeRequest').doc(job.id).delete();
    } catch (e) {
      if (Platform.OS === 'web') window.alert('We could not delete this request. Try again.');
      else Alert.alert('Error', 'We could not delete this request. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const deleteJob = (job) => {
    const message = 'It will be removed from your history for good.';
    if (Platform.OS === 'web') {
      if (window.confirm(`Delete this request?\n\n${message}`)) removeJobFromHistory(job);
      return;
    }

    Alert.alert('Delete this request?', message, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => removeJobFromHistory(job) },
    ]);
  };

  const primaryLabel = (status) =>
    status === 'in-progress' ? 'Open job' : status === 'confirmed' ? 'Track househelp' : status === 'accepted' ? 'Choose your househelp' : 'Find a househelp';

  if (loading) {
    return (
      <View style={styles.root}>
        <Header2 />
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: space.xxl }} />
        <Cmenu navigation={navigation} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.root}>
        <Header2 />
        <View style={styles.emptyBox}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.border} />
          <Text style={[styles.empty, { textAlign: 'center', paddingHorizontal: space.lg }]}>{error}</Text>
          {clientId ? (
            <View style={{ alignSelf: 'stretch', paddingHorizontal: space.lg, marginTop: space.md }}>
              <Button title="Try again" onPress={() => setReloadKey((k) => k + 1)} />
            </View>
          ) : null}
        </View>
        <Cmenu navigation={navigation} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Header2 />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={type.h1}>Your Job Requests</Text>
        <Text style={styles.sub}>Manage your requests and see past jobs.</Text>

        {/* Tabs */}
        <View style={styles.tabs}>
          {[
            { key: 'active', label: `Active (${activeJobs.length})` },
            { key: 'history', label: `History (${historyJobs.length})` },
          ].map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.tab, tab === t.key && styles.tabOn]}
              onPress={() => setTab(t.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {list.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="clipboard-outline" size={48} color={colors.border} />
            <Text style={styles.empty}>{tab === 'active' ? 'No active requests.' : 'No past requests yet.'}</Text>
          </View>
        ) : (
          list.map((job) => {
            const status = getStatus(job);
            const s = STATUS[status];
            const chores = Array.isArray(job.chores) ? job.chores : [];
            const choresTotal = chores.reduce((sum, c) => sum + Number(c.price || 0), 0);
            const total = Number(job.totalCost || choresTotal || 0);
            const acceptedCount = Array.isArray(job.acceptedHelpers) ? job.acceptedHelpers.length : 0;
            const busy = busyId === job.id;
            const canCancel = CANCELLABLE.includes(status);

            return (
              <Card key={job.id}>
                <View style={styles.titleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={type.h2}>{job.clientName}'s Job Request</Text>
                    <Text style={type.small}>Part-time</Text>
                  </View>
                  <View style={[styles.pill, { backgroundColor: s.bg }]}>
                    <Text style={[styles.pillText, { color: s.fg }]}>{s.label}</Text>
                  </View>
                </View>

                <View>
                  <InfoRow label="Location" value={job.address} />
                  <InfoRow label="Apartment type" value={job.apartmentType || job.clientData?.apartmentsize} />
                  <InfoRow label="Price" value={`₦${total.toLocaleString()}`} />
                  <InfoRow label="Requested on" value={formatDate(job.createdAt)} last />
                </View>

                {/* Who is on this job */}
                <ProcessChips job={job} />
                {job.househelpName ? (
                  <View style={styles.helperBox}>
                    <HelperAvatar helper={job.househelpdata} name={job.househelpName} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.helperName} numberOfLines={1}>{job.househelpName}</Text>
                      <Text style={type.small}>{status === 'confirmed' ? 'Your househelp' : 'Selected househelp'}</Text>
                    </View>
                  </View>
                ) : status === 'pending' || status === 'accepted' ? (
                  <View style={styles.helperBox}>
                    <Ionicons name="people-outline" size={22} color={colors.muted} />
                    <Text style={[type.small, { flex: 1 }]}>
                      {acceptedCount > 0
                        ? `${acceptedCount} househelp${acceptedCount === 1 ? '' : 's'} accepted your job`
                        : 'Waiting for househelps to accept'}
                    </Text>
                  </View>
                ) : null}

                <Text style={type.label}>Chores</Text>
                {chores.map((chore, index) => (
                  <View key={index} style={styles.choreRow}>
                    <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                    <Text style={styles.choreText}>{chore.chore}</Text>
                    <Text style={styles.chorePrice}>₦{chore.price}</Text>
                  </View>
                ))}

                {ACTIVE.includes(status) ? (
                  <Button title={primaryLabel(status)} onPress={() => openJob(job)} disabled={busy} />
                ) : null}

                {canCancel ? (
                  <TouchableOpacity
                    style={[styles.dangerBtn, busy && { opacity: 0.5 }]}
                    onPress={() => cancelJob(job)}
                    disabled={busy}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.dangerText}>{busy ? 'Please wait…' : 'Cancel request'}</Text>
                  </TouchableOpacity>
                ) : null}

                {status === 'cancelled' ? (
                  <TouchableOpacity
                    style={[styles.dangerBtn, busy && { opacity: 0.5 }]}
                    onPress={() => deleteJob(job)}
                    disabled={busy}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.dangerText}>{busy ? 'Please wait…' : 'Delete from history'}</Text>
                  </TouchableOpacity>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
      <Cmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 110 },
  sub: { color: colors.muted, marginTop: space.xs, marginBottom: space.lg },
  emptyBox: { alignItems: 'center', marginTop: space.xxl, gap: space.sm },
  empty: { color: colors.muted, fontSize: 15 },

  tabs: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: radius.pill, padding: 3, marginBottom: space.md },
  tab: { flex: 1, paddingVertical: 8, borderRadius: radius.pill, alignItems: 'center' },
  tabOn: { backgroundColor: colors.bg },
  tabText: { fontSize: 13, fontWeight: '600', color: colors.muted },
  tabTextOn: { color: colors.text },

  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontSize: 12, fontWeight: '700' },

  helperBox: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  helperName: { fontSize: 15, fontWeight: '700', color: colors.text },
  avatarFallback: { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },

  choreRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  choreText: { flex: 1, fontSize: 14, color: colors.text },
  chorePrice: { fontSize: 13, fontWeight: '600', color: colors.muted },

  dangerBtn: { height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: space.sm, backgroundColor: '#FDE8E8' },
  dangerText: { color: '#B42318', fontSize: 14, fontWeight: '700' },
});

export { RequestConfirmation };
