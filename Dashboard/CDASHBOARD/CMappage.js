import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  Platform,
} from 'react-native';
import Mapbox from '@rnmapbox/maps';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FontAwesome, Ionicons } from '@expo/vector-icons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { db } from '../../pages/firebase';
import { authFetch } from '../../services/authFetch';
import { confirmHousehelp, cancelJob as flowCancel, ageMs, LIMITS, FlowError } from '../../services/jobFlow';
import { Cmenu } from '../../component/Menu';

// In Expo, only variables that start with EXPO_PUBLIC_ are available inside the app.
// Put EXPO_PUBLIC_MAPBOX_TOKEN in your .env (and in EAS secrets), then make a new build.
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
const MAP_STYLE_URL = MAPBOX_TOKEN ? Mapbox.StyleURL.Light : 'https://demotiles.maplibre.org/style.json';
if (MAPBOX_TOKEN) Mapbox.setAccessToken(MAPBOX_TOKEN);

const NOTIFY_URL = 'https://househelp-app-h28t.vercel.app/sendNotificationToUser';
// Some profiles hold placeholders like "browser-notifications-enabled" instead of a real token.
const isExpoToken = (t) => /^Expo(nent)?PushToken\[.+\]$/.test(String(t || ''));
const notificationTargetsFor = (profile) => [
  profile?.webPushToken && { token: profile.webPushToken, platform: 'web' },
  profile?.fcmtoken && { token: profile.fcmtoken, platform: 'native' },
  isExpoToken(profile?.expotoken) && { token: profile.expotoken, platform: 'expo' },
].filter((target) => target?.token);

// If you know the exact field that stores the house-front picture, put its name here
// (for example 'housefront' or 'housePicture'). Leave it as null to auto-detect.
const HOUSE_PHOTO_FIELD = null;
const DEFAULT_MAP_LOCATION = { latitude: 6.5244, longitude: 3.3792 };

const U = {
  black: '#0cb525',
  white: '#FFFFFF',
  grey1: '#F6F6F6',
  grey2: '#EEEEEE',
  grey3: '#DDDDDD',
  text: '#000000',
  muted: '#6B6B6B',
  blue: '#276EF1',
  star: '#F5B700',
  green: '#0cb525',
};

const lift = {
  shadowColor: '#000',
  shadowOpacity: 0.18,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 8,
};

const getCoords = (helper) => {
  try {
    if (!helper?.location) return null;
    const loc = typeof helper.location === 'string' ? JSON.parse(helper.location) : helper.location;
    const lat = parseFloat(loc?.latitude);
    const lng = parseFloat(loc?.longitude);
    if (isNaN(lat) || isNaN(lng)) return null;
    return [lng, lat]; // Mapbox order: [longitude, latitude]
  } catch (e) {
    return null;
  }
};

// The picture is saved as data.url (uploaded link) or data.uri (local file).
// We check both, plus a few common fallbacks, and prefer the hosted url.
const getPhoto = (helper) => {
  if (!helper) return null;
  const candidates = [
    helper.data?.url,
    helper.data?.uri,
    helper.url,
    helper.uri,
    helper.photo?.url,
    helper.photo?.uri,
    helper.picture?.url,
    helper.picture?.uri,
    typeof helper.photo === 'string' ? helper.photo : null,
    typeof helper.picture === 'string' ? helper.picture : null,
    typeof helper.image === 'string' ? helper.image : null,
  ];
  const found = candidates.find((c) => typeof c === 'string' && c.trim().length > 0);
  return found ? found.trim() : null;
};

// ---- House-front picture of the client -------------------------------------------------------
const IMAGE_LINK = /^(https?:|file:|content:|data:image)/i;

const uriFromValue = (v) => {
  if (!v) return null;
  if (typeof v === 'string') return IMAGE_LINK.test(v.trim()) ? v.trim() : null;
  if (typeof v === 'object') {
    const inner = v.url || v.uri || v.downloadURL || v.downloadUrl;
    if (typeof inner === 'string' && IMAGE_LINK.test(inner.trim())) return inner.trim();
  }
  return null;
};

