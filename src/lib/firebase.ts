// Import the functions you need from the SDKs you need
import { initializeApp, getApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";

// Your web app's Firebase configuration
// This configuration points to YOUR project.
const firebaseConfig = {
  apiKey: "AIzaSyBFTvCFYCuBX3FbYXyH7waUPdr6eJz1EP0",
  authDomain: "epicerie-express-87uac.firebaseapp.com",
  projectId: "epicerie-express-87uac",
  storageBucket: "epicerie-express-87uac.appspot.com",
  messagingSenderId: "524953912425",
  appId: "1:524953912425:web:ebc5f53ed845d77e6b4ef8"
};

// Initialize Firebase robustly to prevent re-initialization errors
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
const db = getFirestore(app);

export { app, db };
