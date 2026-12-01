import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, getDocFromServer, doc } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId || undefined);
export const auth = getAuth(app);

// Non-blocking connection check deferred until idle so cold boot / login stays instantaneous
export async function testConnection() {
  if (!auth.currentUser) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('CRITICAL: Firestore client is offline. Verify network connectivity and Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    if (auth.currentUser) {
      void testConnection();
    }
  }, 2500);
}

export default app;
