/**
 * MARBSLF - Firebase Client & Real Authentication / Firestore Controller
 * Project: marbslf
 */

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBC02ErfNs_YdQdg5ok6YegjSSmrwVR6M4",
  authDomain: "marbslf.firebaseapp.com",
  projectId: "marbslf",
  storageBucket: "marbslf.firebasestorage.app",
  messagingSenderId: "804925427828",
  appId: "1:804925427828:web:89d1c3ab7c71c6a4c08121",
  measurementId: "G-JXG1M26K4N"
};

// EmailJS Configuration - Get these from https://www.emailjs.com/
const EMAILJS_PUBLIC_KEY = 'KMt2DrT8ZlKnjTaKh';
const EMAILJS_SERVICE_ID = 'service_wgp1fhd';
const EMAILJS_TEMPLATE_ID = 'template_waxreim';

// Initialize EmailJS
try {
  if (typeof emailjs !== 'undefined' && EMAILJS_PUBLIC_KEY !== 'YOUR_EMAILJS_PUBLIC_KEY') {
    emailjs.init(EMAILJS_PUBLIC_KEY);
    console.log('✓ EmailJS initialized');
  }
} catch (e) {
  console.warn('EmailJS init note:', e);
}

let firebaseApp = null;
let firebaseAuth = null;
let firestoreDb = null;
let googleAuthProvider = null;
window.firebaseAdminClaim = false;

try {
  if (typeof firebase !== 'undefined') {
    firebaseApp = firebase.initializeApp(firebaseConfig);
    firebaseAuth = firebase.auth();
    firestoreDb = firebase.firestore();
    googleAuthProvider = new firebase.auth.GoogleAuthProvider();
    googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
    console.log('✓ Successfully connected to Firebase (Project: marbslf)');
  }
} catch (err) {
  console.warn('Could not initialize Firebase client:', err);
}

// Send verification email via EmailJS
async function sendVerificationEmail(email, verificationLink, userName) {
  try {
    if (typeof emailjs === 'undefined') {
      console.error('EmailJS SDK not loaded');
      return { success: false, error: 'EmailJS SDK not loaded' };
    }

    console.log('Sending verification email to:', email);
    
    // Use standard EmailJS template variable names
    const templateParams = {
      to_email: email,
      to_name: userName || 'Citizen',
      from_name: 'MarbsLF',
      verification_link: verificationLink,
      link: verificationLink,  // fallback variable name
      user_name: userName || 'Citizen',
      email: email,
      reply_to: 'noreply@marbslf.vercel.app'
    };

    const response = await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams);
    
    console.log('✓ Verification email sent:', response.status, response.text);
    return { success: true, response };
  } catch (error) {
    console.error('EmailJS error:', error);
    if (Number(error?.status) === 422) {
      console.error(
        'EmailJS rejected the recipient address. In the EmailJS dashboard, open the template ' +
        `(${EMAILJS_TEMPLATE_ID}) and set the "To Email" field to {{to_email}} exactly.`
      );
    }
    return {
      success: false,
      status: error?.status,
      error: error.text || error.message || 'Email send failed'
    };
  }
}

// The app can be hosted at the domain root or in a subfolder (GitHub Pages,
// for example). Links must point at the folder that actually contains
// index.html, otherwise /?verifyEmail=... drops the subfolder.
function getAppBaseUrl() {
  if (typeof window === 'undefined' || !window.location) return '';
  const { origin, pathname } = window.location;
  if (!origin || origin === 'null') return '';
  const directory = String(pathname || '/').replace(/[^/]*$/, '');
  return origin + (directory || '/');
}

// Firebase can send the verification email itself. It is used as a fallback
// when EmailJS is unavailable or its template is misconfigured, so a citizen
// is never stranded without a way to confirm their mailbox.
async function sendFirebaseVerificationEmail(user) {
  if (!user || typeof user.sendEmailVerification !== 'function') {
    return { success: false, error: 'Firebase user unavailable' };
  }
  const base = getAppBaseUrl();
  const actionCodeSettings = base
    ? { url: `${base}?verified=true`, handleCodeInApp: false }
    : undefined;

  try {
    await user.sendEmailVerification(actionCodeSettings);
    return { success: true, provider: 'firebase' };
  } catch (error) {
    // A deployment domain that is not on Firebase's authorized list throws
    // auth/unauthorized-continue-uri. Retrying without a continue URL still
    // delivers a working verification email.
    if (actionCodeSettings && error?.code === 'auth/unauthorized-continue-uri') {
      try {
        await user.sendEmailVerification();
        return { success: true, provider: 'firebase-default' };
      } catch (retryError) {
        return { success: false, error: retryError?.message || String(retryError) };
      }
    }
    return { success: false, error: error?.message || String(error) };
  }
}

