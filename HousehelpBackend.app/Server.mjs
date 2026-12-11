import admin from 'firebase-admin';
import express from 'express';
import cors from 'cors';

const app = express();

app.use(cors());

// Allowed callers: signed-in app users (Firebase ID token), or someone naming a real open
// job (guests ordering without an account). Job ids are unguessable, so this blocks
// random strangers from using the endpoint to spam push notifications.
const requireUser = async (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (m) {
    try {
      req.user = await admin.auth().verifyIdToken(m[1]);
      return next();
    } catch (e) {
      // fall through to the job check
    }
  }
  try {
    const jobId = req.body?.jobId || req.body?.jobid;
    if (jobId) {
      const snap = await admin.firestore().collection('partimeRequest').doc(String(jobId)).get();
      if (snap.exists && ['pending', 'accepted', 'confirmed', 'in-progress', 'completed', 'cancelled'].includes(snap.data().status)) {
        return next();
      }
    }
  } catch (e) {
    console.log('job check failed', e.message);
  }
  res.status(401).json({ message: 'Login required.' });
};

// Proxy for the Flutterwave bank list so the secret key stays on the server.
app.get('/banks', async (req, res) => {
  try {
    const r = await fetch('https://api.flutterwave.com/v3/banks/NG', {
      headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` },
    });
    res.status(r.status).json(await r.json());
  } catch (e) {
    res.status(502).json({ status: 'error' });
  }
});
app.use(express.json());

// Initialize the Admin SDK
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.project_id,
      clientEmail: process.env.client_email,
      privateKey: process.env.private_key?.replace(/\\n/g, '\n'),
    }),
  });
}


// --- NOTIFICATION UTILITIES ---
const fcmTokens = {};

app.post('/registerFCMToken', requireUser, (req, res) => {
  const { userId, fcmToken } = req.body;
  if (!userId || !fcmToken) {
    return res.status(400).json({ message: 'userId and fcmToken are required.' });
  }
  fcmTokens[userId] = fcmToken;
  res.status(200).json({ message: 'FCM Token registered successfully.' });
});

app.post('/sendNotificationToUser', requireUser, async (req, res) => {
  const { userId, title, body, token, screen } = req.body;
  const platform = req.body.platform || 'native';
  // The app sends jobId; accept both spellings
  const jobId = req.body.jobId || req.body.jobid;

  if (!token || !['native', 'web', 'expo'].includes(platform)) {
    return res.status(400).json({ message: 'No FCM token provided.' });
  }

  const result = platform === 'expo'
    ? await sendExpoNotification(token, title, body, userId, jobId, screen)
    : await sendNotification(token, title, body, userId, jobId, screen, platform);

  if (result.success) {
    res.status(200).json({ message: 'Notification sent!', messageId: result.messageId });
  } else {
    // A dead/invalid token is the recipient's problem, not a server fault.
    const deadToken = /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(result.code || '')
      || /^Not a valid Expo/.test(result.error || '');
    res.status(deadToken ? 410 : 500).json({ message: 'Failed to send notification.', error: result.error });
  }
});

const ALLOWED_SCREENS = [
  'Home', 'Request', 'HSignup', 'login', 'partime', 'fulltime', 'selectchores',
  'Partdetails', 'Signup', 'Guarantor', 'codevalidation', 'CSignup',
  'codevalidation2', 'hdashboard', 'cdashboard', 'admin', 'cprofile', 'csettings',
  'cmakerequest', 'arriving', 'requestconfirmation', 'cHousehelplist',
  'HousehelpDetail', 'hpartime', 'cstartjob', 'hstartjob', 'hcurrentjob',
  'awaitingconfirmation', 'referandearn', 'cmappage', 'ccompletedjobs',
  'cfulltimelivein', 'cfulltimeliveout', 'cfulltimeselection', 'cmyfulltime',
  'csalaryhistory', 'hfulltime', 'hprofile', 'happliedjobs', 'hwallet', 'cwallet',
];

// Expo push tokens ("ExponentPushToken[...]") are delivered through Expo's push service.
async function sendExpoNotification(token, title, body, userId, jobId, screen) {
  if (!/^Expo(nent)?PushToken\[.+\]$/.test(token)) {
    return { success: false, error: 'Not a valid Expo push token.' };
  }
  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        to: token,
        title,
        body,
        sound: 'default',
        priority: 'high',
        channelId: 'jobs_v2', // must match JOBS_CHANNEL in App.js
        data: {
          screen: ALLOWED_SCREENS.includes(screen) ? screen : 'hpartime',
          userId: String(userId || ''),
          jobId: String(jobId || ''),
        },
      }),
    });
    const json = await response.json().catch(() => ({}));
    const ticket = Array.isArray(json.data) ? json.data[0] : json.data;
    if (response.ok && ticket?.status === 'ok') return { success: true, messageId: ticket.id };
    return { success: false, error: ticket?.message || json.errors?.[0]?.message || `Expo push failed (${response.status})` };
  } catch (error) {
    console.error('Expo delivery failure:', error);
    return { success: false, error: error.message };
  }
}

async function sendNotification(token, title, body, userId, jobId, screen, platform = 'native') {
  const message = {
    token,
    notification: { title, body },
    data: {
      screen: ALLOWED_SCREENS.includes(screen) ? screen : 'hpartime',
      userId: String(userId || ''),
      jobId: String(jobId || ''),
    },
  };

  if (platform === 'web') {
    message.webpush = {
      headers: { Urgency: 'high' },
      notification: { title, body, icon: '/favicon.png' },
    };
  } else {
    Object.assign(message, {
      android: {
        priority: 'high',
        notification: {
          channelId: 'jobs_v2', // must match JOBS_CHANNEL in App.js
          sound: 'default',
          defaultSound: true,
          defaultVibrateTimings: true,
        },
      },
      apns: {
        headers: { 'apns-priority': '10' },
        payload: {
          aps: {
            sound: 'default',
            contentAvailable: true,
          },
        },
      },
    });
  }

  try {
    const response = await admin.messaging().send(message);
    return { success: true, messageId: response };
  } catch (error) {
    console.error('FCM delivery failure:', error);
    return { success: false, error: `${error.code || 'fcm-error'}: ${error.message}`, code: error.code };
  }
}

export default app;