importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyB43keeLt_07HXfNp9xvXpOk6ckX_iUvh4',
  authDomain: 'househelporg-7c2cd.firebaseapp.com',
  projectId: 'househelporg-7c2cd',
  storageBucket: 'househelporg-7c2cd.firebasestorage.app',
  messagingSenderId: '989310710388',
  appId: '1:989310710388:web:894c817be377af9f5a1721',
  measurementId: 'G-BK7XQH32CM',
});

const messaging = firebase.messaging();
const SHELL_CACHE = 'househelp-pwa-v3';
const SHELL_URLS = ['/', '/manifest.webmanifest', '/pwa-192.png', '/pwa-512.png', '/pwa-maskable-512.png', '/apple-touch-icon.png', '/favicon-32.png', '/favicon-64.png', '/logo-mark.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_URLS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch (error) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('househelp-pwa-') && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request)
      .then(async (response) => {
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put('/', response.clone());
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) || caches.match('/')));
    return;
  }

  if (
    url.pathname.startsWith('/_expo/static/') ||
    /\.(?:css|js|png|jpe?g|svg|webp|woff2?|ttf|webmanifest)$/.test(url.pathname)
  ) {
    event.respondWith(caches.match(request).then(async (cached) => {
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(SHELL_CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    }));
  }
});

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  self.registration.showNotification(notification.title || 'Househelp', {
    body: notification.body || 'You have a new update.',
    icon: '/pwa-192.png',
    data,
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = new URL('/', self.location.origin);
  if (data.screen) url.searchParams.set('screen', data.screen);
  if (data.jobId) url.searchParams.set('jobId', data.jobId);
  event.waitUntil(self.clients.openWindow(url.toString()));
});