// 1. Google OAuth Sign-in (Uses Firebase Popup - No redirect code exchange failure!)
async function signInWithGoogle() {
  if (!firebaseAuth || !googleAuthProvider) {
    alert('Firebase Auth is not initialized yet.');
    return;
  }

  try {
    const result = await firebaseAuth.signInWithPopup(googleAuthProvider);
    const user = result.user;
    console.log('✓ Firebase Google Sign-in successful:', user.email);

    // Sync profile
    await syncFirebaseUserProfile(user);

    if (typeof window.showToast === 'function') {
      window.showToast(`Signed in with Google as ${user.displayName || user.email}`);
    }

    // Close any open auth modals
    const loginModal = document.getElementById('loginModal');
    if (loginModal) loginModal.classList.remove('active');
    const registerModal = document.getElementById('registerModal');
    if (registerModal) registerModal.classList.remove('active');

    return user;
  } catch (error) {
    console.error('Google Sign-in failed:', error);
    // If popup was blocked or closed, show friendly notice
    if (error.code === 'auth/popup-closed-by-user') {
      console.log('Popup closed by user.');
      return;
    }
    if (error.code === 'auth/unauthorized-domain') {
      alert('Authentication Domain Error: Please ensure localhost is authorized in Firebase Authentication -> Settings -> Authorized domains.');
      return;
    }
    alert('Google Sign-in failed: ' + error.message);
  }
}

// 2. Real Email & Password Registration
async function signUpWithEmailPassword({ email, password, firstName, middleName, lastName, dob, phone, username, barangay, outsideAddress }) {
  if (!firebaseAuth) return null;

  try {
    const userCredential = await firebaseAuth.createUserWithEmailAndPassword(email, password);
    const user = userCredential.user;

    // Update display name
    const fullName = `${firstName} ${lastName}`.trim();
    await user.updateProfile({ displayName: fullName });

    const alias = 'Citizen #' + String(user.uid).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).padEnd(6, '0');

    const profile = {
      user_id: user.uid,
      first_name: firstName,
      middle_name: middleName || '',
      last_name: lastName,
      public_alias: alias,
      date_of_birth: dob || null,
      email: email,
      phone: phone || '',
      username: username || email.split('@')[0],
      barangay: barangay || 'Zone II',
      outside_address: outsideAddress || '',
      province: 'South Cotabato',
      city: outsideAddress || 'Koronadal City',
      account_status: 'ACTIVE',
      verification_status: 'UNVERIFIED',
      points_balance: 50,
      role: 'USER',
      created_at: new Date().toISOString()
    };

    // Save profile before sending verification so a failed email delivery can
    // be retried later without leaving an orphaned auth account.
    if (firestoreDb) {
      try {
        await firestoreDb.collection('users').doc(user.uid).set(profile);
      } catch (fErr) {
        console.warn('Firestore profile write note:', fErr);
      }
    }

    // Cache the account's own profile locally so username sign-in works on
    // this device without publishing a username-to-email directory.
    if (window.marbsDB?.data?.users) {
      const cachedIndex = window.marbsDB.data.users.findIndex(existing =>
        existing.user_id === user.uid || String(existing.email || '').toLowerCase() === String(user.email || '').toLowerCase()
      );
      if (cachedIndex >= 0) {
        window.marbsDB.data.users[cachedIndex] = { ...window.marbsDB.data.users[cachedIndex], ...profile };
      } else {
        window.marbsDB.data.users.push(profile);
      }
      window.marbsDB.save();
    }

    // Generate custom verification token (works without Firebase Hosting)
    const verificationToken = 'VER-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    const verificationData = {
      token: verificationToken,
      email: email,
      user_id: user.uid,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // 24 hours
      used: false
    };

    // Store verification token in Firestore and local cache
    if (firestoreDb) {
      try {
        await firestoreDb.collection('email_verifications').doc(verificationToken).set(verificationData);
      } catch (fErr) {
        console.warn('Firestore verification token write note:', fErr);
      }
    }
    if (window.marbsDB?.data?.email_verifications) {
      window.marbsDB.data.email_verifications.push(verificationData);
      window.marbsDB.save();
    }

    // Build verification link pointing to THIS app (not firebaseapp.com)
    const verificationLink = `${getAppBaseUrl()}?verifyEmail=${verificationToken}`;

    // Try the branded EmailJS message first, then fall back to Firebase's own
    // verification email so a broken template never blocks registration.
    const emailResult = await sendVerificationEmail(email, verificationLink, `${firstName} ${lastName}`);
    const firebaseEmailResult = emailResult.success
      ? { success: false, provider: null }
      : await sendFirebaseVerificationEmail(user);
    const emailSent = Boolean(emailResult.success || firebaseEmailResult.success);
    const emailError = emailSent
      ? null
      : (emailResult.error || firebaseEmailResult.error || 'Email delivery failed');

    if (!emailSent) {
      console.warn('Verification email delivery failed:', emailError);
      await firebaseAuth.signOut();
      return {
        user: { id: user.uid, email: user.email },
        profile,
        verificationRequired: true,
        verificationEmailSent: false,
        verificationLink: verificationLink,
        verificationToken: verificationToken,
        emailError
      };
    }

    await firebaseAuth.signOut();
    return {
      user: { id: user.uid, email: user.email },
      profile,
      verificationRequired: true,
      verificationEmailSent: true,
      verificationProvider: emailResult.success ? 'emailjs' : firebaseEmailResult.provider,
      verificationLink: verificationLink,
      verificationToken: verificationToken
    };
  } catch (err) {
    console.error('Firebase Registration Error:', err);
    throw err;
  }
}

