import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { db } from '../pages/firebase';
import { signOut } from '../services/auth';
import { isAdminUser, ADMIN_EMAIL } from '../services/admin';
import { setCommissionDecision, setRequestFeeDecision, FlowError } from '../services/jobFlow';
import { Card, InfoRow, Button } from '../component/ui';
import { ProcessChips } from '../component/ProcessChips';
import { jobProcesses, jobHeadline, PROCESS_KEYS, PROCESS_LABEL } from '../services/jobProcesses';
import { colors, space, radius, type, shadow } from '../component/theme';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;
const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString() : '—');
const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);


const EVENT_TEXT = {
  client_paid: (e) => `Client said they paid ${naira(e.amount)}${e.reference ? ` (ref ${e.reference})` : ''}`,
  househelp_confirmed: (e) => `Househelp CONFIRMED receiving ${naira(e.amount)}`,
  househelp_denied: (e) => `Househelp DENIED receiving ${naira(e.amount)}${e.note ? `: ${e.note}` : ''}`,
  commission_due: (e) => `Platform fee of ${naira(e.amount)} became due`,
  commission_paid: (e) => `Househelp said they paid the ${naira(e.amount)} fee${e.reference ? ` (ref ${e.reference})` : ''}`,
  admin_confirmed: (e) => `You confirmed the ${naira(e.amount)} fee`,
  admin_denied: (e) => `You marked the fee as not received${e.note ? `: ${e.note}` : ''}`,
};
const EVENT_TONE = { househelp_denied: 'bad', admin_denied: 'bad', househelp_confirmed: 'good', admin_confirmed: 'good' };

// The four stages of one payment, from the job's current state.
const stages = (j) => {
  const pay = j.paymentStatus || '';
  const fee = j.commissionStatus || '';
  const s1 = pay ? { state: 'done', text: `Client paid ${naira(j.amountClaimed || j.totalCost)}`, at: j.paymentClaimedAt } : { state: 'pending', text: 'Client to pay' };
  let s2;
  if (pay === 'confirmed') s2 = { state: 'done', text: 'Househelp confirmed receipt', at: j.paymentConfirmedAt };
  else if (pay === 'disputed') s2 = { state: 'bad', text: 'Househelp denied receipt', at: j.paymentDisputedAt };
  else if (pay === 'claimed') s2 = { state: 'current', text: 'Waiting for househelp to confirm' };
  else s2 = { state: 'pending', text: 'Househelp to confirm' };
  let s3;
  if (pay !== 'confirmed') s3 = { state: 'pending', text: 'Platform fee (after confirmation)' };
  else if (fee === 'claimed' || fee === 'confirmed') s3 = { state: 'done', text: `Househelp paid ${naira(j.commission)} fee`, at: j.commissionClaimedAt };
  else s3 = { state: 'current', text: `Househelp to pay ${naira(j.commission)} fee` };
  let s4;
  if (fee === 'confirmed') s4 = { state: 'done', text: 'You confirmed the fee', at: j.commissionConfirmedAt };
  else if (fee === 'claimed') s4 = { state: 'current', text: 'Waiting for YOU to confirm' };
  else s4 = { state: 'pending', text: 'Your confirmation' };
  return [s1, s2, s3, s4];
};

const overall = (j) => {
  if (j.paymentStatus === 'disputed') return { text: 'Denied by househelp', tone: 'bad' };
  if (j.commissionStatus === 'confirmed') return { text: 'Complete', tone: 'good' };
  if (j.commissionStatus === 'claimed') return { text: 'Awaiting you', tone: 'warn' };
  if (j.paymentStatus === 'confirmed') return { text: 'Fee outstanding', tone: 'warn' };
  return { text: 'In progress', tone: 'info' };
};

const TONE = { good: '#0a7a22', bad: '#B42318', warn: '#B7791F', info: '#1d5fbf', pending: '#98A2B3', done: '#0a7a22', current: '#B7791F' };

