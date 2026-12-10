import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Screen, ScreenHeader } from '../component/ui';
import { colors, space, radius, type, shadow } from '../component/theme';
import { SERVICES } from '../services/catalog';

// Every service the client can order, from one list (services/catalog.js).
function Request({ navigation }) {
  const open = async (s) => {
    if (s.status !== 'live') {
      return Alert.alert('Coming soon', `${s.title} is not available yet. We will let you know when it is.`);
    }
    if (s.fulltime) {
      // Full-time needs the client's details (and pays the request fee). Guests give them first.
      let loggedIn = false;
      try {
        loggedIn = !!(await AsyncStorage.getItem('clientdata'));
      } catch (e) {}
      return loggedIn
        ? navigation.navigate(s.route)
        : navigation.navigate('Partdetails', { fulltimeRoute: s.route });
    }
    navigation.navigate(s.route, s.params);
  };

  return (
    <Screen>
      <ScreenHeader
        title="What do you need?"
        subtitle="Choose the service that fits. No account needed."
        onBack={() => navigation.goBack()}
      />
      {SERVICES.map((s) => {
        const soon = s.status !== 'live';
        return (
          <TouchableOpacity key={s.id} style={[styles.option, soon && { opacity: 0.6 }]} activeOpacity={0.85} onPress={() => open(s)}>
            <View style={styles.icon}>
              <Ionicons name={s.icon} size={26} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.h2}>
                {s.title}
                {soon ? <Text style={styles.soon}>  · Coming soon</Text> : null}
              </Text>
              <Text style={styles.text}>{s.text}</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={colors.muted} />
          </TouchableOpacity>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white,
    borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, ...shadow,
  },
  icon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 },
  soon: { color: colors.muted, fontSize: 12, fontWeight: '600' },
});

export { Request };