// The app sends its own verification links (EmailJS + a Firestore token) so it
// does not depend on Firebase Hosting. Firebase Auth never flips
// `emailVerified` for that flow, so a used token is the authoritative proof.
// The link can be opened on a phone while the person signs in on a laptop, and
// the token write can still be in flight when the login check runs. Check the
// local marker first, then cap the server reads and retry once.
// Set when the authoritative verification lookup could not reach Firestore.
// The login form uses this to avoid sending another email while the first one
// may still be propagating, which is what caused the resend loop.
let lastEmailVerificationLookupFailed = false;

async function hasUsedEmailVerificationToken(uid) {
  lastEmailVerificationLookupFailed = false;
  if (!uid) return false;

  const localTokens = window.marbsDB?.data?.email_verifications || [];
  if (localTokens.some(t => t && t.user_id === uid && t.used)) return true;

  try {
    if (localStorage.getItem(`marbslf_email_verified_${uid}`) === '1') return true;
  } catch (e) { /* storage unavailable */ }

  if (!firestoreDb) return false;

  const hasUsed = snapshot => {
    let used = false;
    snapshot.forEach(doc => {
      const data = doc.data();
      if (data && data.used) used = true;
    });
    return used;
  };

  // Cache reads are instant and never hit the network.
  try {
    const cachedMarker = await firestoreDb.collection('email_verified_users').doc(uid).get({ source: 'cache' });
    if (cachedMarker.exists && cachedMarker.data()?.verified) return true;
  } catch (e) { /* no cached marker */ }
  try {
    const cachedTokens = await firestoreDb.collection('email_verifications')
      .where('user_id', '==', uid)
      .get({ source: 'cache' });
    if (hasUsed(cachedTokens)) return true;
  } catch (e) { /* no cached query */ }

  // A server read that never resolves must not freeze the login form. The
  // first read after a cold page load can be slow, so give it more room.
  const serverRead = (promise, timeoutMs) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('verification lookup timed out')), timeoutMs))
  ]);

  const noteLookupFailure = (error, label) => {
    console.warn(label, error.message);
  };

  // The token query is authoritative, so try it before the per-user marker.
  let tokenLookupFailed = false;
  try {
    const tokens = await serverRead(
      firestoreDb.collection('email_verifications')
        .where('user_id', '==', uid)
        .get({ source: 'server' }),
      3500
    );
    if (hasUsed(tokens)) return true;
  } catch (error) {
    noteLookupFailure(error, 'Email verification token lookup failed:');
    tokenLookupFailed = true;
  }

  try {
    const marker = await serverRead(
      firestoreDb.collection('email_verified_users').doc(uid).get({ source: 'server' }),
      1200
    );
    if (marker.exists && marker.data()?.verified) return true;
  } catch (error) {
    noteLookupFailure(error, 'Email verification marker lookup failed:');
  }

  // If the authoritative query itself failed, the connection is cold. Do not
  // stack another slow read; the caller will ask the user to retry shortly
  // instead of sending a duplicate verification email.
  if (tokenLookupFailed) {
    lastEmailVerificationLookupFailed = true;
    return false;
  }

  // Retry once so a token that is still being committed is not missed.
  await new Promise(resolve => setTimeout(resolve, 700));
  try {
    const tokens = await serverRead(
      firestoreDb.collection('email_verifications')
        .where('user_id', '==', uid)
        .get({ source: 'server' }),
      1800
    );
    if (hasUsed(tokens)) return true;
  } catch (error) {
    noteLookupFailure(error, 'Email verification retry failed:');
    lastEmailVerificationLookupFailed = true;
  }

  return false;
}