const PaymentCard = ({ j }) => {
  const [open, setOpen] = useState(false);
  const o = overall(j);
  const log = (j.paymentLog || []).slice().sort((a, b) => a.at - b.at);
  return (
    <Card>
      <View style={styles.rowTop}>
        <View style={{ flex: 1 }}>
          <Text style={type.h2} numberOfLines={1}>{j.clientName || 'Client'} → {j.househelpName || 'Househelp'}</Text>
          <Text style={styles.hint}>{naira(j.amountClaimed || j.totalCost)} · job {String(j.id).slice(0, 8)}</Text>
        </View>
        <View style={[styles.pill, { backgroundColor: TONE[o.tone] }]}>
          <Text style={styles.pillText}>{o.text}</Text>
        </View>
      </View>

      {stages(j).map((st, i, arr) => (
        <View key={i} style={styles.stageRow}>
          <View style={styles.rail}>
            <View style={[styles.dot, { backgroundColor: TONE[st.state] || TONE.pending }]}>
              {st.state === 'done' ? <Ionicons name="checkmark" size={11} color="#fff" /> : null}
              {st.state === 'bad' ? <Ionicons name="close" size={11} color="#fff" /> : null}
            </View>
            {i < arr.length - 1 ? <View style={[styles.line, { backgroundColor: st.state === 'done' ? TONE.done : '#E4E7EC' }]} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: 12 }}>
            <Text style={[styles.stageText, st.state === 'pending' && { color: colors.muted }]}>{st.text}</Text>
            {st.at ? <Text style={styles.hint}>{when(st.at)}</Text> : null}
          </View>
        </View>
      ))}

      {log.length ? (
        <>
          <TouchableOpacity onPress={() => setOpen(!open)} style={{ paddingVertical: 4 }}>
            <Text style={styles.link}>{open ? 'Hide full log' : `Show full log (${log.length})`}</Text>
          </TouchableOpacity>
          {open
            ? log.map((e, i) => (
                <View key={i} style={styles.logRow}>
                  <Text style={styles.hint}>{when(e.at)}</Text>
                  <Text style={[styles.logText, EVENT_TONE[e.event] === 'bad' && { color: TONE.bad }, EVENT_TONE[e.event] === 'good' && { color: TONE.good }]}>
                    {(EVENT_TEXT[e.event] || (() => e.event))(e)}
                  </Text>
                </View>
              ))
            : null}
        </>
      ) : null}
    </Card>
  );
};

const JobCard = ({ j }) => {
  const [open, setOpen] = useState(false);
  const p = jobProcesses(j);
  const tone = p.cancelled ? 'pending' : p.complete ? 'good' : p.needsAttention ? 'bad' : 'warn';
  return (
    <Card>
      <TouchableOpacity activeOpacity={0.8} onPress={() => setOpen(!open)}>
        <View style={styles.rowTop}>
          <View style={{ flex: 1 }}>
            <Text style={type.h2} numberOfLines={1}>{j.clientName || 'Client'} → {j.househelpName || 'no househelp yet'}</Text>
            <Text style={styles.hint}>{naira(j.totalCost)} · {j.requestType || 'Part-time'} · {String(j.id).slice(0, 8)}</Text>
          </View>
          <View style={[styles.pill, { backgroundColor: TONE[tone] }]}>
            <Text style={styles.pillText}>{jobHeadline(j)}</Text>
          </View>
        </View>
        <ProcessChips job={j} />
      </TouchableOpacity>
      {open
        ? PROCESS_KEYS.map((k) => (
            <View key={k} style={{ marginTop: space.sm }}>
              <Text style={styles.stageText}>{PROCESS_LABEL[k]} · {p.processes[k].status}</Text>
              {p.processes[k].steps.map((st, i) => (
                <View key={i} style={styles.logRow}>
                  <Text style={[styles.logText, st.bad && { color: TONE.bad }, !st.done && !st.bad && { color: colors.muted }]}>
                    {st.done ? '✓ ' : st.bad ? '✗ ' : '○ '}
                    {st.label}
                  </Text>
                  {st.at ? <Text style={styles.hint}>{when(st.at)}</Text> : null}
                </View>
              ))}
            </View>
          ))
        : <Text style={styles.link}>Tap to see every step</Text>}
    </Card>
  );
};

