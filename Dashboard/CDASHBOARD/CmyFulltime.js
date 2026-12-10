import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, Linking, Alert, Modal, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../../pages/firebase';
import { useUser } from '../../store';
import { Cmenu } from '../../component/Menu';
import { Header2 } from '../../component/Header';
import { Card, InfoRow, Button, Field, Select } from '../../component/ui';
import { getBankName } from '../../services/banks';
import {
  hireApplicant, claimSalary, endEmployment, nextDue, periodKey, periodLabel,
  scheduleSalaryReminders, parseSalary,
} from '../../services/salary';
import { colors, space, radius, type, shadow } from '../../component/theme';

const FEE_TEXT = {
  claimed: 'Fee payment awaiting company confirmation',
  confirmed: 'Fee confirmed',
  rejected: 'Fee not received. Contact support',
};

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;
const label = (t) => (t === 'fulltime-livein' ? 'Live-in' : t === 'fulltime-liveout' ? 'Live-out' : 'Full-time');
const call = (n) => n && Linking.openURL(`tel:${n}`);

const confirmAction = (title, message, onYes) =>
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Yes', onPress: onYes }]);

const Applicant = ({ h, request, onHire, onDecline }) => {
  const hired = request.hiredHelper?.id === h.id;
  const open = request.status !== 'hired' && request.status !== 'closed';
  const feeOk = request.requestFee?.status === 'confirmed';
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [guarantor, setGuarantor] = useState(null);
  const photo = h.facepicture || h.facePicture || h.url;
  const phone = h.phone || h.phonenumber;
  const jobs = Array.isArray(h.selectedJobs) ? h.selectedJobs.join(', ') : h.selectedJobs;

  useEffect(() => {
    if (!feeOk || !h.code) { setGuarantor(null); return undefined; }
    let alive = true;
    db.collection('guarantors').where('code', '==', h.code).limit(1).get()
      .then((snap) => {
        if (alive) setGuarantor(snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() });
      })
      .catch(() => { if (alive) setGuarantor(null); });
    return () => { alive = false; };
  }, [feeOk, h.code]);

  return (
    <View style={styles.applicant}>
      <View style={styles.row}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={22} color={colors.primary} /></View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={type.h2} numberOfLines={1}>{[h.firstname, h.lastname].filter(Boolean).join(' ') || 'Househelp'}</Text>
          <Text style={styles.meta} numberOfLines={1}>{[h.lga, h.state].filter(Boolean).join(', ')}</Text>
        </View>
        {hired ? <Text style={styles.hiredTag}>Hired</Text> : null}
      </View>

      {feeOk ? (
        <>
          {phone ? <InfoRow label="Phone" value={phone} /> : null}
          <InfoRow label="Gender" value={h.gender} />
          <InfoRow label="Date of birth" value={h.dateOfBirth} />
          <InfoRow label="Employment type" value={h.employmentType} />
          <InfoRow label="Experience" value={h.experience ? `${h.experience} years` : null} />
          <InfoRow label="Jobs" value={jobs} last />
        </>
      ) : (
        <Text style={styles.lockNote}>Full househelp details unlock after the request fee is confirmed.</Text>
      )}

      {feeOk ? (
        <Button title="View full details" variant="secondary" onPress={() => setDetailsVisible(true)} />
      ) : null}

      {open ? (
        <View style={styles.actions}>
          {phone ? <Button title="Call" variant="secondary" style={{ flex: 1 }} onPress={() => call(phone)} /> : null}
          <Button title="Decline" variant="secondary" style={{ flex: 1 }} onPress={() => confirmAction('Decline applicant', 'Remove this househelp from your applicants?', () => onDecline(h))} />
          <Button
            title="Hire"
            style={{ flex: 1 }}
            disabled={!feeOk}
            onPress={() => confirmAction('Hire this househelp', 'Other applicants will be closed out and your request stops showing to househelps.', () => onHire(h))}
          />
        </View>
      ) : null}

      <Modal animationType="slide" transparent visible={detailsVisible} onRequestClose={() => setDetailsVisible(false)}>
        <View style={styles.overlay}>
          <ScrollView style={styles.detailSheet} contentContainerStyle={styles.detailContent}>
            <View style={styles.detailHeader}>
              {photo ? (
                <Image source={{ uri: photo }} style={styles.detailAvatar} />
              ) : (
                <View style={[styles.detailAvatar, styles.avatarEmpty]}><Ionicons name="person" size={34} color={colors.primary} /></View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={type.h1}>{[h.firstname, h.lastname].filter(Boolean).join(' ') || 'Househelp'}</Text>
                <Text style={styles.meta}>{h.code ? `Househelp code: ${h.code}` : 'Househelp profile'}</Text>
              </View>
            </View>

            <Text style={[type.h2, { marginTop: space.md }]}>Personal details</Text>
            <InfoRow label="Phone" value={phone} />
            <InfoRow label="Email" value={h.email} />
            <InfoRow label="Gender" value={h.gender} />
            <InfoRow label="Date of birth" value={h.dateOfBirth} />
            <InfoRow label="Address" value={h.address} />
            <InfoRow label="LGA" value={h.lga} />
            <InfoRow label="State" value={h.state} last />

            <Text style={[type.h2, { marginTop: space.md }]}>Work details</Text>
            <InfoRow label="Employment type" value={h.employmentType} />
            <InfoRow label="Experience" value={h.experience ? `${h.experience} years` : null} />
            <InfoRow label="Jobs" value={jobs} />
            <InfoRow label="Bank code" value={h.bankcode || h.hbankcode} />
            <InfoRow label="Account number" value={h.accountnumber || h.haccountnumber} last />

            <Text style={[type.h2, { marginTop: space.md }]}>Guarantor</Text>
            {guarantor ? (
              <>
                <InfoRow label="Name" value={[guarantor.firstName, guarantor.lastName].filter(Boolean).join(' ')} />
                <InfoRow label="Relationship" value={guarantor.relationship} />
                <InfoRow label="Phone" value={guarantor.phone} />
                <InfoRow label="Email" value={guarantor.email} />
                <InfoRow label="Occupation" value={guarantor.occupation} />
                <InfoRow label="Address" value={guarantor.address} />
                <InfoRow label="Company" value={guarantor.companyName} last />
              </>
            ) : (
              <Text style={styles.meta}>No guarantor on file yet.</Text>
            )}

            <Button title="Close details" variant="secondary" onPress={() => setDetailsVisible(false)} />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
};

const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;

const Employment = ({ r, navigation }) => {
  const emp = r.employment;
  const h = emp?.helper || {};
  const payments = r.salaryPayments || [];
  const due = nextDue(emp, payments);
  const period = due ? periodKey(due) : null;
  const pending = payments.find((p) => p.status === 'claimed');
  const [bank, setBank] = useState('');
  const [paying, setPaying] = useState(false);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const acct = String(h.accountnumber || h.haccountnumber || '');

  useEffect(() => { getBankName(h.bankcode).then(setBank); }, [h.bankcode]);
  // Keep the rolling window of salary reminders topped up whenever this is opened.
  useEffect(() => { scheduleSalaryReminders('client', r); }, [r.id, payments.length, emp?.status]);

  if (!emp) return null;
  const submit = async () => {
    setBusy(true);
    try {
      await claimSalary(r.id, period, reference.trim());
      setPaying(false);
      setReference('');
    } catch (e) {
      Alert.alert('Could not record', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.employment}>
      <Text style={type.h2}>Employment</Text>
      <InfoRow label="Househelp" value={[h.firstname, h.lastname].filter(Boolean).join(' ')} />
      <InfoRow label="Monthly salary" value={naira(emp.amount)} />
      <InfoRow label="Salary day" value={`${ordinal(emp.payDay)} of every month`} />
      <InfoRow
        label="Next salary"
        value={emp.status !== 'active' ? 'Employment ended' : due ? `${due.toLocaleDateString()} (${periodLabel(period)})` : '—'}
        last
      />
      {emp.status === 'active' && due ? (
        pending ? (
          <Text style={styles.note}>You marked {periodLabel(pending.period)} as paid. Waiting for the househelp to confirm.</Text>
        ) : (
          <Button title={`Record ${periodLabel(period)} salary payment`} onPress={() => setPaying(true)} />
        )
      ) : null}
      <View style={styles.actions}>
        <Button title="Salary history" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate('csalaryhistory', { requestId: r.id })} />
        {emp.status === 'active' ? (
          <Button
            title="End employment"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => confirmAction('End employment', 'Salary reminders stop. Receipts stay in your history.', () => endEmployment(r.id).catch((e) => Alert.alert('Error', e?.message || 'Try again.')))}
          />
        ) : null}
      </View>

      <Modal animationType="slide" transparent visible={paying} onRequestClose={() => setPaying(false)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={type.h2}>Pay {naira(emp.amount)}</Text>
            <Text style={styles.meta}>Transfer to {h.firstname || 'the househelp'}'s account, then tap "I have paid".</Text>
            <Text style={type.h2}>{bank || (h.bankcode ? `Bank code ${h.bankcode}` : 'Ask the househelp for bank details')}</Text>
            {acct ? <Text style={{ fontSize: 24, fontWeight: '900', letterSpacing: 1.5 }} selectable>{acct}</Text> : null}
            <Field placeholder="Transfer reference (optional)" value={reference} onChangeText={setReference} />
            <Button title="I have paid" loading={busy} onPress={submit} />
            <Button title="Cancel" variant="secondary" onPress={() => setPaying(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const RequestCard = ({ r, navigation }) => {
  const applicants = Array.isArray(r.acceptedHelpers) ? r.acceptedHelpers : [];
  const feeStatus = r.requestFee?.status;
  const closed = r.status === 'closed';
  const ref = db.collection('fulltimeRequest').doc(r.id);

  const [hiring, setHiring] = useState(null);
  const [payDay, setPayDay] = useState('28');
  const [busy, setBusy] = useState(false);
  const startHire = (h) => setHiring(h);
  const hire = async () => {
    setBusy(true);
    try {
      await hireApplicant(r.id, hiring, payDay);
      setHiring(null);
    } catch (e) {
      Alert.alert('Could not hire', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const decline = (h) =>
    ref.update({
      acceptedHelpers: applicants.filter((a) => a?.id !== h.id),
      declinedHelperIds: [...(r.declinedHelperIds || []), h.id],
      ...(applicants.length <= 1 && r.status === 'applied' ? { status: 'pending' } : {}),
    }).catch(() => Alert.alert('Error', 'Could not decline. Please try again.'));
  const close = () =>
    ref.update({ status: 'closed', closedAt: Date.now() })
      .catch(() => Alert.alert('Error', 'Could not close the request. Please try again.'));

  return (
    <Card title={`${label(r.requestType)} request`} icon="briefcase-outline">
      <InfoRow label="Salary" value={r.salary} />
      <InfoRow label="Description" value={r.description} />
      <InfoRow label="Status" value={r.status === 'hired' ? 'Hired' : closed ? 'Closed' : applicants.length ? 'Applicants received' : 'Waiting for applicants'} />
      <InfoRow label="Request fee" value={FEE_TEXT[feeStatus] || 'Not paid'} last />
      {feeStatus !== 'confirmed' && applicants.length ? (
        <Text style={styles.note}>You can hire once the company confirms your request fee.</Text>
      ) : null}

      <Text style={[type.h2, { marginTop: space.md }]}>Applicants ({applicants.length})</Text>
      {applicants.length === 0 ? (
        <Text style={styles.meta}>No househelp has applied yet.</Text>
      ) : (
        applicants.map((h, i) => <Applicant key={h?.id || i} h={h || {}} request={r} onHire={startHire} onDecline={decline} />)
      )}

      {r.status !== 'hired' && !closed ? (
        <Button
          title="Close request"
          variant="secondary"
          onPress={() => confirmAction('Close request', 'Househelps will no longer see or apply to this request.', close)}
        />
      ) : null}

      {r.status === 'hired' ? <Employment r={r} navigation={navigation} /> : null}

      <Modal animationType="slide" transparent visible={!!hiring} onRequestClose={() => setHiring(null)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={type.h2}>Hire {hiring?.firstname || 'this househelp'}</Text>
            <Text style={styles.meta}>
              Salary of {naira(parseSalary(r.salary))} is paid monthly. Choose the day of the month it is due. We will remind you the day before and on the day.
            </Text>
            <Select
              label="Salary day of the month"
              value={payDay}
              onChange={setPayDay}
              items={Array.from({ length: 28 }, (_, i) => String(i + 1))}
            />
            <Button title="Confirm hire" loading={busy} onPress={hire} />
            <Button title="Cancel" variant="secondary" onPress={() => setHiring(null)} />
          </View>
        </View>
      </Modal>
    </Card>
  );
};

const CmyFulltime = ({ navigation }) => {
  const user = useUser();
  const [requests, setRequests] = useState(null);

  useEffect(() => {
    if (!user?.id) { setRequests([]); return undefined; }
    return db.collection('fulltimeRequest').where('clientData.id', '==', user.id).onSnapshot(
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setRequests(list);
      },
      () => setRequests([])
    );
  }, [user?.id]);

  return (
    <View style={styles.root}>
      <Header2 />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={type.h1}>My full-time requests</Text>
        <Text style={styles.meta}>See who applied, then hire or decline.</Text>
        <View style={{ marginTop: space.lg }}>
          {requests === null ? null : requests.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="briefcase-outline" size={40} color={colors.muted} />
              <Text style={styles.meta}>You have not made a full-time request yet.</Text>
              <Button title="Request a full-time househelp" onPress={() => navigation.navigate('cfulltimeselection')} />
            </View>
          ) : (
            requests.map((r) => <RequestCard key={r.id} r={r} navigation={navigation} />)
          )}
        </View>
      </ScrollView>
      <Cmenu navigation={navigation} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 110 },
  meta: { color: colors.muted, fontSize: 13 },
  note: { color: colors.muted, fontSize: 12, marginTop: space.sm },
  empty: { alignItems: 'center', gap: space.md, marginTop: space.xl },
  applicant: { backgroundColor: colors.bg, borderRadius: radius.md, padding: space.md, marginTop: space.sm, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  detailAvatar: { width: 72, height: 72, borderRadius: 36 },
  avatarEmpty: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  lockNote: { color: colors.muted, fontSize: 12, marginVertical: space.xs },
  actions: { flexDirection: 'row', gap: space.sm },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  detailSheet: { maxHeight: '88%', backgroundColor: colors.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  detailContent: { padding: space.xl, paddingBottom: space.xxl, gap: space.sm },
  employment: { marginTop: space.md, gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: colors.white, padding: space.xl, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, gap: space.md },
  hiredTag: { color: colors.primary, fontWeight: '800' },
});

export { CmyFulltime };
