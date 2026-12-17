// =====================================================================
//  1. Create a Firebase project  ->  Project settings  ->  Your apps  ->  Web app
//  2. Paste the config object below (it is safe to commit; security comes from firestore.rules)
// =====================================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc,
  query, where, orderBy, limit, onSnapshot, serverTimestamp, Timestamp, increment, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyDHepTwGYuRIdoRQyUO-OBDBZ01s1djKQo',
  authDomain: 'infinity-qotw.firebaseapp.com',
  projectId: 'infinity-qotw',
  appId: '1:930957127148:web:12f2e91b384120441de4c9',
};

// Members must sign in with this domain (also enforced in firestore.rules)
export const ALLOWED_DOMAIN = 'iisermohali.ac.in';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export function makeProvider(hostedDomain) {
  const p = new GoogleAuthProvider();
  p.setCustomParameters(hostedDomain ? { prompt: 'select_account', hd: hostedDomain } : { prompt: 'select_account' });
  return p;
}

export {
  signInWithPopup, signOut, onAuthStateChanged,
  collection, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc,
  query, where, orderBy, limit, onSnapshot, serverTimestamp, Timestamp, increment, writeBatch,
};