// 3. Real Email or Username Login
async function signInWithEmailOrUsername(identifier, password) {
  const cleanIdentifier = String(identifier || '').trim();
  const trimmed = cleanIdentifier.toLowerCase();
  const isDemoAdminLogin = (trimmed === 'admin' || trimmed === 'admin@marbslf.gov.ph') && password === 'admin123';
  // The demo profile is only for an offline build. When Firebase is configured,
  // always authenticate against Firebase so a local ADMIN profile cannot be
  // mistaken for a real Firebase administrator with an admin custom claim.
  if (!firebaseAuth) {
    if (isDemoAdminLogin) {
      const adminUser = window.marbsDB?.data.users.find(u => u.user_id === 'USR-ADMIN');
      return { user: { id: 'USR-ADMIN', email: 'admin@marbslf.gov.ph' }, profile: adminUser };
    }
    throw new Error('Firebase Authentication is unavailable. Refresh the page and try again.');
  }

  try {
    let emailToUse = cleanIdentifier.includes('@')
      ? cleanIdentifier
      : trimmed === 'admin' ? 'admin@marbslf.gov.ph' : '';

    // Firebase password authentication requires an email. Resolve usernames
    // only from profiles this device already knows; never expose all users'
    // private email addresses through a public Firestore lookup.
    if (!emailToUse.includes('@')) {
      const foundLocal = (window.marbsDB?.data?.users || []).find(user =>
        String(user.username || '').trim().toLowerCase() === trimmed && user.email
      );
      if (foundLocal) {
        emailToUse = String(foundLocal.email).trim();
      }

      if (!emailToUse.includes('@')) {
        throw new Error('This device does not have that username saved yet. Sign in with your email once on this device, then you can use either email or username here.');
      }
    }

    const userCredential = await firebaseAuth.signInWithEmailAndPassword(emailToUse, password);
    const user = userCredential.user;

    // Refresh the auth record so a link verified in another tab or device is
    // seen immediately instead of being reported as still unverified.
    try {
      await user.reload();
    } catch (reloadError) {
      console.warn('Could not refresh email verification state:', reloadError.message);
    }

    const tokenResult = await user.getIdTokenResult();
    window.firebaseAdminClaim = tokenResult.claims.admin === true;

    // Trusted Firebase admins must be able to access the moderation portal even
    // when their legacy/admin mailbox cannot receive email. This exception is
    // based only on the server-issued custom claim, never a local profile role.
    const isPasswordAccount = user.providerData.some(provider => provider.providerId === 'password');
    let emailConfirmed = user.emailVerified;
    if (!emailConfirmed && !window.firebaseAdminClaim && isPasswordAccount) {
      emailConfirmed = await hasUsedEmailVerificationToken(user.uid);
    }

    if (emailConfirmed) {
      try {
        localStorage.setItem(`marbslf_email_verified_${user.uid}`, '1');
      } catch (e) { /* storage unavailable */ }
      if (firestoreDb) {
        firestoreDb.collection('email_verified_users').doc(user.uid).set({
          user_id: user.uid,
          email: user.email || emailToUse,
          verified: true,
          verified_at: new Date().toISOString()
        }, { merge: true }).catch(() => {});
      }
    }

    if (!window.firebaseAdminClaim && isPasswordAccount && !emailConfirmed) {
      // If Firestore did not answer in time, the account may already be
      // verified. Do not send another link and restart the loop.
      if (lastEmailVerificationLookupFailed) {
        await firebaseAuth.signOut();
        const pending = new Error('EMAIL_NOT_VERIFIED');
        pending.email = emailToUse;
        pending.emailSent = false;
        pending.emailPending = true;
        throw pending;
      }

      // Generate a new custom verification token for unverified accounts
      const verificationToken = 'VER-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      const verificationData = {
        token: verificationToken,
        email: emailToUse,
        user_id: user.uid,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        used: false
      };

      // Store in Firestore and local cache
      if (firestoreDb) {
        try {
          await firestoreDb.collection('email_verifications').doc(verificationToken).set(verificationData);
        } catch (fErr) {
          console.warn('Firestore verification token write note:', fErr);
        }
      }
      if (window.marbsDB?.data?.email_verifications) {
        window.marbsDB.data.email_verifications.push(verificationData);
        window.marbsDB.save();
      }

      const verificationLink = `${getAppBaseUrl()}?verifyEmail=${verificationToken}`;
      
      // Branded EmailJS first, Firebase's own email as a fallback.
      const emailResult = await sendVerificationEmail(emailToUse, verificationLink, user.displayName || 'Citizen');
      const firebaseEmailResult = emailResult.success
        ? { success: false, provider: null }
        : await sendFirebaseVerificationEmail(user);
      const emailSent = Boolean(emailResult.success || firebaseEmailResult.success);
      
      await firebaseAuth.signOut();
      
      // Throw error with verification details
      const error = new Error('EMAIL_NOT_VERIFIED');
      error.verificationLink = verificationLink;
      error.email = emailToUse;
      error.emailSent = emailSent;
      error.emailProvider = emailResult.success ? 'emailjs' : firebaseEmailResult.provider;
      error.emailError = emailSent
        ? null
        : (emailResult.error || firebaseEmailResult.error || 'Email delivery failed');
      throw error;
    }

    // Fetch user profile from Firestore or local marbsDB
    let profile = null;
    if (window.marbsDB) {
      profile = window.marbsDB.data.users.find(u => u.user_id === user.uid || u.email === user.email) || null;
    }

    if (!profile && firestoreDb) {
      try {
        const doc = await firestoreDb.collection('users').doc(user.uid).get();
        if (doc.exists) {
          profile = doc.data();
        }
      } catch (e) {
        console.warn('Firestore profile read skipped (permissions/rules):', e.message);
      }
    }

    // Default profile if not yet created in Firestore
    if (!profile) {
      const nameParts = (user.displayName || '').split(' ');
      profile = {
        user_id: user.uid,
        first_name: nameParts[0] || user.email.split('@')[0],
        middle_name: '',
        last_name: nameParts.slice(1).join(' ') || '',
        public_alias: 'Citizen #' + String(user.uid).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).padEnd(6, '0'),
        email: user.email,
        username: user.email.split('@')[0],
        role: 'USER',
        account_status: 'ACTIVE',
        verification_status: 'UNVERIFIED',
        points_balance: 50
      };
    }

    if (emailConfirmed && !profile.email_verified) {
      profile.email_verified = true;
    }

    return { user: { id: user.uid, email: user.email }, profile: { ...profile, user_id: user.uid, role: window.firebaseAdminClaim ? 'ADMIN' : (profile.role || 'USER') } };
  } catch (err) {
    console.error('Firebase Login Error:', err);
    throw err;
  }
}

