import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { jobProcesses, PROCESS_KEYS, PROCESS_LABEL } from '../services/jobProcesses';
import { colors, space, radius } from './theme';

const TONE = {
  done: { bg: '#0a7a22', icon: 'checkmark-circle' },
  active: { bg: '#B7791F', icon: 'ellipse' },
  locked: { bg: '#98A2B3', icon: 'lock-closed' },
  attention: { bg: '#B42318', icon: 'alert-circle' },
  cancelled: { bg: '#98A2B3', icon: 'close-circle' },
};

/** The job's three processes as a row of chips: Match -> Work -> Pay. */
export const ProcessChips = ({ job }) => {
  const { processes } = jobProcesses(job);
  return (
    <View style={styles.row}>
      {PROCESS_KEYS.map((k, i) => {
        const t = TONE[processes[k].status];
        return (
          <React.Fragment key={k}>
            <View style={[styles.chip, { backgroundColor: t.bg }]}>
              <Ionicons name={t.icon} size={13} color="#fff" />
              <Text style={styles.text}>{i + 1}. {PROCESS_LABEL[k]}</Text>
            </View>
            {i < 2 ? <Ionicons name="chevron-forward" size={14} color={colors.muted} /> : null}
          </React.Fragment>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginVertical: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  text: { color: '#fff', fontSize: 11, fontWeight: '800' },
});