// Walks through an object (up to 3 levels deep) looking for a field whose NAME mentions the house
// and whose VALUE is an image link, e.g. housefront, houseFrontPicture, housePhoto, compoundImage.
const findHousePhoto = (obj, depth = 0) => {
  if (!obj || typeof obj !== 'object' || depth > 3) return null;

  if (HOUSE_PHOTO_FIELD && obj[HOUSE_PHOTO_FIELD]) {
    const exact = uriFromValue(obj[HOUSE_PHOTO_FIELD]);
    if (exact) return exact;
  }

  const entries = Object.entries(obj);
  for (const [key, value] of entries) {
    if (/house|front|compound|building|apartment.*(pic|photo|image)/i.test(key)) {
      const uri = uriFromValue(value);
      if (uri) return uri;
    }
  }
  for (const [, value] of entries) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested = findHousePhoto(value, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
};

const getHousePhoto = (...sources) => {
  for (const src of sources) {
    const found = findHousePhoto(src);
    if (found) return found;
  }
  return null;
};
// -----------------------------------------------------------------------------------------------

const initials = (name) =>
  (name || 'H')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

// Straight-line distance in km between two [lng, lat] points.
const distanceKm = (a, b) => {
  if (!a || !b) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const formatDistance = (km) => {
  if (km == null) return null;
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
};

const formatDuration = (seconds) => {
  if (seconds == null) return null;
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
};

const formatKm = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

// Shows the photo when there is one and it loads; otherwise falls back to initials.
const Avatar = ({ helper, size = 40, active = false, style }) => {
  const uri = getPhoto(helper);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);

  const base = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        style={[base, { backgroundColor: U.grey2 }, style]}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <View
      style={[
        base,
        { backgroundColor: active ? U.black : U.grey2, alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
    >
      <Text style={{ fontSize: size * 0.36, fontWeight: '800', color: active ? U.white : U.text }}>
        {initials(helper?.name || helper?.househelpName)}
      </Text>
    </View>
  );
};

const Stars = ({ rating, size = 12 }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <FontAwesome name="star" size={size} color={U.star} />
    <Text style={{ fontSize: size, fontWeight: '700', color: U.text, marginLeft: 4 }}>{rating.toFixed(1)}</Text>
  </View>
);

// Summary box: "Ada is 12 min away · 3.4 km"
const RouteSummary = ({ route, loading, name }) => {
  if (loading) {
    return (
      <View style={styles.routeBox}>
        <ActivityIndicator size="small" color={U.green} />
        <Text style={styles.routeText}>Finding the best route…</Text>
      </View>
    );
  }
  if (!route) return null;
  return (
    <View style={styles.routeBox}>
      <Ionicons name="navigate" size={18} color={U.blue} />
      <Text style={styles.routeText}>
        {name ? `${name} is ` : ''}
        {formatDuration(route.seconds)} away · {formatKm(route.km)}
        {route.approximate ? ' (estimate)' : ''}
      </Text>
    </View>
  );
};

// Client location marker: the house-front photo on a pin, with a pulsing dot at the exact spot.
// Falls back to the plain pulsing blue dot when there is no photo (or it fails to load).
const MyLocationPin = ({ photo }) => {
  const pulse = useRef(new Animated.Value(0)).current;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  const dot = (
    <View style={styles.meWrap}>
      <Animated.View style={[styles.meHalo, { opacity, transform: [{ scale }] }]} />
      <View style={styles.meRing}>
        <View style={styles.meCore} />
      </View>
    </View>
  );

  if (!photo || failed) return dot;

  return (
    <View style={styles.housePinWrap}>
      <View style={styles.housePhotoBox}>
        <Image
          source={{ uri: photo }}
          style={styles.housePhoto}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
      <View style={styles.houseTail} />
      {dot}
    </View>
  );
};

const CMappage = ({ navigation, route: navigationRoute }) => {
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const tag = 'househelp-map-tracking';
    activateKeepAwakeAsync(tag).catch(() => {});
    return () => deactivateKeepAwake(tag);
  }, []);
  const insets = useSafeAreaInsets();
  const cameraRef = useRef(null);
  const notifiedRef = useRef(false); // so the automatic alert only goes out once
  const routeReqRef = useRef(0); // ignores old route responses if the client taps quickly
  const [location, setLocation] = useState(null);
  const [househelps, setHousehelps] = useState([]);
  const [requestData, setRequestData] = useState(null);
  const [selectedHelper, setSelectedHelper] = useState(null);
  const [infoHelper, setInfoHelper] = useState(null);
  const [notifying, setNotifying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(true);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [locationBlocked, setLocationBlocked] = useState(false);
  const [locationNeedsPermission, setLocationNeedsPermission] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [problem, setProblem] = useState('');
  const [sheetHeight, setSheetHeight] = useState(0);
  const [route, setRoute] = useState(null); // { helperId, geometry, km, seconds, approximate }
  const [routeLoading, setRouteLoading] = useState(false);
  const [takenIds, setTakenIds] = useState([]); // househelps already chosen for other parts of a team job
  const [clientDoc, setClientDoc] = useState(null); // the client's own record (may hold the house photo)
  const bounceValue = useRef(new Animated.Value(1)).current;

  const loadHousehelps = useCallback(async () => {
    const snap = await db.collection('househelps').get();
    setHousehelps(
      snap.docs.map((d) => {
        const { password, ...safe } = d.data();
        return { id: d.id, ...safe };
      })
    );
  }, []);

  const requestLocation = useCallback(async (askPermission) => {
    setProblem('');
    setLocationBlocked(false);
    setRequestingLocation(true);
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted' && askPermission) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (permission.status !== 'granted') {
        setLocationNeedsPermission(true);
        let browserPermission = null;
        if (Platform.OS === 'web' && navigator.permissions?.query) {
          try {
            browserPermission = await navigator.permissions.query({ name: 'geolocation' });
          } catch (e) {}
        }
        const blocked = permission.canAskAgain === false || browserPermission?.state === 'denied';
        setLocationBlocked(blocked);
        setProblem(blocked
          ? 'Location is blocked for this site. Allow it in your browser’s site settings, then try again.'
          : 'Location permission is needed to show nearby househelps. Allow access, then try again.');
        await loadHousehelps();
        return;
      }

      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (!current?.coords?.latitude || !current?.coords?.longitude) {
        throw new Error('No coordinates were returned');
      }
      setLocation(current.coords);
      setLocationBlocked(false);
      setLocationNeedsPermission(false);
      await loadHousehelps();
    } catch (e) {
      setLocation((current) => current || DEFAULT_MAP_LOCATION);
      setLocationBlocked(true);
      setLocationNeedsPermission(true);
      setProblem('We could not get your location. Check your browser or device location settings and try again.');
      await loadHousehelps().catch(() => {});
    } finally {
      setRequestingLocation(false);
    }
  }, [loadHousehelps]);

  // Load the routed job first, then fall back to the last saved request.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const [request, storedJobId, storedClient] = await Promise.all([
          AsyncStorage.getItem('requestdata'),
          AsyncStorage.getItem('jobId'),
          AsyncStorage.getItem('clientdata'),
        ]);
        let parsedRequest = request ? JSON.parse(request) : null;
        const parsedClient = storedClient ? JSON.parse(storedClient) : null;
        const requestedJobId = navigationRoute?.params?.jobId || storedJobId || parsedRequest?.id;

        if (navigationRoute?.params?.jobId && String(parsedRequest?.id) !== String(navigationRoute.params.jobId)) {
          const snap = await db.collection('partimeRequest').doc(String(navigationRoute.params.jobId)).get();
          parsedRequest = snap.exists ? { id: snap.id, ...snap.data() } : null;
        }

        if (!active) return;
        setRequestData(parsedRequest);
        setJobId(parsedRequest?.id || requestedJobId || null);
        const requestCoordinates = getCoords(parsedRequest?.clientData) || getCoords(parsedClient);
        setLocation((current) => current || (requestCoordinates
          ? { latitude: requestCoordinates[1], longitude: requestCoordinates[0] }
          : DEFAULT_MAP_LOCATION));
        setLocationNeedsPermission(true);
        await requestLocation(Platform.OS !== 'web');
      } catch (e) {
        if (active) setProblem('We could not load the map. Check your connection and try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [requestLocation, navigationRoute?.params?.jobId]);

  // 2. Live job updates (e.g. househelps accepting)
  useEffect(() => {
    if (!jobId) return;
    const unsubscribe = db
      .collection('partimeRequest')
      .doc(jobId)
      .onSnapshot(
        (snap) => {
          if (snap.exists) setRequestData({ id: snap.id, ...snap.data() });
        },
        () => {}
      );
    return () => unsubscribe();
  }, [jobId]);

  // 2a. Keep both sides in step: this screen only makes sense while the job is open.
  const guardRef = useRef(false);
  const staleRef = useRef(false);
  useEffect(() => {
    if (!requestData?.id || guardRef.current || confirming || !navigation.isFocused()) return;
    const st = requestData.status || 'pending';
    if (st === 'cancelled') {
      guardRef.current = true;
      Alert.alert('Request cancelled', 'This request was cancelled.', [
        { text: 'OK', onPress: () => navigation.reset({ index: 0, routes: [{ name: 'cdashboard' }] }) },
      ], { cancelable: false });
    } else if (['confirmed', 'in-progress'].includes(st) && !(requestData.partCount > 1)) {
      // A househelp is already assigned (e.g. opened from the menu): go to the right screen.
      guardRef.current = true;
      navigation.replace(st === 'confirmed' ? 'arriving' : 'cstartjob', st === 'confirmed' ? { clientId: requestData.clientId, jobId: requestData.id } : { job: requestData });
    } else if (st === 'completed') {
      guardRef.current = true;
      navigation.reset({ index: 0, routes: [{ name: 'cdashboard' }] });
    }
  }, [requestData?.status, requestData?.id, confirming]);

  // If the chosen househelp withdraws before the client confirms, clear the selection.
  useEffect(() => {
    if (!selectedHelper) return;
    const stillThere = (requestData?.acceptedHelpers || []).some((a) => a.househelpId === selectedHelper.househelpId);
    if (!stillThere) setSelectedHelper(null);
  }, [requestData?.acceptedHelpers]);

  // Nobody has answered for a while: offer a restart instead of waiting forever.
  useEffect(() => {
    if (!requestData?.id || staleRef.current) return;
    const st = requestData.status || 'pending';
    if (st !== 'pending' || (requestData.acceptedHelpers || []).length) return;
    const wait = Math.max(LIMITS.PENDING_NO_RESPONSE - ageMs(requestData.createdAt), 1000);
    const t = setTimeout(() => {
      staleRef.current = true;
      Alert.alert(
        'No househelp has responded yet',
        'We can alert househelps again, or you can cancel this request and try later.',
        [
          { text: 'Keep waiting', style: 'cancel' },
          { text: 'Alert again', onPress: () => { notifiedRef.current = false; handleSendPushNotification(); } },
          {
            text: 'Cancel request',
            style: 'destructive',
            onPress: async () => {
              try {
                await flowCancel(requestData.id);
              } catch (e) {}
            },
          },
        ]
      );
    }, wait);
    return () => clearTimeout(t);
  }, [requestData?.id, requestData?.status, (requestData?.acceptedHelpers || []).length]);

  // 2b. Load the client's own record in case the house photo is saved there instead of in the job.
  //     Tries the "clients" collection by clientId. Change the collection name if yours differs.
  const clientId = requestData?.clientId;
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await db.collection('clients').doc(String(clientId)).get();
        if (!cancelled && snap.exists) {
          const { password, ...safe } = snap.data();
          setClientDoc(safe);
        }
      } catch (e) {
        // not fatal: the photo may live in the request instead
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  // 3. Pop animation when a househelp is selected
  useEffect(() => {
    if (selectedHelper) {
      Animated.sequence([
        Animated.timing(bounceValue, { toValue: 1.2, duration: 160, useNativeDriver: true }),
        Animated.spring(bounceValue, { toValue: 1, friction: 4, useNativeDriver: true }),
      ]).start();
    }
  }, [selectedHelper]);

  // The client's house-front photo (job request first, then the client's own record).
  const housePhoto = useMemo(
    () => getHousePhoto(requestData?.clientData, requestData, clientDoc),
    [requestData, clientDoc]
  );

  // Debug help: if no photo is found, print the field names so we can see what is saved.
  useEffect(() => {
    if (__DEV__ && requestData && !housePhoto) {
      console.log('House photo not found. clientData fields:', Object.keys(requestData.clientData || {}));
      console.log('Request fields:', Object.keys(requestData || {}));
      console.log('Client record fields:', Object.keys(clientDoc || {}));
    }
  }, [housePhoto, requestData, clientDoc]);

  // Builds the notification text from the job so bulk and single sends match.
  const buildNotificationPayload = ({ token, platform }) => ({
    token,
    platform,
    title: `New Job in ${requestData?.clientData?.lga || 'your area'}`,
    jobId: requestData?.id,
    body: `Job: ${requestData?.chores?.map((c) => c.chore).join(', ')} \nPay: ₦${requestData?.totalCost}\nClient: Mr ${requestData?.clientData?.firstname} Apartment Size: ${requestData?.clientData?.apartmentsize}`,
  });

  // Turns a failed notification request into a short, readable reason for the alert.
  const failureReason = async (outcome) => {
    // Accepts either a settled promise result (bulk send) or a plain Response (single send).
    const response = typeof outcome?.status === 'string' ? (outcome.status === 'fulfilled' ? outcome.value : null) : outcome;
    if (!response || typeof response.status !== 'number') return 'the server could not be reached (check your connection)';
    let detail = '';
    try {
      const body = await response.clone().json();
      detail = body.error || body.message || '';
    } catch (e) {}
    console.warn('Notification failed:', response.status, detail);
    if (response.status === 401) return 'the server refused the request (login check)';
    if (/not-registered|registration token|requested entity was not found/i.test(detail)) {
      return 'that househelp\'s phone or browser is no longer registered for notifications (they need to open the app and log in again)';
    }
    return `${detail || 'server error'} (code ${response.status})`;
  };

  // 4. Notify househelps near the client. Prefers the same LGA, then the same state, then
  //    anyone with notifications on, so a job is never sent to nobody just because of area.
  const norm = (v) => String(v || '').trim().toLowerCase();
  const pickTargets = (client) => {
    const withToken = househelps.filter((h) => notificationTargetsFor(h).length && !takenIds.includes(h.id));
    const sameLga = withToken.filter((h) => norm(h.lga) && norm(h.lga) === norm(client.lga));
    if (sameLga.length) return { targets: sameLga, scope: 'in your area' };
    const sameState = withToken.filter((h) => norm(h.state) && norm(h.state) === norm(client.state));
    if (sameState.length) return { targets: sameState, scope: 'in your state' };
    return { targets: withToken, scope: '' };
  };

  const handleSendPushNotification = async (silent = false) => {
    if (!requestData?.clientData) return;
    try {
      const { targets, scope } = pickTargets(requestData.clientData);
      if (!targets.length) {
        if (!silent) {
          Alert.alert(
            'No househelps to notify',
            'No househelp has notifications switched on yet. Your request is still open: househelps who open the app will see it.'
          );
        }
        return;
      }
      const sends = targets.flatMap((helper) =>
        notificationTargetsFor(helper).map((notificationTarget) => ({ helper, notificationTarget }))
      );
      const results = await Promise.allSettled(
        sends.map(({ notificationTarget }) =>
          authFetch(NOTIFY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildNotificationPayload(notificationTarget)),
          })
        )
      );
      const sentHelpers = new Set();
      results.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value.ok) {
          sentHelpers.add(sends[index].helper.id || sends[index].helper.email || index);
        }
      });
      const sent = sentHelpers.size;
      if (silent) return;
      if (sent === 0) {
        const firstFailure = results.find((r) => r.status === 'rejected' || !r.value?.ok);
        const reason = await failureReason(firstFailure);
        Alert.alert('Not sent', `We found ${targets.length} househelp(s) but the notification could not be delivered: ${reason}.`);
      } else {
        Alert.alert('Sent', `${sent} househelp${sent === 1 ? '' : 's'} ${scope} ${sent === 1 ? 'has' : 'have'} been notified.`.replace('  ', ' '));
      }
    } catch (e) {
      if (!silent) Alert.alert('Not sent', 'We could not notify nearby househelps. Try again.');
    }
  };

  // 5. Notify ONE househelp (from the info card)
  const handleNotifyOne = async (helper) => {
    if (!requestData) return;
    const notificationTargets = notificationTargetsFor(helper);
    if (!notificationTargets.length) {
      Alert.alert('Cannot notify', 'This househelp has not enabled notifications yet.');
      return;
    }
    try {
      setNotifying(true);
      const results = await Promise.all(notificationTargets.map((notificationTarget) =>
        authFetch(NOTIFY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildNotificationPayload(notificationTarget)),
        })
      ));
      if (!results.some((result) => result.ok)) {
        const reason = await failureReason(results[0]);
        Alert.alert('Not sent', `We could not notify ${helper.name || 'this househelp'}: ${reason}.`);
        return;
      }
      Alert.alert('Sent', `${helper.name || 'The househelp'} has been notified.`);
    } catch (e) {
      Alert.alert('Not sent', 'We could not notify this househelp. Check your connection and try again.');
    } finally {
      setNotifying(false);
    }
  };

  // Automatic alert: once, when the househelps first load (it used to re-fire on every change).
  useEffect(() => {
    if (notifiedRef.current || househelps.length === 0 || !requestData?.clientData) return;
    notifiedRef.current = true;
    handleSendPushNotification(true);
  }, [househelps, requestData]);

  const handleConfirm = async () => {
    if (!selectedHelper || !requestData || confirming) return;
    try {
      setConfirming(true);
      // Guarded: fails if the job was cancelled, already assigned, or the househelp withdrew.
      await confirmHousehelp(requestData.id, selectedHelper);
      await AsyncStorage.setItem('jobId', requestData.id);
      await AsyncStorage.setItem('requestdata', JSON.stringify(requestData));

      // Team job (big home): move on to choose the househelp for the next part.
      if (requestData.groupId && requestData.partCount > 1) {
        const snap = await db.collection('partimeRequest').where('groupId', '==', requestData.groupId).get();
        const parts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const chosen = parts.filter((p) => p.househelpId).map((p) => p.househelpId);
        const next = parts
          .filter((p) => !p.househelpId && !['confirmed', 'cancelled', 'completed'].includes(p.status))
          .sort((a, b) => (a.partIndex || 0) - (b.partIndex || 0))[0];
        if (next) {
          setTakenIds(chosen);
          await AsyncStorage.setItem('jobId', next.id);
          await AsyncStorage.setItem('requestdata', JSON.stringify(next));
          notifiedRef.current = false; // alert househelps for the next part
          setSelectedHelper(null);
          setInfoHelper(null);
          clearRoute();
          setRequestData(next);
          setJobId(next.id);
          Alert.alert(
            `Househelp ${requestData.partIndex} of ${requestData.partCount} confirmed`,
            `Now choose househelp ${next.partIndex} of ${next.partCount} for the rest of the chores.`
          );
          return;
        }
        // All parts have a househelp: show the whole team in the jobs list.
        navigation.navigate('requestconfirmation');
        return;
      }
      navigation.navigate('arriving', { clientId: requestData.clientId, jobId: requestData.id });
    } catch (error) {
      setSelectedHelper(null);
      Alert.alert(
        error instanceof FlowError ? 'Cannot confirm' : 'Error',
        error instanceof FlowError ? error.message : 'Failed to confirm selection.'
      );
    } finally {
      setConfirming(false);
    }
  };

  const recenter = () => {
    if (!location) return;
    cameraRef.current?.setCamera({
      centerCoordinate: [location.longitude, location.latitude],
      zoomLevel: 14,
      animationDuration: 600,
    });
  };

  const myCoords = useMemo(
    () => (location ? [location.longitude, location.latitude] : null),
    [location]
  );

  // Zooms the map so the whole route is visible above the bottom sheet.
  const fitToCoords = useCallback(
    (coords) => {
      if (!coords?.length) return;
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      coords.forEach(([lng, lat]) => {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      });
      cameraRef.current?.fitBounds(
        [maxLng, maxLat],
        [minLng, minLat],
        [insets.top + 80, 50, (sheetHeight || 320) + 40, 50], // top, right, bottom, left
        700
      );
    },
    [insets.top, sheetHeight]
  );

  const clearRoute = useCallback(() => {
    routeReqRef.current += 1;
    setRoute(null);
    setRouteLoading(false);
  }, []);

  // Draws the route from the househelp to the client and works out distance and time.
  const showRouteTo = useCallback(
    async (helper) => {
      const from = getCoords(helper);
      if (!from || !myCoords) {
        clearRoute();
        return;
      }
      const helperId = helper.id || helper.househelpId;
      const reqId = ++routeReqRef.current;
      setRoute(null);
      setRouteLoading(true);
      try {
        // Househelp -> client. Use 'driving-traffic' instead of 'driving' to include live traffic.
        const url =
          `https://api.mapbox.com/directions/v5/mapbox/driving/` +
          `${from[0]},${from[1]};${myCoords[0]},${myCoords[1]}` +
          `?geometries=geojson&overview=full&access_token=${MAPBOX_TOKEN}`;
        const res = await fetch(url);
        const json = await res.json();
        const best = json?.routes?.[0];
        if (!MAPBOX_TOKEN || !best) throw new Error('no route');
        if (reqId !== routeReqRef.current) return;
        setRoute({
          helperId,
          geometry: best.geometry,
          km: best.distance / 1000,
          seconds: best.duration,
        });
        fitToCoords(best.geometry.coordinates);
      } catch (e) {
        if (reqId !== routeReqRef.current) return;
        // Fallback: straight line with a rough 25 km/h city speed
        const km = distanceKm(from, myCoords);
        setRoute({
          helperId,
          geometry: { type: 'LineString', coordinates: [from, myCoords] },
          km,
          seconds: (km / 25) * 3600,
          approximate: true,
        });
        fitToCoords([from, myCoords]);
      } finally {
        if (reqId === routeReqRef.current) setRouteLoading(false);
      }
    },
    [myCoords, fitToCoords, clearRoute]
  );

  // Tapping a pin: accepted househelps get a route, others just get a zoom.
  const openInfo = (helper) => {
    setInfoHelper(helper);
    const isAccepted = (requestData?.acceptedHelpers || []).some((a) => a.househelpId === helper.id);
    if (isAccepted) {
      showRouteTo(helper);
    } else {
      clearRoute();
      const c = getCoords(helper);
      if (c) cameraRef.current?.setCamera({ centerCoordinate: c, zoomLevel: 14.5, animationDuration: 500 });
    }
  };

  // Find a househelp record (with photo and location) for someone who accepted the job.
  const findHelper = useCallback(
    (acceptedHelper) =>
      househelps.find((h) => h.id === acceptedHelper.househelpId) ||
      acceptedHelper.househelpdata ||
      acceptedHelper,
    [househelps]
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={U.green} />
        <Text style={styles.centerText}>Finding househelps near you…</Text>
      </View>
    );
  }

  if (!location || !location.latitude) {
    return (
      <View style={styles.root}>
        <View style={styles.center}>
          <View style={styles.emptyIcon}>
            <Ionicons name="location-outline" size={34} color={U.black} />
          </View>
          <Text style={styles.emptyTitle}>{locationBlocked ? 'Location access blocked' : 'Location access needed'}</Text>
          <Text style={[styles.centerText, { textAlign: 'center', paddingHorizontal: 32 }]}>
            {problem || 'We could not get your location.'}
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { alignSelf: 'stretch', marginHorizontal: 24, marginTop: 16 }]}
            onPress={() => requestLocation(true)}
            disabled={requestingLocation}
          >
            {requestingLocation ? <ActivityIndicator color={U.white} /> : null}
            <Text style={styles.primaryText}>
              {requestingLocation ? 'Checking location…' : locationBlocked ? 'Try location again' : 'Allow location access'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { alignSelf: 'stretch', marginHorizontal: 24, marginTop: 24 }]}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.primaryText}>Go back</Text>
          </TouchableOpacity>
        </View>
        <Cmenu navigation={navigation} />
      </View>
    );
  }

  const accepted = (requestData?.acceptedHelpers || []).filter((a) => !takenIds.includes(a.househelpId));
  const nearbyCount = househelps.filter((h) => getCoords(h)).length;
  const infoDistance = infoHelper ? formatDistance(distanceKm(myCoords, getCoords(infoHelper))) : null;
  const infoIsAccepted = infoHelper ? accepted.some((a) => a.househelpId === infoHelper.id) : false;

  // Only draw the route while its househelp is the one being viewed or selected.
  const routeVisible =
    !!route &&
    (infoHelper?.id === route.helperId || selectedHelper?.househelpId === route.helperId);
  const routeForSelected =
    route && selectedHelper && route.helperId === selectedHelper.househelpId ? route : null;

  return (
    <View style={styles.root}>
      <Mapbox.MapView
        style={StyleSheet.absoluteFill}
        styleURL={MAP_STYLE_URL}
        logoEnabled={false}
        attributionEnabled
        attributionPosition={{ top: insets.top + 8, left: 8 }}
        scaleBarEnabled={false}
        compassEnabled={false}
        onPress={() => setInfoHelper(null)}
      >
        <Mapbox.Camera
          ref={cameraRef}
          defaultSettings={{ zoomLevel: 13.5, centerCoordinate: [location.longitude, location.latitude] }}
          animationMode="easeTo"
        />

        {/* Route from the househelp to the client */}
        {routeVisible && route?.geometry ? (
          <Mapbox.ShapeSource
            id="routeSource"
            shape={{ type: 'Feature', properties: {}, geometry: route.geometry }}
          >
            <Mapbox.LineLayer
              id="routeCasing"
              style={{ lineColor: '#FFFFFF', lineWidth: 9, lineCap: 'round', lineJoin: 'round' }}
            />
            <Mapbox.LineLayer
              id="routeLine"
              style={{
                lineColor: U.blue,
                lineWidth: 5,
                lineCap: 'round',
                lineJoin: 'round',
                ...(route.approximate ? { lineDasharray: [2, 2] } : {}),
              }}
            />
          </Mapbox.ShapeSource>
        ) : null}

        {/* Client location: the house-front photo */}
        <Mapbox.MarkerView
          id={housePhoto ? `me-${housePhoto.length}` : 'me'}
          coordinate={[location.longitude, location.latitude]}
          anchor={housePhoto ? { x: 0.5, y: 0.86 } : { x: 0.5, y: 0.5 }}
        >
          <MyLocationPin photo={housePhoto} />
        </Mapbox.MarkerView>

        {househelps.map((helper, index) => {
          const c = getCoords(helper);
          if (!c) return null;
          const isSelected = selectedHelper?.househelpId === helper.id;
          const isOpen = infoHelper?.id === helper.id;
          const active = isSelected || isOpen;
          const rating = typeof helper.rating === 'number' ? helper.rating : null;
          return (
            <Mapbox.MarkerView key={helper.id || index} id={String(helper.id || index)} coordinate={c}>
              <TouchableOpacity activeOpacity={0.85} onPress={() => openInfo(helper)}>
                <Animated.View style={{ alignItems: 'center', transform: [{ scale: isSelected ? bounceValue : 1 }] }}>
                  <View style={[styles.pin, active && styles.pinActive]}>
                    <Avatar helper={helper} size={active ? 40 : 36} active={active} />
                  </View>
                  {active && helper.name ? (
                    <View style={styles.pinLabel}>
                      <Text style={styles.pinLabelText} numberOfLines={1}>
                        {helper.name}
                        {rating !== null ? `  ★ ${rating.toFixed(1)}` : ''}
                      </Text>
                    </View>
                  ) : null}
                </Animated.View>
              </TouchableOpacity>
            </Mapbox.MarkerView>
          );
        })}
      </Mapbox.MapView>

      {/* Floating controls */}
      <TouchableOpacity
        style={[styles.roundBtn, { top: insets.top + 12, left: 16 }]}
        onPress={() => navigation.goBack()}
        activeOpacity={0.85}
      >
        <Ionicons name="arrow-back" size={22} color={U.black} />
      </TouchableOpacity>

      <View style={[styles.topPill, { top: insets.top + 12 }]} pointerEvents="none">
        <View style={styles.liveDot} />
        <Text style={styles.topPillText}>
          {nearbyCount > 0 ? `${nearbyCount} househelp${nearbyCount === 1 ? '' : 's'} nearby` : 'Looking for househelps'}
        </Text>
      </View>

      {locationNeedsPermission ? (
        <View style={[styles.locationBanner, { top: insets.top + 66 }]}>
          <Text style={styles.locationBannerText}>
            {problem || 'Showing an approximate area. Enable location for nearby results.'}
          </Text>
          <TouchableOpacity
            style={styles.locationAction}
            onPress={() => requestLocation(true)}
            disabled={requestingLocation}
          >
            <Text style={styles.locationActionText}>{requestingLocation ? 'Checking…' : 'Retry'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <TouchableOpacity
        style={[styles.roundBtn, { bottom: sheetHeight + 14, right: 16 }]}
        onPress={recenter}
        activeOpacity={0.85}
      >
        <Ionicons name="locate" size={22} color={U.black} />
      </TouchableOpacity>

      {/* Bottom sheet */}
      {infoHelper ? (
        <View
          style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}
          onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}
        >
          <View style={styles.handle} />
          <TouchableOpacity style={styles.infoClose} onPress={() => setInfoHelper(null)} activeOpacity={0.7}>
            <Ionicons name="close" size={20} color={U.black} />
          </TouchableOpacity>

          <View style={styles.rowTop}>
            <Avatar helper={infoHelper} size={72} active style={{ marginRight: 14 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>{infoHelper.name || 'Househelp'}</Text>
              {typeof infoHelper.rating === 'number' ? (
                <View style={{ marginTop: 4 }}>
                  <Stars rating={infoHelper.rating} size={13} />
                </View>
              ) : (
                <Text style={styles.sub}>No rating yet</Text>
              )}
              {infoDistance ? <Text style={styles.sub}>{infoDistance}</Text> : null}
            </View>
          </View>

          {/* Adjust these to match the field names in your Firestore "househelps" documents. */}
          <View style={styles.chips}>
            {infoHelper.lga ? <View style={styles.chip}><Text style={styles.chipText}>{infoHelper.lga}</Text></View> : null}
            {infoHelper.gender ? <View style={styles.chip}><Text style={styles.chipText}>{infoHelper.gender}</Text></View> : null}
            {infoHelper.age ? <View style={styles.chip}><Text style={styles.chipText}>{infoHelper.age} yrs</Text></View> : null}
            {infoHelper.experience ? <View style={styles.chip}><Text style={styles.chipText}>{infoHelper.experience} experience</Text></View> : null}
          </View>

          {/* Distance, route and travel time for househelps who accepted the job */}
          {infoIsAccepted ? <RouteSummary route={route} loading={routeLoading} /> : null}

          {!requestData ? (
            <Text style={styles.sub}>Make a request to contact this househelp.</Text>
          ) : infoIsAccepted ? (
            <TouchableOpacity
              style={styles.primaryBtn}
              activeOpacity={0.85}
              onPress={() => {
                setSelectedHelper({
                  househelpId: infoHelper.id,
                  househelpName: infoHelper.name,
                  househelpdata: infoHelper,
                });
                setInfoHelper(null);
              }}
            >
              <Text style={styles.primaryText}>Select {infoHelper.name ? infoHelper.name.split(' ')[0] : 'househelp'}</Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.primaryBtn, styles.btnDisabled]}>
              <Text style={[styles.primaryText, { color: U.muted }]}>
                Waiting for {infoHelper.name ? infoHelper.name.split(' ')[0] : 'this househelp'} to accept
              </Text>
            </View>
          )}
          {requestData ? (
            <TouchableOpacity
              style={styles.secondaryBtn}
              activeOpacity={0.85}
              onPress={() => handleNotifyOne(infoHelper)}
              disabled={notifying}
            >
              <Text style={styles.secondaryText}>{notifying ? 'Sending…' : 'Send job alert'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <View
          style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}
          onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}
        >
          <View style={styles.handle} />
          {accepted.length > 0 ? (
            <>
              <Text style={styles.title}>Choose your househelp</Text>
              <Text style={styles.sub}>{accepted.length} accepted your job</Text>
              <ScrollView style={{ maxHeight: 190, marginTop: 8 }} showsVerticalScrollIndicator={false}>
                {accepted.map((helper, idx) => {
                  const on = selectedHelper?.househelpId === helper.househelpId;
                  const full = findHelper(helper);
                  const dist = formatDistance(distanceKm(myCoords, getCoords(full)));
                  return (
                    <TouchableOpacity
                      key={helper.househelpId || idx}
                      onPress={() => {
                        setSelectedHelper(helper);
                        showRouteTo({ ...full, id: full.id || helper.househelpId });
                      }}
                      style={[styles.helperRow, on && styles.helperRowOn]}
                      activeOpacity={0.8}
                    >
                      <Avatar
                        helper={{ ...full, name: helper.househelpName }}
                        size={44}
                        active={on}
                        style={{ marginRight: 12 }}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.helperText} numberOfLines={1}>{helper.househelpName}</Text>
                        {dist ? <Text style={styles.subSmall}>{dist}</Text> : null}
                      </View>
                      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? U.black : U.grey3} />
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Distance, route and travel time for the selected househelp */}
              {selectedHelper && (routeLoading || routeForSelected) ? (
                <RouteSummary
                  route={routeForSelected}
                  loading={routeLoading}
                  name={selectedHelper.househelpName?.split(' ')[0]}
                />
              ) : null}
            </>
          ) : (
            <>
              <Text style={styles.title}>
                {selectedHelper ? selectedHelper.househelpName : 'Find a househelp'}
              </Text>
              <Text style={styles.sub}>
                {selectedHelper
                  ? 'Ready to confirm'
                  : requestData
                    ? 'Tap a pin on the map to see who is nearby.'
                    : 'Tap a pin to view a househelp. Make a request to contact or book one.'}
              </Text>
            </>
          )}

          <TouchableOpacity
            style={[styles.primaryBtn, (!selectedHelper || confirming) && styles.btnDisabled, { marginTop: 16 }]}
            onPress={handleConfirm}
            disabled={!selectedHelper || confirming}
            activeOpacity={0.85}
          >
            {confirming ? (
              <ActivityIndicator color={U.white} />
            ) : (
              <Text style={[styles.primaryText, !selectedHelper && { color: U.muted }]}>
                {requestData?.partCount > 1 ? `Confirm househelp ${requestData.partIndex} of ${requestData.partCount}` : 'Confirm househelp'}
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => requestData ? handleSendPushNotification() : navigation.navigate('cmakerequest')}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryText}>{requestData ? 'Alert nearby househelps' : 'Make a request'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Menu button, top right so it stays clear of the bottom sheet. */}
      <Cmenu navigation={navigation} fabStyle={{ top: insets.top + 12, right: 16 }} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: U.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: U.white },
  centerText: { color: U.muted, marginTop: 12, fontSize: 15 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: U.grey1, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 22, fontWeight: '700', color: U.text, marginTop: 16 },

  // Client location marker (pulsing dot)
  meWrap: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  meHalo: { position: 'absolute', width: 64, height: 64, borderRadius: 32, backgroundColor: U.blue },
  meRing: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: U.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  meCore: { width: 14, height: 14, borderRadius: 7, backgroundColor: U.blue },

  // House-front pin
  housePinWrap: { alignItems: 'center' },
  housePhotoBox: {
    width: 64,
    height: 64,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: U.white,
    backgroundColor: U.grey2,
    overflow: 'hidden',
    ...lift,
    elevation: 6,
  },
  housePhoto: { width: '100%', height: '100%' },
  houseTail: {
    width: 12,
    height: 12,
    backgroundColor: U.white,
    transform: [{ rotate: '45deg' }],
    marginTop: -7,
  },

  // Househelp pins (white ring around the photo)
  pin: {
    padding: 3,
    borderRadius: 30,
    backgroundColor: U.white,
    borderWidth: 2,
    borderColor: U.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...lift,
    elevation: 5,
  },
  pinActive: { borderColor: U.black },
  pinLabel: { marginTop: 6, backgroundColor: U.black, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, maxWidth: 160 },
  pinLabelText: { color: U.white, fontSize: 11, fontWeight: '600' },

  // Floating controls
  roundBtn: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: U.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...lift,
  },
  topPill: {
    position: 'absolute',
    alignSelf: 'center',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: U.white,
    flexDirection: 'row',
    alignItems: 'center',
    ...lift,
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#05A357', marginRight: 8 },
  topPillText: { fontSize: 14, fontWeight: '600', color: U.text },
  locationBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: U.white,
    ...lift,
  },
  locationBannerText: { flex: 1, color: U.text, fontSize: 12, lineHeight: 17 },
  locationAction: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 6, backgroundColor: U.black },
  locationActionText: { color: U.white, fontSize: 12, fontWeight: '700' },

  // Bottom sheet
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: U.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    ...lift,
    shadowOffset: { width: 0, height: -4 },
    elevation: 16,
  },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: U.grey3, marginBottom: 14 },
  title: { fontSize: 22, fontWeight: '700', color: U.text },
  sub: { fontSize: 14, color: U.muted, marginTop: 2 },
  subSmall: { fontSize: 12, color: U.muted, marginTop: 1 },

  helperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginTop: 8,
    backgroundColor: U.grey1,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  helperRowOn: { borderColor: U.black, backgroundColor: U.white },
  helperText: { fontSize: 16, fontWeight: '600', color: U.text },

  // Route summary
  routeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: U.grey1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
  },
  routeText: { flex: 1, fontSize: 15, fontWeight: '600', color: U.text, marginLeft: 8 },

  // Info sheet
  infoClose: {
    position: 'absolute',
    top: 14,
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: U.grey2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', paddingRight: 40 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14 },
  chip: { backgroundColor: U.grey1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 8 },
  chipText: { fontSize: 13, fontWeight: '500', color: U.text },

  // Buttons
  primaryBtn: { height: 52, borderRadius: 12, backgroundColor: U.black, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { color: U.white, fontSize: 16, fontWeight: '700' },
  btnDisabled: { backgroundColor: U.grey2 },
  secondaryBtn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8, backgroundColor: U.grey1 },
  secondaryText: { color: U.text, fontSize: 15, fontWeight: '600' },
});

export { CMappage };