async function sendPasswordReset(email) {
  if (!firebaseAuth) throw new Error('Firebase Authentication is unavailable.');
  const normalizedEmail = String(email || '').trim();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('Enter the email address on your account first.');
  }
  await firebaseAuth.sendPasswordResetEmail(normalizedEmail);
}

window.sendPasswordReset = sendPasswordReset;

// 4. Sign Out
async function signOutUser() {
  // Fade the current surface out before the hard reload so the handoff to the
  // landing page feels deliberate. Falls back to an instant sign-out when the
  // user prefers reduced motion.
  const motion = window.marbsMotion;
  const reduced = motion && motion.prefersReducedMotion && motion.prefersReducedMotion.matches;
  const wait = reduced ? 0 : 240;

  if (motion && !reduced) {
    motion.beginTransition(240);
    document.body.classList.add('is-route-complete');
  }

  await new Promise(r => setTimeout(r, wait));

  if (firebaseAuth) {
    try {
      await firebaseAuth.signOut();
    } catch (e) {
      console.warn('Sign out warning:', e);
    }
  }

  try {
    Object.keys(sessionStorage).forEach(key => {
      if (key.startsWith('marbslf_report_draft_')) sessionStorage.removeItem(key);
    });
  } catch (e) {}

  if (window.marbsDB) {
    window.marbsDB.setCurrentUser(null);
  }

  if (window.renderUserPill) {
    window.renderUserPill();
  } else if (window.updateAuthUI) {
    window.updateAuthUI();
  }
  location.reload();
}

