import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/firestore';
import 'firebase/compat/storage';

const firebaseConfig = {
	apiKey: 'AIzaSyB43keeLt_07HXfNp9xvXpOk6ckX_iUvh4',
	authDomain: 'househelporg-7c2cd.firebaseapp.com',
	projectId: 'househelporg-7c2cd',
	storageBucket: 'househelporg-7c2cd.firebasestorage.app',
	messagingSenderId: '989310710388',
	appId: '1:989310710388:web:894c817be377af9f5a1721',
	measurementId: 'G-BK7XQH32CM',
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.firestore();
const storage = firebase.storage();
const firestore = firebase.firestore;

export { auth, db, storage, firestore, firebase };
