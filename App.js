import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { withAuthGuard } from './component/AuthGuard';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import './services/webAlert';
import { listenForMessages, showForegroundNotification } from './services/notifications';
import { store, useStore } from './store';

// --- ALL YOUR PAGE IMPORTS ---
import { Home } from './pages/LandingPage.web';
import { Request } from './pages/Request';
import { CodeValidation, HSignup } from './pages/HSignup';
import { Login } from './pages/Login';
import { Fulltime } from './pages/request_type/fulltime';
import { SelectApartment } from './pages/request_type/partime/selectApartment';
import { SelectChores } from './pages/request_type/partime/selectChores';
import { PartDetails } from './pages/request_type/partime/PartDetails';
import { Signup } from './pages/Signup';
import { Guarantor } from './Guarantor/Guarantor';
import { HousehelpDashboard } from './Dashboard/HDashboard';
import { CSignup, CodeValidation2 } from './pages/CSignup';
import { ClientDashboard } from './Dashboard/CDashboard';
import { AdminDashboard } from './Dashboard/AdminDashboard';
import { Profile } from './Dashboard/CDASHBOARD/Profile';
import { Csettings } from './Dashboard/CDASHBOARD/Settings';
import { MakeRequest } from './Dashboard/CDASHBOARD/Makerequest';
import { Arriving } from './Dashboard/CDASHBOARD/Arriving';
import { RequestConfirmation } from './Dashboard/CDASHBOARD/ConfirmingRequest';
import { HousehelpList, HousehelpDetail } from './Dashboard/CDASHBOARD/Househelplist';
import { HPartimeRequest } from './Dashboard/HDASHBOARD/HPartimeRequest';
import { CStartJob } from './Dashboard/CDASHBOARD/StartJob';
import { HcurrentJob } from './Dashboard/HDASHBOARD/HcurrentJob';
import { AwaitingConfirmationScreen } from './Dashboard/HDASHBOARD/AwaitingConfirmation';
import { HStartJob } from './Dashboard/HDASHBOARD/HStartJob';
import { ReferAndEarn } from './Dashboard/CDASHBOARD/ReferandEarn';
import { CMappage } from './Dashboard/CDASHBOARD/CMappage';
import { CcompletedJobs } from './Dashboard/CDASHBOARD/CcompletedJobs';
import { CFulltimelivein, CFulltimeliveout, CFulltimeSelection } from './Dashboard/CDASHBOARD/Cfulltime';
import { CmyFulltime } from './Dashboard/CDASHBOARD/CmyFulltime';
import { CSalaryHistory } from './Dashboard/CDASHBOARD/CSalaryHistory';
import { Hfulltime } from './Dashboard/HDASHBOARD/Hfulltime';
import { Hprofile } from './Dashboard/HDASHBOARD/Hprofile';
import { Hsettings } from './Dashboard/HDASHBOARD/Hsettings';
import { HappliedJobs } from './Dashboard/HDASHBOARD/HappliedJobs';
import { Hwallet } from './wallets/Hwallet';
import { Cwallet } from './wallets/Cwallet';

const Stack = createNativeStackNavigator();

const navigationRef = createNavigationContainerRef();

const linking = {
  config: {
    screens: {
      Home: '',
      Request: 'request',
      HSignup: 'househelp/signup',
      login: 'login',
      partime: 'request/part-time',
      fulltime: 'request/full-time',
      selectchores: 'request/chores',
      Partdetails: 'request/details',
      Signup: 'signup',
      Guarantor: 'guarantor',
      codevalidation: 'verify/househelp',
      CSignup: 'signup/client',
      codevalidation2: 'verify/client',
      hdashboard: 'househelp/dashboard',
      cdashboard: 'client/dashboard',
      admin: 'admin',
      cprofile: 'client/profile',
      csettings: 'client/settings',
      hsettings: 'househelp/settings',
      cmakerequest: 'client/request',
      arriving: 'client/arriving',
      requestconfirmation: 'client/requests',
      cHousehelplist: 'client/househelps',
      HousehelpDetail: 'househelps/details',
      hpartime: 'househelp/part-time',
      cstartjob: 'client/job',
      hstartjob: 'househelp/job/start',
      hcurrentjob: 'househelp/job',
      awaitingconfirmation: 'househelp/confirmation',
      referandearn: 'refer-and-earn',
      cmappage: 'client/map',
      ccompletedjobs: 'client/history',
      cfulltimelivein: 'client/full-time/live-in',
      cfulltimeliveout: 'client/full-time/live-out',
      cfulltimeselection: 'client/full-time',
      cmyfulltime: 'client/my-full-time',
      csalaryhistory: 'client/salary-history',
      hfulltime: 'househelp/full-time',
      hprofile: 'househelp/profile',
      happliedjobs: 'househelp/applied-jobs',
      hwallet: 'househelp/wallet',
      cwallet: 'client/wallet',
    },
  },
};