// Helper: sync Firebase user to marbsDB and Firestore
async function syncFirebaseUserProfile(user) {
  if (!user) return null;

  try {
    const tokenResult = await user.getIdTokenResult();
    window.firebaseAdminClaim = tokenResult.claims.admin === true;
  } catch (error) {
    window.firebaseAdminClaim = false;
  }

  let profile = null;
  if (firestoreDb) {
    try {
      const doc = await firestoreDb.collection('users').doc(user.uid).get();
      if (doc.exists) {
        profile = doc.data();
      }
    } catch (e) {
      console.warn('Could not read user profile from Firestore:', e);
    }
  }

  const displayName = user.displayName || '';
  const nameParts = displayName.trim().split(' ');
  const firstName = nameParts[0] || user.email.split('@')[0];
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
  const avatarUrl = user.photoURL || '';

  // Check if existing profile in local marbsDB is already VERIFIED
  let existingLocalUser = null;
  if (window.marbsDB && Array.isArray(window.marbsDB.data.users)) {
    existingLocalUser = window.marbsDB.data.users.find(u => u.user_id === user.uid || u.email === user.email);
  }

  // Email confirmation can come from Firebase itself or from a used custom
  // EmailJS token. Persist it on the profile so the posting gate sees the same
  // answer after a refresh.
  let emailConfirmed = Boolean(user.emailVerified);
  if (!emailConfirmed) {
    const isPasswordAccount = Array.isArray(user.providerData)
      && user.providerData.some(provider => provider.providerId === 'password');
    if (isPasswordAccount) {
      emailConfirmed = await hasUsedEmailVerificationToken(user.uid);
    }
  }
  if (!emailConfirmed) {
    emailConfirmed = Boolean(
      (existingLocalUser && existingLocalUser.email_verified) ||
      (profile && profile.email_verified)
    );
  }

  // Verification is only ever promoted by an administrator-approved record or
  // by the profile Firestore already holds. A stale local "VERIFIED" flag on
  // its own is not evidence and must not bypass the gate.
  let finalVerStatus = (profile && profile.verification_status === 'VERIFIED') ? 'VERIFIED' : 'UNVERIFIED';
  if (window.marbsDB && Array.isArray(window.marbsDB.data.id_verifications)) {
    const hasApproved = window.marbsDB.data.id_verifications.some(v =>
      v.status === 'VERIFIED' &&
      Boolean(v.user_id) &&
      (v.user_id === user.uid || v.user_id === user.email)
    );
    if (hasApproved) finalVerStatus = 'VERIFIED';
  }

  // The alias is always derived from the resolved verification status so the
  // public label can never contradict the badge shown next to it.
  const aliasSource = {
    user_id: user.uid,
    verification_status: finalVerStatus
  };
  const correctAlias = (typeof window.buildPublicAlias === 'function')
    ? window.buildPublicAlias(aliasSource, finalVerStatus)
    : (finalVerStatus === 'VERIFIED' ? 'Verified Citizen #' : 'Citizen #') +
      String(user.uid).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).padEnd(6, '0');

  const userObj = {
    ...(existingLocalUser || {}),
    ...(profile || {}),
    user_id: user.uid,
    first_name: (profile && profile.first_name) || (existingLocalUser && existingLocalUser.first_name) || firstName,
    middle_name: (profile && profile.middle_name) || (existingLocalUser && existingLocalUser.middle_name) || '',
    last_name: (profile && profile.last_name) || (existingLocalUser && existingLocalUser.last_name) || lastName,
    public_alias: correctAlias,
    email: user.email,
    phone: (profile && profile.phone) || (existingLocalUser && existingLocalUser.phone) || user.phoneNumber || '',
    username: (profile && profile.username) || (existingLocalUser && existingLocalUser.username) || user.email.split('@')[0],
    avatar_url: avatarUrl || (existingLocalUser && existingLocalUser.avatar_url) || '',
    barangay: (profile && profile.barangay) || (existingLocalUser && existingLocalUser.barangay) || 'Zone II',
    outside_address: (profile && profile.outside_address) || (existingLocalUser && existingLocalUser.outside_address) || '',
    province: (profile && profile.province) || (existingLocalUser && existingLocalUser.province) || 'South Cotabato',
    city: (profile && profile.city) || (existingLocalUser && existingLocalUser.city) || 'Koronadal City',
    account_status: 'ACTIVE',
    verification_status: finalVerStatus,
    email_verified: Boolean(emailConfirmed),
    points_balance: (profile && profile.points_balance !== undefined) ? profile.points_balance : (existingLocalUser ? existingLocalUser.points_balance : 50),
    role: window.firebaseAdminClaim ? 'ADMIN' : ((profile && profile.role) || (existingLocalUser && existingLocalUser.role) || 'USER')
  };

  if (firestoreDb) {
    try {
      await firestoreDb.collection('users').doc(user.uid).set(userObj, { merge: true });
    } catch (err) {
      // Ignored if blocked by client (adblocker/shield)
      console.warn('Firestore auto-save note (offline or blocked by client):', err.message);
    }
  }

  // Update marbsDB in-memory & localStorage
  if (window.marbsDB) {
    const idx = window.marbsDB.data.users.findIndex(x => x.user_id === userObj.user_id || x.email === userObj.email);
    if (idx >= 0) {
      window.marbsDB.data.users[idx] = { ...window.marbsDB.data.users[idx], ...userObj };
    } else {
      window.marbsDB.data.users.push(userObj);
    }
    window.marbsDB.setCurrentUser(userObj.user_id);
    window.marbsDB.save();
  }

  // Refresh UI. renderUserPill() will also route a signed-in citizen off the
  // public landing page into the main application (see isRouterReady guard).
  if (typeof window.renderUserPill === 'function') {
    window.renderUserPill();
  }
  if (userObj.role === 'ADMIN' && typeof window.navigateToView === 'function') {
    const savedView = localStorage.getItem('marbslf_active_view');
    // Only drop an admin into the portal when there is no explicit route. If
    // they last chose the public feed, respect that choice on refresh.
    if (!savedView) {
      window.navigateToView('admin');
    }
  } else if (typeof window.renderFeed === 'function') {
    window.renderFeed();
  }

  return userObj;
}

