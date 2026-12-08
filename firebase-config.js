// USED CAR ONLY — public browser configuration, not a service account key.
window.SITE_CONFIG = Object.freeze({
  firebase: {
    apiKey: "AIzaSyB1wKyHjn7qGUXwQ1HCmLTwOiWEzkabxcQ",
    authDomain: "usedcar-myanmar.firebaseapp.com",
    projectId: "usedcar-myanmar",
    storageBucket: "usedcar-myanmar.firebasestorage.app",
    messagingSenderId: "307356763319",
    appId: "1:307356763319:web:e7eee753b92b1f83073932"
  },
  r2PublicUrl: "https://pub-56186ce9ccf549e7bcc217cc6a56ed96.r2.dev",
  // Set to the NEW USED CAR photo Worker HTTPS URL after deploying setup/usedcar-photo-worker.mjs.
  // Leave empty until then: photo upload fails closed, existing R2 image links still work.
  r2UploadUrl: "https://usedcar-api.jhyh000.workers.dev/upload-vehicle-photo"
});
