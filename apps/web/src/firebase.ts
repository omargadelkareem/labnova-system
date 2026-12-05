import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const config = {
 apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAX2c9tQZyIsjOAHRjkQG8uvx_Y5HaV3R8',
 authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'labnova-33785.firebaseapp.com',
 databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL || 'https://labnova-33785-default-rtdb.firebaseio.com',
 projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'labnova-33785',
 appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:186822622416:web:3150093eb88cf1acb3b2d5',
};
export const configured = Object.values(config).every(Boolean);
export const app = configured ? (getApps().length ? getApp() : initializeApp(config)) : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getDatabase(app) : null;