// 5. Initialize & Check Active Session
async function checkCurrentSession() {
  if (!firebaseAuth) return null;
  const user = firebaseAuth.currentUser;
  if (user) {
    return await syncFirebaseUserProfile(user);
  }
  return null;
}

// Listen to Firebase Auth state change in real-time
if (firebaseAuth) {
  firebaseAuth.onAuthStateChanged(async (user) => {
    if (user) {
      console.log('✓ Firebase Auth State: Logged In as', user.email);
      try {
        const tokenResult = await user.getIdTokenResult();
        window.firebaseAdminClaim = tokenResult.claims.admin === true;
      } catch (error) {
        window.firebaseAdminClaim = false;
        console.warn('Could not verify Firebase admin claim:', error.message);
      }
      await syncFirebaseUserProfile(user);
      if (window.marbsDB && typeof window.marbsDB.startPrivateWorkflowListeners === 'function') {
        window.marbsDB.startPrivateWorkflowListeners();
      }
      try {
        if (window.marbsDB && typeof window.marbsDB.syncWithFirestore === 'function') {
          await window.marbsDB.syncWithFirestore();
        }
      } catch (err) {
        console.warn('Firestore sync skipped or blocked by client:', err.message);
      }
    } else {
      console.log('Firebase Auth State: Logged Out');
      window.firebaseAdminClaim = false;
      if (window.marbsDB) {
        window.marbsDB.setCurrentUser(null);
      }
      if (typeof window.renderUserPill === 'function') {
        window.renderUserPill();
      }
    }
  });
}

// Global Exports
window.firebaseAuth = firebaseAuth;
window.firestoreDb = firestoreDb;
window.getAppBaseUrl = getAppBaseUrl;
window.hasUsedEmailVerificationToken = hasUsedEmailVerificationToken;
window.emailVerificationLookupFailed = () => lastEmailVerificationLookupFailed;
window.signInWithGoogle = signInWithGoogle;
window.signUpWithEmailPassword = signUpWithEmailPassword;
window.signInWithEmailOrUsername = signInWithEmailOrUsername;
window.signOutUser = signOutUser;
window.checkCurrentSession = checkCurrentSession;