const onNavigationStateChange = () => {
  const routeName = navigationRef.getCurrentRoute()?.name;
  if (!routeName) return;
  store.recordPage(routeName).then((sessionIsValid) => {
    if (!navigationRef.isReady()) return;
    if (!sessionIsValid) {
      navigationRef.resetRoot({ index: 0, routes: [{ name: 'login' }] });
      return;
    }
    const { hydrated, role } = store.getState();
    if (!hydrated || !role || !['Home', 'login'].includes(routeName)) return;
    const screen = role === 'househelp' ? 'hdashboard' : role === 'client' ? 'cdashboard' : 'admin';
    navigationRef.resetRoot({ index: 0, routes: [{ name: screen }] });
  }).catch(() => {});
};

const navigateFromNotification = (remoteMessage, contextMessage) => {
  if (remoteMessage?.data?.screen) {
    const targetScreen = remoteMessage.data.screen; 
    const targetJobId = remoteMessage.data.jobId;

    if (navigationRef.isReady()) {
      navigationRef.navigate(targetScreen, { jobId: targetJobId });
    } else {
      setTimeout(() => {
        if (navigationRef.isReady()) {
          navigationRef.navigate(targetScreen, { jobId: targetJobId });
        }
      }, 800);
    }
  }
};

// Dashboard pages are wrapped once, at module level, so they do not remount on re-render.
const G_cdashboard = withAuthGuard(ClientDashboard, 'client');
const G_cprofile = withAuthGuard(Profile, 'client');
const G_csettings = withAuthGuard(Csettings, 'client');
const G_cmakerequest = withAuthGuard(MakeRequest, 'client');
const G_arriving = withAuthGuard(Arriving, 'client');
const G_requestconfirmation = withAuthGuard(RequestConfirmation, 'client');
const G_cHousehelplist = withAuthGuard(HousehelpList, 'client');
const G_HousehelpDetail = withAuthGuard(HousehelpDetail, 'client');
const G_cstartjob = withAuthGuard(CStartJob, 'client');
const G_cmappage = withAuthGuard(CMappage, 'client');
const G_ccompletedjobs = withAuthGuard(CcompletedJobs, 'client');
const G_cfulltimelivein = withAuthGuard(CFulltimelivein, 'client');
const G_cfulltimeliveout = withAuthGuard(CFulltimeliveout, 'client');
const G_cfulltimeselection = withAuthGuard(CFulltimeSelection, 'client');
const G_cmyfulltime = withAuthGuard(CmyFulltime, 'client');
const G_csalaryhistory = withAuthGuard(CSalaryHistory, 'client');
const G_referandearn = withAuthGuard(ReferAndEarn, 'client');
const G_cwallet = withAuthGuard(Cwallet, 'client');
const G_hdashboard = withAuthGuard(HousehelpDashboard, 'househelp');
const G_hpartime = withAuthGuard(HPartimeRequest, 'househelp');
const G_hstartjob = withAuthGuard(HStartJob, 'househelp');
const G_hcurrentjob = withAuthGuard(HcurrentJob, 'househelp');
const G_awaitingconfirmation = withAuthGuard(AwaitingConfirmationScreen, 'househelp');
const G_hfulltime = withAuthGuard(Hfulltime, 'househelp');
const G_hprofile = withAuthGuard(Hprofile, 'househelp');
const G_hsettings = withAuthGuard(Hsettings, 'househelp');
const G_happliedjobs = withAuthGuard(HappliedJobs, 'househelp');
const G_hwallet = withAuthGuard(Hwallet, 'househelp');

const MyStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}> 
      <Stack.Screen name="Home" component={Home} />
      <Stack.Screen name="Request" component={Request} />
      <Stack.Screen name="HSignup" component={HSignup} />
      <Stack.Screen name="login" component={Login} />
      <Stack.Screen name="partime" component={SelectApartment} />
      <Stack.Screen name="fulltime" component={Fulltime} />
      <Stack.Screen name="selectchores" component={SelectChores} />
      <Stack.Screen name="Partdetails" component={PartDetails} />
      <Stack.Screen name="Signup" component={Signup} />
      <Stack.Screen name="Guarantor" component={Guarantor} />
      <Stack.Screen name="codevalidation" component={CodeValidation} />
      <Stack.Screen name="CSignup" component={CSignup} />
      <Stack.Screen name="codevalidation2" component={CodeValidation2} />
      <Stack.Screen name="hdashboard" component={G_hdashboard} />
      <Stack.Screen name="cdashboard" component={G_cdashboard} />
      <Stack.Screen name="admin" component={AdminDashboard} />
      <Stack.Screen name="cprofile" component={G_cprofile} />
      <Stack.Screen name="csettings" component={G_csettings} />
      <Stack.Screen name="cmakerequest" component={G_cmakerequest} />
      <Stack.Screen name="arriving" component={G_arriving} />
      <Stack.Screen name="requestconfirmation" component={G_requestconfirmation} />
      <Stack.Screen name="cHousehelplist" component={G_cHousehelplist} />
      <Stack.Screen name="HousehelpDetail" component={G_HousehelpDetail} />
      <Stack.Screen name="hpartime" component={G_hpartime} />
      <Stack.Screen name="cstartjob" component={G_cstartjob} />
      <Stack.Screen name="hstartjob" component={G_hstartjob} />
      <Stack.Screen name="hcurrentjob" component={G_hcurrentjob} />
      <Stack.Screen name="awaitingconfirmation" component={G_awaitingconfirmation} />
      <Stack.Screen name="referandearn" component={G_referandearn} />
      <Stack.Screen name="cmappage" component={G_cmappage} />
      <Stack.Screen name="ccompletedjobs" component={G_ccompletedjobs} />
      <Stack.Screen name="cfulltimelivein" component={G_cfulltimelivein} />
      <Stack.Screen name="cfulltimeliveout" component={G_cfulltimeliveout} />
      <Stack.Screen name="cfulltimeselection" component={G_cfulltimeselection} />
      <Stack.Screen name="cmyfulltime" component={G_cmyfulltime} />
      <Stack.Screen name="csalaryhistory" component={G_csalaryhistory} />
      <Stack.Screen name="hfulltime" component={G_hfulltime} />
      <Stack.Screen name="hprofile" component={G_hprofile} />
      <Stack.Screen name="hsettings" component={G_hsettings} />
      <Stack.Screen name="happliedjobs" component={G_happliedjobs} />
      <Stack.Screen name="hwallet" component={G_hwallet} />
      <Stack.Screen name="cwallet" component={G_cwallet} />
    </Stack.Navigator>
  );
};

export default function App() {
const hydrated = useStore((state) => state.hydrated);
const role = useStore((state) => state.role);

useEffect(() => {
  store.hydrate(); // restore the saved session into the global store
  if (typeof document !== 'undefined') {
    document.title = 'Househelp.ng | Help at home, opportunities at work';
    if (!document.querySelector('link[rel="manifest"]')) {
      const manifest = document.createElement('link');
      manifest.rel = 'manifest';
      manifest.href = '/manifest.webmanifest';
      document.head.appendChild(manifest);
    }
    if (!document.querySelector('meta[name="theme-color"]')) {
      const themeColor = document.createElement('meta');
      themeColor.name = 'theme-color';
      themeColor.content = '#174e2b';
      document.head.appendChild(themeColor);
    }
    if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) {
      const capable = document.createElement('meta');
      capable.name = 'apple-mobile-web-app-capable';
      capable.content = 'yes';
      document.head.appendChild(capable);
    }
    if (!document.querySelector('link[rel="apple-touch-icon"]')) {
      const appleIcon = document.createElement('link');
      appleIcon.rel = 'apple-touch-icon';
      appleIcon.href = '/pwa-192.png';
      document.head.appendChild(appleIcon);
    }
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(() => {});
  }

  let unsubscribeForeground = () => {};
  let mounted = true;
  listenForMessages((remoteMessage) => {
    if (Platform.OS !== 'web') {
      showForegroundNotification(remoteMessage);
      return;
    }
    if (typeof window === 'undefined' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const notification = new Notification(
      remoteMessage.notification?.title || 'Notification',
      { body: remoteMessage.notification?.body || 'New message received' }
    );
    notification.onclick = () => {
      window.focus();
      navigateFromNotification(remoteMessage, 'Foreground browser notification');
      notification.close();
    };
  }).then((unsubscribe) => {
    if (mounted) unsubscribeForeground = unsubscribe;
    else unsubscribe();
  });

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const screen = params.get('screen');
    if (screen) {
      navigateFromNotification({ data: { screen, jobId: params.get('jobId') } }, 'Browser notification link');
    }
  }

  return () => {
    mounted = false;
    unsubscribeForeground();
  };
}, []);

useEffect(() => {
  if (!hydrated || !role || !navigationRef.isReady()) return;
  const screen = role === 'househelp' ? 'hdashboard' : role === 'client' ? 'cdashboard' : 'admin';
  if (navigationRef.getCurrentRoute()?.name !== screen) {
    navigationRef.resetRoot({ index: 0, routes: [{ name: screen }] });
  }
}, [hydrated, role]);

  return (
    <NavigationContainer ref={navigationRef} linking={linking} onStateChange={onNavigationStateChange}>
      <StatusBar style="auto" />
      <MyStack />
    </NavigationContainer>
  );
}