// Live list for one query; each page re-renders as money is confirmed.
const useLive = (make, deps = []) => {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const unsub = make().onSnapshot(
      (qs) => setRows(qs.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => console.log('admin listener', e?.code)
    );
    return () => unsub();
  }, deps);
  return rows;
};

function AdminDashboard({ navigation }) {
  const insets = useSafeAreaInsets();
  const [ok, setOk] = useState(false);
  const [tab, setTab] = useState('jobs');
  const [busyId, setBusyId] = useState(null);
  const [filter, setFilter] = useState('all');
  const [jobFilter, setJobFilter] = useState('all');

  // Only the owner's signed-in account may see this screen.
  useEffect(() => {
    if (isAdminUser()) setOk(true);
    else navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  }, []);

  const claimed = useLive(() => db.collection('partimeRequest').where('commissionStatus', '==', 'claimed'));
  const owed = useLive(() => db.collection('partimeRequest').where('commissionStatus', '==', 'owed'));
  const received = useLive(() => db.collection('partimeRequest').where('commissionStatus', '==', 'confirmed'));
  const jobs = useLive(() => db.collection('partimeRequest').limit(150));
  const payments = useLive(() => db.collection('partimeRequest').where('paymentStatus', 'in', ['claimed', 'confirmed', 'disputed']));
  const feesClaimed = useLive(() => db.collection('fulltimeRequest').where('requestFee.status', '==', 'claimed'));
  const feesConfirmed = useLive(() => db.collection('fulltimeRequest').where('requestFee.status', '==', 'confirmed'));

  const totals = useMemo(
    () => ({
      awaiting: sum(claimed, (j) => j.commission) + sum(feesClaimed, (f) => f.requestFee?.amount),
      outstanding: sum(owed, (j) => j.commission),
      received: sum(received, (j) => j.commission) + sum(feesConfirmed, (f) => f.requestFee?.amount),
    }),
    [claimed, owed, received, feesClaimed, feesConfirmed]
  );

  const decide = (title, text, confirmed, run, id) =>
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: confirmed ? 'Yes, received' : 'Not received',
        style: confirmed ? 'default' : 'destructive',
        onPress: async () => {
          setBusyId(id);
          try {
            await run();
          } catch (e) {
            Alert.alert('Could not update', e instanceof FlowError ? e.message : 'Check your connection and try again.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);

  const logout = async () => {
    await signOut().catch(() => {});
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  if (!ok) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const Stat = ({ label, value, tint }) => (
    <View style={[styles.stat, { borderColor: tint }]}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color: tint }]}>{naira(value)}</Text>
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Admin</Text>
          <Text style={styles.sub}>{ADMIN_EMAIL}</Text>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logout} accessibilityLabel="Log out">
          <Ionicons name="log-out-outline" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.stats}>
          <Stat label="Awaiting you" value={totals.awaiting} tint="#B7791F" />
          <Stat label="Outstanding" value={totals.outstanding} tint="#B42318" />
          <Stat label="Received" value={totals.received} tint={colors.primary} />
        </View>

        <View style={styles.tabs}>
          {[
            ['jobs', `Jobs (${jobs.length})`],
            ['payments', `Payments (${payments.length})`],
            ['commissions', `Fees (${claimed.length})`],
            ['fees', `Requests (${feesClaimed.length})`],
          ].map(([k, label]) => (
            <TouchableOpacity key={k} style={[styles.tab, tab === k && styles.tabOn]} onPress={() => setTab(k)}>
              <Text style={[styles.tabText, tab === k && { color: colors.white }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'jobs' ? (
          <>
            <Text style={styles.hint}>Every job has three processes to complete: 1. Match, 2. Work, 3. Pay.</Text>
            <View style={styles.filters}>
              {[['all', 'All'], ['active', 'Active'], ['attention', 'Needs attention'], ['complete', 'Complete'], ['cancelled', 'Cancelled']].map(([k, label]) => (
                <TouchableOpacity key={k} style={[styles.filter, jobFilter === k && styles.filterOn]} onPress={() => setJobFilter(k)}>
                  <Text style={[styles.filterText, jobFilter === k && { color: colors.white }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {(() => {
              const toMs = (v) => (v?.toDate ? v.toDate().getTime() : Number(v) || 0);
              const list = jobs
                .filter((j) => {
                  const p = jobProcesses(j);
                  return jobFilter === 'all'
                    || (jobFilter === 'cancelled' && p.cancelled)
                    || (jobFilter === 'complete' && p.complete)
                    || (jobFilter === 'attention' && p.needsAttention)
                    || (jobFilter === 'active' && !p.cancelled && !p.complete);
                })
                .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
              return list.length === 0 ? <Text style={styles.empty}>No jobs here.</Text> : list.map((j) => <JobCard key={j.id} j={j} />);
            })()}
          </>
        ) : null}

        {tab === 'payments' ? (
          <>
            <View style={styles.filters}>
              {[['all', 'All'], ['progress', 'In progress'], ['denied', 'Denied'], ['done', 'Complete']].map(([k, label]) => (
                <TouchableOpacity key={k} style={[styles.filter, filter === k && styles.filterOn]} onPress={() => setFilter(k)}>
                  <Text style={[styles.filterText, filter === k && { color: colors.white }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {(() => {
              const latest = (j) => Math.max(j.commissionConfirmedAt || 0, j.commissionClaimedAt || 0, j.paymentConfirmedAt || 0, j.paymentDisputedAt || 0, j.paymentClaimedAt || 0);
              const list = payments
                .filter((j) => {
                  const o = overall(j).tone;
                  return filter === 'all' || (filter === 'denied' && o === 'bad') || (filter === 'done' && o === 'good') || (filter === 'progress' && (o === 'info' || o === 'warn'));
                })
                .sort((a, b) => latest(b) - latest(a));
              return list.length === 0 ? <Text style={styles.empty}>No payments here yet.</Text> : list.map((j) => <PaymentCard key={j.id} j={j} />);
            })()}
          </>
        ) : null}

        {tab === 'commissions' ? (
          <>
            <Text style={styles.section}>Waiting for your confirmation</Text>
            {claimed.length === 0 ? <Text style={styles.empty}>Nothing to confirm right now.</Text> : null}
            {claimed.map((j) => (
              <Card key={j.id}>
                <Text style={type.h2}>{naira(j.commission)} from {j.househelpName || 'househelp'}</Text>
                <InfoRow label="Job price" value={naira(j.amountPaid)} />
                <InfoRow label="Client" value={j.clientName} />
                <InfoRow label="Reference" value={j.commissionReference || '—'} />
                <InfoRow label="Said paid" value={when(j.commissionClaimedAt)} />
                <InfoRow label="Job" value={j.id} last />
                <Text style={styles.hint}>Check your Moniepoint statement before confirming.</Text>
                <View style={styles.actions}>
                  <Button
                    title="Received" style={{ flex: 1 }} disabled={busyId === j.id}
                    onPress={() => decide('Confirm payment', `Did ${naira(j.commission)} from ${j.househelpName} arrive?`, true, () => setCommissionDecision(j.id, true), j.id)}
                  />
                  <Button
                    title="Not received" variant="secondary" style={{ flex: 1 }} disabled={busyId === j.id}
                    onPress={() => decide('Not received', 'The househelp will be told to pay again.', false, () => setCommissionDecision(j.id, false, 'Not received'), j.id)}
                  />
                </View>
              </Card>
            ))}

            <Text style={styles.section}>Outstanding (not paid yet) · {naira(totals.outstanding)}</Text>
            {owed.length === 0 ? <Text style={styles.empty}>No unpaid fees.</Text> : null}
            {owed.map((j) => (
              <Card key={j.id}>
                <InfoRow label="Househelp" value={j.househelpName} />
                <InfoRow label="Fee owed" value={naira(j.commission)} />
                <InfoRow label="Job completed" value={j.completedAt ? new Date(j.completedAt).toLocaleString() : '—'} last />
              </Card>
            ))}

            <Text style={styles.section}>Received</Text>
            {received.length === 0 ? <Text style={styles.empty}>Nothing confirmed yet.</Text> : null}
            {received
              .sort((a, b) => (b.commissionConfirmedAt || 0) - (a.commissionConfirmedAt || 0))
              .slice(0, 20)
              .map((j) => (
                <Card key={j.id}>
                  <InfoRow label="Househelp" value={j.househelpName} />
                  <InfoRow label="Fee" value={naira(j.commission)} />
                  <InfoRow label="Confirmed" value={when(j.commissionConfirmedAt)} last />
                </Card>
              ))}
          </>
        ) : null}

        {tab === 'fees' ? (
          <>
            <Text style={styles.section}>Full-time request fees waiting for you</Text>
            {feesClaimed.length === 0 ? <Text style={styles.empty}>Nothing to confirm right now.</Text> : null}
            {feesClaimed.map((f) => {
              const c = f.clientData || {};
              const name = [c.firstname, c.lastname].filter(Boolean).join(' ') || 'Client';
              return (
                <Card key={f.id}>
                  <Text style={type.h2}>{naira(f.requestFee?.amount)} from {name}</Text>
                  <InfoRow label="Request" value={f.requestType} />
                  <InfoRow label="Phone" value={c.phone} />
                  <InfoRow label="Reference" value={f.requestFee?.reference || '—'} />
                  <InfoRow label="Said paid" value={when(f.requestFee?.paidAt)} last />
                  <Text style={styles.hint}>Check your Moniepoint statement before confirming.</Text>
                  <View style={styles.actions}>
                    <Button
                      title="Received" style={{ flex: 1 }} disabled={busyId === f.id}
                      onPress={() => decide('Confirm fee', `Did ${naira(f.requestFee?.amount)} from ${name} arrive?`, true, () => setRequestFeeDecision(f.id, true), f.id)}
                    />
                    <Button
                      title="Not received" variant="secondary" style={{ flex: 1 }} disabled={busyId === f.id}
                      onPress={() => decide('Not received', 'The request stays unconfirmed.', false, () => setRequestFeeDecision(f.id, false, 'Not received'), f.id)}
                    />
                  </View>
                </Card>
              );
            })}
            <Text style={styles.section}>Confirmed</Text>
            {feesConfirmed.length === 0 ? <Text style={styles.empty}>Nothing confirmed yet.</Text> : null}
            {feesConfirmed.slice(0, 20).map((f) => (
              <Card key={f.id}>
                <InfoRow label="Request" value={f.requestType} />
                <InfoRow label="Fee" value={naira(f.requestFee?.amount)} />
                <InfoRow label="Confirmed" value={when(f.requestFee?.confirmedAt)} last />
              </Card>
            ))}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { backgroundColor: colors.primary, paddingHorizontal: space.lg, paddingBottom: space.lg, flexDirection: 'row', alignItems: 'center' },
  title: { color: colors.white, fontSize: 24, fontWeight: '900' },
  sub: { color: colors.white, opacity: 0.85, fontSize: 12 },
  logout: { padding: 10 },
  content: { padding: space.lg, paddingBottom: 60 },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1.5, padding: space.md, ...shadow },
  statLabel: { fontSize: 11, color: colors.muted, fontWeight: '700' },
  statValue: { fontSize: 16, fontWeight: '900', marginTop: 2 },
  tabs: { flexDirection: 'row', gap: space.sm, marginVertical: space.lg },
  tab: { flex: 1, paddingVertical: 10, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', backgroundColor: colors.white },
  tabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontWeight: '800', color: colors.text, fontSize: 13 },
  section: { ...type.h2, marginTop: space.lg, marginBottom: space.sm },
  empty: { color: colors.muted, marginBottom: space.sm },
  hint: { color: colors.muted, fontSize: 12, marginVertical: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  pill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  stageRow: { flexDirection: 'row', gap: space.md },
  rail: { alignItems: 'center', width: 18 },
  dot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, width: 2, marginTop: 2, marginBottom: -2 },
  stageText: { fontSize: 14, fontWeight: '700', color: colors.text },
  link: { color: colors.primary, fontWeight: '800', fontSize: 13 },
  logRow: { paddingVertical: 4, borderTopWidth: 1, borderTopColor: '#EEF0F3' },
  logText: { fontSize: 13, color: colors.text },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  filter: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white },
  filterOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { fontSize: 12, fontWeight: '800', color: colors.text },
  actions: { flexDirection: 'row', gap: space.sm },
});

export { AdminDashboard };
