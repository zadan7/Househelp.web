import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { useUser, useRole, useIsHydrated } from '../store';
import { colors } from './theme';

/**
 * Wraps a dashboard screen so it only shows for a signed-in user of the right role.
 * Once saved data has loaded: no saved user -> login page; signed in as the other role -> own dashboard.
 */
export const withAuthGuard = (Screen, requiredRole) => {
  const Guarded = (props) => {
    const user = useUser();
    const role = useRole();
    const hydrated = useIsHydrated();
    const { navigation } = props;
    const allowed = hydrated && !!user && role === requiredRole;

    useEffect(() => {
      if (!hydrated || allowed) return;
      const target = user && role ? (role === 'househelp' ? 'hdashboard' : 'cdashboard') : 'login';
      navigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: target }] }));
    }, [hydrated, allowed, user, role, navigation]);

    if (!allowed) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    }
    return <Screen {...props} />;
  };
  Guarded.displayName = `Guarded(${Screen.displayName || Screen.name || 'Screen'})`;
  return Guarded;
};
