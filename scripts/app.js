/**
 * MARBSLF - Main Application Controller
 * Koronadal Lost & Found System
 * Complies with System Specification Sections 1-37
 */

(function () {
  'use strict';

  /* ==========================================================================
     MOTION CONTROLLER
     Small, self-contained helpers for view transitions and auth state changes.
     Every helper degrades gracefully: if the user prefers reduced motion, or
     the browser lacks the Web Animations API, the change happens instantly.
     ========================================================================== */
  const prefersReducedMotion = (typeof window.matchMedia === 'function')
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false, addEventListener() {} };

  const MOTION = {
    viewMs: 240,
    itemMs: 240,
    staggerStep: 40,
    maxStagger: 8,       // never delay the 9th+ item
    surfaceMs: 240,
    busyMs: 900          // minimum time to show the progress line
  };

  let routeTimer = null;

  /* ==========================================================================
     KORONADAL BARANGAYS

     The 27 official barangays of Koronadal City, in the order published by the
     city and the Philippine Statistics Authority. `value` is the canonical
     name stored on a profile; `label` is what a citizen reads in the select.
     A few carry the colloquial name or poblacion zone in brackets so the
     common local name still matches what people expect to see.
     ========================================================================== */
  const KORONADAL_BARANGAYS = [
    { value: 'Assumption', label: 'Assumption (Bulol)' },
    { value: 'Avanceña', label: 'Avanceña (Barrio III)' },
    { value: 'Cacub', label: 'Cacub' },
    { value: 'Caloocan', label: 'Caloocan' },
    { value: 'Carpenter Hill', label: 'Carpenter Hill' },
    { value: 'Concepcion', label: 'Concepcion (Barrio VI)' },
    { value: 'Esperanza', label: 'Esperanza' },
    { value: 'General Paulino Santos', label: 'General Paulino Santos (Barrio I / GPS)' },
    { value: 'Mabini', label: 'Mabini' },
    { value: 'Magsaysay', label: 'Magsaysay' },
    { value: 'Mambucal', label: 'Mambucal' },
    { value: 'Morales', label: 'Morales' },
    { value: 'Namnama', label: 'Namnama' },
    { value: 'New Pangasinan', label: 'New Pangasinan (Barrio IV)' },
    { value: 'Paraiso', label: 'Paraiso' },
    { value: 'Rotonda', label: 'Rotonda' },
    { value: 'San Isidro', label: 'San Isidro' },
    { value: 'San Roque', label: 'San Roque' },
    { value: 'San Jose', label: 'San Jose (Barrio V)' },
    { value: 'Santa Cruz', label: 'Santa Cruz' },
    { value: 'Santo Niño', label: 'Santo Niño (Barrio II)' },
    { value: 'Saravia', label: 'Saravia (Barrio VIII)' },
    { value: 'Topland', label: 'Topland (Barrio VII / Zulueta)' },
    { value: 'Zone I', label: 'Zone I (Poblacion)' },
    { value: 'Zone II', label: 'Zone II (Poblacion)' },
    { value: 'Zone III', label: 'Zone III (Poblacion)' },
    { value: 'Zone IV', label: 'Zone IV (Poblacion)' }
  ];
  const OUTSIDE_BARANGAY = 'Outside Koronadal City';
  window.KORONADAL_BARANGAYS = KORONADAL_BARANGAYS;
  window.OUTSIDE_BARANGAY = OUTSIDE_BARANGAY;

  /**
   * Accept the shorthand people already have on their profile ("GPS", "Brgy.
   * Zone II", "Barrio I") and return the canonical barangay name. Anything
   * unrecognised is returned untouched so older free-text addresses survive.
   */
  function canonicalBarangay(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return '';
    const normalized = raw.toLowerCase().replace(/^brgy\.?\s+/, '').replace(/\s+/g, ' ');
    if (normalized === OUTSIDE_BARANGAY.toLowerCase()) return OUTSIDE_BARANGAY;

    const aliases = {
      'gps': 'General Paulino Santos',
      'general paulino santos (barrio i)': 'General Paulino Santos',
      'general paulino santos (barrio i / gps)': 'General Paulino Santos',
      'barrio i': 'General Paulino Santos',
      'barrio iii': 'Avanceña',
      'barrio vi': 'Concepcion',
      'barrio iv': 'New Pangasinan',
      'barrio v': 'San Jose',
      'barrio ii': 'Santo Niño',
      'barrio viii': 'Saravia',
      'barrio vii': 'Topland',
      'zulueta': 'Topland',
      'bulol': 'Assumption'
    };
    if (aliases[normalized]) return aliases[normalized];

    const match = KORONADAL_BARANGAYS.find(item => {
      const value = item.value.toLowerCase();
      const label = item.label.toLowerCase();
      return value === normalized
        || label === normalized
        || label.startsWith(normalized + ' (')
        || value === normalized.replace(/\s*\(poblacion\)$/, '');
    });
    return match ? match.value : raw;
  }

  /**
   * Rebuild every barangay select from the single canonical list. The selects
   * keep their current value where it is still valid, and "Outside Koronadal
   * City" is offered when the form supports a typed address.
   */
  function populateBarangaySelects(root) {
    const scope = root || document;
    scope.querySelectorAll('select[data-barangay-select], #regBarangay, #lpRegBarangay, #editBarangay, #lostBarangay, #foundBarangay').forEach(sel => {
      const allowOutside = sel.dataset.allowOutside !== 'false';
      const previous = canonicalBarangay(sel.value) || canonicalBarangay(sel.dataset.defaultBarangay || '');
      const options = KORONADAL_BARANGAYS
        .map(item => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`)
        .join('');
      sel.innerHTML = [
        '<option value="">Select barangay</option>',
        options,
        allowOutside ? `<option value="${OUTSIDE_BARANGAY}">${OUTSIDE_BARANGAY} (type your area)</option>` : ''
      ].join('');
      if (previous && Array.from(sel.options).some(option => option.value === previous)) {
        sel.value = previous;
      }
      if (typeof sel._csSync === 'function') sel._csSync();
      syncOutsideAddressField(sel);
    });
  }

  /** Show the free-text area field only when "Outside Koronadal City" is picked. */
  function syncOutsideAddressField(select) {
    if (!select) return;
    const form = select.closest('form') || select.closest('.modal-card') || document;
    const target = form.querySelector('[data-outside-address]');
    if (!target) return;
    const isOutside = select.value === OUTSIDE_BARANGAY;
    target.hidden = !isOutside;
    const input = target.querySelector('input, textarea');
    if (input) {
      input.required = isOutside;
      if (!isOutside) input.value = '';
    }
  }

  function wireBarangaySelects() {
    document.querySelectorAll('select[data-barangay-select], #regBarangay, #lpRegBarangay, #editBarangay, #lostBarangay, #foundBarangay').forEach(sel => {
      if (sel.dataset.barangayWired === '1') return;
      sel.dataset.barangayWired = '1';
      sel.addEventListener('change', () => syncOutsideAddressField(sel));
    });
  }

  /** Show the top progress line while work is in flight. */
  function beginTransition(minMs) {
    const body = document.body;
    if (body) {
      body.classList.add('is-transitioning');
      body.classList.remove('is-route-complete');
    }
    if (routeTimer) clearTimeout(routeTimer);
    const wait = prefersReducedMotion.matches ? 0 : (minMs || MOTION.busyMs);
    routeTimer = setTimeout(endTransition, wait);
  }

  /** Complete the progress line, then fade the surface out (sign-out only). */
  function endTransition(fadeOut) {
    const body = document.body;
    if (!body) return;
    if (fadeOut && !prefersReducedMotion.matches) {
      body.classList.add('is-route-complete');
      const fadeMs = MOTION.surfaceMs;
      setTimeout(() => body.classList.remove('is-transitioning'), fadeMs);
    } else {
      body.classList.remove('is-transitioning', 'is-route-complete');
    }
  }

  /** Cancel any in-flight transition (used when navigation is superseded). */
  function cancelTransition() {
    if (routeTimer) {
      clearTimeout(routeTimer);
      routeTimer = null;
    }
    if (document.body) {
      document.body.classList.remove('is-transitioning', 'is-route-complete');
    }
  }

  /** Fade + rise a view into place after it becomes visible. */
  function animateViewIn(el) {
    if (!el || prefersReducedMotion.matches) return;
    el.classList.remove('view-enter');
    // Force a reflow so the animation restarts when re-entering the same view.
    void el.offsetWidth;
    el.classList.add('view-enter');
    el.addEventListener('animationend', () => el.classList.remove('view-enter'), { once: true });
  }

  /** Reveal a fresh list with a short stagger. */
  function animateStagger(container, selector) {
    if (!container || prefersReducedMotion.matches) return;
    const items = Array.from(container.querySelectorAll(selector));
    if (!items.length) return;
    items.forEach((el, i) => {
      const index = Math.min(i, MOTION.maxStagger);
      el.style.setProperty('--stagger-i', index);
      el.classList.remove('stagger-item');
    });
    void container.offsetWidth;
    items.forEach((el) => el.classList.add('stagger-item'));
  }

  /** Cross-fade a single auth control in or out in place. */
  function animateAuthControl(el, entering) {
    if (!el || prefersReducedMotion.matches) return;
    el.classList.remove('auth-swap-enter', 'auth-swap-exit');
    void el.offsetWidth;
    el.classList.add(entering ? 'auth-swap-enter' : 'auth-swap-exit');
    el.addEventListener('animationend', () => {
      el.classList.remove('auth-swap-enter', 'auth-swap-exit');
    }, { once: true });
  }

  /** Brief confirmation pulse on the avatar after a session becomes active. */
  function pulseAuthConfirmed(el) {
    if (!el || prefersReducedMotion.matches) return;
    el.classList.remove('auth-confirmed');
    void el.offsetWidth;
    el.classList.add('auth-confirmed');
    setTimeout(() => el.classList.remove('auth-confirmed'), 700);
  }

  /** Put an auth submit button into / out of its loading state. */
  function setBusy(btn, busy) {
    if (!btn) return;
    btn.classList.toggle('is-busy', !!busy);
    btn.disabled = !!busy;
  }

  window.marbsMotion = {
    beginTransition, endTransition, cancelTransition,
    animateViewIn, animateStagger,
    animateAuthControl, pulseAuthConfirmed, setBusy,
    prefersReducedMotion
  };

  // State
  let isPostsLoading = true;
  let currentFilter = 'ALL';
  let currentCategory = 'ALL';
  let currentArea = 'ALL';
  let currentSearchQuery = '';
  let activePostForModal = null;
  let activeReportTarget = { type: 'GENERAL', id: '' };
  let activeChatPost = null;
  let activeCameraContext = null; // 'lost', 'found', 'id', or 'claim_proof'
  let capturedPhotoPayload = null;
  let capturedIdSelfiePayload = null;
  // Kept separate from capturedPhotoPayload so a lost/found photo can never be
  // mistaken for the ID document during identity submission.
  let capturedIdDocPayload = null;
  let claimPhotoPayload = null;
  let lostUploadedPhotos = []; // Array of photo objects { image_data, image_hash, timestamp }
  let pendingLostPost = null;
  let pendingFoundPost = null;
  let pendingClaimSubmission = null;
  let pendingMeetupRecord = null;
  let pendingMeetupWasReschedule = false;
  let pendingLostSubmissionLogged = false;
  let pendingFoundSubmissionLogged = false;
  let activeReschedulingMeetupId = null;

  function reportDraftKey(kind) {
    const userId = marbsDB.getCurrentUser()?.user_id || 'guest';
    return `marbslf_report_draft_${userId}_${kind}`;
  }

  function saveReportDraft(kind) {
    const form = document.getElementById(kind === 'lost' ? 'reportLostForm' : 'reportFoundForm');
    const status = document.getElementById(kind === 'lost' ? 'lostDraftStatus' : 'foundDraftStatus');
    if (!form) return;
    const draft = {};
    form.querySelectorAll('input, select, textarea').forEach(field => {
      if (!field.id || field.type === 'file' || field.type === 'password' ||
          /serial|proof|photo|camera|password|secret/i.test(field.id)) return;
      draft[field.id] = field.type === 'checkbox' ? field.checked : field.value;
    });
    try {
      sessionStorage.setItem(reportDraftKey(kind), JSON.stringify(draft));
      if (status) status.textContent = 'Draft saved in this tab. Photos and private proof details are excluded.';
    } catch (error) {
      if (status) status.textContent = 'Draft saving is unavailable in this browser; keep this tab open until submitted.';
    }
  }

  function restoreReportDraft(kind) {
    const form = document.getElementById(kind === 'lost' ? 'reportLostForm' : 'reportFoundForm');
    const status = document.getElementById(kind === 'lost' ? 'lostDraftStatus' : 'foundDraftStatus');
    if (!form) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(reportDraftKey(kind)) || '{}');
      Object.entries(draft).forEach(([id, value]) => {
        const field = document.getElementById(id);
        if (!field || !form.contains(field) || field.type === 'file') return;
        if (field.type === 'checkbox') field.checked = value === true;
        else field.value = String(value ?? '');
        if (typeof field._csSync === 'function') field._csSync();
        if (field.dataset && field.dataset.barangaySelect !== undefined) syncOutsideAddressField(field);
      });
      form.querySelectorAll('select[data-barangay-select]').forEach(syncOutsideAddressField);
      if (Object.keys(draft).length && status) status.textContent = 'Your saved text draft was restored. Add photos and private proof details again if needed.';
    } catch (error) {
      if (status) status.textContent = 'Draft could not be restored. You can still complete this report.';
    }
  }

  function lockFormSubmit(form) {
    if (!form || form.dataset.submitting === 'true') return null;
    form.dataset.submitting = 'true';
    const button = form.querySelector('button[type="submit"]');
    const originalLabel = button?.dataset.idleLabel || button?.textContent;
    if (button) {
      button.disabled = true;
      button.textContent = 'Saving…';
    }
    return () => {
      form.dataset.submitting = 'false';
      if (button) {
        button.disabled = false;
        if (originalLabel) button.textContent = originalLabel;
      }
    };
  }

  window.clearReportDraft = function(kind) {
    const form = document.getElementById(kind === 'lost' ? 'reportLostForm' : 'reportFoundForm');
    try { sessionStorage.removeItem(reportDraftKey(kind)); } catch (error) {}
    form?.reset();
    if (kind === 'lost') {
      capturedPhotoPayload = null;
      lostUploadedPhotos = [];
      $('#lostFileInput').value = '';
      $('#lostPhotosPreviewGrid').style.display = 'none';
      $('#lostPhotosPreviewGrid').innerHTML = '';
      $('#lostPhotoCountBadge').style.display = 'none';
      $('#lostCameraPrompt').style.display = 'block';
      $('#lostPhotoHashTag').style.display = 'none';
    } else {
      capturedPhotoPayload = null;
      const preview = $('#foundPhotoPreview');
      if (preview) { preview.removeAttribute('src'); preview.style.display = 'none'; }
      $('#foundCameraPrompt').style.display = 'block';
      $('#foundPhotoHashTag').style.display = 'none';
    }
    const status = document.getElementById(kind === 'lost' ? 'lostDraftStatus' : 'foundDraftStatus');
    if (status) status.textContent = 'Saved draft cleared. Text fields autosave in this tab; photos are not included.';
  };

  function compressPostImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('Choose a valid image file.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image.'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('The selected image could not be decoded.'));
        image.onload = () => {
          const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          let dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          if (dataUrl.length > 360000) {
            canvas.width = Math.max(1, Math.round(canvas.width * 0.75));
            canvas.height = Math.max(1, Math.round(canvas.height * 0.75));
            const resizedContext = canvas.getContext('2d');
            resizedContext.drawImage(image, 0, 0, canvas.width, canvas.height);
            dataUrl = canvas.toDataURL('image/jpeg', 0.62);
          }
          resolve(dataUrl);
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  let currentView = 'landing'; // Currently painted view ('landing' | 'home' | 'admin' | ...)
  let isRouterReady = false; // Guards against redirects before initApp finishes

  // DOM Elements cache helper
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  function updateSyncStatus(state) {
    const status = $('#syncStatus');
    if (!status) return;
    const label = status.querySelector('.sync-status-label');
    status.dataset.state = state;
    if (label) {
      label.textContent = state === 'live' ? 'Live sync' : state === 'syncing' ? 'Syncing' : 'Local mode';
    }
  }
  window.updateSyncStatus = updateSyncStatus;

  // Render Skeleton Loading Placeholder for Recent Posts
  function renderSkeletonFeed() {
    const grid = $('#postsGrid');
    if (!grid) return;

    grid.innerHTML = Array.from({ length: 4 }).map(() => `
      <div class="skeleton-card">
        <div class="skeleton-img skeleton-shimmer"></div>
        <div class="skeleton-body">
          <div class="skeleton-line title skeleton-shimmer"></div>
          <div class="skeleton-line meta skeleton-shimmer"></div>
          <div class="skeleton-line desc skeleton-shimmer"></div>
          <div class="skeleton-footer">
            <div class="skeleton-line skeleton-shimmer" style="width: 40px; height: 20px; border-radius: 4px;"></div>
            <div class="skeleton-btn skeleton-shimmer"></div>
          </div>
        </div>
      </div>
    `).join('');
  }

  // Initialize Application

  // Handle email verification callback - works with custom tokens (no Firebase Hosting needed)
  function handleEmailVerificationCallback() {
    const params = new URLSearchParams(window.location.search);
    const verified = params.get('verified');
    const oobCode = params.get('oobCode');
    const mode = params.get('mode');
    const apiKey = params.get('apiKey');
    const customToken = params.get('verifyEmail'); // Our custom token format

    if (verified === 'true' || (oobCode && mode === 'verifyEmail') || customToken) {
      // Clean the query string but keep the hash route so the app does not
      // jump back to the landing page after a verification redirect.
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);

      // Handle custom token verification
      if (customToken) {
        verifyCustomEmailToken(customToken);
        return;
      }

      if (window.firebaseAuth && oobCode) {
        // Apply the action code directly using Firebase SDK
        window.firebaseAuth.applyActionCode(oobCode)
          .then(() => {
            showToast('Email verified successfully! You can now sign in.');
            setTimeout(() => {
              const loginModal = document.getElementById('loginModal');
              if (loginModal) loginModal.classList.add('active');
            }, 1000);
          })
          .catch((error) => {
            console.error('Email verification failed:', error);
            showToast('Verification link expired or invalid. Please request a new one.');
          });
      } else if (verified === 'true') {
        // Fallback if no oobCode but verified=true
        showToast('Email verified! You can now sign in.');
      }
    }
  }

  // Verify custom email token (works without Firebase Hosting)
  async function verifyCustomEmailToken(token) {
    if (!token) return;
    
    try {
      let verificationData = null;

      // Check the local cache first. On the device that registered, this is
      // instant and lets the login marker be set without a cold network read.
      if (window.marbsDB?.data?.email_verifications) {
        verificationData = window.marbsDB.data.email_verifications.find(v => v.token === token) || null;
      }

      // Otherwise ask Firestore. Retry once because a mobile network can drop
      // the first read and the link would otherwise look invalid.
      if (!verificationData && firestoreDb) {
        for (let attempt = 0; attempt < 2 && !verificationData; attempt += 1) {
          try {
            const doc = await firestoreDb.collection('email_verifications').doc(token).get({ source: 'server' });
            if (doc.exists) verificationData = doc.data();
          } catch (e) {
            console.warn('Firestore verification lookup failed:', e);
          }
          if (!verificationData && attempt === 0) {
            await new Promise(resolve => setTimeout(resolve, 800));
          }
        }
      }
      
      if (!verificationData) {
        showToast('Invalid or expired verification link.');
        return;
      }
      
      // Check expiration
      if (new Date(verificationData.expires_at) < new Date()) {
        showToast('That verification link expired. Sign in with your email to receive a fresh link.');
        return;
      }
      
      if (verificationData.used) {
        // A mail scanner or an earlier click may have already consumed it.
        // The account is verified in that case, so send the person to sign in.
        try {
          localStorage.setItem(`marbslf_email_verified_${verificationData.user_id}`, '1');
        } catch (e) { /* storage unavailable */ }
        if (window.marbsDB?.data?.users) {
          const user = window.marbsDB.data.users.find(u => u.user_id === verificationData.user_id);
          if (user) {
            user.email_verified = true;
            window.marbsDB.save();
          }
        }
        showToast('This link was already used. Try signing in; your email may already be verified.');
        setTimeout(() => {
          const loginModal = document.getElementById('loginModal');
          if (loginModal) loginModal.classList.add('active');
        }, 800);
        return;
      }
      
      // Mark locally FIRST. The Firestore write can take a moment, and a login
      // in another tab must not race it and trigger another verification email.
      verificationData.used = true;
      verificationData.verified_at = new Date().toISOString();
      const userId = verificationData.user_id;

      try {
        localStorage.setItem(`marbslf_email_verified_${userId}`, '1');
      } catch (e) { /* storage unavailable */ }

      if (window.marbsDB?.data?.email_verifications) {
        const idx = window.marbsDB.data.email_verifications.findIndex(v => v.token === token);
        if (idx >= 0) {
          window.marbsDB.data.email_verifications[idx] = verificationData;
        }
      }

      // Email confirmation is separate from identity verification. Mark only
      // the mailbox here; posting and claiming still require a reviewed ID.
      if (window.marbsDB?.data?.users) {
        const user = window.marbsDB.data.users.find(u => u.user_id === userId);
        if (user) {
          user.email_verified = true;
        }
      }
      if (window.marbsDB?.save) window.marbsDB.save();

      // Persist the proof. The per-user marker is a direct document read on
      // login, which is more reliable than querying every token.
      if (firestoreDb) {
        try {
          await firestoreDb.collection('email_verified_users').doc(userId).set({
            user_id: userId,
            email: verificationData.email || '',
            verified: true,
            verified_at: verificationData.verified_at,
            token
          });
        } catch (e) {
          console.warn('Firestore verification marker write failed:', e);
        }
        try {
          await firestoreDb.collection('email_verifications').doc(token).update({
            used: true,
            verified_at: verificationData.verified_at
          });
        } catch (e) {
          console.warn('Firestore token update failed:', e);
        }
        try {
          await firestoreDb.collection('users').doc(userId).update({
            email_verified: true
          });
        } catch (e) {
          // The users rule only allows profile edits by the owner; ignore.
        }
      }
      
      showToast('Email verified successfully! You can now sign in.');
      setTimeout(() => {
        const loginModal = document.getElementById('loginModal');
        if (loginModal) loginModal.classList.add('active');
      }, 1000);
      
    } catch (error) {
      console.error('Custom email verification failed:', error);
      showToast('Verification failed. Please try again or request a new link.');
    }
  }

  // Initialize Application
  function initApp() {
    populateBarangaySelects();
    wireBarangaySelects();
    setupEvaluatorBar();
    setupNavigation();
    setupPublicHistory();
    setupRouter();
    setupCategoryAndAreaFilters();
    setupSearch();
    setupPostModals();
    setupCameraTriggers();
    setupAuthModals();
    setupVerificationModal();
    setupOwnershipClaim();
    setupMeetupAndReturnSystem();
    setupMessaging();
    setupPointsWallet();
    setupUnifiedInbox();
    setupScamReporting();
    setupAdminPortal();
    setupInteractiveMap();
    setupLandingPageForms();

    // Show initial skeleton loading state
    renderFeed();
    renderRecentActivity();
    renderUserPill();
    updateNotificationBadges();

    // Reveal posts once data is ready (smooth transition with slight realistic loading buffer)
    const revealPostsWhenReady = () => {
      isPostsLoading = false;
      renderFeed();
      renderRecentActivity();
    };

    // If Firestore sync finishes or after a brief initial loading buffer
    setTimeout(revealPostsWhenReady, 450);

    // Route resolution. Order matters: honor an explicit URL first, then the
    // signed-in citizen's saved view, and finally fall back to the public
    // landing page for guests. Auth-gated views are enforced inside
    // navigateToView(), so a guest deep-link to /admin safely lands on "/".
    const routeFromUrl = viewFromHash(window.location.hash);
    const initialView = routeFromUrl || resolveDefaultView();
    navigateToView(initialView, { replaceHistory: true });
    isRouterReady = true;

    // Handle email verification callback from Firebase
    handleEmailVerificationCallback();

    // Sync posts from Firestore cloud so posts are always up to date for guests and logged-in users
    if (window.marbsDB && typeof window.marbsDB.syncWithFirestore === 'function') {
      // Attach realtime listeners immediately so cached/server snapshots can
      // paint the feed while the one-time sync completes in the background.
      if (typeof window.marbsDB.startFirestoreListeners === 'function') {
        window.marbsDB.startFirestoreListeners();
      }
      window.marbsDB.syncWithFirestore().then(() => {
        revealPostsWhenReady();
        if (typeof window.marbsDB.startFirestoreListeners === 'function') {
          window.marbsDB.startFirestoreListeners();
        }
        if (typeof window.marbsDB.startPrivateWorkflowListeners === 'function') {
          window.marbsDB.startPrivateWorkflowListeners();
        }
      }).catch(() => {
        revealPostsWhenReady();
        if (typeof window.marbsDB.startFirestoreListeners === 'function') {
          window.marbsDB.startFirestoreListeners();
        }
        if (typeof window.marbsDB.startPrivateWorkflowListeners === 'function') {
          window.marbsDB.startPrivateWorkflowListeners();
        }
      });
    } else {
      updateSyncStatus('offline');
    }

    // Check Firebase / session after all modules are initialized
    if (typeof window.checkCurrentSession === 'function') {
      Promise.resolve(window.checkCurrentSession())
        .catch(() => null)
        .then(() => {
          if (window.marbsDB && typeof window.marbsDB.startPrivateWorkflowListeners === 'function') {
            window.marbsDB.startPrivateWorkflowListeners();
          }
        });
    }
  }

  // 1. Evaluator Quick-Switcher (Allows immediate testing of User vs Admin roles)
  function setupEvaluatorBar() {
    const userSelect = $('#evaluatorUserSelect');
    if (userSelect) {
      userSelect.value = marbsDB.data.current_user_id;
      userSelect.addEventListener('change', (e) => {
        marbsDB.setCurrentUser(e.target.value);
        const currentUser = marbsDB.getCurrentUser();
        const isAdmin = currentUser && currentUser.role === 'ADMIN';
        renderUserPill();
        renderFeed();
        renderUserDashboard();
        if (isAdmin) {
          navigateToView('admin');
        } else {
          navigateToView('home');
        }
        showToast(`Switched active session to: ${currentUser.first_name} (${currentUser.role})`);
      });
    }

    const resetBtn = $('#evaluatorResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (confirm('Reset demo database to fresh Koronadal City seed data?')) {
          marbsDB.resetToDefaults();
          location.reload();
        }
      });
    }
  }

  // 2. Navigation & Views Switching
  function setupNavigation() {
    // Mobile menu drawer toggle (Sidebar Nav)
    const mobileToggle = $('#mobileMenuToggle');
    const sidebarNav = $('#sidebarNav');
    const navMenu = $('#navMenu');
    
    if (mobileToggle) {
      mobileToggle.addEventListener('click', () => {
        mobileToggle.classList.toggle('active');
        if (sidebarNav) sidebarNav.classList.toggle('active');
        if (navMenu) navMenu.classList.toggle('active');
      });
    }

    // Helper to sync active state on landing page nav buttons
    function setLandingNavActive(pageNum, tab) {
      $$('[data-lp-target]').forEach(b => {
        const matchesPage = parseInt(b.dataset.lpTarget) === pageNum;
        if (pageNum === 3) {
          const matchesTab = !tab || !b.dataset.lpTab || b.dataset.lpTab === tab;
          b.classList.toggle('active', matchesPage && matchesTab);
        } else {
          b.classList.toggle('active', matchesPage);
        }
      });
    }
    window.setLandingNavActive = setLandingNavActive;

    $$('.nav-link-btn, .dropdown-item').forEach(btn => {
      btn.addEventListener('click', () => {
        // Landing page internal section navigation
        if (btn.dataset.lpTarget) {
          const pageNum = parseInt(btn.dataset.lpTarget);
          const tab = btn.dataset.lpTab || null;
          scrollToLandingPage(pageNum, tab);
          setLandingNavActive(pageNum, tab);

          if (mobileToggle) mobileToggle.classList.remove('active');
          if (sidebarNav) sidebarNav.classList.remove('active');
          if (navMenu) navMenu.classList.remove('active');
          return;
        }

        $$('#appNavLinks .nav-link-btn, #mobileAppNavLinks .nav-link-btn').forEach(b => b.classList.remove('active'));
        if (btn.classList.contains('nav-link-btn')) {
          btn.classList.add('active');
        } else {
          const browseBtn = $('#browseDropdownBtn');
          if (browseBtn) browseBtn.classList.add('active');
        }

        // Automatically close mobile menu drawer upon link click
        if (mobileToggle) mobileToggle.classList.remove('active');
        if (sidebarNav) sidebarNav.classList.remove('active');
        if (navMenu) navMenu.classList.remove('active');

        const view = btn.dataset.view;
        const currentUser = marbsDB.getCurrentUser();

        // Admins are citizens too: their Home link opens the public feed, and
        // the separate Admin Portal link takes them back to moderation. Never
        // hijack Home just because the account has an admin role.
        if (view) navigateToView(view);
      });
    });

    const brandLogo = $('#brandLogo');
    if (brandLogo) {
      brandLogo.addEventListener('click', () => {
        const currentUser = marbsDB.getCurrentUser();
        if (!currentUser) {
          navigateToView('landing');
          setLandingNavActive(1);
        } else {
          navigateToView('home');
        }
        if (mobileToggle) mobileToggle.classList.remove('active');
        if (sidebarNav) sidebarNav.classList.remove('active');
        if (navMenu) navMenu.classList.remove('active');
      });
    }

    const navUserBtn = $('#navUserBtn');
    if (navUserBtn) {
      navUserBtn.addEventListener('click', () => {
        const user = marbsDB.getCurrentUser();
        if (user.role === 'ADMIN') {
          navigateToView('admin');
        } else {
          navigateToView('dashboard');
        }
      });
    }

    const navNotifBtn = $('#navNotifBtn');
    if (navNotifBtn) {
      navNotifBtn.addEventListener('click', openNotificationsModal);
    }

    const navMessagesBtn = $('#navMessagesBtn');
    if (navMessagesBtn) {
      navMessagesBtn.addEventListener('click', () => openUnifiedInboxModal());
    }
    const mobileMessagesBtn = $('#mobileMessagesBtn');
    if (mobileMessagesBtn) {
      mobileMessagesBtn.addEventListener('click', () => {
        $('#mobileMenuToggle')?.classList.remove('active');
        $('#sidebarNav')?.classList.remove('active');
        openUnifiedInboxModal();
      });
    }
  }

  function setupPublicHistory() {
    const filter = $('#publicHistoryFilter');
    if (filter) filter.addEventListener('change', renderPublicTransactionHistory);
  }

  function formatPublicCompletionMonth(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Date unavailable';
    return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function renderPublicTransactionHistory() {
    const list = $('#publicTransactionsList');
    if (!list) return;
    const records = (marbsDB.data.public_transactions || [])
      .filter(record => record && ['ITEM_RETURN', 'PET_REUNION'].includes(record.kind))
      .sort((a, b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0));
    const filter = $('#publicHistoryFilter')?.value || 'ALL';
    const visible = filter === 'ALL' ? records : records.filter(record => record.kind === filter);
    const count = $('#publicReturnCount');
    if (count) count.textContent = records.length.toLocaleString();
    const status = $('#publicHistoryStatus');

    if (!visible.length) {
      const hasAny = records.length > 0;
      if (status) status.textContent = hasAny ? 'No returns match this filter.' : 'New confirmed returns will appear here after both participants confirm the handover.';
      list.innerHTML = `
        <div class="public-history-empty">
          <span class="public-history-empty-icon" aria-hidden="true">${hasAny ? '⌕' : '↗'}</span>
          <strong>${hasAny ? 'No matching returns' : 'No public returns yet'}</strong>
          <p>${hasAny ? 'Try another history filter.' : 'When a handover is confirmed by both people, its privacy-safe summary will be added to this archive.'}</p>
        </div>`;
      return;
    }

    if (status) status.textContent = `Showing ${visible.length} of ${records.length} confirmed return${records.length === 1 ? '' : 's'}.`;
    list.innerHTML = visible.map(record => {
      const isPet = record.kind === 'PET_REUNION';
      const month = formatPublicCompletionMonth(record.completed_at);
      const category = escapeHtml(record.category || (isPet ? 'Pets' : 'Personal item'));
      return `
        <article class="public-return-card">
          <div class="public-return-icon ${isPet ? 'is-pet' : ''}" aria-hidden="true">${isPet ? '♡' : '✓'}</div>
          <div class="public-return-copy">
            <div class="public-return-meta"><span>Two-party confirmed</span><time>${escapeHtml(month)}</time></div>
            <h3>${isPet ? 'Pet reunited' : 'Item safely returned'}</h3>
            <p>${category} · Koronadal City</p>
          </div>
          <span class="public-return-status">Completed</span>
        </article>`;
    }).join('');
  }
  window.renderPublicTransactionHistory = renderPublicTransactionHistory;

  /**
   * Apply the shared chrome (navbar links + auth controls) for a given surface.
   * 'landing' = public marketing site, 'app' = authenticated main application.
   * This is the ONLY function allowed to toggle nav surfaces, so the navbar can
   * never disagree with the page body.
   */
  function applySurfaceChrome(surface, activeView) {
    const isLanding = surface === 'landing';
    const landingNav = $('#landingNavLinks');
    const appNav = $('#appNavLinks');
    const mobileLandingNav = $('#mobileLandingNavLinks');
    const mobileAppNav = $('#mobileAppNavLinks');

    if (landingNav) landingNav.style.display = isLanding ? 'flex' : 'none';
    if (appNav) appNav.style.display = isLanding ? 'none' : 'flex';
    if (mobileLandingNav) mobileLandingNav.style.display = isLanding ? '' : 'none';
    if (mobileAppNav) mobileAppNav.style.display = isLanding ? 'none' : '';

    // Search / notifications are application features, never shown on the landing page.
    const navSearchBtn = $('#navSearchBtn');
    const navNotifBtn = $('#navNotifBtn');
    if (navSearchBtn) navSearchBtn.style.display = isLanding ? 'none' : '';
    if (navNotifBtn) navNotifBtn.style.display = isLanding ? 'none' : '';
    const navMessagesBtn = $('#navMessagesBtn');
    if (navMessagesBtn) navMessagesBtn.style.display = isLanding ? 'none' : '';

    document.body.setAttribute('data-surface', surface);

    // Sync active state for app links
    $$('#appNavLinks .nav-link-btn, #mobileAppNavLinks .nav-link-btn').forEach(b => {
      b.classList.toggle('active', !isLanding && b.dataset.view === activeView);
    });
    $$('#landingNavLinks .nav-link-btn, #mobileLandingNavLinks .nav-link-btn').forEach(b => {
      b.classList.toggle('active', activeView === 'public-history' && b.dataset.view === activeView);
    });
  }

  // Auth-gated views: guests are bounced back to the landing page.
  const AUTH_GATED_VIEWS = ['dashboard', 'verifications', 'meetups', 'admin'];

  function navigateToView(viewName, options = {}) {
    // Start the progress line immediately; it completes when the view is set.
    beginTransition(options.transitionMs || MOTION.busyMs);

    const currentUser = marbsDB.getCurrentUser();
    const isAdmin = !!(currentUser && currentUser.role === 'ADMIN');

    // --- Resolve the requested view into an actual surface + view -----------
    let target = viewName;
    if (target === 'home' && !currentUser) {
      target = 'landing';
    }
    if (target === 'landing' && currentUser && !options.allowLanding) {
      // A signed-in citizen never stays on the public landing page.
      target = isAdmin ? 'admin' : 'home';
    }
    if (AUTH_GATED_VIEWS.includes(target) && !currentUser) {
      target = 'landing';
    }

    const surface = target === 'public-history'
      ? (currentUser ? 'app' : 'landing')
      : (target === 'landing' ? 'landing' : 'app');
    applySurfaceChrome(surface, target);

    // --- Hide all primary views --------------------------------------------
    const landingPageView = $('#landingPageView');
    if (landingPageView) landingPageView.style.display = 'none';
    $('#homeView').style.display = 'none';
    // The hero lives outside #homeView so it can be full-bleed, so it needs
    // its own toggle alongside the home view.
    const homeHero = $('#homeHero');
    if (homeHero) homeHero.style.display = 'none';
    $('#dashboardView').style.display = 'none';
    $('#adminView').style.display = 'none';
    $('#howItWorksView').style.display = 'none';
    const meetupsView = $('#meetupsView');
    if (meetupsView) meetupsView.style.display = 'none';
    const publicHistoryView = $('#publicHistoryView');
    if (publicHistoryView) publicHistoryView.style.display = 'none';

    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Persist + reflect the route in the URL so pages are shareable and
    // the browser Back/Forward buttons behave correctly.
    if (!options.skipHistory) {
      try {
        if (target === 'landing') {
          localStorage.removeItem('marbslf_active_view');
        } else {
          localStorage.setItem('marbslf_active_view', target);
        }
      } catch (e) {}
      updateUrlForView(target, options);
    }

    currentView = target;

    // The element that ends up visible, used to drive the enter animation.
    let activeViewEl = null;
    // Selector for cards to stagger once the view has rendered.
    let staggerSelector = null;

    if (target === 'home') {
      currentFilter = 'ALL';
      currentCategory = 'ALL';
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
    } else if (target === 'landing') {
      activeViewEl = landingPageView;
      if (typeof setLandingNavActive === 'function') setLandingNavActive(1);
    } else if (target === 'public-history') {
      activeViewEl = publicHistoryView;
      renderPublicTransactionHistory();
    } else if (target === 'lost-items') {
      currentFilter = 'LOST_ITEMS';
      currentCategory = 'ALL';
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
    } else if (target === 'found-items') {
      currentFilter = 'FOUND_ITEMS';
      currentCategory = 'ALL';
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
    } else if (target === 'lost-pets') {
      currentFilter = 'LOST_PETS';
      currentCategory = 'Pets';
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
    } else if (target === 'found-pets') {
      currentFilter = 'FOUND_PETS';
      currentCategory = 'Pets';
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
    } else if (target === 'how-it-works') {
      activeViewEl = $('#howItWorksView');
    } else if (target === 'dashboard') {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        cancelTransition();
        openLoginModal();
        showToast('Please log in to view your dashboard.');
        $('#homeView').style.display = 'block';
        return;
      }
      activeViewEl = $('#dashboardView');
      renderUserDashboard();
      staggerSelector = '#dashMyPostsTbody tr';
    } else if (target === 'verifications') {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        cancelTransition();
        openLoginModal();
        showToast('Please log in to view verification answers.');
        $('#homeView').style.display = 'block';
        return;
      }
      activeViewEl = $('#homeView');
      renderFeed();
      staggerSelector = '#postsGrid .post-card';
      window.openVerificationsModal();
    } else if (target === 'meetups') {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        cancelTransition();
        openLoginModal();
        showToast('Please log in to view your Safe Meetups.');
        $('#homeView').style.display = 'block';
        return;
      }
      activeViewEl = meetupsView;
      renderMeetupsView();
      staggerSelector = '#meetupsView .meetup-schedule-card';
    } else if (target === 'admin') {
      const user = marbsDB.getCurrentUser();
      if (!user || user.role !== 'ADMIN') {
        cancelTransition();
        openLoginModal();
        showToast('City Administrator privileges required.');
        $('#homeView').style.display = 'block';
        return;
      }
      activeViewEl = $('#adminView');
      renderAdminPortal();
      staggerSelector = '#adminView .dash-stat-card';
    }

    if (activeViewEl) {
      activeViewEl.style.display = 'block';
      animateViewIn(activeViewEl);
    }
    // Reveal the full-bleed hero whenever a feed view is showing.
    if (homeHero && activeViewEl && activeViewEl.id === 'homeView') {
      homeHero.style.display = 'block';
    }
    if (activeViewEl && staggerSelector) {
      animateStagger(activeViewEl, staggerSelector);
    }

    // Route has landed - let the progress line finish and fade out.
    endTransition();
  }
  window.navigateToView = navigateToView;

  /**
   * Landing page = "#/"  •  Main app = "#/home", "#/lost-items", "#/admin", ...
   * Hash routing is used deliberately: this app is served as static files by
   * `python -m http.server`, which has no history fallback, so path-based
   * routing (pushState to /home) would 404 on reload or direct link.
   */
  const VALID_VIEWS = ['landing', 'home', 'lost-items', 'found-items', 'lost-pets',
    'found-pets', 'how-it-works', 'public-history', 'dashboard', 'verifications', 'meetups', 'admin'];

  function hashForView(viewName) {
    return viewName === 'landing' ? '#/' : '#/' + viewName;
  }

  function updateUrlForView(viewName, options = {}) {
    const hash = hashForView(viewName);
    if (window.location.hash === hash) return;
    if (options.replaceHistory) {
      try {
        window.history.replaceState(null, '', hash);
      } catch (e) {
        window.location.hash = hash;
      }
    } else {
      window.location.hash = hash; // triggers hashchange -> routes the view
      return; // hashchange handler performs the actual navigation
    }
  }

  function viewFromHash(hash) {
    const seg = String(hash || '').replace(/^#\/?/, '').trim();
    if (!seg) return null; // "#/" or "" -> decide from auth state
    return VALID_VIEWS.includes(seg) ? seg : null;
  }

  // Deep links (e.g. #/lost-items) + browser Back/Forward support.
  function setupRouter() {
    window.addEventListener('hashchange', () => {
      if (!isRouterReady) return;
      const view = viewFromHash(window.location.hash);
      navigateToView(view || resolveDefaultView(), { skipHistory: true });
      // Keep the address bar truthful when a guard redirected the view
      // (e.g. guest opening #/dashboard lands on the landing page).
      if (window.location.hash !== hashForView(currentView)) {
        updateUrlForView(currentView, { replaceHistory: true });
      }
    });
  }

  // Where a visitor lands when no explicit route is present in the URL.
  function resolveDefaultView() {
    const currentUser = marbsDB.getCurrentUser();
    if (!currentUser) return 'landing';
    // Respect the last route the person chose, even for an administrator. An
    // admin who opens Home should stay on Home after a refresh; the Admin
    // Portal remains one click away in the navigation.
    try {
      const savedView = localStorage.getItem('marbslf_active_view');
      if (savedView && savedView !== 'landing' && VALID_VIEWS.includes(savedView)) {
        return savedView;
      }
    } catch (e) {}
    if (currentUser.role === 'ADMIN') return 'admin';
    return 'home';
  }

  // 3. Category & Area Filters (Mockup feature)
  function setupCategoryAndAreaFilters() {
    $$('.category-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        $$('.category-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        currentCategory = chip.dataset.category;
        // Reflect the choice in the hero search pill
        const heroCategory = $('#heroCategorySelect');
        if (heroCategory) heroCategory.value = currentCategory;
        renderFeed();
      });
    });

    // Quick Lost / Found switch above the feed. It shares currentFilter with
    // the hero report-type pill so the two controls stay consistent.
    $$('.feed-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.feedFilter || 'ALL';
        currentFilter = nextFilter;
        // "Lost pets" / "Found pets" imply the Pets category. Switching back
        // to an item tab clears a stale Pets chip so the feed is not empty.
        if (nextFilter === 'LOST_PETS' || nextFilter === 'FOUND_PETS') {
          currentCategory = 'Pets';
        } else if (currentCategory === 'Pets') {
          currentCategory = 'ALL';
        }
        const heroCategory = $('#heroCategorySelect');
        if (heroCategory) heroCategory.value = currentCategory;
        $$('.category-chip').forEach(c => {
          c.classList.toggle('active', c.dataset.category === currentCategory);
        });
        renderFeed();
      });
    });
  }

  /** Highlight the chip that matches the active filter (used after hero pill changes). */
  function renderCategoryChips() {
    $$('.category-chip').forEach(c => {
      c.classList.toggle('active', c.dataset.category === currentCategory);
    });
  }

  // 4. Real-time Search
  function setupSearch() {
    const heroInput = $('#heroSearchInput');
    const heroBtn = $('#heroSearchBtn');

    const executeSearch = () => {
      currentSearchQuery = heroInput.value.trim().toLowerCase();
      renderFeed();
      if ($('#homeView').style.display === 'none') {
        navigateToView('home');
      }
    };

    if (heroBtn && heroInput) {
      heroInput.addEventListener('input', executeSearch);
      heroBtn.addEventListener('click', executeSearch);
      heroInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') executeSearch();
      });
    }

    // Hero search pill: category + report type feed straight into the feed filter
    const heroCategory = $('#heroCategorySelect');
    const heroType = $('#heroReportType');

    if (heroCategory) {
      heroCategory.addEventListener('change', () => {
        currentCategory = heroCategory.value;
        // Keep the chip strip in sync with the pill
        $$('.category-chip').forEach(c => {
          c.classList.toggle('active', c.dataset.category === currentCategory);
        });
        renderFeed();
      });
    }

    if (heroType) {
      heroType.addEventListener('change', () => {
        const type = heroType.value;
        currentCategory = heroCategory ? heroCategory.value : currentCategory;
        if (type === 'LOST') {
          currentFilter = currentCategory === 'Pets' ? 'LOST_PETS' : 'LOST_ITEMS';
        } else if (type === 'FOUND') {
          currentFilter = currentCategory === 'Pets' ? 'FOUND_PETS' : 'FOUND_ITEMS';
        } else {
          currentFilter = 'ALL';
        }
        renderFeed();
        renderCategoryChips();
      });
    }

    const navSearchBtn = $('#navSearchBtn');
    if (navSearchBtn) {
      navSearchBtn.addEventListener('click', () => {
        navigateToView('home');
        $('#heroSearchInput').focus();
      });
    }
  }

  // 5. Render Feed of Posts (Section 2, 11, 18, 33)
  function renderFeed() {
    const grid = $('#postsGrid');
    if (!grid) return;

    // Keep the quick Lost/Found switch in step with the hero filter.
    $$('.feed-filter-btn').forEach(btn => {
      btn.classList.toggle('active', (btn.dataset.feedFilter || 'ALL') === currentFilter);
    });

    // Loading feature: show skeleton placeholders while data is preparing
    if (isPostsLoading) {
      renderSkeletonFeed();
      return;
    }

    // Show only APPROVED posts in the public community feed per Section 10 Post Moderation
    let posts = marbsDB.data.posts.filter(p => p.status === 'APPROVED');

    // Filter by type
    if (currentFilter === 'LOST_ITEMS') {
      posts = posts.filter(p => p.post_type === 'LOST' && p.category !== 'Pets');
    } else if (currentFilter === 'FOUND_ITEMS') {
      posts = posts.filter(p => p.post_type === 'FOUND' && p.category !== 'Pets');
    } else if (currentFilter === 'LOST_PETS') {
      posts = posts.filter(p => p.post_type === 'LOST' && p.category === 'Pets');
    } else if (currentFilter === 'FOUND_PETS') {
      posts = posts.filter(p => p.post_type === 'FOUND' && p.category === 'Pets');
    }

    // Filter by category chip
    if (currentCategory !== 'ALL') {
      posts = posts.filter(p => p.category.toLowerCase() === currentCategory.toLowerCase());
    }

    // Filter by area. New reports store `barangay`; older reports only have a
    // free-text location, so match against both and never assume a string.
    if (currentArea !== 'ALL') {
      const areaNeedle = String(currentArea).toLowerCase();
      posts = posts.filter(p => {
        const haystack = `${p.barangay || ''} ${p.general_location || ''}`.toLowerCase();
        return haystack.includes(areaNeedle);
      });
    }

    // Filter by search query
    if (currentSearchQuery) {
      posts = posts.filter(p =>
        String(p.item_name || '').toLowerCase().includes(currentSearchQuery) ||
        String(p.description || '').toLowerCase().includes(currentSearchQuery) ||
        String(p.general_location || '').toLowerCase().includes(currentSearchQuery) ||
        String(p.color || '').toLowerCase().includes(currentSearchQuery) ||
        String(p.breed || '').toLowerCase().includes(currentSearchQuery)
      );
    }

    if (posts.length === 0) {
      grid.innerHTML = `
        <div class="ig-post ig-empty-state">
          <div style="text-align: center; padding: 48px 20px;">
            <div style="width: 48px; height: 48px; border-radius: var(--radius-full); background: var(--surface-alt); display: flex; align-items: center; justify-content: center; margin: 0 auto 12px auto; color: var(--text-muted);">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </div>
            <h3 style="font-size: 16px; font-weight: 700; margin-bottom: 6px;">No matching reports found</h3>
            <p style="font-size: 13px; color: var(--text-muted); max-width: 400px; margin: 0 auto 16px auto;">
              Try clearing search filters or report a new lost or found item to let the Koronadal community know.
            </p>
            <button class="btn btn-primary" onclick="window.marbsApp.openReportModal('LOST')">Report Lost Item</button>
          </div>
        </div>
      `;
      return;
    }

    const currentUserId = marbsDB.data.current_user_id || 'LOCAL_GUEST';

    grid.innerHTML = posts.map(post => {
      const isLost = post.post_type === 'LOST';
      const statusText = isLost ? 'Lost' : 'Found';
      const statusDotClass = isLost ? 'lost' : 'found';
      const isLiked = Array.isArray(post.liked_by) && post.liked_by.includes(currentUserId);
      const likesCount = typeof post.likes_count === 'number' ? post.likes_count : 0;

      const currentUser = marbsDB.getCurrentUser();
      const isOwnPost = Boolean(currentUser && (
        (post.user_id && currentUser.user_id === post.user_id) ||
        (post.poster_id && currentUser.user_id === post.poster_id) ||
        (currentUser.user_id === 'USR-ADMIN' && (post.user_id === 'USR-ADMIN' || post.user_id === 'USR-GUEST'))
      ));

      const canManage = Boolean(currentUser && (currentUser.role === 'ADMIN' || isOwnPost));
      const author = (marbsDB.data.users || []).find(u => u.user_id === post.user_id);
      const authorAlias = author ? getPublicAlias(author) : 'Verified Citizen';
      const initials = (author && author.first_name ? author.first_name[0] : 'C').toUpperCase();

      // Every photo the poster uploaded, for the carousel
      const photos = ((Array.isArray(post.images) && post.images.length) ? post.images : [post.image])
        .filter(src => src && src !== 'assets/images.jpg');
      const isMulti = photos.length > 1;

      const timeAgo = (() => {
        const then = new Date(post.created_at || post.date).getTime();
        if (Number.isNaN(then)) return '';
        const hrs = Math.floor((Date.now() - then) / 3600000);
        if (hrs < 1) return 'Just now';
        if (hrs < 24) return hrs + (hrs === 1 ? ' hour ago' : ' hours ago');
        const days = Math.floor(hrs / 24);
        return days + (days === 1 ? ' day ago' : ' days ago');
      })();

      const prettyDate = (() => {
        const d = new Date(post.created_at || post.date);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
      })();

      return `
        <article class="ig-post${isMulti ? '' : ' is-single'}" data-post-id="${post.post_id}">

          <header class="ig-post-header">
            <div class="ig-post-avatar">${author && author.avatar_url ? `<img src="${escapeHtml(author.avatar_url)}" alt="">` : escapeHtml(initials)}</div>
            <div class="ig-post-headtext">
              <div class="ig-post-author">${escapeHtml(authorAlias)}</div>
              <div class="ig-post-meta">${escapeHtml(post.barangay ? `${post.barangay} · ${post.general_location}` : post.general_location)} &middot; ${escapeHtml(timeAgo)}</div>
            </div>
            <span class="ig-post-badge ${isLost ? 'is-lost' : 'is-found'}">${statusText}</span>
            ${canManage ? `
              <button type="button" class="icon-btn" style="width: 26px; height: 26px; border: none; background: transparent; padding: 0;" onclick="event.stopPropagation(); window.marbsApp.deletePost('${post.post_id}')" title="Post options">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
              </button>
            ` : ''}
          </header>

          ${photos.length ? `<div class="ig-post-media" onclick="event.stopPropagation()">
            <div class="ig-post-track" data-track="${post.post_id}" onscroll="window.marbsApp.feedTrackScrolled(this)">
              ${photos.map((src, i) => `
                <div class="ig-post-slide">
                  <img src="${escapeHtml(src)}" alt="${escapeHtml(post.item_name)} ${i + 1}"
                       onerror="this.src='assets/images.jpg'">
                </div>
              `).join('')}
            </div>

            ${isMulti ? `
              <button type="button" class="ig-post-nav prev" onclick="window.marbsApp.feedCarousel('${post.post_id}', -1)" aria-label="Previous photo">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
              </button>
              <button type="button" class="ig-post-nav next" onclick="window.marbsApp.feedCarousel('${post.post_id}', 1)" aria-label="Next photo">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
              <div class="ig-post-dots">${photos.map((_, i) => `<button type="button" class="ig-dot${i === 0 ? ' is-active' : ''}" data-post="${post.post_id}" data-idx="${i}" onclick="window.marbsApp.feedCarouselTo('${post.post_id}', ${i})" aria-label="Photo ${i + 1}"></button>`).join('')}</div>
              <span class="ig-post-count" data-count="${post.post_id}">1 / ${photos.length}</span>
            ` : ''}
          </div>` : `
          <div class="ig-post-nophoto" onclick="window.marbsApp.openPostDetailModal('${post.post_id}')">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            <span>No photo attached &mdash; the description is the only clue. Tap to read it.</span>
          </div>`}

          <div class="ig-post-actions">
            <button type="button" class="ig-like-btn${isLiked ? ' is-liked' : ''}" data-like="${post.post_id}"
                    onclick="event.stopPropagation(); window.marbsApp.toggleLike('${post.post_id}')" aria-label="Like this post">
              <svg class="ig-heart" width="24" height="24" viewBox="0 0 24 24" fill="${isLiked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
            </button>
            <span class="ig-like-count" data-likecount="${post.post_id}">${likesCount} ${likesCount === 1 ? 'like' : 'likes'}</span>
          </div>

          <div class="ig-post-caption" onclick="window.marbsApp.openPostDetailModal('${post.post_id}')">
            <strong>${escapeHtml(authorAlias)}</strong>
            <strong class="ig-post-item">${escapeHtml(post.item_name)}</strong>
            <span>&mdash; ${escapeHtml(post.description)}</span>
          </div>

          <div class="ig-post-footer">
            <span class="ig-post-time">${escapeHtml(prettyDate)}</span>
            ${(() => {
              if (isOwnPost) {
                const postAnswersCount = (marbsDB.data.matches || []).filter(m =>
                  (m.lost_post_id === post.post_id || m.found_post_id === post.post_id) &&
                  (!currentUser || m.claimant_id !== currentUser.user_id)
                ).length;
                return `
                  <button type="button" class="post-answers-btn" onclick="event.stopPropagation(); window.openPostVerificationAnswers('${post.post_id}')">
                    <span>Verification Answers ${postAnswersCount > 0 ? `(${postAnswersCount})` : ''}</span>
                  </button>
                `;
              }
              return `
                <button type="button" class="post-claim-btn" onclick="event.stopPropagation(); window.marbsApp.handlePostAction('${post.post_id}')">
                  ${isLost ? 'Found this?' : 'I Think This Is Mine'}
                </button>
              `;
            })()}
          </div>
        </article>
      `;
    }).join('');

    // Arrows hide on the first/last slide of each carousel
    syncFeedCarouselArrows();
    if (typeof window.refreshFindReportsMap === 'function') window.refreshFindReportsMap();
  }

  /**
   * Feed carousel controls. These are plain functions rather than properties
   * on window.marbsApp because renderFeed() runs before that object exists.
   */

  /** Move a feed carousel by `dir` slides. It stops at the ends, as Instagram does. */
  function feedCarousel(postId, dir) {
    const track = document.querySelector(`.ig-post-track[data-track="${postId}"]`);
    if (!track) return;
    const slides = Array.from(track.children);
    if (!slides.length) return;
    const idx = feedSlideIndex(track, slides);
    const next = Math.max(0, Math.min(slides.length - 1, idx + dir));
    track.scrollTo({ left: slides[next].offsetLeft, behavior: 'smooth' });
  }

  function feedCarouselTo(postId, index) {
    const track = document.querySelector(`.ig-post-track[data-track="${postId}"]`);
    if (!track) return;
    const slides = Array.from(track.children);
    if (!slides[index]) return;
    track.scrollTo({ left: slides[index].offsetLeft, behavior: 'smooth' });
  }

  function feedSlideIndex(track, slides) {
    const centre = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestD = Infinity;
    slides.forEach((el, i) => {
      const d = Math.abs(centre - (el.offsetLeft + el.clientWidth / 2));
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /** Keep dots, arrows and the counter in step when a track is swiped. */
  function feedTrackScrolled(track) {
    const postId = track.getAttribute('data-track');
    const slides = Array.from(track.children);
    if (!slides.length) return;
    const idx = feedSlideIndex(track, slides);
    const post = track.closest('.ig-post');

    if (post) {
      post.querySelectorAll('.ig-dot').forEach((d, i) => d.classList.toggle('is-active', i === idx));
      const prev = post.querySelector('.ig-post-nav.prev');
      const next = post.querySelector('.ig-post-nav.next');
      if (prev) prev.style.visibility = idx === 0 ? 'hidden' : 'visible';
      if (next) next.style.visibility = idx === slides.length - 1 ? 'hidden' : 'visible';
    }
    const counter = document.querySelector(`.ig-post-count[data-count="${postId}"]`);
    if (counter) counter.textContent = `${idx + 1} / ${slides.length}`;
  }

  function syncFeedCarouselArrows() {
    $$('.ig-post:not(.is-single)').forEach(post => {
      const prev = post.querySelector('.ig-post-nav.prev');
      if (prev) prev.style.visibility = 'hidden';
    });
  }

  // 6. Recent Activity Feed (Right Column of Mockup)
  function renderRecentActivity() {
    const list = $('#recentActivityList');
    if (!list) return;

    const realPosts = marbsDB.data.posts.filter(p => p.status === 'APPROVED').slice(0, 5);

    if (realPosts.length === 0) {
      list.innerHTML = `
        <div style="text-align: center; padding: 24px 12px; color: var(--text-muted); font-size: 13px;">
          No recent activity yet.<br>New lost and found reports will appear here in real time.
        </div>
      `;
      return;
    }

    list.innerHTML = realPosts.map(p => {
      const isLost = p.post_type === 'LOST';
      const badge = isLost ? 'Lost' : 'Found';
      const type = isLost ? 'lost' : 'found';
      const verb = isLost ? 'was reported lost' : 'was found';
      const text = `${p.item_name} ${verb} in ${p.general_location || 'Koronadal City'}.`;
      
      // Calculate human-friendly time elapsed
      let timeStr = 'Just now';
      if (p.created_at) {
        const diffMs = Date.now() - new Date(p.created_at).getTime();
        const diffMins = Math.floor(diffMs / 60000);
        if (diffMins < 1) timeStr = 'Just now';
        else if (diffMins < 60) timeStr = `${diffMins}m ago`;
        else {
          const diffHours = Math.floor(diffMins / 60);
          if (diffHours < 24) timeStr = `${diffHours}h ago`;
          else timeStr = `${Math.floor(diffHours / 24)}d ago`;
        }
      }

      return `
        <div class="activity-item" style="cursor: pointer;" onclick="window.marbsApp.openPostDetailModal('${p.post_id}')">
          <img src="${p.image || 'assets/images.jpg'}" class="activity-thumb" alt="thumbnail" onerror="this.src='assets/images.jpg'">
          <div class="activity-info">
            <div class="activity-meta">
              <span class="activity-badge ${type}">${badge}</span>
              <span class="activity-time">${timeStr}</span>
            </div>
            <div class="activity-text">${escapeHtml(text)}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 7. Interactive Koronadal Map Widget with Pins (Section 2, 7, 8, 15)
  function setupInteractiveMap() {
    const mapContainer = $('#findReportsMap');
    const resetBtn = $('#recenterMapBtn');
    const citySelector = $('#mapCitySelector');

    // Approximate focal points for the barangays people search most often.
    // Everything else falls back to a city-wide view, which is intentional:
    // the map orients a citizen, it does not track a person or an item.
    const koronadalZones = {
      'ALL': { lat: 6.5020, lon: 124.8480, delta: 0.038 },
      'City Proper': { lat: 6.5025, lon: 124.8475, delta: 0.015 },
      'Zone I': { lat: 6.5030, lon: 124.8465, delta: 0.012 },
      'Zone II': { lat: 6.5015, lon: 124.8490, delta: 0.012 },
      'Zone III': { lat: 6.4990, lon: 124.8470, delta: 0.012 },
      'Zone IV': { lat: 6.4960, lon: 124.8450, delta: 0.012 },
      'General Paulino Santos': { lat: 6.5040, lon: 124.8510, delta: 0.014 },
      'New Pangasinan': { lat: 6.5055, lon: 124.8420, delta: 0.014 },
      'Mabini': { lat: 6.5080, lon: 124.8450, delta: 0.014 },
      'Magsaysay': { lat: 6.5120, lon: 124.8480, delta: 0.014 },
      'Carpenter Hill': { lat: 6.5090, lon: 124.8620, delta: 0.016 },
      'Morales': { lat: 6.4930, lon: 124.8530, delta: 0.014 },
      'San Isidro': { lat: 6.5000, lon: 124.8700, delta: 0.016 },
      'Santa Cruz': { lat: 6.4880, lon: 124.8580, delta: 0.016 },
      'Caloocan': { lat: 6.5080, lon: 124.8280, delta: 0.016 }
    };

    if (citySelector && citySelector.options.length <= 1) {
      citySelector.innerHTML = [
        '<option value="ALL">All barangays</option>',
        KORONADAL_BARANGAYS
          .map(item => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`)
          .join('')
      ].join('');
    }

    let findReportsMap = null;
    let findReportsLayer = null;
    if (mapContainer && typeof L !== 'undefined') {
      findReportsMap = L.map(mapContainer, {
        zoomControl: true,
        scrollWheelZoom: false
      }).setView([6.5020, 124.8480], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18
      }).addTo(findReportsMap);
      findReportsLayer = L.layerGroup().addTo(findReportsMap);
      setTimeout(() => {
        try { findReportsMap.invalidateSize(); } catch (e) { /* map not visible yet */ }
      }, 250);
    } else if (mapContainer) {
      mapContainer.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;padding:20px;text-align:center;color:#5A5245;font-size:13px;">The map could not load. Check your connection and refresh the page.</div>';
    }

    function resolvePostCoordinates(post) {
      const stored = post.public_coordinates || post.private_coordinates;
      if (stored && Number.isFinite(Number(stored.lat)) && Number.isFinite(Number(stored.lng))) {
        return [Number(stored.lat), Number(stored.lng)];
      }
      const brgy = post.barangay || canonicalBarangay(post.general_location || '');
      const coords = KORONADAL_BARANGAY_COORDS[brgy] ||
        KORONADAL_BARANGAY_COORDS[canonicalBarangay(brgy)];
      if (coords) return [coords.lat, coords.lng];
      return [6.5020, 124.8480];
    }

    // Deterministic jitter keeps pins from stacking when several reports share
    // a barangay focal point.
    function jitterFor(postId) {
      const text = String(postId || '');
      let hash = 0;
      for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) - hash) + text.charCodeAt(i);
        hash = hash & hash;
      }
      const a = ((Math.abs(hash) % 1000) / 1000 - 0.5) * 0.006;
      const b = ((Math.abs(hash >> 10) % 1000) / 1000 - 0.5) * 0.006;
      return [a, b];
    }

    function refreshFindReportsMap() {
      if (!findReportsMap || !findReportsLayer) return;
      try { findReportsMap.invalidateSize(); } catch (e) { /* hidden map */ }
      setTimeout(() => {
        try { findReportsMap.invalidateSize(); } catch (e) { /* still hidden */ }
      }, 250);
      findReportsLayer.clearLayers();
      const area = String(currentArea || 'ALL').toLowerCase();
      const visiblePosts = (marbsDB.data.posts || []).filter(post => {
        if (!post || !['APPROVED', 'RESOLVED'].includes(post.status)) return false;
        if (area === 'all') return true;
        const brgy = String(post.barangay || canonicalBarangay(post.general_location || '')).toLowerCase();
        return brgy === area || (brgy && (brgy.includes(area) || area.includes(brgy)));
      });

      visiblePosts.forEach(post => {
        const [baseLat, baseLng] = resolvePostCoordinates(post);
        const [dLat, dLng] = jitterFor(post.post_id);
        const isLost = post.post_type === 'LOST';
        const color = isLost ? '#C0392B' : '#1E7A46';
        const marker = L.circleMarker([baseLat + dLat, baseLng + dLng], {
          radius: 8,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.95
        });
        const typeLabel = isLost ? 'Lost' : 'Found';
        const safeId = String(post.post_id || '').replace(/'/g, "\\'");
        const popup = `
          <strong>${escapeHtml(post.item_name || 'Report')}</strong><br>
          <span style="color:${color};font-weight:700;">${typeLabel}</span>
          &middot; ${escapeHtml(post.barangay || 'Koronadal City')}<br>
          <span style="color:#5A5245;">${escapeHtml(post.general_location || '')}</span><br>
          <button type="button" onclick="window.marbsApp && window.marbsApp.openPostDetailModal('${safeId}')" style="margin-top:6px;padding:4px 10px;border:0;border-radius:6px;background:#F6B819;color:#0B0B0B;font-weight:700;cursor:pointer;">View report</button>
        `;
        marker.bindPopup(popup);
        marker.addTo(findReportsLayer);
      });
    }

    function zoneFor(areaKey) {
      const key = String(areaKey || 'ALL');
      const matchKey = Object.keys(koronadalZones).find(k => k.toLowerCase() === key.toLowerCase());
      if (koronadalZones[key] || matchKey) {
        return koronadalZones[key] || koronadalZones[matchKey];
      }
      const coords = KORONADAL_BARANGAY_COORDS[key] ||
        KORONADAL_BARANGAY_COORDS[canonicalBarangay(key)];
      if (coords) return { lat: coords.lat, lon: coords.lng, delta: 0.015 };
      return koronadalZones['ALL'];
    }

    function updateMapLocation(areaKey) {
      const zone = zoneFor(areaKey);
      if (findReportsMap) {
        const targetZoom = areaKey && areaKey !== 'ALL' ? 15 : 13;
        findReportsMap.setView([zone.lat, zone.lon], targetZoom, { animate: true });
        setTimeout(() => {
          try { findReportsMap.invalidateSize(); } catch (e) { /* hidden map */ }
        }, 120);
      }
      refreshFindReportsMap();
    }

    function applyAreaFilter(areaKey) {
      const value = areaKey || 'ALL';
      currentArea = value;
      const label = value === 'ALL'
        ? 'all barangays'
        : (KORONADAL_BARANGAYS.find(item => item.value === value)?.label || value);
      if (citySelector) {
        if (citySelector.value !== value) citySelector.value = value;
        if (typeof citySelector._csSync === 'function') citySelector._csSync();
      }
      updateMapLocation(value);
      renderFeed();
      const notice = $('#activeAreaNotice');
      const noticeName = $('#activeAreaName');
      if (notice) notice.hidden = value === 'ALL';
      if (noticeName) noticeName.textContent = label;
      showToast(value === 'ALL'
        ? 'Showing reports from all barangays'
        : `Showing reports filed in ${label}`);
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        applyAreaFilter('ALL');
      });
    }

    if (citySelector) {
      citySelector.addEventListener('change', () => applyAreaFilter(citySelector.value));
    }

    // Expose map helpers for area tags and for post-sync refreshes.
    window.setMapLocation = updateMapLocation;
    window.setAreaFilter = applyAreaFilter;
    window.refreshFindReportsMap = refreshFindReportsMap;
    refreshFindReportsMap();
  }

  // 8. Public Item Detail Modal & Privacy Enforcement (Section 11, 33)
  function setupPostModals() {
    $('#postDetailModalClose').addEventListener('click', () => {
      $('#postDetailModal').classList.remove('active');
    });

    $('#reportPostBtn').addEventListener('click', () => {
      if (activePostForModal) {
        openScamReportModal('POST', activePostForModal.post_id);
      }
    });

    // Default claim click is configured dynamically inside openPostDetailModal
    // for author verification review vs other citizen claim submission
  }

  function openPostDetailModal(postId) {
    const post = marbsDB.data.posts.find(p => p.post_id === postId);
    if (!post) return;

    activePostForModal = post;
    const modal = $('#postDetailModal');

    $('#modalPostTitle').textContent = post.item_name;

    // Instagram-style carousel over every photo the poster uploaded.
    const postPhotos = ((Array.isArray(post.images) && post.images.length > 0)
      ? post.images
      : (post.image ? [post.image] : []))
      .filter(src => src && src !== 'assets/images.jpg');

    const track = $('#modalCarouselTrack');
    const dots = $('#modalCarouselDots');
    const countBadge = $('#modalPhotoIndexBadge');
    const carousel = $('#modalCarousel');
    if (carousel) carousel.style.display = postPhotos.length ? '' : 'none';

    if (track) {
      track.innerHTML = postPhotos.map((src, i) => `
        <div class="ig-carousel-slide">
          <img src="${escapeHtml(src)}" alt="${escapeHtml(post.item_name)} photo ${i + 1}"
               onerror="this.src='assets/images.jpg'">
        </div>
      `).join('');

      const multi = postPhotos.length > 1;
      carousel.classList.toggle('is-multi', multi);

      // Dots
      if (dots) {
        dots.innerHTML = multi
          ? postPhotos.map((_, i) => `<button type="button" class="ig-dot${i === 0 ? ' is-active' : ''}" data-idx="${i}" aria-label="Photo ${i + 1}"></button>`).join('')
          : '';
      }
      if (countBadge) {
        countBadge.style.display = multi ? 'inline-block' : 'none';
        countBadge.textContent = `1 / ${postPhotos.length}`;
      }

      // Reset scroll to the first slide, then wire navigation
      track.scrollLeft = 0;
      let idx = 0;

      const applyIdx = (next) => {
        idx = Math.max(0, Math.min(postPhotos.length - 1, next));
        if (dots) {
          dots.querySelectorAll('.ig-dot').forEach((d, i) => d.classList.toggle('is-active', i === idx));
        }
        if (countBadge) countBadge.textContent = `${idx + 1} / ${postPhotos.length}`;
        const prev = $('#modalCarouselPrev');
        const nextBtn = $('#modalCarouselNext');
        if (prev) prev.style.visibility = idx === 0 ? 'hidden' : 'visible';
        if (nextBtn) nextBtn.style.visibility = idx === postPhotos.length - 1 ? 'hidden' : 'visible';
      };

      const goTo = (next) => {
        applyIdx(next);
        const slide = track.children[idx];
        if (slide) track.scrollTo({ left: slide.offsetLeft, behavior: 'smooth' });
      };

      window.marbsApp.carouselGoTo = goTo;

      const prev = $('#modalCarouselPrev');
      const nextBtn = $('#modalCarouselNext');
      if (prev) prev.onclick = (e) => { e.stopPropagation(); goTo(idx - 1); };
      if (nextBtn) nextBtn.onclick = (e) => { e.stopPropagation(); goTo(idx + 1); };
      if (dots) {
        dots.onclick = (e) => {
          const b = e.target.closest('.ig-dot');
          if (b) goTo(Number(b.dataset.idx));
        };
      }

      // Keep the indicator in sync when the track is swiped
      track.onscroll = () => {
        const slide = track.children[idx];
        if (!slide) return;
        const centre = track.scrollLeft + track.clientWidth / 2;
        if (Math.abs(centre - (slide.offsetLeft + slide.clientWidth / 2)) > 8) {
          const nearest = Array.from(track.children).reduce((best, el, i) => {
            const d = Math.abs(centre - (el.offsetLeft + el.clientWidth / 2));
            return d < best.d ? { d, i } : best;
          }, { d: Infinity, i: 0 });
          if (nearest.i !== idx) applyIdx(nearest.i);
        }
      };

      applyIdx(0);
    }

    // Likes (no comments, no share)
    const currentUser = marbsDB.getCurrentUser();
    const likedBy = Array.isArray(post.liked_by) ? post.liked_by : [];
    const viewerId = (currentUser && currentUser.user_id) || 'LOCAL_GUEST';
    const isLiked = likedBy.includes(viewerId);
    const likes = typeof post.likes_count === 'number' ? post.likes_count : likedBy.length;

    const likeBtn = $('#modalLikeBtn');
    if (likeBtn) likeBtn.classList.toggle('is-liked', isLiked);

    const likeCount = $('#modalLikeCount');
    if (likeCount) likeCount.textContent = `${likes} ${likes === 1 ? 'like' : 'likes'}`;

    const likedByEl = $('#modalLikedBy');
    if (likedByEl) {
      const likerAliases = likedBy
        .filter(id => id !== viewerId)
        .map(id => {
          const u = (marbsDB.data.users || []).find(x => x.user_id === id);
          return u ? getPublicAlias(u) : 'a citizen';
        });
      if (isLiked && likerAliases.length) {
        likedByEl.style.display = 'block';
        likedByEl.textContent = `Liked by ${likerAliases.slice(0, 2).join(', ')}${likerAliases.length > 2 ? ' and others' : ''}`;
      } else if (likes > 0) {
        likedByEl.style.display = 'block';
        likedByEl.textContent = 'Liked by other citizens';
      } else {
        likedByEl.style.display = 'none';
      }
    }

    $('#modalPostCategory').textContent = post.category;
    $('#modalPostType').textContent = post.post_type === 'LOST' ? 'Lost Item' : 'Found Item';
    // Keep the positioning class - assigning className outright would strip it.
    $('#modalPostType').className = `post-badge ig-carousel-type ${post.post_type === 'LOST' ? 'badge-lost' : 'badge-found'}`;
    $('#modalPostLocation').textContent = post.general_location;
    $('#modalPostDate').textContent = `${post.date} at ${post.approximate_time || 'Approx time'}`;
    $('#modalPostDescription').textContent = post.description;

    // Identifying details for public
    $('#modalPostColor').textContent = post.color || 'Not specified';
    $('#modalPostBrand').textContent = post.brand || 'N/A';

    // Reward display adhering strictly to Section 24 (Reward Privacy)
    const rewardBox = $('#modalPostRewardBox');
    if (post.reward_offered) {
      rewardBox.style.display = 'block';
      if (post.reward_amount_private) {
        $('#modalRewardAmount').textContent = 'Reward Offered: Yes (Amount kept private until match)';
      } else {
        $('#modalRewardAmount').textContent = `Reward Offered: ₱${post.reward_amount.toLocaleString()}`;
      }
    } else {
      rewardBox.style.display = 'none';
    }

    // Camera Verification Badge
    const camBadge = $('#modalCameraVerifiedBadge');
    if (post.camera_verified) {
      camBadge.style.display = 'inline-flex';
      camBadge.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg> Verified Real-time Capture (Hash: ${post.photo_hash || 'OK'})`;
    } else {
      camBadge.style.display = 'none';
    }

    // Configure Claim Button vs Own Post Actions
    const claimBtn = $('#claimPostBtn');
    const isOwnPost = Boolean(currentUser && (
      (post.user_id && currentUser.user_id === post.user_id) ||
      (post.poster_id && currentUser.user_id === post.poster_id) ||
      (currentUser.user_id === 'USR-ADMIN' && (post.user_id === 'USR-ADMIN' || post.user_id === 'USR-GUEST'))
    ));

    if (claimBtn) {
      if (isOwnPost) {
        claimBtn.textContent = 'View Verification Answers';
        claimBtn.style.display = 'inline-flex';
        claimBtn.className = 'btn btn-primary';
        claimBtn.onclick = () => {
          $('#postDetailModal').classList.remove('active');
          window.openPostVerificationAnswers(post.post_id);
        };
      } else {
        claimBtn.style.display = 'inline-flex';
        claimBtn.className = 'btn btn-primary';
        if (post.post_type === 'LOST') {
          claimBtn.textContent = 'I Found This Item (Contact Owner)';
        } else {
          claimBtn.textContent = 'I Think This Is Mine (Verify Ownership)';
        }
        claimBtn.onclick = () => {
          $('#postDetailModal').classList.remove('active');
          openOwnershipClaimModal(post);
        };
      }
    }

    // Configure Delete Button in Modal
    const deleteBtn = $('#deletePostModalBtn');
    if (deleteBtn) {
      deleteBtn.style.display = 'inline-flex';
      deleteBtn.onclick = () => {
        $('#postDetailModal').classList.remove('active');
        window.marbsApp.deletePost(post.post_id);
      };
    }

    modal.classList.add('active');
  }

  // 9. Camera Integration for Post and ID Creation (Section 9 & 4)
  function setupCameraTriggers() {
    $('#cameraModalClose').addEventListener('click', () => marbsCamera.close());
    $('#cameraSnapBtn').addEventListener('click', () => marbsCamera.snapPhoto());
    $('#cameraRetakeBtn').addEventListener('click', () => marbsCamera.retakePhoto());
    $('#cameraUseBtn').addEventListener('click', () => marbsCamera.usePhoto());
    const cameraSwitchBtn = $('#cameraSwitchBtn');
    if (cameraSwitchBtn) cameraSwitchBtn.addEventListener('click', () => marbsCamera.switchCamera());

    // Trigger buttons from Forms
    // Lost Item: supports multiple file uploads and/or camera additions
    const lostUploadBtn = $('#lostUploadFileBtn');
    const lostCameraBtn = $('#lostCameraOpenBtn');
    const lostFileInput = $('#lostFileInput');

    function renderLostPhotosPreview() {
      const grid = $('#lostPhotosPreviewGrid');
      const badge = $('#lostPhotoCountBadge');
      const prompt = $('#lostCameraPrompt');
      const hashtag = $('#lostPhotoHashTag');
      if (!grid) return;

      if (lostUploadedPhotos.length === 0) {
        grid.style.display = 'none';
        grid.innerHTML = '';
        if (badge) badge.style.display = 'none';
        if (prompt) prompt.style.display = 'block';
        if (hashtag) hashtag.style.display = 'none';
        return;
      }

      grid.style.display = 'grid';
      if (prompt) prompt.style.display = 'none';
      if (badge) {
        badge.style.display = 'inline-block';
        badge.textContent = `${lostUploadedPhotos.length} Photo${lostUploadedPhotos.length > 1 ? 's' : ''} Attached`;
      }
      if (hashtag) {
        hashtag.style.display = 'block';
        hashtag.textContent = `${lostUploadedPhotos.length} secure photo${lostUploadedPhotos.length > 1 ? 's' : ''} ready for review`;
      }

      grid.innerHTML = lostUploadedPhotos.map((item, idx) => `
        <div style="position: relative; border-radius: var(--radius-sm); overflow: hidden; background: #000; height: 80px; border: 1px solid var(--border);">
          <img src="${item.image_data}" alt="Photo ${idx + 1}" style="width: 100%; height: 100%; object-fit: cover;">
          <span style="position: absolute; bottom: 2px; left: 4px; background: rgba(0,0,0,0.65); color: #fff; font-size: 10px; font-weight: 700; padding: 1px 4px; border-radius: 4px;">#${idx + 1}</span>
          <button type="button" onclick="event.stopPropagation(); window.marbsApp.removeLostPhoto(${idx});" style="position: absolute; top: 2px; right: 2px; background: rgba(239, 68, 68, 0.85); color: #fff; border: none; width: 18px; height: 18px; border-radius: 50%; font-size: 11px; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; line-height: 1;">×</button>
        </div>
      `).join('');
    }

    window.marbsApp = window.marbsApp || {};
    window.marbsApp.removeLostPhoto = function(index) {
      lostUploadedPhotos.splice(index, 1);
      renderLostPhotosPreview();
    };

    if (lostUploadBtn && lostFileInput) {
      lostUploadBtn.addEventListener('click', () => lostFileInput.click());
      lostFileInput.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        if (lostUploadedPhotos.length + files.length > 3) {
          alert('You can attach up to 3 optimized photos per lost-item report.');
          lostFileInput.value = '';
          return;
        }
        try {
          const compressed = await Promise.all(files.map(compressPostImage));
          compressed.forEach(imageData => lostUploadedPhotos.push({
            image_data: imageData,
            image_hash: 'UPLOAD-' + Math.random().toString(36).substring(2, 10).toUpperCase(),
            timestamp: new Date().toISOString()
          }));
          renderLostPhotosPreview();
          showToast(`${files.length} optimized photo${files.length > 1 ? 's' : ''} added`);
        } catch (error) {
          alert(error.message || 'Could not process the selected photo.');
        } finally {
          lostFileInput.value = '';
        }
      });
    }

    if (lostCameraBtn) {
      lostCameraBtn.addEventListener('click', () => {
        activeCameraContext = 'lost';
        marbsCamera.open({
          category: 'lost_item',
          onCapture: handlePhotoCaptured
        });
      });
    }

    // Default trigger box on Lost item form
    $('#reportLostCameraTrigger').addEventListener('click', () => {
      if (lostFileInput) lostFileInput.click();
    });

    const openFoundCamera = () => {
      activeCameraContext = 'found';
      marbsCamera.open({
        category: 'found_item',
        onCapture: handlePhotoCaptured
      });
    };
    $('#reportFoundCameraTrigger').addEventListener('click', openFoundCamera);
    const foundCameraBtn = $('#foundCameraOpenBtn');
    if (foundCameraBtn) foundCameraBtn.addEventListener('click', openFoundCamera);

    // Found-item reports accept a device upload as well as a camera capture.
    const foundUploadBtn = $('#foundUploadFileBtn');
    const foundFileInput = $('#foundFileInput');
    if (foundUploadBtn && foundFileInput) {
      foundUploadBtn.addEventListener('click', () => foundFileInput.click());
      foundFileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const base64Data = await compressPostImage(file);
          activeCameraContext = 'found';
          handlePhotoCaptured({
            image_data: base64Data,
            image_hash: 'UPLOAD-' + Math.random().toString(36).substring(2, 10).toUpperCase(),
            timestamp: new Date().toISOString()
          });
        } catch (error) {
          alert(error.message || 'Could not process the selected photo.');
        } finally {
          foundFileInput.value = '';
        }
      });
    }

    const openIdCamera = () => {
      activeCameraContext = 'id';
      marbsCamera.open({
        category: 'identity_doc',
        onCapture: handlePhotoCaptured
      });
    };

    const openSelfieCamera = () => {
      activeCameraContext = 'id_selfie';
      marbsCamera.open({
        category: 'identity_selfie',
        onCapture: handlePhotoCaptured
      });
    };

    if ($('#verifyIdCameraTrigger')) $('#verifyIdCameraTrigger').addEventListener('click', openIdCamera);
    if ($('#verifyIdCameraBtn')) $('#verifyIdCameraBtn').addEventListener('click', openIdCamera);
if ($('#verifySelfieCameraTrigger')) $('#verifySelfieCameraTrigger').addEventListener('click', openSelfieCamera);
    if ($('#verifySelfieCameraBtn')) $('#verifySelfieCameraBtn').addEventListener('click', openSelfieCamera);

    // ID File Upload option
    const idFileInput = $('#idFileInput');
    const verifyIdUploadBtn = $('#verifyIdUploadBtn');
    if (verifyIdUploadBtn && idFileInput) {
      verifyIdUploadBtn.addEventListener('click', () => idFileInput.click());
      idFileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const base64Data = await compressPostImage(file);
          activeCameraContext = 'id';
          handlePhotoCaptured({
            image_data: base64Data,
            image_hash: 'UPLOAD-' + Math.random().toString(36).substring(2, 10).toUpperCase(),
            timestamp: new Date().toISOString()
          });
        } catch (error) {
          alert(error.message || 'Could not process the selected ID image.');
        } finally {
          idFileInput.value = '';
        }
      });
    }
  }

  function handlePhotoCaptured(payload) {
    if (activeCameraContext === 'id_selfie') {
      capturedIdSelfiePayload = payload;
      const preview = $('#selfiePhotoPreview');
      if (preview) {
        preview.src = payload.image_data;
        preview.style.display = 'block';
      }
      const prompt = $('#selfieCameraPrompt');
      if (prompt) prompt.style.display = 'none';
      const hash = $('#selfiePhotoHashTag');
      if (hash) {
        const uploaded = String(payload.image_hash || '').startsWith('UPLOAD-');
        hash.textContent = uploaded
          ? 'Selfie added for manual visual review'
          : 'Selfie captured for manual visual review';
        hash.style.display = 'block';
      }
      showToast('Selfie added. An administrator will compare it with your ID photo.');
      return;
    }
    capturedPhotoPayload = payload;

    if (activeCameraContext === 'lost') {
      // Append captured camera photo to lostUploadedPhotos list
      lostUploadedPhotos.push(payload);
      const grid = $('#lostPhotosPreviewGrid');
      const badge = $('#lostPhotoCountBadge');
      const prompt = $('#lostCameraPrompt');
      const hashtag = $('#lostPhotoHashTag');

      if (grid) {
        grid.style.display = 'grid';
        if (prompt) prompt.style.display = 'none';
        if (badge) {
          badge.style.display = 'inline-block';
          badge.textContent = `${lostUploadedPhotos.length} Photo${lostUploadedPhotos.length > 1 ? 's' : ''} Attached`;
        }
        if (hashtag) {
          hashtag.style.display = 'block';
          hashtag.textContent = `${lostUploadedPhotos.length} secure photo${lostUploadedPhotos.length > 1 ? 's' : ''} ready for review`;
        }
        grid.innerHTML = lostUploadedPhotos.map((item, idx) => `
          <div style="position: relative; border-radius: var(--radius-sm); overflow: hidden; background: #000; height: 80px; border: 1px solid var(--border);">
            <img src="${item.image_data}" alt="Photo ${idx + 1}" style="width: 100%; height: 100%; object-fit: cover;">
            <span style="position: absolute; bottom: 2px; left: 4px; background: rgba(0,0,0,0.65); color: #fff; font-size: 10px; font-weight: 700; padding: 1px 4px; border-radius: 4px;">#${idx + 1}</span>
            <button type="button" onclick="event.stopPropagation(); window.marbsApp.removeLostPhoto(${idx});" style="position: absolute; top: 2px; right: 2px; background: rgba(239, 68, 68, 0.85); color: #fff; border: none; width: 18px; height: 18px; border-radius: 50%; font-size: 11px; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; line-height: 1;">×</button>
          </div>
        `).join('');
      }
    } else if (activeCameraContext === 'found') {
      const uploaded = String(payload.image_hash || '').startsWith('UPLOAD-');
      $('#foundPhotoPreview').src = payload.image_data;
      $('#foundPhotoPreview').style.display = 'block';
      $('#foundCameraPrompt').style.display = 'none';
      $('#foundPhotoHashTag').textContent = uploaded
        ? `Photo added from device (${payload.image_hash})`
        : `Proof Hash: ${payload.image_hash} (Camera Verified)`;
      $('#foundPhotoHashTag').style.display = 'block';
    } else if (activeCameraContext === 'id') {
      capturedIdDocPayload = payload;
      $('#idPhotoPreview').src = payload.image_data;
      $('#idPhotoPreview').style.display = 'block';
      $('#idCameraPrompt').style.display = 'none';
      $('#idPhotoHashTag').textContent = `Secure Document Capture Hash: ${payload.image_hash}`;
      $('#idPhotoHashTag').style.display = 'block';
    } else if (activeCameraContext === 'claim_proof') {
      handleClaimPhotoCaptured(payload);
      return;
    }

    const uploadedPhoto = String(payload.image_hash || '').startsWith('UPLOAD-');
    if (activeCameraContext === 'found') {
      showToast(uploadedPhoto ? 'Photo added to your found report.' : 'Photo captured for your found report.');
    } else if (activeCameraContext === 'id') {
      showToast(uploadedPhoto ? 'ID photo added from your device.' : 'ID photo captured for review.');
    } else {
      showToast('Photo captured and watermarked with MarbsLF timestamp!');
    }
  }

  function handleClaimPhotoCaptured(payload) {
    claimPhotoPayload = payload;
    const previewContainer = $('#claimPhotoPreviewContainer');
    const emptyState = $('#claimPhotoEmptyState');
    const previewImg = $('#claimPhotoPreviewImg');
    const badge = $('#claimPhotoBadge');
    const timestamp = $('#claimPhotoTimestamp');

    if (previewImg) previewImg.src = payload.image_data;
    if (badge) {
      if (payload.camera_verification_status === 'GALLERY_UPLOAD') {
        badge.textContent = 'PHOTO ATTACHED';
        badge.style.background = '#e0f2fe';
        badge.style.color = '#0369a1';
      } else {
        badge.textContent = 'LIVE CAMERA PROOF';
        badge.style.background = '#E3EFE6';
        badge.style.color = '#186A3A';
      }
    }
    if (timestamp) {
      const timeStr = new Date(payload.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      timestamp.textContent = `Captured: ${timeStr} • Hash: ${payload.image_hash || 'SECURE'}`;
    }
    if (previewContainer) previewContainer.style.display = 'flex';
    if (emptyState) emptyState.style.display = 'none';

    showToast('Proof photo captured successfully!');
  }

  function resetClaimPhotoUI() {
    claimPhotoPayload = null;
    const previewContainer = $('#claimPhotoPreviewContainer');
    const emptyState = $('#claimPhotoEmptyState');
    const previewImg = $('#claimPhotoPreviewImg');
    const fileInput = $('#claimPhotoFileInput');
    if (previewImg) previewImg.src = '';
    if (fileInput) fileInput.value = '';
    if (previewContainer) previewContainer.style.display = 'none';
    if (emptyState) emptyState.style.display = 'block';
  }

  // Helper: check if user is verified
  function checkUserVerification(user, actionDesc = 'post or claim') {
    if (!user) {
      openLoginModal();
      showToast('Please log in or create an account first.');
      return false;
    }

    const isTrustedAdmin = user.role === 'ADMIN' &&
      (window.firebaseAdminClaim === true || user.user_id === 'USR-ADMIN');
    if (isTrustedAdmin) return true;

    if (user.account_status && user.account_status !== 'ACTIVE') {
      showNotificationModal({
        title: 'Account not active',
        message: 'This account is not active, so posting and claiming are disabled. Contact the site administrator if you believe this is a mistake.',
        btnText: 'Understood'
      });
      return false;
    }

    // Firestore requires a confirmed email. A signed-in account from a legacy
    // session may still be unconfirmed, so re-check the live auth user.
    const authUser = window.firebaseAuth && window.firebaseAuth.currentUser;
    if (authUser && authUser.uid === user.user_id &&
        authUser.providerData.some(provider => provider.providerId === 'password') &&
        !authUser.emailVerified && !user.email_verified && !window.firebaseAdminClaim) {
      showNotificationModal({
        title: 'Confirm your email first',
        message: 'Open the confirmation link we emailed you, then sign in again. You can browse the feed while you wait, but posting and claiming stay locked until your email and ID are verified.',
        btnText: 'Understood'
      });
      return false;
    }

    // An approved ID record for this exact account is the only proof. A stale
    // VERIFIED label on the profile is never trusted on its own.
    const approvedVer = (window.marbsDB?.data?.id_verifications || []).find(v =>
      v.status === 'VERIFIED' && Boolean(v.user_id) &&
      (v.user_id === user.user_id || v.user_id === user.email)
    );

    if (approvedVer) {
      // Verification older than one year must be renewed.
      if (approvedVer.reviewed_at) {
        const daysSinceReview = (Date.now() - new Date(approvedVer.reviewed_at).getTime()) / (1000 * 60 * 60 * 24);
        if (daysSinceReview > 365) {
          showNotificationModal({
            title: 'Verification Expired',
            message: 'Your identity verification is more than 1 year old. Please submit a new ID verification to continue posting and claiming.',
            btnText: 'Renew Verification',
            onAction: () => {
              openIdVerificationModal();
            }
          });
          return false;
        }
      }
      if (user.verification_status !== 'VERIFIED') {
        user.verification_status = 'VERIFIED';
        user.public_alias = buildPublicAlias(user, 'VERIFIED');
        window.marbsDB.save();
      }
      return true;
    }

    // Repair a profile that was marked verified without a matching record.
    if (user.verification_status === 'VERIFIED') {
      const hasPending = (window.marbsDB?.data?.id_verifications || []).some(v =>
        v.status === 'PENDING' && Boolean(v.user_id) &&
        (v.user_id === user.user_id || v.user_id === user.email)
      );
      user.verification_status = hasPending ? 'PENDING' : 'UNVERIFIED';
      user.public_alias = buildPublicAlias(user, user.verification_status);
      window.marbsDB.save();
      renderUserPill();
      renderUserDashboard();
    }

    // If still not verified, show friendly guidance modal
    showToast('Verify your ID first before you can post or claim');
    showNotificationModal({
      title: 'Identity Verification Required',
      message: `Verify first before you can ${actionDesc}. To prevent fraud and protect citizens, posting and claiming require a reviewed PhilSys, School ID, Driver's License, or Passport. You can browse the feed while your review is pending.`,
      btnText: 'Verify Identity Now',
      onAction: () => {
        openIdVerificationModal();
      }
    });
    return false;
  }

  // 10. Reporting Lost Item (Section 7, 9, 10, 23, 24)
  window.marbsApp = {
    /**
     * Landing hero search. Applies the keyword to the public feed and, when a
     * report type is chosen, jumps straight into the matching feed filter.
     */
    openPublicSearch: function () {
      const query = $('#lpHeroWhere');
      const type = $('#lpHeroType');
      const keyword = query ? query.value.trim() : '';
      const reportType = type ? type.value : '';

      // Guest sees the landing hero, so hand off to the app feed via the router.
      const view = reportType === 'lost' ? 'lost-items'
        : reportType === 'found' ? 'found-items'
        : reportType === 'pet' ? 'lost-pets'
        : 'home';

      window.navigateToView(view);
      // Wait for the view to render before filtering so results are correct.
      setTimeout(() => {
        const searchInput = $('#heroSearchInput');
        if (searchInput) {
          searchInput.value = keyword;
        }
        if (typeof currentSearchQuery !== 'undefined') currentSearchQuery = keyword.toLowerCase();
        renderFeed();
      }, 0);
    },

    openReportModal: function (type) {
      const user = marbsDB.getCurrentUser();
      if (!checkUserVerification(user, 'post a lost or found item')) {
        return;
      }

      if (type === 'LOST') {
        restoreReportDraft('lost');
        $('#reportLostModal').classList.add('active');
        
        // Initialize Lost Location Map
        if (!lostLocationMap && typeof L !== 'undefined') {
          lostLocationMap = initLocationMap('lostLocationMap', 'lostLat', 'lostLon', 'lostBarangayFromMap', 'lostBarangay');
        }
        
        const brgy = $('#lostBarangay');
        if (brgy && !brgy.value) {
          brgy.value = canonicalBarangay(user.barangay || '');
          if (typeof brgy._csSync === 'function') brgy._csSync();
        }
        const date = $('#lostDate');
        if (date && !date.value) date.value = new Date().toISOString().split('T')[0];
      } else {
        restoreReportDraft('found');
        $('#reportFoundModal').classList.add('active');
        
        // Initialize Found Location Map
        if (!foundLocationMap && typeof L !== 'undefined') {
          foundLocationMap = initLocationMap('foundLocationMap', 'foundLat', 'foundLon', 'foundBarangayFromMap', 'foundBarangay');
        }
        
        const brgy = $('#foundBarangay');
        if (brgy && !brgy.value) {
          brgy.value = canonicalBarangay(user.barangay || '');
          if (typeof brgy._csSync === 'function') brgy._csSync();
        }
        const date = $('#foundDate');
        if (date && !date.value) date.value = new Date().toISOString().split('T')[0];
      }
    },

    openPostDetailModal: openPostDetailModal,

    deletePost: function (postId) {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        openLoginModal();
        return;
      }

      const postIndex = marbsDB.data.posts.findIndex(p => p.post_id === postId);
      if (postIndex === -1) {
        showToast('Post not found or already deleted.');
        return;
      }

      const targetPost = marbsDB.data.posts[postIndex];

      // If logged in, check role or ownership; if post has no owner or guest, allow deletion
      if (user && targetPost.user_id && targetPost.user_id !== user.user_id && user.role !== 'ADMIN' && targetPost.user_id !== 'USR-GUEST') {
        const canDelete = confirm(`Notice: You are not recorded as the original creator of this post. As a test/moderator action, do you still wish to permanently delete "${targetPost.item_name}" from the database?`);
        if (!canDelete) return;
      } else {
        const confirmed = confirm(`Are you sure you want to delete "${targetPost.item_name}"? This action will permanently remove it from the database.`);
        if (!confirmed) return;
      }

      // Remove from array
      marbsDB.data.posts.splice(postIndex, 1);

      // Remove related matches
      if (marbsDB.data.matches) {
        marbsDB.data.matches = marbsDB.data.matches.filter(m => m.lost_post_id !== postId && m.found_post_id !== postId);
      }

      marbsDB.logAudit('POST_DELETION', `User ${user.user_id} deleted post ${postId} (${targetPost.item_name})`);
      marbsDB.save();

      // Delete from Firestore if connected
      if (window.firestoreDb) {
        try {
          window.firestoreDb.collection('posts').doc(postId).delete().catch(e => console.warn('Firestore delete note:', e));
        } catch (e) {
          console.warn('Firestore delete note:', e);
        }
      }

      // Refresh UI
      renderFeed();
      renderRecentActivity();
      renderUserDashboard();
      if (user.role === 'ADMIN' && typeof renderAdminPortal === 'function') {
        renderAdminPortal();
      }

      showToast(`"${targetPost.item_name}" was successfully deleted.`);
    },

    handlePostAction: function (postId) {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        openLoginModal();
        showToast('Please log in or create an account to verify ownership.');
        return;
      }
      const post = marbsDB.data.posts.find(p => p.post_id === postId);
      if (!post) return;

      const isOwnPost = Boolean(
        (post.user_id && user.user_id === post.user_id) ||
        (post.poster_id && user.user_id === post.poster_id) ||
        (user.user_id === 'USR-ADMIN' && (post.user_id === 'USR-ADMIN' || post.user_id === 'USR-GUEST'))
      );

      if (isOwnPost) {
        window.openPostVerificationAnswers(postId);
        return;
      }

      if (!checkUserVerification(user, post.post_type === 'LOST' ? 'report finding this item' : 'claim this found item')) {
        return;
      }

      openOwnershipClaimModal(post);
    },

    /**
     * Like/unlike straight from the feed. Patches the card in place so the
     * carousel position and scroll are not lost, and mirrors the change into
     * the detail modal if it happens to be open on the same post.
     */
    // Feed carousel - defined inside the IIFE, surfaced here so the inline
    // handlers in renderFeed's markup can reach them.
    feedCarousel: feedCarousel,
    feedCarouselTo: feedCarouselTo,
    feedTrackScrolled: feedTrackScrolled,

    toggleLike: function (postId) {
      const user = marbsDB.getCurrentUser();
      if (!user) {
        openLoginModal();
        return;
      }

      const res = marbsDB.togglePostReaction(postId);

      const btn = document.querySelector(`.ig-like-btn[data-like="${postId}"]`);
      if (btn) {
        btn.classList.toggle('is-liked', res.liked);
        const heart = btn.querySelector('.ig-heart');
        if (heart) heart.setAttribute('fill', res.liked ? 'currentColor' : 'none');
      }

      const countEl = document.querySelector(`.ig-like-count[data-likecount="${postId}"]`);
      if (countEl) countEl.textContent = `${res.count} ${res.count === 1 ? 'like' : 'likes'}`;

      if (activePostForModal && activePostForModal.post_id === postId) {
        openPostDetailModal(postId);
      }
    },

    /**
     * Like/unlike from inside the post detail modal, then re-render the modal
     * so the heart, the count and the "Liked by ..." line all stay in sync.
     */
    toggleModalLike: function () {
      if (!activePostForModal) return;
      const user = marbsDB.getCurrentUser();
      if (!user) {
        openLoginModal();
        return;
      }
      marbsDB.togglePostReaction(activePostForModal.post_id);
      openPostDetailModal(activePostForModal.post_id);
      renderFeed();
    }
  };

  // Setup Form Submissions
  // Leaflet map instances for interactive pinning
  let lostLocationMap = null;
  let foundLocationMap = null;
  let lostMapMarker = null;
  let foundMapMarker = null;

  // Koronadal barangay coordinates for reverse geocoding
  const KORONADAL_BARANGAY_COORDS = {
    'Zone I': { lat: 6.5030, lng: 124.8465 },
    'Zone II': { lat: 6.5015, lng: 124.8490 },
    'Zone III': { lat: 6.4990, lng: 124.8470 },
    'Zone IV': { lat: 6.4960, lng: 124.8450 },
    'City Proper': { lat: 6.5025, lng: 124.8475 },
    'General Paulino Santos': { lat: 6.5040, lng: 124.8510 },
    'New Pangasinan': { lat: 6.5055, lng: 124.8420 },
    'Mabini': { lat: 6.5080, lng: 124.8450 },
    'Magsaysay': { lat: 6.5120, lng: 124.8480 },
    'Carpenter Hill': { lat: 6.5090, lng: 124.8620 },
    'Morales': { lat: 6.4930, lng: 124.8530 },
    'San Isidro': { lat: 6.5000, lng: 124.8700 },
    'Santa Cruz': { lat: 6.4880, lng: 124.8580 },
    'Caloocan': { lat: 6.5080, lng: 124.8280 },
    'San Jose': { lat: 6.4950, lng: 124.8420 },
    'San Roque': { lat: 6.4900, lng: 124.8400 },
    'Sarangani': { lat: 6.4850, lng: 124.8380 },
    'Concepcion': { lat: 6.4980, lng: 124.8350 },
    'Sto. Niño': { lat: 6.5050, lng: 124.8300 },
    'Assumption': { lat: 6.5000, lng: 124.8250 },
    'Esperanza': { lat: 6.4920, lng: 124.8280 },
    'Mabuhay': { lat: 6.4880, lng: 124.8250 },
    'Paraiso': { lat: 6.4840, lng: 124.8220 },
    'San Vicente': { lat: 6.4800, lng: 124.8200 },
    'Sinawal': { lat: 6.4760, lng: 124.8180 },
    'Topland': { lat: 6.4720, lng: 124.8150 },
    'Outside Koronadal City': { lat: 6.5020, lng: 124.8480 }
  };

  // Find nearest barangay from coordinates
  function findNearestBarangay(lat, lng) {
    let nearest = 'Zone II';
    let minDist = Infinity;
    for (const [name, coords] of Object.entries(KORONADAL_BARANGAY_COORDS)) {
      const dist = Math.sqrt(Math.pow(lat - coords.lat, 2) + Math.pow(lng - coords.lng, 2));
      if (dist < minDist) {
        minDist = dist;
        nearest = name;
      }
    }
    return nearest;
  }

  // Public pins never contain the exact spot a citizen clicked. They are
  // snapped to the barangay focal point (or rounded to roughly 1 km) so the
  // Find Reports by Area map can show the report without leaking GPS.
  function buildPublicCoordinates(lat, lng, barangay) {
    const brgyKey = barangay || '';
    const coords = KORONADAL_BARANGAY_COORDS[brgyKey] ||
      KORONADAL_BARANGAY_COORDS[canonicalBarangay(brgyKey)];
    if (coords) {
      return { lat: coords.lat, lng: coords.lng, barangay: brgyKey };
    }
    const safeLat = Number.isFinite(Number(lat)) ? Number(lat) : 6.5020;
    const safeLng = Number.isFinite(Number(lng)) ? Number(lng) : 124.8480;
    return {
      lat: Number(safeLat.toFixed(2)),
      lng: Number(safeLng.toFixed(2)),
      barangay: brgyKey
    };
  }

  // Initialize Leaflet map for a form
  function initLocationMap(mapId, latInputId, lngInputId, barangayInputId, barangaySelectId) {
    const mapContainer = document.getElementById(mapId);
    if (!mapContainer || typeof L === 'undefined') return null;

    // Default center: Koronadal City
    const map = L.map(mapId, { zoomControl: true }).setView([6.5020, 124.8480], 13);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 18
    }).addTo(map);

    let marker = null;

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      
      // Update marker
      if (marker) {
        marker.setLatLng([lat, lng]);
      } else {
        marker = L.marker([lat, lng], { draggable: true }).addTo(map);
        marker.on('dragend', (e) => {
          const { lat, lng } = e.target.getLatLng();
          updateMapInputs(lat, lng);
        });
      }

      updateMapInputs(lat, lng);
    });

    function updateMapInputs(lat, lng) {
      const latInput = document.getElementById(latInputId);
      const lngInput = document.getElementById(lngInputId);
      const barangayInput = document.getElementById(barangayInputId);
      const barangaySelect = document.getElementById(barangaySelectId);
      
      if (latInput) latInput.value = lat.toFixed(6);
      if (lngInput) lngInput.value = lng.toFixed(6);
      
      // Find nearest barangay
      const barangay = findNearestBarangay(lat, lng);
      if (barangayInput) barangayInput.value = barangay;
      if (barangaySelect) {
        barangaySelect.value = barangay;
        if (typeof barangaySelect._csSync === 'function') barangaySelect._csSync();
      }
      
      // Update barangay display if exists
      const barangayDisplay = document.getElementById(barangayInputId.replace('FromMap', 'Display'));
      if (barangayDisplay) barangayDisplay.textContent = barangay;
    }

    return { map, marker };
  }

  // Setup Form Submissions
  const lostForm = $('#reportLostForm');
  if (lostForm) {
    lostForm.addEventListener('input', () => saveReportDraft('lost'));
    lostForm.addEventListener('change', () => saveReportDraft('lost'));
    lostForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const unlockSubmit = lockFormSubmit(lostForm);
      if (!unlockSubmit) return;
      try {
      const user = marbsDB.getCurrentUser();

      const category = $('#lostCategory').value;
      const itemName = $('#lostItemName').value.trim();
      const description = $('#lostDescription').value.trim();
      const dateLost = $('#lostDate').value;
      const timeLost = $('#lostTime').value;
      const color = $('#lostColor').value.trim();
      const brand = $('#lostBrand').value.trim();
      const model = $('#lostModel').value.trim();
      const serial = $('#lostSerial').value.trim();
      const location = $('#lostLocation').value.trim();
      const barangay = $('#lostBarangay').value || canonicalBarangay(user.barangay || '');
      
      // Use map coordinates if available
      const mapLat = parseFloat($('#lostLat').value);
      const mapLng = parseFloat($('#lostLon').value);
      const mapBarangay = $('#lostBarangayFromMap').value;
      
      // If map pin was set, use it for precise coordinates
      const privateLat = (!isNaN(mapLat) && !isNaN(mapLng)) ? mapLat : 6.5028;
      const privateLng = (!isNaN(mapLat) && !isNaN(mapLng)) ? mapLng : 124.8468;
      const privateBarangay = mapBarangay || barangay;
      const publicCoordinates = buildPublicCoordinates(privateLat, privateLng, barangay || privateBarangay);
      if (!barangay) {
        showToast('Choose the barangay where the item was lost.');
        return;
      }
      if (!location) {
        showToast('Add the place where you last saw the item.');
        return;
      }
      const hasReward = $('#lostRewardToggle').checked;
      const rewardAmount = parseFloat($('#lostRewardAmount').value) || 0;
      const hideReward = $('#lostRewardPrivacy').checked;

      const savedPendingPost = (marbsDB.data.posts || []).find(existing => existing._syncPending &&
        existing.user_id === user.user_id && existing.post_type === 'LOST' && existing.item_name === itemName);
      const newPostId = pendingLostPost?.post_id || savedPendingPost?.post_id || marbsDB.createId('POST');
      const post = {
        post_id: newPostId,
        user_id: user.user_id,
        post_type: 'LOST',
        category: category,
        item_name: itemName,
        pet_type: category === 'Pets' ? 'Pet' : '',
        description: description,
        date: dateLost || new Date().toISOString().split('T')[0],
        approximate_time: timeLost || 'Not specified',
        color: color,
        brand: brand,
        model: model,
        serial_number_private: serial,
        barangay: barangay,
        general_location: location,
        public_coordinates: publicCoordinates,
        status: 'PENDING_REVIEW', // Moderation workflow: SUBMITTED -> PENDING REVIEW -> APPROVED
        reward_status: hasReward ? 'REWARD_OFFERED' : 'NO_REWARD',
        reward_offered: hasReward,
        reward_amount: rewardAmount,
        reward_amount_private: hideReward,
        image: (lostUploadedPhotos.length > 0) ? lostUploadedPhotos[0].image_data : (capturedPhotoPayload ? capturedPhotoPayload.image_data : null),
        images: (lostUploadedPhotos.length > 0) ? lostUploadedPhotos.map(p => p.image_data) : (capturedPhotoPayload ? [capturedPhotoPayload.image_data] : []),
        camera_verified: lostUploadedPhotos.some(p => p.image_hash && !p.image_hash.startsWith('UPLOAD-')) || !!(capturedPhotoPayload && !capturedPhotoPayload.image_hash.startsWith('UPLOAD-')),
        photo_hash: (lostUploadedPhotos.length > 0) ? lostUploadedPhotos.map(p => p.image_hash).join(', ') : (capturedPhotoPayload ? capturedPhotoPayload.image_hash : 'NO_PHOTO_HASH'),
        likes_count: 0,
        created_at: pendingLostPost?.created_at || savedPendingPost?.created_at || new Date().toISOString(),
        _syncPending: !!window.firestoreDb,
        _submissionLogged: Boolean(savedPendingPost && savedPendingPost._submissionLogged)
      };

      pendingLostPost = post;
      const existingPostIndex = marbsDB.data.posts.findIndex(existing => existing.post_id === newPostId);
      if (existingPostIndex >= 0) marbsDB.data.posts[existingPostIndex] = post;
      else marbsDB.data.posts.unshift(post);
      if (!pendingLostSubmissionLogged && !post._submissionLogged) {
        marbsDB.logAudit('POST_SUBMISSION', `User ${user.user_id} submitted lost post ${newPostId} (${itemName}) - Pending Admin Review`);
        pendingLostSubmissionLogged = true;
        post._submissionLogged = true;
      }
      marbsDB.save();
      const cloudPost = { ...post };
      delete cloudPost._syncPending;
      delete cloudPost._submissionLogged;
      const postSynced = marbsDB.syncPostToFirestore ? await marbsDB.syncPostToFirestore(cloudPost) : false;
      if (window.firestoreDb && !postSynced) {
        post._syncPending = true;
        marbsDB.save();
        const status = document.getElementById('lostDraftStatus');
        if (status) status.textContent = 'Your report is saved here but has not synced yet. Check your connection and submit again to retry.';
        showToast('Report is waiting to sync. Your text is still here; reconnect and retry.');
        return;
      }
      pendingLostPost = null;
      pendingLostSubmissionLogged = false;
      delete post._syncPending;
      delete post._submissionLogged;
      marbsDB.save();
      if (marbsDB.startPrivateWorkflowListeners) marbsDB.startPrivateWorkflowListeners();

      // Trigger automatic matching engine per Section 12
      runMatchingEngineForPost(post);

      $('#reportLostModal').classList.remove('active');
      marbsDB.addNotification(newPost.user_id, 'Report Submitted for Review', `Your lost report "${newPost.item_name}" was submitted and is pending Admin review.`, 'POST');
      updateNotificationBadges();
      lostForm.reset();
      window.clearReportDraft('lost');
      capturedPhotoPayload = null;
      lostUploadedPhotos = [];
      const previewGrid = $('#lostPhotosPreviewGrid');
      if (previewGrid) {
        previewGrid.style.display = 'none';
        previewGrid.innerHTML = '';
      }
      const countBadge = $('#lostPhotoCountBadge');
      if (countBadge) countBadge.style.display = 'none';
      const promptEl = $('#lostCameraPrompt');
      if (promptEl) promptEl.style.display = 'block';
      const hashEl = $('#lostPhotoHashTag');
      if (hashEl) hashEl.style.display = 'none';

      showNotificationModal({
        title: 'Report Submitted for Admin Review',
        message: 'Your report has been received! Under Section 10 Post Moderation, an Administrator will review the details. Once approved, it will be published publicly.',
        btnText: 'Understood',
        onAction: () => navigateToView('dashboard')
      });

      renderFeed();
      renderRecentActivity();
      renderUserDashboard();
      renderUserPill();
      updateNotificationBadges();
      } finally {
        unlockSubmit();
      }
    });
  }

  // Setup Report Found Form
  const foundForm = $('#reportFoundForm');
  if (foundForm) {
    foundForm.addEventListener('input', () => saveReportDraft('found'));
    foundForm.addEventListener('change', () => saveReportDraft('found'));
    foundForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const unlockSubmit = lockFormSubmit(foundForm);
      if (!unlockSubmit) return;
      try {
      const user = marbsDB.getCurrentUser();

      const category = $('#foundCategory').value;
      const itemName = $('#foundItemName').value.trim();
      const description = $('#foundDescription').value.trim();
      const dateFound = $('#foundDate').value;
      const timeFound = $('#foundTime').value;
      const color = $('#foundColor').value.trim();
      const brand = $('#foundBrand').value.trim();
      const location = $('#foundLocation').value.trim();
      const barangay = $('#foundBarangay').value || canonicalBarangay(user.barangay || '');
      
      // Use map coordinates if available
      const mapLat = parseFloat($('#foundLat').value);
      const mapLng = parseFloat($('#foundLon').value);
      const mapBarangay = $('#foundBarangayFromMap').value;
      
      // If map pin was set, use it for precise coordinates
      const privateLat = (!isNaN(mapLat) && !isNaN(mapLng)) ? mapLat : 6.5028;
      const privateLng = (!isNaN(mapLat) && !isNaN(mapLng)) ? mapLng : 124.8468;
      const privateBarangay = mapBarangay || barangay;
      const publicCoordinates = buildPublicCoordinates(privateLat, privateLng, barangay || privateBarangay);
      if (!barangay) {
        showToast('Choose the barangay where the item was found.');
        return;
      }
      if (!location) {
        showToast('Add the place where you found the item.');
        return;
      }

      const savedPendingPost = (marbsDB.data.posts || []).find(existing => existing._syncPending &&
        existing.user_id === user.user_id && existing.post_type === 'FOUND' && existing.item_name === itemName);
      const newPostId = pendingFoundPost?.post_id || savedPendingPost?.post_id || marbsDB.createId('POST');
      const foundPhoto = capturedPhotoPayload && activeCameraContext === 'found'
        ? capturedPhotoPayload.image_data : null;
      const post = {
        post_id: newPostId,
        user_id: user.user_id,
        post_type: 'FOUND',
        category: category,
        item_name: itemName,
        description: description,
        date: dateFound || new Date().toISOString().split('T')[0],
        approximate_time: timeFound || 'Not specified',
        color: color,
        brand: brand,
        model: brand,
        serial_number_private: '',
        barangay: barangay,
        general_location: location,
        public_coordinates: publicCoordinates,
        status: 'PENDING_REVIEW', // Moderation workflow: SUBMITTED -> PENDING REVIEW -> APPROVED
        reward_status: 'NO_REWARD',
        reward_offered: false,
        reward_amount: 0,
        reward_amount_private: true,
        image: foundPhoto,
        images: foundPhoto ? [foundPhoto] : [],
        camera_verified: !!foundPhoto && !String(capturedPhotoPayload.image_hash || '').startsWith('UPLOAD-'),
        photo_hash: foundPhoto ? capturedPhotoPayload.image_hash : 'NO_PHOTO_HASH',
        likes_count: 0,
        created_at: pendingFoundPost?.created_at || savedPendingPost?.created_at || new Date().toISOString(),
        _syncPending: !!window.firestoreDb,
        _submissionLogged: Boolean(savedPendingPost && savedPendingPost._submissionLogged)
      };

      pendingFoundPost = post;
      const existingPostIndex = marbsDB.data.posts.findIndex(existing => existing.post_id === newPostId);
      if (existingPostIndex >= 0) marbsDB.data.posts[existingPostIndex] = post;
      else marbsDB.data.posts.unshift(post);
      if (!pendingFoundSubmissionLogged && !post._submissionLogged) {
        marbsDB.logAudit('POST_SUBMISSION', `User ${user.user_id} submitted found post ${newPostId} (${itemName}) - Pending Admin Review`);
        pendingFoundSubmissionLogged = true;
        post._submissionLogged = true;
      }
      marbsDB.save();
      const cloudPost = { ...post };
      delete cloudPost._syncPending;
      delete cloudPost._submissionLogged;
      const postSynced = marbsDB.syncPostToFirestore ? await marbsDB.syncPostToFirestore(cloudPost) : false;
      if (window.firestoreDb && !postSynced) {
        post._syncPending = true;
        marbsDB.save();
        const status = document.getElementById('foundDraftStatus');
        if (status) status.textContent = 'Your report is saved here but has not synced yet. Check your connection and submit again to retry.';
        showToast('Report is waiting to sync. Your text is still here; reconnect and retry.');
        return;
      }
      pendingFoundPost = null;
      pendingFoundSubmissionLogged = false;
      delete post._syncPending;
      delete post._submissionLogged;
      marbsDB.save();
      if (marbsDB.startPrivateWorkflowListeners) marbsDB.startPrivateWorkflowListeners();

      runMatchingEngineForPost(post);

      $('#reportFoundModal').classList.remove('active');
      marbsDB.addNotification(newPost.user_id, 'Found Report Submitted for Review', `Your found report "${newPost.item_name}" was submitted and is pending Admin review.`, 'POST');
      updateNotificationBadges();
      foundForm.reset();
      window.clearReportDraft('found');
      capturedPhotoPayload = null;

      showNotificationModal({
        title: 'Found Report Submitted for Admin Review',
        message: 'Thank you for your civic contribution! Under Section 10 Post Moderation, an Administrator will verify the details. Once approved, it will be published publicly and your +10 Marbs Points bonus will be awarded.',
        btnText: 'Understood',
        onAction: () => navigateToView('dashboard')
      });

      renderFeed();
      renderRecentActivity();
      renderUserDashboard();
      renderUserPill();
      updateNotificationBadges();
      } finally {
        unlockSubmit();
      }
    });
  }

  // 11. Search and Matching System Engine (Section 12)
  function runMatchingEngineForPost(newPost) {
    const isLost = newPost.post_type === 'LOST';
    const targetType = isLost ? 'FOUND' : 'LOST';

    // Find opposite posts with similar category, color, or location
    const candidates = marbsDB.data.posts.filter(p => p.post_type === targetType && p.category === newPost.category);

    candidates.forEach(candidate => {
      let score = 50; // Category match baseline
      if (candidate.color && newPost.color && candidate.color.toLowerCase() === newPost.color.toLowerCase()) {
        score += 25;
      }
      if (candidate.general_location && newPost.general_location &&
        (candidate.general_location.toLowerCase().includes('kcc') && newPost.general_location.toLowerCase().includes('kcc') ||
          candidate.general_location.toLowerCase().includes('market') && newPost.general_location.toLowerCase().includes('market'))) {
        score += 20;
      }

      if (score >= 60) {
        const match = {
          match_id: marbsDB.createId('MAT'),
          post_id: activePostForModal.post_id,
          lost_post_id: isLost ? newPost.post_id : candidate.post_id,
          found_post_id: isLost ? candidate.post_id : newPost.post_id,
          claimant_id: isLost ? newPost.user_id : candidate.user_id,
          status: 'POTENTIAL_MATCH',
          match_score: score,
          qna_responses: {},
          created_at: new Date().toISOString()
        };
        marbsDB.data.matches.unshift(match);

        // Notify both owners
        marbsDB.addNotification(newPost.user_id, 'Potential Match Identified!', `The MarbsLF matching engine discovered a possible match for "${newPost.item_name}".`, 'MATCH');
        marbsDB.addNotification(candidate.user_id, 'Potential Match Identified!', `The MarbsLF matching engine discovered a possible match for "${candidate.item_name}".`, 'MATCH');
      }
    });

    marbsDB.save();
  }

  // 12. Ownership Verification Questionnaire (Section 13)
  function setupOwnershipClaim() {
    $('#ownershipClaimClose').addEventListener('click', () => {
      $('#ownershipClaimModal').classList.remove('active');
    });

    // Camera & Upload Triggers for Verification Claim
    const claimCamBtn = $('#claimCameraOpenBtn');
    if (claimCamBtn) {
      claimCamBtn.addEventListener('click', () => {
        activeCameraContext = 'claim_proof';
        if (window.marbsCamera) {
          window.marbsCamera.open({
            category: 'verification_proof',
            onCapture: handleClaimPhotoCaptured
          });
        }
      });
    }

    const claimUploadBtn = $('#claimUploadFileBtn');
    const claimFileInput = $('#claimPhotoFileInput');
    if (claimUploadBtn && claimFileInput) {
      claimUploadBtn.addEventListener('click', () => claimFileInput.click());
      claimFileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
          handleClaimPhotoCaptured({
            image_data: evt.target.result,
            image_hash: 'UPLOAD-' + Math.random().toString(36).substring(2, 10).toUpperCase(),
            camera_verification_status: 'GALLERY_UPLOAD',
            timestamp: new Date().toISOString()
          });
        };
        reader.readAsDataURL(file);
      });
    }

    const claimRetakeBtn = $('#claimPhotoRetakeBtn');
    if (claimRetakeBtn) {
      claimRetakeBtn.addEventListener('click', () => {
        activeCameraContext = 'claim_proof';
        if (window.marbsCamera) {
          window.marbsCamera.open({
            category: 'verification_proof',
            onCapture: handleClaimPhotoCaptured
          });
        }
      });
    }

    const claimRemoveBtn = $('#claimPhotoRemoveBtn');
    if (claimRemoveBtn) {
      claimRemoveBtn.addEventListener('click', () => {
        resetClaimPhotoUI();
      });
    }

    const claimForm = $('#ownershipClaimForm');
    if (claimForm) {
      claimForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const unlockSubmit = lockFormSubmit(claimForm);
        if (!unlockSubmit) return;
        try {
        const user = marbsDB.getCurrentUser();
        if (!activePostForModal) return;

        const getVal = (id) => {
          const el = document.getElementById(id);
          return el ? el.value.trim() : '';
        };

        const answers = {
          location_lost: getVal('claimAnswerLocation'),
          approx_time: getVal('claimAnswerTime'),
          color: getVal('claimAnswerColor'),
          identifying_marks: getVal('claimAnswerMarks'),
          accessories: getVal('claimAnswerAccessories'),
          inside_contents: getVal('claimAnswerContents'),
          private_proof: getVal('claimAnswerProof'),
          proof_photo_url: claimPhotoPayload ? claimPhotoPayload.image_data : null,
          proof_photo_hash: claimPhotoPayload ? claimPhotoPayload.image_hash : null,
          camera_verification_status: claimPhotoPayload ? claimPhotoPayload.camera_verification_status : null,
          proof_timestamp: claimPhotoPayload ? claimPhotoPayload.timestamp : null
        };

        const isFoundPost = activePostForModal.post_type === 'FOUND';

        const canReusePending = pendingClaimSubmission?.post_id === activePostForModal.post_id &&
          pendingClaimSubmission?.claimant_id === user.user_id;
        const newMatch = {
          match_id: canReusePending ? pendingClaimSubmission.match_id : marbsDB.createId('MAT'),
          post_id: activePostForModal.post_id,
          lost_post_id: isFoundPost ? null : activePostForModal.post_id,
          found_post_id: isFoundPost ? activePostForModal.post_id : null,
          claimant_id: user.user_id,
          status: 'VERIFICATION_IN_PROGRESS',
          match_score: claimPhotoPayload ? 95 : 90,
          qna_responses: answers,
          proof_photo_url: claimPhotoPayload ? claimPhotoPayload.image_data : null,
          proof_photo_hash: claimPhotoPayload ? claimPhotoPayload.image_hash : null,
          camera_verification_status: claimPhotoPayload ? claimPhotoPayload.camera_verification_status : null,
          created_at: canReusePending ? pendingClaimSubmission.created_at : new Date().toISOString(),
          _syncPending: !!window.firestoreDb
        };

        pendingClaimSubmission = newMatch;
        const existingMatchIndex = marbsDB.data.matches.findIndex(match => match.match_id === newMatch.match_id);
        if (existingMatchIndex >= 0) marbsDB.data.matches[existingMatchIndex] = newMatch;
        else marbsDB.data.matches.unshift(newMatch);
        marbsDB.save();
        const cloudMatch = { ...newMatch };
        delete cloudMatch._syncPending;
        delete cloudMatch._claimNotified;
        const matchSynced = await marbsDB.syncRecordToFirestore('matches', cloudMatch);
        if (window.firestoreDb && !matchSynced) {
          newMatch._syncPending = true;
          marbsDB.save();
          showToast('Your answers are saved here but have not synced yet. Check your connection and submit again to retry.');
          return;
        }
        delete newMatch._syncPending;
        pendingClaimSubmission = null;
        if (marbsDB.startPrivateWorkflowListeners) marbsDB.startPrivateWorkflowListeners();

        // Notify poster
        if (activePostForModal.user_id) {
          marbsDB.addNotification(
            activePostForModal.user_id,
            isFoundPost ? 'New Ownership Claim Received' : 'Found Match Lead Received',
            isFoundPost 
              ? `A user submitted ownership proof answers ${claimPhotoPayload ? 'with photo proof ' : ''}for your found post "${activePostForModal.item_name}".`
              : `A user reported finding an item matching your lost post "${activePostForModal.item_name}".`,
            'CLAIM'
          );
        }

        marbsDB.addNotification(
          user.user_id,
          'Private answers submitted',
          `Your answers for “${activePostForModal.item_name}” were sent to the post owner. We’ll notify you when they respond.`,
          'CLAIM'
        );
        newMatch._claimNotified = true;

        marbsDB.save();
        $('#ownershipClaimModal').classList.remove('active');
        claimForm.reset();
        resetClaimPhotoUI();
        renderUserDashboard();
        updateNotificationBadges();

        showToast(isFoundPost 
          ? 'Claim submitted. The finder can review it in Verification Answers.'
          : 'Finding report submitted. The owner can review it in Verification Answers.');
        } finally {
          unlockSubmit();
        }
      });
    }
  }

  function openOwnershipClaimModal(post) {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      openLoginModal();
      return;
    }

    const isOwnPost = Boolean(
      (post.user_id && user.user_id === post.user_id) ||
      (post.poster_id && user.user_id === post.poster_id) ||
      (user.user_id === 'USR-ADMIN' && (post.user_id === 'USR-ADMIN' || post.user_id === 'USR-GUEST'))
    );

    if (isOwnPost) {
      showToast('You cannot claim your own post. Viewing private verification answers instead.');
      window.openPostVerificationAnswers(post.post_id);
      return;
    }

    if (!checkUserVerification(user, post.post_type === 'LOST' ? 'report finding this item' : 'claim this found item')) {
      return;
    }

    const existingClaim = (marbsDB.data.matches || []).find(match =>
      match.claimant_id === user.user_id &&
      (match.post_id === post.post_id || match.lost_post_id === post.post_id || match.found_post_id === post.post_id) &&
      !['MATCH_REJECTED', 'CANCELLED'].includes(match.status)
    );
    if (existingClaim) {
      const labels = {
        VERIFICATION_IN_PROGRESS: 'Waiting for the post owner to review your answers.',
        MORE_INFO_REQUESTED: 'The post owner asked for more information. Open your messages to reply.',
        MORE_INFO_RECEIVED: 'Your reply was sent. The post owner is reviewing it.',
        MATCH_CONFIRMED: 'Your claim was accepted. Open Messages to arrange the safe return.',
        RETURN_SCHEDULED: 'A safe meetup is scheduled. Open Meetups to review it.'
      };
      showToast(labels[existingClaim.status] || 'You already submitted a claim for this item. Check My Claim Updates.');
      navigateToView('dashboard');
      return;
    }

    activePostForModal = post;
    const isLost = post.post_type === 'LOST';

    $('#claimModalItemName').textContent = post.item_name;
    resetClaimPhotoUI();

    // Dynamically align questions with whether this is a Found post or Lost post
    const q1Label = $('#claimLabelLocation');
    const q1Input = $('#claimAnswerLocation');
    const q2Label = $('#claimLabelTime');
    const q2Input = $('#claimAnswerTime');
    const q6Label = $('#claimLabelProof');
    const q6Input = $('#claimAnswerProof');
    const q7Label = $('#claimLabelPhoto');
    const q7Help = $('#claimPhotoHelpText');
    const camBtn = $('#claimCameraOpenBtn');

    if (isLost) {
      // User is responding to a LOST post ("Found This?")
      if (q1Label) q1Label.textContent = '1. Where did you find this item in Koronadal? *';
      if (q1Input) q1Input.placeholder = 'e.g. Near KCC Mall 2nd Floor or KNCHS Main Gate';
      if (q2Label) q2Label.textContent = '2. Approximately when did you find it? *';
      if (q2Input) q2Input.placeholder = 'e.g. Yesterday afternoon around 3:30 PM';
      if (q6Label) q6Label.textContent = '6. Details confirming this matches the owner\'s lost item: *';
      if (q6Input) q6Input.placeholder = 'e.g. Current condition, exact custody location or turned over place';
      if (q7Label) q7Label.innerHTML = '<span>7. Live Photo Proof of Found Item (Recommended)</span><span style="font-size: 11px; color: var(--text-muted); font-weight: normal;">Live Camera or Upload</span>';
      if (q7Help) q7Help.textContent = 'Capture the item you found right now using your website camera to prove physical possession, or upload a clear photo.';
      if (camBtn) camBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg> Capture Found Item with Camera';
    } else {
      // User is claiming a FOUND post ("I Think This Is Mine")
      if (q1Label) q1Label.textContent = '1. Where did you lose your item in Koronadal? *';
      if (q1Input) q1Input.placeholder = 'e.g. Beside tricycle terminal in Public Market';
      if (q2Label) q2Label.textContent = '2. Approximately when did you lose it? *';
      if (q2Input) q2Input.placeholder = 'e.g. Wednesday morning around 10:30 AM';
      if (q6Label) q6Label.textContent = '6. What specific secret proof proves it belongs to you? *';
      if (q6Input) q6Input.placeholder = 'e.g. Lock screen wallpaper photo, unique scratch, serial number ending in 4920';
      if (q7Label) q7Label.innerHTML = '<span>7. Live Photo Proof / Camera Verification (Recommended)</span><span style="font-size: 11px; color: var(--text-muted); font-weight: normal;">Live Camera or Upload</span>';
      if (q7Help) q7Help.textContent = 'Capture matching ownership proof (e.g. receipt, spare accessory, old photo with item, or matching set) using your camera, or upload a photo.';
      if (camBtn) camBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg> Capture with Website Camera';
    }

    $('#ownershipClaimModal').classList.add('active');
  }

  // 13. Safe Pickup Places & Meetup Scheduling (Section 15, 16)
  function localDateInputValue(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function parseOperatingWindow(place, date, time) {
    const hours = String(place?.operating_hours || '').trim();
    if (/24\s*\/\s*7|24\s*hours/i.test(hours)) return { open: true };
    const dayInfo = hours.match(/^(.+?):\s*(?=\d{1,2}(?::\d{2})?\s*(?:AM|PM)|24)/i);
    const windowInfo = hours.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\s*(?:-|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
    if (!dayInfo || !windowInfo) return { open: null, hours };

    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const aliases = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    const dayText = dayInfo[1].trim().toLowerCase();
    const weekday = new Date(`${date}T12:00:00`).getDay();
    if (!/(daily|every day|all week)/i.test(dayText)) {
      const range = dayText.match(/([a-z]{3,9})\s*(?:-|to)\s*([a-z]{3,9})/i);
      let openDays = [];
      if (range) {
        const startDay = aliases[range[1].slice(0, 3)] ?? dayNames.indexOf(range[1].slice(0, 3));
        const endDay = aliases[range[2].slice(0, 3)] ?? dayNames.indexOf(range[2].slice(0, 3));
        if (startDay < 0 || endDay < 0) return { open: null, hours };
        for (let day = startDay; ; day = (day + 1) % 7) {
          openDays.push(day);
          if (day === endDay) break;
        }
      } else {
        openDays = dayNames.reduce((result, day, index) => {
          if (dayText.includes(day) || dayText.includes(day.slice(0, 3))) result.push(index);
          return result;
        }, []);
      }
      if (!openDays.length) return { open: null, hours };
      if (!openDays.includes(weekday)) return { open: false, hours };
    }

    const toMinutes = (hour, minute, meridiem) => {
      let value = Number(hour) % 12;
      if (String(meridiem).toUpperCase() === 'PM') value += 12;
      return value * 60 + Number(minute || 0);
    };
    const start = toMinutes(windowInfo[1], windowInfo[2], windowInfo[3]);
    const end = toMinutes(windowInfo[4], windowInfo[5], windowInfo[6]);
    const [selectedHour, selectedMinute] = String(time).split(':').map(Number);
    const selected = selectedHour * 60 + selectedMinute;
    const inRange = end <= start ? selected >= start || selected < end : selected >= start && selected < end;
    return { open: inRange, hours };
  }

  function setupMeetupAndReturnSystem() {
    $('#meetupModalClose').addEventListener('click', () => {
      $('#meetupModal').classList.remove('active');
    });

    const safePlaceSelect = $('#meetupSafePlaceSelect');
    if (safePlaceSelect) {
      const activePlaces = marbsDB.data.safe_places
        .filter(sp => sp.active_status === 'ACTIVE')
      safePlaceSelect.innerHTML = activePlaces.length
        ? activePlaces.map(sp => `<option value="${escapeHtml(sp.place_id)}">${escapeHtml(sp.name)} — ${escapeHtml(sp.operating_hours)}</option>`).join('')
        : '<option value="">No active safe pickup places are available</option>';
    }

    const meetupDateInput = $('#meetupDate');
    const meetupTimeInput = $('#meetupTime');
    const updateMeetupConstraints = () => {
      if (!meetupDateInput || !meetupTimeInput) return;
      const today = localDateInputValue();
      meetupDateInput.min = today;
      meetupTimeInput.min = meetupDateInput.value === today
        ? `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`
        : '';
      const place = marbsDB.data.safe_places.find(item => item.place_id === safePlaceSelect?.value);
      const hint = $('#meetupHoursHint');
      if (hint) hint.textContent = place ? `Location hours: ${place.operating_hours}. The schedule must fall within these hours.` : 'Choose a time when the pickup location is open.';
    };
    safePlaceSelect?.addEventListener('change', updateMeetupConstraints);
    meetupDateInput?.addEventListener('change', updateMeetupConstraints);
    updateMeetupConstraints();

    const meetupForm = $('#meetupScheduleForm');
    if (meetupForm) {
      const initialSubmitButton = meetupForm.querySelector('button[type="submit"]');
      if (initialSubmitButton) initialSubmitButton.dataset.idleLabel = initialSubmitButton.textContent;
      meetupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const unlockSubmit = lockFormSubmit(meetupForm);
        if (!unlockSubmit) return;
        try {
        const user = marbsDB.getCurrentUser();
        const placeId = $('#meetupSafePlaceSelect').value;
        const date = $('#meetupDate').value;
        const time = $('#meetupTime').value;
        const place = marbsDB.data.safe_places.find(p => p.place_id === placeId);

        const currentMatch = (marbsDB.data.matches || []).find(m => m.match_id === window._activeSchedulingMatchId);
        const currentPostId = window._activeSchedulingPostId;
        const currentPost = (marbsDB.data.posts || []).find(p => p.post_id === currentPostId);
        const rescheduling = activeReschedulingMeetupId
          ? (marbsDB.data.meetups || []).find(meetup => meetup.meetup_id === activeReschedulingMeetupId)
          : null;
        const retryingPending = pendingMeetupRecord?.match_id === currentMatch?.match_id;
        const isReschedule = !!rescheduling || (retryingPending &&
          (pendingMeetupWasReschedule || pendingMeetupRecord?._wasReschedule === true));
        if (!user || !place || !currentPost || !currentMatch ||
            !['MATCH_CONFIRMED', 'RETURN_SCHEDULED'].includes(currentMatch.status) ||
            (currentMatch.status === 'RETURN_SCHEDULED' && !isReschedule && !retryingPending) ||
            (user.user_id !== currentPost.user_id && user.user_id !== currentMatch.claimant_id)) {
          showToast('The post owner must accept the claim before a meetup can be scheduled.');
          return;
        }
        const existingMeetup = (marbsDB.data.meetups || []).find(m => m.match_id === currentMatch.match_id &&
          m.status !== 'CANCELLED' && m.status !== 'COMPLETED');
        if (existingMeetup && !isReschedule && !retryingPending) {
          showToast('A meetup is already scheduled for this claim. Open Meetups to review it.');
          return;
        }

        const selectedDate = new Date(`${date}T${time}`);
        if (!date || !time || Number.isNaN(selectedDate.getTime()) || selectedDate.getTime() <= Date.now()) {
          showToast('Choose a date and time in the future.');
          return;
        }
        const availability = parseOperatingWindow(place, date, time);
        if (availability.open === false) {
          showToast(`That time is outside this location’s hours (${availability.hours}). Choose another time.`);
          return;
        }
        if (availability.open === null && !window.confirm(`The location lists these hours: ${availability.hours || 'hours not listed'}. Please confirm the facility is open at your chosen time. Continue?`)) return;

        const ownerId = currentPost.post_type === 'LOST' ? currentPost.user_id : currentMatch.claimant_id;
        const finderId = currentPost.post_type === 'LOST' ? currentMatch.claimant_id : currentPost.user_id;

        let meetup = rescheduling || (retryingPending ? pendingMeetupRecord : null) || existingMeetup;
        if (!meetup) {
          meetup = {
            meetup_id: marbsDB.createId('MT'),
            match_id: currentMatch.match_id,
            post_id: currentPostId,
            owner_id: ownerId,
            finder_id: finderId,
            place_id: placeId,
            place_name: place.name,
            date,
            time,
            status: 'CONFIRMED',
            owner_confirmed_return: false,
            finder_confirmed_return: false,
            safety_acknowledged: true,
            created_at: new Date().toISOString()
          };
          marbsDB.data.meetups.unshift(meetup);
          pendingMeetupWasReschedule = false;
        } else {
          Object.assign(meetup, {
            place_id: placeId,
            place_name: place.name,
            date,
            time,
            owner_confirmed_return: false,
            finder_confirmed_return: false,
            proposed_by: user.user_id,
            updated_at: new Date().toISOString()
          });
          pendingMeetupWasReschedule = isReschedule;
        }
        pendingMeetupRecord = meetup;
        meetup._wasReschedule = isReschedule;
        meetup._noticeSent = false;
        if (!isReschedule) currentMatch.status = 'RETURN_SCHEDULED';
        meetup._syncPending = true;
        marbsDB.save();
        const cloudMeetup = { ...meetup };
        delete cloudMeetup._syncPending;
        delete cloudMeetup._wasReschedule;
        delete cloudMeetup._noticeSent;
        const meetupSynced = await marbsDB.syncRecordToFirestore('meetups', cloudMeetup);
        if (window.firestoreDb && !meetupSynced) {
          showToast('The schedule is saved here but hasn’t synced. Keep this form open and retry when connected.');
          return;
        }
        delete meetup._syncPending;
        pendingMeetupRecord = null;
        const matchSynced = await syncMeetupMatchState(meetup);
        if (window.firestoreDb && !matchSynced) {
          meetup._syncPending = true;
          meetup._matchSyncPending = true;
          pendingMeetupRecord = meetup;
          marbsDB.save();
          showToast('The meetup is saved, but the claim status has not synced yet. Retry from Meetups when your connection is back.');
          renderUserDashboard();
          renderMeetupsView();
          return;
        }
        const otherPartyId = user.user_id === ownerId ? finderId : ownerId;
        marbsDB.addNotification(otherPartyId, isReschedule ? 'Safe meetup updated' : 'Safe meetup scheduled', `${place.name} on ${date} at ${time}.`, 'MEETUP');
        meetup._noticeSent = true;
        marbsDB.logAudit(isReschedule ? 'MEETUP_RESCHEDULED' : 'MEETUP_SCHEDULED', `Meetup ${meetup.meetup_id} ${isReschedule ? 'rescheduled' : 'scheduled'} at ${meetup.place_name}`);
        marbsDB.save();

        $('#meetupModal').classList.remove('active');
        activeReschedulingMeetupId = null;
        $('#meetupModalTitle').textContent = 'Arrange Return at Safe Pickup Place';
        const scheduleButton = $('#meetupScheduleForm button[type="submit"]');
        if (scheduleButton) {
          scheduleButton.textContent = 'Confirm Safe Meetup Schedule';
          scheduleButton.dataset.idleLabel = 'Confirm Safe Meetup Schedule';
        }
        showToast(isReschedule ? 'Meetup updated. The other participant has been notified.' : 'Safe meetup scheduled. Please review the safety instructions.');
        renderUserDashboard();
        renderMeetupsView();
        updateNotificationBadges();
        } finally {
          unlockSubmit();
        }
      });
    }
  }

  // 14. 2-Way Handshake Return Confirmation (Section 17, 19, 20, 23, 29)
  async function ensurePublicReturnRecord(meetup) {
    if (!meetup || meetup.status !== 'COMPLETED' ||
        meetup.owner_confirmed_return !== true || meetup.finder_confirmed_return !== true) return false;

    const completedAt = meetup.completed_at || new Date().toISOString();
    meetup.completed_at = completedAt;
    marbsDB.save();
    await marbsDB.syncRecordToFirestore('meetups', meetup);

    const publicId = meetup.meetup_id;
    if (window.firestoreDb) {
      try {
        const existing = await window.firestoreDb.collection('public_transactions').doc(publicId).get();
        if (existing.exists) {
          const current = marbsDB.data.public_transactions || [];
          if (!current.some(record => record.public_transaction_id === publicId)) current.unshift(existing.data());
          marbsDB.data.public_transactions = current;
          marbsDB.save();
          window.renderPublicTransactionHistory?.();
          return true;
        }
      } catch (error) {
        console.warn('Could not check public return history:', error);
        return false;
      }
    }

    const post = (marbsDB.data.posts || []).find(record => record.post_id === meetup.post_id);
    const allowedCategories = ['Pets', 'Electronics', 'Personal Items', 'IDs & Documents', 'Keys', 'Clothing', 'School Items', 'Others', 'Bags'];
    const category = allowedCategories.includes(post?.category) ? post.category : (post?.category === 'Pets' ? 'Pets' : 'Other');
    const record = {
      public_transaction_id: publicId,
      kind: category === 'Pets' ? 'PET_REUNION' : 'ITEM_RETURN',
      category,
      city: 'Koronadal City',
      completed_month: completedAt.slice(0, 7),
      completed_at: completedAt,
      confirmation: 'Confirmed by both participants'
    };

    if (window.firestoreDb) {
      const written = await marbsDB.syncRecordToFirestore('public_transactions', record);
      if (!written) return false;
    }
    marbsDB.data.public_transactions = marbsDB.data.public_transactions || [];
    if (!marbsDB.data.public_transactions.some(item => item.public_transaction_id === publicId)) {
      marbsDB.data.public_transactions.unshift(record);
    }
    marbsDB.save();
    window.renderPublicTransactionHistory?.();
    return true;
  }
  window.ensurePublicReturnRecord = ensurePublicReturnRecord;

  window.confirmReturnStep = async function (meetupId, actionRole) {
    const meetup = marbsDB.data.meetups.find(m => m.meetup_id === meetupId);
    if (!meetup) return;
    const user = marbsDB.getCurrentUser();
    const expectedUserId = actionRole === 'OWNER' ? meetup.owner_id : actionRole === 'FINDER' ? meetup.finder_id : null;
    if (!user || !expectedUserId || user.user_id !== expectedUserId) {
      showToast('Only the matching meetup participant can confirm this step.');
      return;
    }
    if (meetup.status === 'COMPLETED') {
      await ensurePublicReturnRecord(meetup);
      return;
    }

    if (actionRole === 'OWNER') {
      if (meetup.owner_confirmed_return) return;
      meetup.owner_confirmed_return = true;
      showToast('Owner confirmed: "ITEM RECEIVED"');
    } else if (actionRole === 'FINDER') {
      if (meetup.finder_confirmed_return) return;
      meetup.finder_confirmed_return = true;
      showToast('Finder confirmed: "ITEM RETURNED"');
    }

    // Both parties confirmed! Trigger Return Completed & Points & Rewards
    if (meetup.owner_confirmed_return && meetup.finder_confirmed_return) {
      meetup.status = 'COMPLETED';

      // Update associated post status to RESOLVED
      const post = marbsDB.data.posts.find(p => p.post_id === meetup.post_id);
      if (post) {
        post.status = 'RESOLVED';
        if (post.reward_offered) {
          post.reward_status = 'REWARD_RELEASED';
        }
        marbsDB.syncPostToFirestore(post);
      }

      // Award Marbs Points (+100 for verified return, +150 if pet)
      const isPet = post && post.category === 'Pets';
      const pointsToAward = isPet ? 150 : 100;

      const finder = marbsDB.data.users.find(u => u.user_id === meetup.finder_id);
      if (finder) {
        finder.points_balance += pointsToAward;
        marbsDB.syncFieldsToFirestore('users', finder.user_id, { points_balance: finder.points_balance });
      }

      // Record Points Transaction per Section 21
      const pointsTransaction = {
        transaction_id: marbsDB.createId('TX'),
        user_id: meetup.finder_id,
        amount: pointsToAward,
        transaction_type: 'EARNED',
        reason: isPet ? 'Verified Pet Reunion (+150 MP)' : 'Verified Successful Item Return (+100 MP)',
        related_post_id: meetup.post_id,
        date: new Date().toISOString(),
        status: 'APPROVED'
      };
      marbsDB.data.points_transactions.unshift(pointsTransaction);
      marbsDB.syncRecordToFirestore('points_transactions', pointsTransaction);

      marbsDB.logAudit('RETURN_COMPLETED', `Meetup ${meetupId} successfully confirmed by both parties. Awarded ${pointsToAward} MP to ${meetup.finder_id}`);
      marbsDB.addNotification(meetup.owner_id, 'Return confirmed', 'Both participants confirmed the item handoff. This report is now resolved.', 'MEETUP');
      marbsDB.addNotification(meetup.finder_id, 'Return confirmed', `Both participants confirmed the handoff. You earned ${pointsToAward} Marbs Points.`, 'MEETUP');

      // Offer Optional "Thank The Finder" Bonus prompt per Section 29
      showThankFinderPrompt(meetup.finder_id, meetup.meetup_id);
    }

    marbsDB.save();
    await marbsDB.syncRecordToFirestore('meetups', meetup);
    if (meetup.status === 'COMPLETED') await ensurePublicReturnRecord(meetup);
    renderUserDashboard();
    renderMeetupsView();
  };

  function showThankFinderPrompt(finderId, meetupId) {
    const currentUser = marbsDB.getCurrentUser();
    const completedMeetup = (marbsDB.data.meetups || []).find(m => m.meetup_id === meetupId && m.status === 'COMPLETED');
    if (!currentUser || !completedMeetup || currentUser.user_id !== completedMeetup.owner_id) return;
    showNotificationModal({
      title: 'Item Return Complete!',
      message: 'Both parties confirmed the return! The finder was awarded legitimate Marbs Points. Would you like to award an extra +10 MP "Thank the Finder" bonus?',
      btnText: 'Send +10 MP Thank You Bonus',
      onAction: () => {
        const finder = marbsDB.data.users.find(u => u.user_id === finderId);
        if (finder) {
          finder.points_balance += 10;
          marbsDB.syncFieldsToFirestore('users', finder.user_id, { points_balance: finder.points_balance });
          const bonusTransaction = {
            transaction_id: marbsDB.createId('TX'),
            user_id: finderId,
            amount: 10,
            transaction_type: 'EARNED',
            reason: 'Thank The Finder Bonus (+10 MP)',
            related_post_id: 'N/A',
            date: new Date().toISOString(),
            status: 'APPROVED'
          };
          marbsDB.data.points_transactions.unshift(bonusTransaction);
          marbsDB.syncRecordToFirestore('points_transactions', bonusTransaction);
          marbsDB.save();
          showToast('Sent +10 MP Thank-You bonus to the finder!');
        }
      }
    });
  }

  // 15. Real-Time Messenger & Anti-Scam Filter (Facebook Messenger & Marketplace Style)
  let activeChatCounterpartyId = null;
  let messengerUnsubscribers = [];

  /**
   * Citizen reliability rating, derived ONLY from ratings actually submitted
   * after a confirmed safe transaction. A brand-new account has zero ratings
   * and must show "no ratings yet" — never a flattering default of 5 stars.
   */
  function getUserReliability(userId) {
    const user = (marbsDB.data.users || []).find(u => u.user_id === userId);
    const ratings = (marbsDB.data.ratings || []).filter(r => r.target_user_id === userId);

    // Fall back to the denormalised counters only when they are genuinely set.
    let count = ratings.length;
    let avg = null;
    if (count === 0 && user && Number(user.rating_count) > 0) {
      count = Number(user.rating_count);
      avg = user.rating_avg != null ? Number(user.rating_avg).toFixed(1) : null;
    } else if (count > 0) {
      const sum = ratings.reduce((acc, r) => acc + Number(r.stars || 0), 0);
      avg = (sum / ratings.length).toFixed(1);
    }

    // No ratings at all -> zero state.
    if (avg === null || count === 0) {
      return {
        avg: '0.0',
        count: 0,
        hasRatings: false,
        filledStars: 0,
        starsHtml: '☆☆☆☆☆',
        tier: 'New Citizen',
        avgLabel: '—',
        countLabel: 'No ratings yet',
        shortLabel: 'New Citizen'
      };
    }

    const numericAvg = Number(avg);
    const filled = Math.min(5, Math.max(0, Math.round(numericAvg)));
    return {
      avg: avg,
      count: count,
      hasRatings: true,
      filledStars: filled,
      starsHtml: '★'.repeat(filled),
      tier: numericAvg >= 4.5 ? 'Highly Reliable Citizen' : numericAvg >= 3.5 ? 'Reliable Citizen' : 'Community Member',
      avgLabel: avg,
      countLabel: `Based on ${count} confirmed safe transaction${count === 1 ? '' : 's'}`,
      shortLabel: `${avg} ★ (${count})`
    };
  }
  window.getUserReliability = getUserReliability;

  function switchVerifModalTab(tab, focusPostId = null, counterpartyId = null, matchId = null) {
    const answersBtn = $('#verifTabAnswersBtn');
    const messagesBtn = $('#verifTabMessagesBtn');
    const answersContent = $('#verifTabContentAnswers');
    const messagesContent = $('#verifTabContentMessages');
    const headerTitle = $('#verifModalHeaderTitle');

    if (tab === 'messages') {
      if (answersBtn) answersBtn.classList.remove('active');
      if (messagesBtn) messagesBtn.classList.add('active');
      if (answersContent) answersContent.style.display = 'none';
      if (messagesContent) messagesContent.style.display = 'block';
      if (headerTitle) headerTitle.textContent = 'Private Messenger';

      renderMessengerThreadsList();
      if (focusPostId) {
        const match = (marbsDB.data.matches || []).find(m => m.match_id === matchId) ||
          (marbsDB.data.matches || []).find(m =>
            (m.post_id === focusPostId || m.lost_post_id === focusPostId || m.found_post_id === focusPostId) &&
            (!counterpartyId || m.claimant_id === counterpartyId ||
              (marbsDB.data.posts || []).some(p => p.post_id === focusPostId && p.user_id === counterpartyId))
          );
        selectMessengerConversation(focusPostId, counterpartyId, match?.match_id);
      } else {
        activeChatPost = null;
        activeChatCounterpartyId = null;
        stopMessengerRealTimeSync();
        const title = $('#marketplaceItemTitle');
        const type = $('#marketplaceItemType');
        const location = $('#marketplaceItemLocation');
        const status = $('#marketplaceItemStatusBadge');
        const counterparty = $('#marketplaceItemCounterparty');
        if (title) title.textContent = 'Select a conversation';
        if (type) type.textContent = '';
        if (location) location.textContent = '';
        if (status) { status.textContent = ''; status.className = 'post-badge'; }
        if (counterparty) counterparty.textContent = '';
        const img = $('#marketplaceItemImg');
        if (img) img.src = 'assets/images.jpg';
        const container = $('#messengerMessagesContainer');
        if (container) container.innerHTML = '<div class="messenger-empty-state">Choose “Message” from a verification answer to open its private conversation.</div>';
        setMessengerConversationControls(false);
      }
    } else {
      if (messagesBtn) messagesBtn.classList.remove('active');
      if (answersBtn) answersBtn.classList.add('active');
      if (messagesContent) messagesContent.style.display = 'none';
      if (answersContent) answersContent.style.display = 'block';
      if (headerTitle) headerTitle.textContent = 'Private Verification Answers';
      stopMessengerRealTimeSync();
      setMessengerConversationControls(false);
      renderVerificationAnswersList($('#postVerificationsFilterSelect')?.value || 'ALL');
      const ownedPosts = new Set((marbsDB.data.posts || [])
        .filter(p => p.user_id === marbsDB.getCurrentUser()?.user_id).map(p => p.post_id));
      markVerificationMessagesRead(m => ownedPosts.has(m.post_id) && /^\[System Notice\]/.test(m.message || ''));
    }
  }
  window.switchVerifModalTab = switchVerifModalTab;

  function startMessengerRealTimeSync() {
    stopMessengerRealTimeSync();
    if (!window.firestoreDb || !activeChatPost || !activeChatCounterpartyId) return;
    const postId = activeChatPost.post_id;
    const user = marbsDB.getCurrentUser();
    const counterpartyId = activeChatCounterpartyId;
    if (!user) return;
    const streams = new Map();
    const applySnapshot = (streamKey, snapshot) => {
      const records = [];
      snapshot.forEach(doc => records.push(doc.data()));
      streams.set(streamKey, records);
      const remoteMessages = Array.from(streams.values()).flat();
      const belongsToConversation = message => message.post_id === postId &&
        ((message.sender_id === user.user_id && message.receiver_id === counterpartyId) ||
         (message.sender_id === counterpartyId && message.receiver_id === user.user_id));
      const untouched = (marbsDB.data.messages || []).filter(message => !belongsToConversation(message));
      const remoteIds = new Set(remoteMessages.map(message => message.message_id));
      const localPending = (marbsDB.data.messages || []).filter(message => belongsToConversation(message) && !remoteIds.has(message.message_id));
      marbsDB.data.messages = untouched.concat(remoteMessages, localPending);
      marbsDB.save();
      renderLiveMessengerMessages(false);
      renderMessengerThreadsList();
    };
    ['sender_id', 'receiver_id'].forEach(field => {
      const streamKey = `${field}:${user.user_id}`;
      const unsubscribe = window.firestoreDb.collection('messages')
        .where('post_id', '==', postId)
        .where(field, '==', user.user_id)
        .onSnapshot(snapshot => applySnapshot(streamKey, snapshot), error => console.warn('Firestore live chat listener:', error));
      messengerUnsubscribers.push(unsubscribe);
    });
  }

  function stopMessengerRealTimeSync() {
    messengerUnsubscribers.forEach(unsubscribe => unsubscribe());
    messengerUnsubscribers = [];
  }
  window.stopMessengerRealTimeSync = stopMessengerRealTimeSync;

  function renderMessengerThreadsList() {
    const container = $('#messengerThreadsList');
    if (!container) return;

    const user = marbsDB.getCurrentUser();
    if (!user) return;

    const threadMap = new Map();
    (marbsDB.data.matches || []).forEach(match => {
      const postId = match.post_id || [match.lost_post_id, match.found_post_id]
        .find(id => (marbsDB.data.posts || []).some(post => post.post_id === id));
      const post = (marbsDB.data.posts || []).find(item => item.post_id === postId);
      if (!post || !match.claimant_id) return;
      if (user.role !== 'ADMIN' && match.claimant_id !== user.user_id && post.user_id !== user.user_id) return;
      const counterpartyId = match.claimant_id === user.user_id ? post.user_id : match.claimant_id;
      if (!counterpartyId) return;
      const key = `${post.post_id}:${counterpartyId}`;
      const current = threadMap.get(key);
      if (!current || new Date(match.created_at || 0) > new Date(current.match.created_at || 0)) {
        threadMap.set(key, { post, match, counterpartyId });
      }
    });
    const threads = Array.from(threadMap.values());

    const badge = $('#verifMessagesTabCount');
    if (badge) badge.textContent = threads.length;

    if (threads.length === 0) {
      container.innerHTML = `<div style="padding: 20px; font-size: 12px; color: var(--text-muted); text-align: center;">No active conversations yet.</div>`;
      return;
    }

    container.innerHTML = threads.map(t => {
      const p = t.post;
      const isSelected = activeChatPost && activeChatPost.post_id === p.post_id && activeChatCounterpartyId === t.counterpartyId;
      const counterparty = (marbsDB.data.users || []).find(u => u.user_id === t.counterpartyId);
      const lastMsg = [...(marbsDB.data.messages || [])].reverse().find(m => m.post_id === p.post_id &&
        ((m.sender_id === user.user_id && m.receiver_id === t.counterpartyId) ||
         (m.sender_id === t.counterpartyId && m.receiver_id === user.user_id)));
      const snippet = lastMsg ? lastMsg.message : 'Tap to start conversation...';

      return `
        <div class="messenger-thread-item ${isSelected ? 'active' : ''}" onclick="window.selectMessengerConversation('${p.post_id}', '${t.counterpartyId}', '${t.match.match_id}')">
          <div class="messenger-thread-avatar">
            <img src="${p.image || 'assets/images.jpg'}" alt="Item" onerror="this.src='assets/images.jpg'">
            <span class="messenger-online-dot" title="Active Now"></span>
          </div>
          <div class="messenger-thread-content">
            <div class="messenger-thread-name">${escapeHtml(counterparty ? getPublicAlias(counterparty) : 'Citizen')}</div>
            <div class="messenger-thread-item-title">${escapeHtml(p.item_name)}</div>
            <div class="messenger-thread-snippet">${escapeHtml(snippet)}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function selectMessengerConversation(postId, counterpartyId = null, matchId = null) {
    const post = (marbsDB.data.posts || []).find(p => p.post_id === postId);
    if (!post) return;
    const user = marbsDB.getCurrentUser();

    activeChatPost = post;
    activeChatCounterpartyId = counterpartyId || null;
    window._activeSchedulingPostId = post.post_id;
    window._activeSchedulingClaimantId = activeChatCounterpartyId;
    const relatedMatch = (marbsDB.data.matches || []).find(m => m.match_id === matchId) ||
      (marbsDB.data.matches || []).find(m =>
        (m.post_id === post.post_id || m.lost_post_id === post.post_id || m.found_post_id === post.post_id) &&
        (m.claimant_id === user?.user_id || post.user_id === user?.user_id) &&
        (!counterpartyId || m.claimant_id === counterpartyId || post.user_id === counterpartyId)
      );
    window._activeSchedulingMatchId = relatedMatch ? relatedMatch.match_id : null;
    setMessengerConversationControls(true);
    const scheduleButton = $('#messengerScheduleBtn');
    const activeMeetup = (marbsDB.data.meetups || []).find(item => item.match_id === relatedMatch?.match_id && item.status !== 'CANCELLED' && item.status !== 'COMPLETED');
    if (scheduleButton) {
      const maySchedule = relatedMatch?.status === 'MATCH_CONFIRMED' && !activeMeetup;
      scheduleButton.disabled = !maySchedule;
      scheduleButton.textContent = activeMeetup ? 'Meetup already scheduled' : maySchedule ? 'Schedule Safe Meetup' : 'Waiting for claim approval';
    }

    $$('.messenger-thread-item').forEach(item => item.classList.remove('active'));

    // Populate Facebook Marketplace Item Banner at Top of Chat
    const bannerImg = $('#marketplaceItemImg');
    const bannerType = $('#marketplaceItemType');
    const bannerTitle = $('#marketplaceItemTitle');
    const bannerStatus = $('#marketplaceItemStatusBadge');
    const bannerLocation = $('#marketplaceItemLocation');
    const bannerCounterparty = $('#marketplaceItemCounterparty');

    if (bannerImg) bannerImg.src = post.image || 'assets/images.jpg';
    if (bannerType) {
      bannerType.textContent = post.post_type || 'POST';
      bannerType.className = `post-badge ${post.post_type === 'LOST' ? 'badge-lost' : 'badge-found'}`;
    }
    if (bannerTitle) bannerTitle.textContent = post.item_name || 'Item';
    if (bannerStatus) {
      bannerStatus.textContent = post.status === 'RESOLVED' ? 'RETRIEVED / RESOLVED' : (post.status || 'MATCH CONFIRMED');
    }
    if (bannerLocation) bannerLocation.textContent = post.general_location || 'Koronadal City';

    const counterparty = (marbsDB.data.users || []).find(u => u.user_id === activeChatCounterpartyId);
    const reliability = getUserReliability(activeChatCounterpartyId);

    if (bannerCounterparty && counterparty) {
      const ratingBadge = reliability.hasRatings
        ? `<span style="color: #C08A1E; font-size: 11px; margin-left: 4px; font-weight: 800;" title="${reliability.countLabel}">★ ${reliability.avg}</span>`
        : `<span style="color: var(--text-muted); font-size: 11px; margin-left: 4px; font-weight: 700;" title="${reliability.countLabel}">New citizen</span>`;
      bannerCounterparty.innerHTML = `With: <strong>${escapeHtml(getPublicAlias(counterparty))}</strong>${ratingBadge}`;
    }

    renderLiveMessengerMessages(true);
    markVerificationMessagesRead(m => m.post_id === post.post_id && m.sender_id === activeChatCounterpartyId);
    startMessengerRealTimeSync();
  }
  window.selectMessengerConversation = selectMessengerConversation;

  function setMessengerConversationControls(enabled) {
    const input = $('#messengerInput');
    const send = $('#messengerSendBtn');
    const schedule = $('#messengerScheduleBtn');
    if (input) input.disabled = !enabled;
    if (send) send.disabled = !enabled;
    if (schedule && !enabled) {
      schedule.disabled = true;
      schedule.textContent = 'Select a conversation';
    }
    $$('#messengerQuickReplies button').forEach(button => { button.disabled = !enabled; });
  }

  function renderLiveMessengerMessages(scrollBottom = true) {
    const container = $('#messengerMessagesContainer');
    if (!container || !activeChatPost) return;

    const user = marbsDB.getCurrentUser();
    const pid = activeChatPost.post_id;
    const postMessages = (marbsDB.data.messages || []).filter(m => m.post_id === pid && user && activeChatCounterpartyId &&
      ((m.sender_id === user.user_id && m.receiver_id === activeChatCounterpartyId) ||
       (m.sender_id === activeChatCounterpartyId && m.receiver_id === user.user_id)))
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    if ($('#postVerificationsModal')?.classList.contains('active') &&
        $('#verifTabContentMessages')?.style.display !== 'none') {
      markVerificationMessagesRead(m => m.post_id === pid && m.sender_id === activeChatCounterpartyId);
    }

    if (postMessages.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
          <strong style="color: var(--text-main); font-size: 14px;">Start your conversation</strong>
          <p style="font-size: 12px; margin-top: 4px;">Coordinate the claim here, then meet at an approved public pickup place. Never send money before a verified return.</p>
        </div>
      `;
      return;
    }

    const isAtBottom = (container.scrollHeight - container.scrollTop - container.clientHeight) < 60;

    container.innerHTML = postMessages.map(msg => {
      const isMine = user && msg.sender_id === user.user_id;
      const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `
        <div class="messenger-bubble ${isMine ? 'mine' : 'other'}">
          <div>${escapeHtml(msg.message)}</div>
          <div class="messenger-bubble-time">${msg._syncPending ? 'Not sent yet' : `${timeStr} ${isMine ? 'Sent' : ''}`}</div>
          ${msg._syncPending ? `<button type="button" class="messenger-report-message" data-retry-message="${escapeHtml(msg.message_id)}">Retry sending</button>` : ''}
          ${!isMine ? `<button type="button" class="messenger-report-message" data-report-message="${escapeHtml(msg.message_id)}" aria-label="Report this message">Report</button>` : ''}
        </div>
      `;
    }).join('');

    container.querySelectorAll('[data-retry-message]').forEach(button => {
      button.addEventListener('click', () => window.retryPendingMessage(button.dataset.retryMessage));
    });
    container.querySelectorAll('[data-report-message]').forEach(button => {
      button.addEventListener('click', () => openScamReportModal('MESSAGE', button.dataset.reportMessage));
    });

    if (scrollBottom || isAtBottom) {
      container.scrollTop = container.scrollHeight;
    }
  }

  async function markRequestedClaimReply(user, postId, matchId) {
    const belongsToPost = record =>
      record.post_id === postId || record.lost_post_id === postId || record.found_post_id === postId;
    const match = (marbsDB.data.matches || []).find(record => record.match_id === matchId &&
      record.claimant_id === user.user_id && record.status === 'MORE_INFO_REQUESTED' && belongsToPost(record)) ||
      (marbsDB.data.matches || []).find(record => record.claimant_id === user.user_id &&
        record.status === 'MORE_INFO_REQUESTED' && belongsToPost(record));
    if (!match) return true;
    match.status = 'MORE_INFO_RECEIVED';
    match.more_info_replied_at = new Date().toISOString();
    const saved = await marbsDB.syncRecordToFirestore('matches', match);
    if (window.firestoreDb && !saved) {
      match._syncPending = true;
      match._syncPurpose = 'MORE_INFO_RECEIVED';
      match._replyNotificationPending = true;
      marbsDB.save();
      renderUserDashboard();
      return false;
    }
    delete match._syncPending;
    delete match._syncPurpose;
    delete match._replyNotificationPending;
    const post = (marbsDB.data.posts || []).find(record => record.post_id === postId);
    if (post?.user_id) {
      marbsDB.addNotification(post.user_id, 'Claimant replied with more details',
        `The claimant replied about “${post.item_name}”. Review the conversation and their claim.`, 'CLAIM');
    }
    return true;
  }

  window.retryPendingMessage = async function(messageId) {
    const user = marbsDB.getCurrentUser();
    const message = (marbsDB.data.messages || []).find(record => record.message_id === messageId && record._syncPending);
    if (!user || !message || message.sender_id !== user.user_id || !window.firestoreDb) return;
    const cloudMessage = { ...message };
    delete cloudMessage._syncPending;
    const saved = await marbsDB.syncRecordToFirestore('messages', cloudMessage);
    if (!saved) {
      showToast('Message is still waiting to send. Check your connection and retry.');
      return;
    }
    delete message._syncPending;
    message.status = 'SENT';
    const claimSynced = await markRequestedClaimReply(user, message.post_id, window._activeSchedulingMatchId);
    marbsDB.save();
    showToast(claimSynced ? 'Message sent.' : 'Message sent; its claim update is waiting to sync. Retry from My Claim Updates.');
    renderLiveMessengerMessages(false);
    renderMessengerThreadsList();
  };

  async function handleSendMessengerMessage() {
    const input = $('#messengerInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    const user = marbsDB.getCurrentUser();
    if (!user) {
      openLoginModal();
      return;
    }
    if (!checkUserVerification(user, 'send a message')) {
      return;
    }

    // Anti-scam filter per Section 28
    const scamPhrases = [
      'send money first',
      'send payment first',
      'transfer gcash first',
      'pay me first',
      'send load first',
      'deposit first'
    ];
    if (scamPhrases.some(p => text.toLowerCase().includes(p))) {
      alert('SECURITY WARNING (MARBSLF SCAM PREVENTOR):\nYour message was blocked because it requests money before return verification.\n"Do not send payment before a legitimate match and verified return process."');
      marbsDB.logAudit('SECURITY_ALERT', `Suspicious money demand flagged from user ${user.user_id}: "${text}"`);
      return;
    }

    if (!activeChatPost || !activeChatCounterpartyId || activeChatCounterpartyId === user.user_id) {
      showToast('Open a conversation from a submitted claim before sending a message.');
      return;
    }
    const sendButton = $('#messengerSendBtn');
    if (sendButton?.dataset.busy === 'true') return;
    if (sendButton) {
      sendButton.dataset.busy = 'true';
      sendButton.disabled = true;
      const label = sendButton.querySelector('span');
      if (label) label.textContent = 'Sending…';
    }
    const postId = activeChatPost.post_id;
    const matchId = window._activeSchedulingMatchId;
    try {
      const newMsg = {
        message_id: marbsDB.createId('MSG'),
        sender_id: user.user_id,
        receiver_id: activeChatCounterpartyId,
        post_id: postId,
        message: text,
        timestamp: new Date().toISOString(),
        status: 'SENT',
        _syncPending: !!window.firestoreDb
      };
      marbsDB.data.messages.push(newMsg);
      marbsDB.save();
      const cloudMessage = { ...newMsg };
      delete cloudMessage._syncPending;
      const saved = await marbsDB.syncRecordToFirestore('messages', cloudMessage);
      if (window.firestoreDb && !saved) {
        newMsg._syncPending = true;
        input.value = '';
        marbsDB.save();
        showToast('Message did not send yet. Use Retry sending when your connection is back.');
      } else {
        delete newMsg._syncPending;
        const claimSynced = await markRequestedClaimReply(user, postId, matchId);
        input.value = '';
        marbsDB.save();
        if (!claimSynced) showToast('Message sent; its claim update is waiting to sync. Retry from My Claim Updates.');
      }
      renderLiveMessengerMessages(true);
      renderMessengerThreadsList();
    } finally {
      if (sendButton) {
        sendButton.dataset.busy = 'false';
        sendButton.disabled = !activeChatPost || !activeChatCounterpartyId;
        const label = sendButton.querySelector('span');
        if (label) label.textContent = 'Send';
      }
    }
  }

  window.sendQuickMessengerText = function(text) {
    const input = $('#messengerInput');
    if (input) {
      input.value = text;
      handleSendMessengerMessage();
    }
  };

  window.triggerScheduleFromChat = function() {
    const match = (marbsDB.data.matches || []).find(record => record.match_id === window._activeSchedulingMatchId);
    if (!activeChatPost || !match || match.status !== 'MATCH_CONFIRMED') {
      showToast('The post owner must accept the claim before a meetup can be scheduled.');
      return;
    }
    if ((marbsDB.data.meetups || []).some(item => item.match_id === match.match_id && !['CANCELLED', 'COMPLETED'].includes(item.status))) {
      showToast('A meetup is already scheduled. Review it in the Meetups page.');
      return;
    }
    window._activeSchedulingPostId = activeChatPost.post_id;
    window._activeSchedulingClaimantId = activeChatCounterpartyId;
    $('#postVerificationsModal').classList.remove('active');
    stopMessengerRealTimeSync();
    $('#chatModal').classList.remove('active');
    $('#meetupModal').classList.add('active');
  };

  window.openMessengerForPost = function(postId, counterpartyId = null, matchId = null) {
    const modal = $('#postVerificationsModal');
    if (!modal) return;
    modal.classList.add('active');
    switchVerifModalTab('messages', postId, counterpartyId, matchId);
  };

  function setupMessaging() {
    $('#chatModalClose').addEventListener('click', () => {
      $('#chatModal').classList.remove('active');
    });

    const messengerSendBtn = $('#messengerSendBtn');
    const messengerInput = $('#messengerInput');
    if (messengerSendBtn && messengerInput) {
      messengerSendBtn.addEventListener('click', handleSendMessengerMessage);
      messengerInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleSendMessengerMessage();
      });
    }

    const legacySendBtn = $('#chatSendBtn');
    const legacyInput = $('#chatInput');
    if (legacySendBtn && legacyInput) {
      legacySendBtn.addEventListener('click', () => {
        const text = legacyInput.value.trim();
        if (!text) return;
        const user = marbsDB.getCurrentUser();
        if (!user || !activeChatPost || !activeChatCounterpartyId) {
          showToast('Open a conversation from a submitted claim before sending a message.');
          return;
        }
        if (!checkUserVerification(user, 'send a message')) {
          return;
        }
        const msg = {
          message_id: marbsDB.createId('MSG'),
          sender_id: user.user_id,
          receiver_id: activeChatCounterpartyId,
          post_id: activeChatPost.post_id,
          message: text,
          timestamp: new Date().toISOString(),
          status: 'SENT'
        };
        marbsDB.data.messages.push(msg);
        marbsDB.save();
        marbsDB.syncRecordToFirestore('messages', msg);
        legacyInput.value = '';
        renderChatMessages();
      });
      legacyInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') legacySendBtn.click();
      });
    }
  }

  function openChatModal(postId) {
    // Open the new Real-Time Messenger in Verification modal
    window.openMessengerForPost(postId);
  }

  function renderChatMessages() {
    const container = $('#chatMessagesContainer');
    if (!container) return;
    const user = marbsDB.getCurrentUser();
    const messages = marbsDB.data.messages;
    container.innerHTML = messages.map(msg => {
      const isMine = msg.sender_id === user.user_id;
      const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `
        <div class="chat-bubble ${isMine ? 'mine' : 'other'}">
          <div>${escapeHtml(msg.message)}</div>
          <div class="chat-bubble-time">${timeStr}</div>
        </div>
      `;
    }).join('');
    container.scrollTop = container.scrollHeight;
  }

  // 16. Marbs Points Wallet & Redemption (Section 19, 21, 22)
  function setupPointsWallet() {
    $('#pointsModalClose').addEventListener('click', () => {
      $('#pointsModal').classList.remove('active');
    });

    $('#openWalletBtn').addEventListener('click', openWalletModal);
  }

  function openWalletModal() {
    const user = marbsDB.getCurrentUser();
    const modal = $('#pointsModal');

    $('#walletPointsAvailable').textContent = user.points_balance || 0;
    const levelInfo = MarbsLFDatabase.getMarbsPointLevel(user.points_balance);
    $('#walletUserLevel').textContent = levelInfo.level;

    // Render Vouchers Catalog (Section 22)
    const vouchersGrid = $('#vouchersGrid');
    if (vouchersGrid) {
      vouchersGrid.innerHTML = marbsDB.data.vouchers.map(v => {
        const canAfford = user.points_balance >= v.points_required;
        return `
          <div style="background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 14px; display: flex; flex-direction: column; justify-content: space-between;">
            <div>
              <div style="font-size: 11px; font-weight: 700; color: var(--primary-dark); text-transform: uppercase;">${v.category}</div>
              <h4 style="font-size: 14px; font-weight: 700; margin: 4px 0;">${v.title}</h4>
              <p style="font-size: 11px; color: var(--text-muted);">${v.description}</p>
              <div style="font-size: 11px; color: var(--text-subtle); margin-top: 4px;">Partner: ${v.partner}</div>
            </div>
            <div style="display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--border);">
              <span style="font-weight: 800; font-size: 13px; color: var(--text-main);">${v.points_required} MP</span>
              <button class="btn btn-primary" style="padding: 4px 12px; font-size: 11px;" ${!canAfford ? 'disabled style="opacity: 0.5;"' : ''} onclick="window.redeemVoucher('${v.voucher_id}')">
                ${canAfford ? 'Redeem' : 'Need MP'}
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    // Render Points History Table (Section 21)
    const historyTbody = $('#pointsHistoryTbody');
    if (historyTbody) {
      const userTxs = marbsDB.data.points_transactions.filter(t => t.user_id === user.user_id);
      if (userTxs.length === 0) {
        historyTbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted);">No points transactions yet</td></tr>`;
      } else {
        historyTbody.innerHTML = userTxs.map(tx => `
          <tr>
            <td><strong>${tx.transaction_id}</strong></td>
            <td>${escapeHtml(tx.reason)}</td>
            <td style="color: ${tx.amount > 0 ? '#2F8A53' : '#C4433A'}; font-weight: 700;">+${tx.amount} MP</td>
            <td><span class="activity-badge" style="background: #E4F0E6; color: #14512F;">${tx.status}</span></td>
          </tr>
        `).join('');
      }
    }

    modal.classList.add('active');
  }

  window.redeemVoucher = function (voucherId) {
    const user = marbsDB.getCurrentUser();
    const voucher = marbsDB.data.vouchers.find(v => v.voucher_id === voucherId);
    if (!voucher || user.points_balance < voucher.points_required) {
      showToast('Insufficient Marbs Points balance');
      return;
    }

    user.points_balance -= voucher.points_required;
    const redemptionCode = 'MLF-VOUCH-' + Math.random().toString(36).substring(2, 8).toUpperCase();

    marbsDB.data.points_transactions.unshift({
      transaction_id: 'TX-' + Date.now().toString().slice(-4),
      user_id: user.user_id,
      amount: -voucher.points_required,
      transaction_type: 'REDEEMED',
      reason: `Redeemed ${voucher.title} (Code: ${redemptionCode})`,
      related_post_id: 'N/A',
      date: new Date().toISOString(),
      status: 'REDEEMED'
    });

    marbsDB.save();
    openWalletModal();
    renderUserPill();

    alert(`Voucher Redeemed Successfully!\n\nPartner Voucher: ${voucher.title}\nVoucher Code: ${redemptionCode}\n\nPresent this code at participating stores in Koronadal City.`);
  };

  // 17. Scam & Abuse Reporting Modal (Section 31)
  function setupScamReporting() {
    $('#reportModalClose').addEventListener('click', () => {
      $('#scamReportModal').classList.remove('active');
    });

    const form = $('#scamReportForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = marbsDB.getCurrentUser();
        const authUser = window.firebaseAuth?.currentUser;
        const targetType = activeReportTarget.type || 'GENERAL';
        const isFeedback = targetType === 'FEEDBACK';
        const reason = isFeedback
          ? ($('#feedbackTopicSelect')?.value || 'General Feedback')
          : $('#reportReasonSelect').value;
        const details = $('#reportDetailsInput').value.trim();
        if (!user || !authUser || authUser.uid !== user.user_id || !window.firestoreDb) {
          showToast('Sign in to a connected account before sending a report.');
          return;
        }
        if (details.length < 10 || details.length > 1000) {
          showToast('Please write 10–1,000 characters so the admin team has enough detail.');
          return;
        }

        const targetId = activeReportTarget.id || 'GENERAL';
        const recentDuplicate = (marbsDB.data.reports || []).some(existing =>
          existing.reporter_id === authUser.uid &&
          existing.target_type === targetType &&
          existing.target_id === targetId &&
          Date.now() - new Date(existing.created_at || 0).getTime() < 10 * 60 * 1000
        );
        if (recentDuplicate) {
          showToast('You recently reported this. Please wait before sending another report about the same target.');
          return;
        }

        const reportedPost = targetType === 'POST'
          ? (marbsDB.data.posts || []).find(post => post.post_id === targetId)
          : null;
        const reportedMessage = targetType === 'MESSAGE'
          ? (marbsDB.data.messages || []).find(message => message.message_id === targetId)
          : null;
        if (targetType === 'MESSAGE' && (!reportedMessage || reportedMessage.sender_id === authUser.uid)) {
          showToast('Only a message from another participant can be reported.');
          return;
        }
        const reportedUserId = targetType === 'USER'
          ? targetId
          : targetType === 'MESSAGE' ? reportedMessage.sender_id : (reportedPost?.user_id || '');

        const report = {
          report_id: marbsDB.createId('REP'),
          reporter_id: authUser.uid,
          reported_user_id: reportedUserId,
          reported_post_id: targetType === 'POST' ? targetId : (reportedMessage?.post_id || ''),
          reported_message_id: targetType === 'MESSAGE' ? targetId : '',
          target_type: targetType,
          target_id: targetId,
          category: isFeedback ? 'FEEDBACK' : 'ABUSE_REPORT',
          reason: reason,
          details: details,
          status: 'UNDER_REVIEW',
          admin_action: isFeedback ? 'Pending admin review of feedback' : 'Pending administrator inspection',
          created_at: new Date().toISOString()
        };

        const saved = await marbsDB.syncRecordToFirestore('reports', report);
        if (!saved) {
          showToast('Your report could not be securely submitted. Please try again.');
          return;
        }
        if (!(marbsDB.data.reports || []).some(existing => existing.report_id === report.report_id)) {
          marbsDB.data.reports.unshift(report);
        }
        marbsDB.logAudit(isFeedback ? 'FEEDBACK_FILED' : 'SCAM_REPORT_FILED',
          `${isFeedback ? 'Feedback' : 'Report'} ${report.report_id} filed by ${authUser.uid} regarding: ${reason}`);
        marbsDB.save();

        $('#scamReportModal').classList.remove('active');
        form.reset();
        activeReportTarget = { type: 'GENERAL', id: '' };
        configureReportModal('GENERAL');
        marbsDB.addNotification(authUser.uid, isFeedback ? 'Feedback Sent to Admin' : 'Report Sent to Admin', isFeedback ? 'Your feedback has been received by the Admin team.' : 'Your moderation report has been received and is pending review.', 'SYSTEM');
        updateNotificationBadges();
        showToast(isFeedback
          ? 'Thank you. Your feedback was sent to the admin team.'
          : 'Report submitted privately to the moderation team.');
      });
    }
  }

  /**
   * The same modal serves two intents: an abuse report about a specific post,
   * user, or message, and general feedback for the admin team. Feedback is
   * stored in the same private `reports` collection, so it lands directly in
   * the admin portal's Reports tab with no extra inbox to maintain.
   */
  function configureReportModal(type) {
    const isFeedback = type === 'FEEDBACK';
    const title = $('#reportModalTitle');
    const reportSelect = $('#reportReasonSelect');
    const feedbackSelect = $('#feedbackTopicSelect');
    const reasonLabel = $('#reportReasonLabel');
    const details = $('#reportDetailsInput');
    const help = $('#reportDetailsHelp');
    const submit = $('#reportSubmitBtn');

    // The custom select builds a wrapper around the native element, so hiding
    // only the native select would leave a stray trigger behind.
    const setSelectVisible = (select, visible) => {
      if (!select) return;
      select.style.display = visible ? '' : 'none';
      // A display:none control is still validated by the browser, so a hidden
      // required select would silently block the other mode's form.
      select.required = visible;
      const wrapper = select.closest('.cs');
      if (wrapper) wrapper.style.display = visible ? '' : 'none';
    };

    if (isFeedback) {
      if (title) title.lastChild.textContent = ' Send Feedback to the Admin Team';
      setSelectVisible(reportSelect, false);
      setSelectVisible(feedbackSelect, true);
      if (reasonLabel) reasonLabel.textContent = 'Feedback type *';
      if (details) details.placeholder = 'Tell the admin team what worked, what broke, or what you would like to see improved.';
      if (help) help.textContent = '10–1,000 characters. Feedback is private and goes straight to the administrator.';
      if (submit) submit.textContent = 'Send Feedback';
    } else {
      if (title) title.lastChild.textContent = ' Scam & Abuse Report';
      setSelectVisible(reportSelect, true);
      setSelectVisible(feedbackSelect, false);
      if (reasonLabel) reasonLabel.textContent = 'Reason for Report *';
      if (details) details.placeholder = 'Describe the incident to help moderators investigate...';
      if (help) help.textContent = '10–1,000 characters. Your report is visible only to you and authorized moderators.';
      if (submit) submit.textContent = 'File Official Report';
    }
  }

  function openScamReportModal(type, targetId) {
    const resolvedType = ['POST', 'USER', 'MESSAGE', 'FEEDBACK'].includes(type) ? type : 'GENERAL';
    const resolvedId = targetId || (resolvedType === 'POST' ? activePostForModal?.post_id :
      resolvedType === 'USER' ? activeChatCounterpartyId : '') || '';
    activeReportTarget = { type: resolvedType, id: resolvedId };
    configureReportModal(resolvedType);
    $('#scamReportModal').classList.add('active');
  }

  window.openFeedbackModal = function () {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      openLoginModal();
      showToast('Please log in to send feedback to the admin team.');
      return;
    }
    openScamReportModal('FEEDBACK');
  };

  // 18. Identity Verification Submission (Section 4)
  function resetIdVerificationPhotos() {
    capturedPhotoPayload = null;
    capturedIdSelfiePayload = null;
    capturedIdDocPayload = null;
    if (activeCameraContext === 'id' || activeCameraContext === 'id_selfie') activeCameraContext = null;
    const elements = [
      ['idPhotoPreview', 'idCameraPrompt', 'idPhotoHashTag'],
      ['selfiePhotoPreview', 'selfieCameraPrompt', 'selfiePhotoHashTag']
    ];
    elements.forEach(([previewId, promptId, hashId]) => {
      const preview = document.getElementById(previewId);
      const prompt = document.getElementById(promptId);
      const hash = document.getElementById(hashId);
      if (preview) { preview.removeAttribute('src'); preview.style.display = 'none'; }
      if (prompt) prompt.style.display = 'block';
      if (hash) { hash.textContent = ''; hash.style.display = 'none'; }
    });
  }

  function setupVerificationModal() {
    $('#idModalClose').addEventListener('click', () => {
      $('#idVerificationModal').classList.remove('active');
      resetIdVerificationPhotos();
    });
    const cancelButton = $('#cancelIdVerificationBtn');
    if (cancelButton) cancelButton.addEventListener('click', resetIdVerificationPhotos);

    const form = $('#idVerificationForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = marbsDB.getCurrentUser();
        const authUser = window.firebaseAuth?.currentUser;
        if (!user || !window.firestoreDb || !authUser || authUser.uid !== user.user_id) {
          showToast('Sign in and reconnect to Firebase before submitting your ID.');
          return;
        }
        const idPhotoForReview = capturedIdDocPayload;
        const selfieForReview = capturedIdSelfiePayload;
        const termsAgreed = Boolean($('#verificationTermsConsent')?.checked);
        const privacyAgreed = Boolean($('#verificationPrivacyConsent')?.checked);
        if (!idPhotoForReview?.image_data || !selfieForReview?.image_data) {
          showToast('Add your ID photo and a selfie in this verification form.');
          return;
        }
        if (!termsAgreed || !privacyAgreed) {
          showToast('Read and tick both the Terms and Conditions and the Data Privacy Notice before submitting.');
          return;
        }
        // Firestore rules cap each image at 450000 characters and the pair at
        // 850000, so reject oversized captures before they reach the server.
        const idImageLength = idPhotoForReview.image_data.length;
        const selfieImageLength = selfieForReview.image_data.length;
        if (idImageLength >= 450000 || selfieImageLength >= 450000 || idImageLength + selfieImageLength >= 850000) {
          showToast('Each photo must be under about 450 KB. Retake the photo or choose a smaller file and try again.');
          return;
        }
        // The selfie is live-only: the rules require a camera-verified selfie.
        const selfieIsLive = !String(selfieForReview.image_hash || '').startsWith('UPLOAD-');
        if (!selfieIsLive) {
          showToast('Your selfie must be captured live in this form. Tap “Take Live Selfie” and try again.');
          return;
        }
        if (window.firebaseAdminClaim) {
          showToast('Administrator accounts do not submit citizen identity verifications.');
          return;
        }

        // Rate limiting: prevent spam submissions (24-hour cooldown)
        const recentSubmission = marbsDB.data.id_verifications?.find(v =>
          v.user_id === user.user_id &&
          v.submitted_at &&
          (Date.now() - new Date(v.submitted_at).getTime()) < 24 * 60 * 60 * 1000
        );
        if (recentSubmission) {
          const hoursAgo = Math.floor((Date.now() - new Date(recentSubmission.submitted_at).getTime()) / (60 * 60 * 1000));
          showToast(`You recently submitted a verification ${hoursAgo} hour(s) ago. Please wait ${24 - hoursAgo} more hour(s) before submitting again.`);
          return;
        }

        // Check for existing pending/verified verification
        const existingVer = marbsDB.data.id_verifications?.find(v =>
          v.user_id === user.user_id && ['PENDING', 'VERIFIED'].includes(v.status)
        );
        if (existingVer) {
          showToast(`You already have a ${existingVer.status.toLowerCase()} verification. Contact admin if you need to update it.`);
          return;
        }

        const submitButton = form.querySelector('[type="submit"]');
        if (submitButton?.disabled) return;
        if (submitButton) submitButton.disabled = true;
        const idType = $('#idTypeSelect').value;
        const legalName = $('#idLegalName').value.trim();
        const fallbackLegalName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
        const fullLegalName = legalName.length >= 2 ? legalName : fallbackLegalName;
        if (fullLegalName.length < 2) {
          showToast('Enter your full legal name before submitting.');
          if (submitButton) submitButton.disabled = false;
          return;
        }

        // Keep this payload inside the exact key allow-list in
        // firestore.rules. Extra fields cause a permission-denied rejection.
        const verification = {
          verification_id: marbsDB.createId('VER'),
          user_id: user.user_id,
          full_legal_name: fullLegalName,
          id_type: idType,
          id_image: idPhotoForReview.image_data,
          selfie_image: selfieForReview.image_data,
          camera_verified: !String(idPhotoForReview.image_hash || '').startsWith('UPLOAD-'),
          selfie_camera_verified: true,
          consented_to_visual_comparison: true,
          consented_at: new Date().toISOString(),
          status: 'PENDING',
          submitted_at: new Date().toISOString(),
          reviewed_by: '',
          reviewed_at: ''
        };

        try {
          await window.firestoreDb.collection('id_verifications').doc(verification.verification_id).set(verification);
        } catch (error) {
          console.error('ID verification submission failed:', error);
          showToast(`Submission failed (${error.code || 'network error'}). Your answers remain here; please retry.`);
          if (submitButton) submitButton.disabled = false;
          return;
        }
        user.verification_status = 'PENDING';
        marbsDB.data.id_verifications.unshift(verification);
        marbsDB.logAudit('ID_VERIFICATION_SUBMITTED', `User ${user.user_id} submitted ${idType} for review`);
        marbsDB.addNotification(user.user_id, 'ID Verification Submitted', `Your ${idType} submission is now pending Admin review.`, 'VERIFICATION');
        updateNotificationBadges();
        marbsDB.save();

        $('#idVerificationModal').classList.remove('active');
        form.reset();
        resetIdVerificationPhotos();
        capturedPhotoPayload = null;
        renderUserDashboard();
        renderUserPill();

        showToast('ID verification submitted! Administrator review is pending.');
        if (submitButton) submitButton.disabled = false;
      });
    }
  }

  function openIdVerificationModal() {
    $('#idVerificationModal')?.classList.add('active');
  }

  window.openIdVerificationModal = openIdVerificationModal;

  // 19. User Registration & Login (Section 3 & 5)
  function setupAuthModals() {
    $('#loginModalClose').addEventListener('click', () => $('#loginModal').classList.remove('active'));
    $('#registerModalClose').addEventListener('click', () => $('#registerModal').classList.remove('active'));

    $('#openLoginModalBtn').addEventListener('click', openLoginModal);
    $('#openRegisterModalBtn').addEventListener('click', openRegisterModal);
    $('#switchToRegisterBtn').addEventListener('click', () => {
      $('#loginModal').classList.remove('active');
      openRegisterModal();
    });
    $('#switchToLoginBtn').addEventListener('click', () => {
      $('#registerModal').classList.remove('active');
      openLoginModal();
    });

    // Password visibility togglers
    $$('.password-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target');
        const input = document.getElementById(targetId);
        if (!input) return;
        const eyeOpen = btn.querySelector('.eye-open');
        const eyeClosed = btn.querySelector('.eye-closed');

        if (input.type === 'password') {
          input.type = 'text';
          if (eyeOpen) eyeOpen.style.display = 'none';
          if (eyeClosed) eyeClosed.style.display = 'block';
        } else {
          input.type = 'password';
          if (eyeOpen) eyeOpen.style.display = 'block';
          if (eyeClosed) eyeClosed.style.display = 'none';
        }
      });
    });

    const loginForm = $('#loginForm');
    const forgotPasswordBtn = $('#forgotPasswordBtn');
    if (forgotPasswordBtn) forgotPasswordBtn.addEventListener('click', () => requestPasswordReset($('#loginIdentifier')?.value));
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const loginVal = $('#loginIdentifier').value.trim();
        const passVal = $('#loginPassword').value.trim();
        const submitBtn = loginForm.querySelector('button[type="submit"]');
        const origText = submitBtn.textContent;
        submitBtn.textContent = 'Signing in...';
        submitBtn.disabled = true;

        try {
          if (window.signInWithEmailOrUsername) {
            const res = await window.signInWithEmailOrUsername(loginVal, passVal);
            if (res && res.user) {
              const u = res.profile || {
                user_id: res.user.id,
                first_name: (res.user.user_metadata?.first_name || loginVal.split('@')[0]),
                middle_name: '',
                last_name: (res.user.user_metadata?.last_name || ''),
                public_alias: buildPublicAlias({ user_id: res.user.id }, 'UNVERIFIED'),
                email: res.user.email,
                username: loginVal,
                account_status: 'ACTIVE',
                verification_status: 'UNVERIFIED',
                points_balance: 100,
                role: 'USER'
              };

              const existingIdx = marbsDB.data.users.findIndex(usr => usr.user_id === u.user_id || usr.email === u.email);
              if (existingIdx >= 0) {
                marbsDB.data.users[existingIdx] = u;
              } else {
                marbsDB.data.users.push(u);
              }
              marbsDB.setCurrentUser(u.user_id);
              marbsDB.save();
            }
          } else {
            // Local fallback
            const user = marbsDB.data.users.find(u => u.username.toLowerCase() === loginVal.toLowerCase() || u.email.toLowerCase() === loginVal.toLowerCase()) || marbsDB.data.users[1];
            marbsDB.setCurrentUser(user.user_id);
          }

          $('#loginModal').classList.remove('active');
          renderUserPill();
          const currentUser = marbsDB.getCurrentUser();
          if (currentUser && currentUser.role === 'ADMIN') {
            navigateToView('admin');
          } else {
            navigateToView('home');
          }
          showToast(`Welcome back, ${currentUser.first_name}!`);
        } catch (err) {
          if (err.message === 'EMAIL_NOT_VERIFIED') {
            if (err.emailPending) {
              showNotificationModal({
                title: 'Verification still pending',
                message: `We could not confirm your email yet. If you just clicked the verification link, wait a moment and sign in again. If you still need a new link, try again in a minute.`,
                btnText: 'Understood'
              });
            } else if (err.emailSent) {
              showNotificationModal({
                title: 'Email Not Verified',
                message: `We sent a new verification email to <strong>${err.email}</strong>. Check your inbox and spam folder, click the link, then sign in again.`,
                btnText: 'Understood'
              });
            } else {
              showNotificationModal({
                title: 'Email Not Verified',
                message: `Your email <strong>${err.email}</strong> is not verified yet, and we could not send the email automatically. Use this link to verify: ${err.verificationLink || '(link unavailable)'}`,
                btnText: 'Understood'
              });
            }
          } else {
            alert('Login Failed: ' + (err.message || 'Please check your email and password.'));
          }
        } finally {
          submitBtn.textContent = origText;
          submitBtn.disabled = false;
          setBusy(submitBtn, false);
          endTransition();
        }
      });
    }

    const regForm = $('#registrationForm');
    if (regForm) {
      regForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const firstName = $('#regFirstName').value.trim();
        const middleName = $('#regMiddleName') ? $('#regMiddleName').value.trim() : '';
        const lastName = $('#regLastName').value.trim();
        const dob = $('#regDob').value;
        const phone = $('#regPhone').value.trim();
        const email = $('#regEmail').value.trim();
        const username = $('#regUsername').value.trim();
        const barangay = $('#regBarangay').value;
        const outsideAddress = ($('#regOutsideAddress')?.value || '').trim();
        const password = $('#regPassword') ? $('#regPassword').value : 'password123';
        const confirmPassword = $('#regConfirmPassword') ? $('#regConfirmPassword').value : 'password123';

        if (!barangay) {
          showToast('Choose your barangay, or select “Outside Koronadal City” and type your area.');
          return;
        }
        if (barangay === OUTSIDE_BARANGAY && !outsideAddress) {
          showToast('Type your city or municipality and province.');
          return;
        }
        if (password !== confirmPassword) {
          alert('Passwords do not match. Please verify your password confirmation.');
          return;
        }
        if (!$('#regTerms')?.checked) {
          showToast('Tick the Terms and Conditions and Data Privacy Notice to create your account.');
          return;
        }

        const submitBtn = regForm.querySelector('button[type="submit"]');
        const origText = submitBtn.textContent;
        submitBtn.textContent = 'Creating account...';
        submitBtn.disabled = true;

        try {
          if (window.signUpWithEmailPassword) {
            const res = await window.signUpWithEmailPassword({
              email, password, firstName, middleName, lastName, dob, phone, username, barangay, outsideAddress
            });

            if (res && res.verificationRequired) {
              $('#registerModal').classList.remove('active');
              regForm.reset();
              
              if (res.verificationEmailSent) {
                showNotificationModal({
                  title: 'Check your email!',
                  message: `We sent a verification email to <strong>${email}</strong>. Check your inbox and spam folder, then click the link to verify your account.`,
                  btnText: 'Understood'
                });
              } else {
                showNotificationModal({
                  title: 'Verify your email',
                  message: `Your account was created, but the verification email to <strong>${email}</strong> could not be sent automatically. Copy this link into your browser to verify: ${res.verificationLink || '(link unavailable)'}`,
                  btnText: 'Understood'
                });
              }
              return;
            }

            if (res && res.user) {
              const u = res.profile || {
                user_id: res.user.id,
                first_name: firstName,
                middle_name: middleName,
                last_name: lastName,
                public_alias: buildPublicAlias({ user_id: res.user.id }, 'UNVERIFIED'),
                email: email,
                username: username,
                barangay: barangay,
                outside_address: outsideAddress,
                account_status: 'ACTIVE',
                verification_status: 'UNVERIFIED',
                points_balance: 50,
                role: 'USER'
              };

              marbsDB.data.users.push(u);
              marbsDB.setCurrentUser(u.user_id);
              marbsDB.save();
            }
          } else {
            const newUserId = 'USR-' + (100 + marbsDB.data.users.length + 1);
            const newUser = {
              user_id: newUserId,
              first_name: firstName,
              middle_name: middleName,
              last_name: lastName,
              public_alias: buildPublicAlias({ user_id: newUserId }, 'UNVERIFIED'),
              date_of_birth: dob,
              email: email,
              phone: phone,
              username: username,
              password: password,
              role: 'USER',
              province: 'South Cotabato',
              city: outsideAddress || 'Koronadal City',
              barangay: barangay,
              outside_address: outsideAddress,
              account_status: 'ACTIVE',
              verification_status: 'UNVERIFIED',
              points_balance: 50,
              created_at: new Date().toISOString()
            };
            marbsDB.data.users.push(newUser);
            marbsDB.setCurrentUser(newUserId);
            marbsDB.save();
          }

          $('#registerModal').classList.remove('active');
          regForm.reset();
          renderUserPill();
          renderFeed();

          showNotificationModal({
            title: 'Account Created Successfully!',
            message: `Welcome to MarbsLF, ${firstName}! Your account is ready. Please confirm your email, then complete your ID verification to earn your verified badge.`,
            btnText: 'Verify Identity Now',
            onAction: openIdVerificationModal
          });
        } catch (err) {
          alert('Registration Error: ' + (err.message || 'Please check your inputs and try again.'));
        } finally {
          submitBtn.textContent = origText;
          submitBtn.disabled = false;
        }
      });
    }
  }

  function openLoginModal() {
    const loginModal = $('#loginModal');
    if (loginModal) {
      loginModal.classList.add('active');
      const passInput = $('#loginPassword');
      if (passInput) passInput.type = 'password';
      const eyeOpen = loginModal.querySelector('.password-toggle-btn .eye-open');
      const eyeClosed = loginModal.querySelector('.password-toggle-btn .eye-closed');
      if (eyeOpen) eyeOpen.style.display = 'block';
      if (eyeClosed) eyeClosed.style.display = 'none';
    }
  }

  function openRegisterModal() {
    $('#registerModal').classList.add('active');
  }

  async function requestPasswordReset(value) {
    let email = String(value || '').trim();
    if (email && !email.includes('@')) {
      const match = (marbsDB.data.users || []).find(user => String(user.username || '').toLowerCase() === email.toLowerCase());
      email = match?.email || '';
    }
    try {
      if (!window.sendPasswordReset) throw new Error('Password recovery is unavailable right now.');
      await window.sendPasswordReset(email);
      showToast('If that account exists, a password reset link has been sent to its email.');
    } catch (error) {
      alert(error.message || 'Could not send the password reset email.');
    }
  }

  // 19b. Landing Page Navigation & Auth Controls
  function scrollToLandingPage(pageNum, authTab = null) {
    const user = marbsDB.getCurrentUser();
    if (user) {
      // Signed-in citizens are redirected into the app, never the landing page.
      if (pageNum === 1) navigateToView('home');
      return;
    }

    if (currentView !== 'landing') {
      navigateToView('landing');
    }

    let targetEl = null;
    if (pageNum === 1) targetEl = $('#lpPage1');
    else if (pageNum === 2) targetEl = $('#lpPage2');
    else if (pageNum === 3) targetEl = $('#lpPage3');

    if (authTab) {
      switchLandingAuthTab(authTab);
    }

    if (typeof setLandingNavActive === 'function') {
      setLandingNavActive(pageNum, authTab || (pageNum === 3 ? 'login' : null));
    }

    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  window.scrollToLandingPage = scrollToLandingPage;

  function switchLandingAuthTab(tab) {
    const loginTabBtn = $('#lpTabLoginBtn');
    const regTabBtn = $('#lpTabRegisterBtn');
    const loginPanel = $('#lpLoginPanel');
    const regPanel = $('#lpRegisterPanel');

    if (tab === 'register') {
      if (loginTabBtn) loginTabBtn.classList.remove('active');
      if (regTabBtn) regTabBtn.classList.add('active');
      if (loginPanel) loginPanel.style.display = 'none';
      if (regPanel) regPanel.style.display = 'block';
      if (typeof setLandingNavActive === 'function') setLandingNavActive(3, 'register');
    } else {
      if (regTabBtn) regTabBtn.classList.remove('active');
      if (loginTabBtn) loginTabBtn.classList.add('active');
      if (regPanel) regPanel.style.display = 'none';
      if (loginPanel) loginPanel.style.display = 'block';
      if (typeof setLandingNavActive === 'function') setLandingNavActive(3, 'login');
    }
  }
  window.switchLandingAuthTab = switchLandingAuthTab;

  function setupLandingScrollSpy() {
    window.addEventListener('scroll', () => {
      const landingView = $('#landingPageView');
      if (!landingView || landingView.style.display === 'none') return;

      const p1 = $('#lpPage1');
      const p2 = $('#lpPage2');
      const p3 = $('#lpPage3');
      if (!p1 || !p2 || !p3) return;

      const scrollPos = window.scrollY + 200;
      const p3Top = p3.offsetTop;
      const p2Top = p2.offsetTop;

      if (scrollPos >= p3Top) {
        const isReg = $('#lpRegisterPanel') && $('#lpRegisterPanel').style.display !== 'none';
        if (typeof setLandingNavActive === 'function') setLandingNavActive(3, isReg ? 'register' : 'login');
      } else if (scrollPos >= p2Top) {
        if (typeof setLandingNavActive === 'function') setLandingNavActive(2);
      } else {
        if (typeof setLandingNavActive === 'function') setLandingNavActive(1);
      }
    }, { passive: true });
  }

  // Wire Landing Page Login & Signup Form Submissions
  function setupLandingPageForms() {
    setupLandingScrollSpy();
    const lpForgotPasswordBtn = $('#lpForgotPasswordBtn');
    if (lpForgotPasswordBtn) lpForgotPasswordBtn.addEventListener('click', () => requestPasswordReset($('#lpLoginIdentifier')?.value));
    const lpLoginForm = $('#lpLoginForm');
    if (lpLoginForm) {
      lpLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const loginVal = $('#lpLoginIdentifier').value.trim();
        const passVal = $('#lpLoginPassword').value.trim();
        const submitBtn = lpLoginForm.querySelector('button[type="submit"]');
        const origText = submitBtn.innerHTML;
        submitBtn.innerHTML = '<span>Signing in...</span>';
        submitBtn.disabled = true;
        beginTransition(MOTION.busyMs);

        try {
          if (window.signInWithEmailOrUsername) {
            const res = await window.signInWithEmailOrUsername(loginVal, passVal);
            if (res && res.user) {
              const u = res.profile || {
                user_id: res.user.id,
                first_name: (res.user.user_metadata?.first_name || loginVal.split('@')[0]),
                middle_name: '',
                last_name: (res.user.user_metadata?.last_name || ''),
                public_alias: buildPublicAlias({ user_id: res.user.id }, 'UNVERIFIED'),
                email: res.user.email,
                username: loginVal,
                account_status: 'ACTIVE',
                verification_status: 'UNVERIFIED',
                points_balance: 100,
                role: 'USER'
              };
              const existingIdx = marbsDB.data.users.findIndex(usr => usr.user_id === u.user_id || usr.email === u.email);
              if (existingIdx >= 0) {
                marbsDB.data.users[existingIdx] = u;
              } else {
                marbsDB.data.users.push(u);
              }
              marbsDB.setCurrentUser(u.user_id);
              marbsDB.save();
            }
          } else {
            const user = marbsDB.data.users.find(u => u.username.toLowerCase() === loginVal.toLowerCase() || u.email.toLowerCase() === loginVal.toLowerCase()) || marbsDB.data.users[0];
            marbsDB.setCurrentUser(user.user_id);
          }

          renderUserPill();
          const currentUser = marbsDB.getCurrentUser();
          if (currentUser && currentUser.role === 'ADMIN') {
            navigateToView('admin');
          } else {
            navigateToView('home');
          }
          showToast(`Welcome to MarbsLF, ${currentUser.first_name}!`);
        } catch (err) {
          if (err.message === 'EMAIL_NOT_VERIFIED') {
            if (err.emailPending) {
              showNotificationModal({
                title: 'Verification still pending',
                message: `We could not confirm your email yet. If you just clicked the verification link, wait a moment and sign in again. If you still need a new link, try again in a minute.`,
                btnText: 'Understood'
              });
            } else if (err.emailSent) {
              showNotificationModal({
                title: 'Email Not Verified',
                message: `We sent a new verification email to <strong>${err.email}</strong>. Check your inbox and spam folder, click the link, then sign in again.`,
                btnText: 'Understood'
              });
            } else {
              showNotificationModal({
                title: 'Email Not Verified',
                message: `Your email <strong>${err.email}</strong> is not verified yet, and we could not send the email automatically. Use this link to verify: ${err.verificationLink || '(link unavailable)'}`,
                btnText: 'Understood'
              });
            }
          } else {
            alert('Login Failed: ' + (err.message || 'Please check your email and password.'));
          }
        } finally {
          submitBtn.innerHTML = origText;
          submitBtn.disabled = false;
          setBusy(submitBtn, false);
          endTransition();
        }
      });
    }

    const lpRegForm = $('#lpRegisterForm');
    if (lpRegForm) {
      lpRegForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const firstName = $('#lpRegFirstName').value.trim();
        const lastName = $('#lpRegLastName').value.trim();
        const dob = $('#lpRegDob').value;
        const phone = $('#lpRegPhone').value.trim();
        const email = $('#lpRegEmail').value.trim();
        const username = $('#lpRegUsername').value.trim();
        const barangay = $('#lpRegBarangay').value;
        const outsideAddress = ($('#lpRegOutsideAddress')?.value || '').trim();
        const password = $('#lpRegPassword').value;
        const confirmPassword = $('#lpRegConfirmPassword').value;

        if (!barangay) {
          showToast('Choose your barangay, or select “Outside Koronadal City” and type your area.');
          return;
        }
        if (barangay === OUTSIDE_BARANGAY && !outsideAddress) {
          showToast('Type your city or municipality and province.');
          return;
        }
        if (password !== confirmPassword) {
          alert('Passwords do not match. Please verify your password confirmation.');
          return;
        }
        if (!$('#lpRegTerms')?.checked) {
          showToast('Tick the Terms and Conditions and Data Privacy Notice to create your account.');
          return;
        }
        const submitBtn = lpRegForm.querySelector('button[type="submit"]');
        const origText = submitBtn.innerHTML;
        submitBtn.innerHTML = '<span>Creating account...</span>';
        submitBtn.disabled = true;
        beginTransition(MOTION.busyMs);

        try {
          if (window.signUpWithEmailPassword) {
            const res = await window.signUpWithEmailPassword({
              email, password, firstName, middleName: '', lastName, dob, phone, username, barangay, outsideAddress
            });
            if (res && res.verificationRequired) {
              lpRegForm.reset();
              
              if (res.verificationEmailSent) {
                showNotificationModal({
                  title: 'Check your email!',
                  message: `We sent a verification email to <strong>${email}</strong>. Check your inbox and spam folder, then click the link to verify your account.`,
                  btnText: 'Understood'
                });
              } else {
                showNotificationModal({
                  title: 'Verify your email',
                  message: `Your account was created, but the verification email to <strong>${email}</strong> could not be sent automatically. Copy this link into your browser to verify: ${res.verificationLink || '(link unavailable)'}`,
                  btnText: 'Understood'
                });
              }
              return;
            }
            if (res && res.user) {
              const u = res.profile || {
                user_id: res.user.id,
                first_name: firstName,
                middle_name: '',
                last_name: lastName,
                public_alias: buildPublicAlias({ user_id: res.user.id }, 'UNVERIFIED'),
                email: email,
                username: username,
                barangay: barangay,
                outside_address: outsideAddress,
                account_status: 'ACTIVE',
                verification_status: 'UNVERIFIED',
                points_balance: 50,
                role: 'USER'
              };
              marbsDB.data.users.push(u);
              marbsDB.setCurrentUser(u.user_id);
              marbsDB.save();
            }
          } else {
            const newUserId = 'USR-' + (100 + marbsDB.data.users.length + 1);
            const newUser = {
              user_id: newUserId,
              first_name: firstName,
              middle_name: '',
              last_name: lastName,
              public_alias: buildPublicAlias({ user_id: newUserId }, 'UNVERIFIED'),
              date_of_birth: dob,
              email: email,
              phone: phone,
              username: username,
              password: password,
              role: 'USER',
              province: 'South Cotabato',
              city: outsideAddress || 'Koronadal City',
              barangay: barangay,
              outside_address: outsideAddress,
              account_status: 'ACTIVE',
              verification_status: 'UNVERIFIED',
              points_balance: 50,
              created_at: new Date().toISOString()
            };
            marbsDB.data.users.push(newUser);
            marbsDB.setCurrentUser(newUserId);
            marbsDB.save();
          }

          lpRegForm.reset();
          renderUserPill();
          navigateToView('home');

          showNotificationModal({
            title: 'Account Created Successfully!',
            message: `Welcome to MarbsLF, ${firstName}! Your account has been registered. Please complete your ID verification to earn your verified badge.`,
            btnText: 'Verify Identity Now',
            onAction: openIdVerificationModal
          });
        } catch (err) {
          alert('Registration Error: ' + (err.message || 'Please check your inputs and try again.'));
        } finally {
          submitBtn.innerHTML = origText;
          submitBtn.disabled = false;
          setBusy(submitBtn, false);
          endTransition();
        }
      });
    }
  }

  // 20. User Dashboard & Menu Tabs (Section 6)
  function renderUserDashboard() {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      $('#dashboardView').style.display = 'none';
      $('#homeView').style.display = 'block';
      openLoginModal();
      return;
    }
    // Check for an approved verification record tied to this exact account.
    // Names are never used as proof: two citizens can share a legal name.
    const approvedVer = (marbsDB.data.id_verifications || []).find(v =>
      v.status === 'VERIFIED' && Boolean(v.user_id) &&
      (v.user_id === user.user_id || v.user_id === user.email)
    );

    if (approvedVer && user.verification_status !== 'VERIFIED') {
      user.verification_status = 'VERIFIED';
      user.public_alias = buildPublicAlias(user, 'VERIFIED');
      marbsDB.save();
    }

    const currentStatus = (user.verification_status || 'UNVERIFIED').toUpperCase();
    const dashAvatar = $('#dashAvatarText');
    if (user.avatar_url) {
      dashAvatar.innerHTML = `<img src="${user.avatar_url}" alt="Profile" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
    } else {
      dashAvatar.textContent = (user.first_name[0] || 'U').toUpperCase();
    }
    $('#dashUserLegalName').textContent = `${user.first_name || ''} ${user.last_name || ''}`;
    $('#dashUserAlias').textContent = getPublicAlias(user);
    $('#dashUserStatus').textContent = currentStatus;
    $('#dashUserStatus').className = `dash-user-badge status-${currentStatus.toLowerCase()}`;

    // Reliability Rating in Dashboard Profile Card
    const reliability = getUserReliability(user.user_id);
    const dashStars = $('#dashProfileStars');
    const dashAvg = $('#dashProfileAvg');
    const dashTier = $('#dashProfileTier');
    const dashCount = $('#dashProfileCount');
    const dashBox = $('#dashProfileReliability');
    if (dashStars) {
      dashStars.textContent = reliability.starsHtml;
      dashStars.style.color = reliability.hasRatings ? '#C08A1E' : '#D8D2C6';
    }
    if (dashAvg) dashAvg.textContent = reliability.hasRatings ? `${reliability.avg} / 5.0` : 'Not yet rated';
    if (dashTier) {
      dashTier.textContent = reliability.tier;
      dashTier.style.color = reliability.hasRatings ? '#1E7A46' : 'var(--text-muted)';
    }
    if (dashCount) dashCount.textContent = reliability.countLabel;
    // Neutral styling for accounts with no ratings yet
    if (dashBox) {
      dashBox.style.background = reliability.hasRatings ? '#fffbeb' : '#FBFAF7';
      dashBox.style.borderColor = reliability.hasRatings ? '#fef08a' : '#E5E1D8';
    }

    // Stats
    const userPosts = marbsDB.data.posts.filter(p => p.user_id === user.user_id);
    $('#dashMyPostsCount').textContent = userPosts.length;
    $('#dashPointsCount').textContent = `${user.points_balance || 0} MP`;

    const userMatches = marbsDB.data.matches.filter(m => m.claimant_id === user.user_id);
    $('#dashMatchesCount').textContent = userMatches.length;
    renderMyClaimUpdates(user);

    // Render Posts in Dashboard
    const myPostsTbody = $('#myPostsTbody');
    if (myPostsTbody) {
      if (userPosts.length === 0) {
        myPostsTbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">You have not created any posts yet.</td></tr>`;
      } else {
        myPostsTbody.innerHTML = userPosts.map(p => `
          <tr>
            <td>
              <div style="display: flex; align-items: center; gap: 8px;">
                <img src="${p.image}" style="width: 36px; height: 36px; border-radius: 6px; object-fit: cover;" onerror="this.src='assets/images.jpg'">
                <strong>${escapeHtml(p.item_name)}</strong>
              </div>
            </td>
            <td><span class="post-badge ${p.post_type === 'LOST' ? 'badge-lost' : 'badge-found'}">${p.post_type}</span></td>
            <td>${p.general_location}</td>
            <td>
              <span class="activity-badge" style="${
                p.status === 'APPROVED' ? 'background: #E4F0E6; color: #14512F; font-weight: 700;' :
                p.status === 'REJECTED' ? 'background: #F7E7E4; color: #7E2A22; font-weight: 700;' :
                'background: #F4EBD2; color: #7A5F10; font-weight: 700;'
              }">
                ${p.status === 'PENDING_REVIEW' ? 'PENDING REVIEW' : p.status}
              </span>
            </td>
            <td>
              <div style="display: flex; gap: 6px; align-items: center;">
                <button class="btn btn-outline" style="padding: 2px 8px; font-size: 11px;" onclick="window.marbsApp.openPostDetailModal('${p.post_id}')">View</button>
                ${p._syncPending ? `<button class="btn btn-primary" style="padding: 2px 8px; font-size: 11px;" onclick="window.retryPendingPostSync('${p.post_id}')">Retry sync</button>` : ''}
                <button class="btn btn-outline" style="padding: 2px 8px; font-size: 11px; color: #5A5245; border-color: #bfdbfe;" onclick="window.openPostVerificationAnswers('${p.post_id}')" title="Review verification answers submitted for this post">Answers</button>
                <button class="btn btn-outline" style="padding: 2px 8px; font-size: 11px; color: #C4433A; border-color: #E8BDB8;" onclick="window.marbsApp.deletePost('${p.post_id}')">Delete</button>
              </div>
            </td>
          </tr>
        `).join('');
      }
    }

    // Render Meetups in Dashboard
    const myMeetupsContainer = $('#myMeetupsContainer');
    if (myMeetupsContainer) {
      const meetups = marbsDB.data.meetups.filter(m =>
        (m.owner_id === user.user_id || m.finder_id === user.user_id) && m.status !== 'COMPLETED' && m.status !== 'CANCELLED'
      );
      if (meetups.length === 0) {
        myMeetupsContainer.innerHTML = `<p style="color: var(--text-muted); font-size: 13px;">No scheduled meetups at approved Safe Pickup Places.</p>`;
      } else {
        myMeetupsContainer.innerHTML = meetups.map(m => `
          <div class="handshake-card">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <span class="activity-badge" style="background: #EDE9E0; color: #3A352D; font-weight: 800;">${m.status}</span>
                <h4 style="font-size: 15px; font-weight: 800; margin-top: 6px; display: flex; align-items: center; gap: 6px;">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color: var(--primary-dark);"><path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z"/><circle cx="12" cy="10" r="3"/></svg>
                  ${escapeHtml(m.place_name)}
                </h4>
                <div style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">Scheduled: ${m.date} at ${m.time}</div>
              </div>
              <button class="btn btn-outline" style="font-size: 11px;" onclick="window.openMessengerForPost('${m.post_id}', '${user.user_id === m.owner_id ? m.finder_id : m.owner_id}', '${m.match_id}')">Open Private Chat</button>
            </div>

            <!-- 2-Way Handshake Buttons per Section 17 -->
            <div class="handshake-steps">
              <div class="handshake-box">
                <div style="font-size: 12px; font-weight: 700; margin-bottom: 6px;">Lost Item Owner Step:</div>
                ${user.user_id === m.owner_id ? `
                  <button class="btn btn-primary" style="width: 100%; font-size: 12px;" ${m.owner_confirmed_return ? 'disabled' : ''} onclick="window.confirmReturnStep('${m.meetup_id}', 'OWNER')">
                    ${m.owner_confirmed_return ? 'ITEM RECEIVED (CONFIRMED)' : 'ITEM RECEIVED'}
                  </button>
                ` : `<span class="activity-badge" style="background: #F4F1EA; color: #5A5245;">${m.owner_confirmed_return ? 'Confirmed' : 'Waiting for owner'}</span>`}
              </div>
              <div class="handshake-box">
                <div style="font-size: 12px; font-weight: 700; margin-bottom: 6px;">Finder Step:</div>
                ${user.user_id === m.finder_id ? `
                  <button class="btn btn-dark" style="width: 100%; font-size: 12px;" ${m.finder_confirmed_return ? 'disabled' : ''} onclick="window.confirmReturnStep('${m.meetup_id}', 'FINDER')">
                    ${m.finder_confirmed_return ? 'ITEM RETURNED (CONFIRMED)' : 'ITEM RETURNED'}
                  </button>
                ` : `<span class="activity-badge" style="background: #F4F1EA; color: #5A5245;">${m.finder_confirmed_return ? 'Confirmed' : 'Waiting for finder'}</span>`}
              </div>
            </div>
          </div>
        `).join('');
      }
    }
  }

  window.openChat = function (postId) {
    openChatModal(postId);
  };

  // 21. Admin Dashboard & Moderation Portal (Section 10, 15, 21, 26, 31, 32)
  function setupAdminPortal() {
    $$('.admin-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.admin-tab-btn').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');

        const tab = btn.dataset.admintab;
        $$('.admin-tab-content').forEach(c => c.style.display = 'none');
        const panel = $(`#adminTab_${tab}`);
        if (panel) panel.style.display = 'block';
      });
    });

    // Add Safe Pickup Place
    const safePlaceForm = $('#adminAddSafePlaceForm');
    if (safePlaceForm) {
      safePlaceForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('#adminSafePlaceName').value.trim();
        const address = $('#adminSafePlaceAddress').value.trim();
        const hours = $('#adminSafePlaceHours').value.trim();
        const type = $('#adminSafePlaceType').value;

        const newPlace = {
          place_id: 'SP-' + Date.now().toString().slice(-4),
          name: name,
          address: address,
          latitude: 6.5028,
          longitude: 124.8468,
          operating_hours: hours,
          active_status: 'ACTIVE',
          contact_person: 'Station Desk',
          type: type
        };

        marbsDB.data.safe_places.push(newPlace);
        marbsDB.logAudit('SAFE_PLACE_ADDED', `Admin added safe pickup place: ${name}`);
        marbsDB.save();

        safePlaceForm.reset();
        renderAdminSafePlaces();
        showToast('New Safe Pickup Place added to official Koronadal network.');
      });
    }
  }

  function renderAdminPortal() {
    renderAdminStats();
    renderAdminHomeFeed();
    renderAdminPosts();
    renderAdminVerifications();
    renderAdminSafePlaces();
    renderAdminReports();
    renderAdminAuditLogs();
  }

  function renderAdminStats() {
    const totalLost = marbsDB.data.posts.filter(p => p.post_type === 'LOST').length;
    const totalFound = marbsDB.data.posts.filter(p => p.post_type === 'FOUND').length;
    const resolvedCount = marbsDB.data.posts.filter(p => p.status === 'RESOLVED').length;
    const petReunions = marbsDB.data.posts.filter(p => p.category === 'Pets' && p.status === 'RESOLVED').length;
    const totalPoints = marbsDB.data.users.reduce((acc, u) => acc + (u.points_balance || 0), 0);

    $('#adminStatLostCount').textContent = totalLost;
    $('#adminStatFoundCount').textContent = totalFound;
    $('#adminStatResolvedCount').textContent = resolvedCount;
    $('#adminStatPetReunions').textContent = petReunions;
    $('#adminStatPointsTotal').textContent = `${totalPoints} MP`;
    $('#adminStatActiveUsers').textContent = marbsDB.data.users.length;
  }

  function renderAdminHomeFeed() {
    const container = $('#adminHomeFeed');
    if (!container) return;

    const approvedPosts = (marbsDB.data.posts || []).filter(p => p.status === 'APPROVED' || p.status === 'RESOLVED');

    if (approvedPosts.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 32px 16px; color: var(--text-muted); font-size: 13px;">
          No approved posts in the feed yet.
        </div>`;
      return;
    }

    container.innerHTML = approvedPosts.slice(0, 20).map(p => {
      const postId = escapeHtml(p.post_id || '');
      const itemName = escapeHtml(p.item_name || 'Unknown Item');
      const postType = p.post_type === 'LOST' ? 'LOST' : p.post_type === 'FOUND' ? 'FOUND' : 'UNKNOWN';
      const category = escapeHtml(p.category || 'General');
      const location = escapeHtml(p.general_location || 'Koronadal City');
      const imageUrl = p.image_url || '';
      const datePosted = p.created_at ? new Date(p.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
      const statusClass = p.status === 'RESOLVED' ? 'resolved' : '';

      return `
        <article class="post-card ${statusClass} ${!imageUrl ? 'ig-post-nophoto' : ''}" data-post-id="${postId}" tabindex="0" role="button" aria-label="View ${postType} item: ${itemName}" onclick="window.marbsApp.openPostDetailModal('${postId}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.marbsApp.openPostDetailModal('${postId}');}">
          ${imageUrl ? `<div class="post-media"><img src="${imageUrl}" alt="${itemName}" loading="lazy"></div>` : `<div class="post-media ig-post-placeholder"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></div>`}
          <div class="post-body">
            <div class="post-header">
              <span class="post-type ${postType.toLowerCase()}">${postType}</span>
              <span class="post-category">${category}</span>
            </div>
            <h3 class="post-title">${itemName}</h3>
            <div class="post-meta">
              <span class="post-location"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>${location}</span>
              <span class="post-date">${datePosted}</span>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderAdminPosts() {
    const tbody = $('#adminPostsTbody');
    if (!tbody) return;

    /*
      Firestore sync copies each remote document verbatim into data.posts, so
      a stray or legacy document in the collection arrives here with none of
      the fields this table reads. Rendering those directly produced rows of
      literal "undefined", so anything missing an id or a name is reported
      instead of being drawn as a blank moderation target - an admin cannot
      approve or reject a row that has nothing in it.
    */
    const all = marbsDB.data.posts || [];
    const valid = all.filter(p => p && (p.post_id || p.item_name));
    const malformed = all.length - valid.length;

    if (valid.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 32px 16px; color: var(--text-muted); font-size: 13px;">
            No reports are waiting for moderation.
          </td>
        </tr>`;
      return;
    }

    const notice = malformed > 0 ? `
      <tr class="admin-malformed-note">
        <td colspan="6">
          ${malformed} record${malformed === 1 ? '' : 's'} in the database
          ${malformed === 1 ? 'is' : 'are'} missing an id and a name, so
          ${malformed === 1 ? 'it is' : 'they are'} not shown here.
        </td>
      </tr>` : '';

    tbody.innerHTML = notice + valid.map(p => {
      const postId = escapeHtml(p.post_id || '(no id)');
      const type = p.post_type === 'LOST' ? 'LOST' : p.post_type === 'FOUND' ? 'FOUND' : 'UNKNOWN';
      const status = p.status || 'PENDING_REVIEW';

      return `
      <tr class="admin-post-row" data-post-id="${postId}" tabindex="0" role="button"
          aria-label="View details for ${postId}"
          onclick="window.marbsApp.openPostDetailModal('${postId}')"
          onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); window.marbsApp.openPostDetailModal('${postId}'); }">
        <td><strong class="admin-post-id">${postId}</strong></td>
        <td>
          <div class="admin-item-cell">
            <img src="${escapeHtml(p.image || 'assets/images.jpg')}" alt="" loading="lazy"
                 onerror="this.src='assets/images.jpg'">
            <span>${escapeHtml(p.item_name || 'Untitled report')}</span>
          </div>
        </td>
        <td><span class="ig-post-badge ${type === 'FOUND' ? 'is-found' : 'is-lost'}">${type}</span></td>
        <td>${escapeHtml(p.general_location || 'Not stated')}</td>
        <td>
          <span class="activity-badge admin-status admin-status--${
            status === 'APPROVED' ? 'approved' : status === 'REJECTED' ? 'rejected' : 'pending'
          }">${status === 'PENDING_REVIEW' ? 'PENDING REVIEW' : escapeHtml(status)}</span>
        </td>
        <td>
          <div class="admin-row-actions">
            ${status !== 'APPROVED' ? `<button type="button" class="admin-action-btn admin-action-btn--approve" onclick="event.stopPropagation(); window.adminApprovePost('${postId}')">Approve</button>` : ''}
            ${status !== 'REJECTED' ? `<button type="button" class="admin-action-btn admin-action-btn--reject" onclick="event.stopPropagation(); window.adminRejectPost('${postId}')">Reject</button>` : ''}
            <button type="button" class="admin-action-btn admin-action-btn--view" onclick="event.stopPropagation(); window.marbsApp.openPostDetailModal('${postId}')">
              View
            </button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  window.adminApprovePost = function (postId) {
    const post = marbsDB.data.posts.find(p => p.post_id === postId);
    if (!post) return;

    post.status = 'APPROVED';
    marbsDB.logAudit('POST_APPROVAL', `Approved post ${postId} (${post.item_name})`);
    if (post.user_id) {
      marbsDB.addNotification(post.user_id, 'Report approved', `“${post.item_name}” is now visible to the community.`, 'POST');
    }

    // If it was a found item, award +10 Marbs Points per Section 14
    if (post.post_type === 'FOUND') {
      const user = marbsDB.data.users.find(u => u.user_id === post.user_id);
      if (user) {
        user.points_balance += 10;
        marbsDB.data.points_transactions.unshift({
          transaction_id: 'TX-' + Date.now().toString().slice(-4),
          user_id: user.user_id,
          amount: 10,
          transaction_type: 'EARNED',
          reason: `Approved Found Item Post (+10 MP) for ${post.item_name}`,
          related_post_id: post.post_id,
          date: new Date().toISOString(),
          status: 'APPROVED'
        });
      }
    }

    marbsDB.save();
    if (window.firestoreDb) {
      window.firestoreDb.collection('posts').doc(postId).set({ status: 'APPROVED' }, { merge: true })
        .catch(err => console.warn('Firestore post approval sync warning:', err));
    }
    renderAdminPortal();
    renderFeed();
    renderRecentActivity();
    renderUserDashboard();
    renderUserPill();
    updateNotificationBadges();
    showToast(`Post ${postId} approved and published publicly!`);
  };

  window.adminRejectPost = function (postId) {
    const post = marbsDB.data.posts.find(p => p.post_id === postId);
    if (!post) return;

    post.status = 'REJECTED';
    marbsDB.logAudit('POST_REJECTION', `Rejected post ${postId}`);
    if (post.user_id) {
      marbsDB.addNotification(post.user_id, 'Report needs changes', `Your report “${post.item_name}” was not approved. Please review it or contact support.`, 'POST');
    }
    marbsDB.save();
    if (window.firestoreDb) {
      window.firestoreDb.collection('posts').doc(postId).set({ status: 'REJECTED' }, { merge: true })
        .catch(err => console.warn('Firestore post rejection sync warning:', err));
    }
    renderAdminPortal();
    renderFeed();
    renderRecentActivity();
    renderUserDashboard();
    renderUserPill();
    updateNotificationBadges();
    showToast(`Post ${postId} has been rejected.`);
  };

  let activeAdminVerId = null;

  function renderAdminVerifications() {
    const tbody = $('#adminVerificationsTbody');
    if (!tbody) return;
    if (!window.firebaseAuth?.currentUser || marbsDB.getCurrentUser()?.role !== 'ADMIN') {
      tbody.innerHTML = '<tr><td colspan="8" style="padding:24px;text-align:center">Sign in with the administrator account to review identity documents.</td></tr>';
      return;
    }

    if (!marbsDB.data.id_verifications || marbsDB.data.id_verifications.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 24px;">No ID verification submissions yet.</td></tr>`;
      return;
    }

    const badgeColors = {
      'UNVERIFIED': 'background: #F4F1EA; color: #4E483E;',
      'PENDING': 'background: #F4EBD2; color: #7A5F10;',
      'VERIFIED': 'background: #E4F0E6; color: #14512F;',
      'REJECTED': 'background: #F7E7E4; color: #7E2A22;',
      'SUSPENDED': 'background: #f3e8ff; color: #6b21a8;'
    };

    tbody.innerHTML = marbsDB.data.id_verifications.map(v => {
      const statusColor = badgeColors[v.status] || 'background: #F4F1EA; color: #4E483E;';
      const dateStr = v.submitted_at ? new Date(v.submitted_at).toLocaleDateString() : 'N/A';

      return `
        <tr style="cursor: pointer; transition: background 0.15s ease;" onclick="window.openAdminIdDetailsModal('${v.verification_id}')" title="Click to view full ID details and decide verification">
          <td><strong>${v.verification_id}</strong></td>
          <td><code>${v.user_id}</code></td>
          <td><strong style="color: var(--primary-dark);">${escapeHtml(v.full_legal_name)}</strong></td>
          <td>${v.id_type}</td>
          <td>
            ${v.id_image ? `<img src="${escapeHtml(v.id_image)}" alt="ID Photo" style="width: 44px; height: 32px; object-fit: cover; border-radius: 4px; border: 1px solid var(--border);">` : '<span style="color:var(--text-muted)">Deleted</span>'}
          </td>
          <td>${v.selfie_image ? `<img src="${escapeHtml(v.selfie_image)}" alt="Selfie" style="width: 44px; height: 32px; object-fit: cover; border-radius: 4px; border: 1px solid var(--border);">` : `<span style="color:var(--text-muted)">${v.images_deleted_at ? 'Deleted' : 'Not supplied'}</span>`}</td>
          <td>${dateStr}</td>
          <td><span class="activity-badge" style="${statusColor}">${v.status}</span></td>
        </tr>
      `;
    }).join('');
  }
  window.renderAdminVerifications = renderAdminVerifications;

  window.openAdminIdDetailsModal = function (verId) {
    const ver = marbsDB.data.id_verifications.find(v => v.verification_id === verId);
    if (!ver) return;

    activeAdminVerId = verId;

    const modal = $('#adminIdDetailsModal');
    if (!modal) return;

    $('#adminDetailIdImage').src = ver.id_image || '';
    $('#adminDetailIdImage').style.display = ver.id_image ? 'block' : 'none';
    $('#adminDetailIdRemoved').style.display = ver.id_image ? 'none' : 'block';
    $('#adminDetailIdImage').onerror = function () { this.removeAttribute('src'); };
    const selfieImage = $('#adminDetailSelfieImage');
    if (selfieImage) {
      selfieImage.src = ver.selfie_image || '';
      selfieImage.style.display = ver.selfie_image ? 'block' : 'none';
      $('#adminDetailSelfieRemoved').style.display = ver.selfie_image ? 'none' : 'block';
      selfieImage.onerror = function () { this.removeAttribute('src'); };
    }
    $('#adminDetailVerId').textContent = ver.verification_id;
    $('#adminDetailLegalName').textContent = ver.full_legal_name || 'N/A';
    $('#adminDetailDocType').textContent = ver.id_type || 'National ID';
    $('#adminDetailUserId').textContent = ver.user_id || 'N/A';
    $('#adminDetailSubmittedAt').textContent = ver.submitted_at ? new Date(ver.submitted_at).toLocaleString() : 'N/A';
    $('#adminDetailReviewer').textContent = ver.reviewed_by || 'Pending Review';

    const hashBadge = $('#adminDetailHashBadge');
    if (hashBadge) {
      hashBadge.textContent = ver.camera_verified ? `Camera Verification Verified (${ver.verification_id})` : `Uploaded Verification Doc (${ver.verification_id})`;
    }

    const badgeColors = {
      'UNVERIFIED': 'background: #F4F1EA; color: #4E483E;',
      'PENDING': 'background: #F4EBD2; color: #7A5F10;',
      'VERIFIED': 'background: #E4F0E6; color: #14512F;',
      'REJECTED': 'background: #F7E7E4; color: #7E2A22;',
      'SUSPENDED': 'background: #f3e8ff; color: #6b21a8;'
    };
    const statusColor = badgeColors[ver.status] || 'background: #F4F1EA; color: #4E483E;';
    $('#adminDetailStatus').innerHTML = `<span class="activity-badge" style="${statusColor}">${ver.status}</span>`;
    const redactButton = $('#adminDetailRedactBtn');
    if (redactButton) {
      redactButton.style.display = ['VERIFIED', 'REJECTED'].includes(ver.status) && (ver.id_image || ver.selfie_image) ? 'inline-flex' : 'none';
      redactButton.disabled = !window.firebaseAdminClaim;
    }

    modal.classList.add('active');
  };

  window.adminRedactVerificationImages = async function (verId) {
    if (!window.firebaseAdminClaim || marbsDB.getCurrentUser()?.role !== 'ADMIN' || !window.firebaseAuth?.currentUser) {
      showToast('Only an authenticated administrator can delete verification images.');
      return;
    }
    const verification = marbsDB.data.id_verifications.find(record => record.verification_id === verId);
    if (!verification || !['VERIFIED', 'REJECTED'].includes(verification.status) || (!verification.id_image && !verification.selfie_image)) {
      showToast('Images can only be deleted after a verification has been approved or rejected.');
      return;
    }
    if (!window.confirm('Permanently delete this citizen’s ID photo and selfie from the verification record? This cannot be undone.')) return;

    const redaction = { id_image: '', selfie_image: '', images_deleted_at: new Date().toISOString() };
    if (!await marbsDB.syncFieldsToFirestore('id_verifications', verId, redaction)) {
      showToast('Images were not deleted. Check administrator access and try again.');
      return;
    }
    Object.assign(verification, redaction);
    marbsDB.logAudit('ID_IMAGES_DELETED', `Deleted ID and selfie images for verification ${verId}`);
    marbsDB.save();
    window.openAdminIdDetailsModal(verId);
    renderAdminVerifications();
    showToast('ID and selfie images deleted; the verification decision was retained.');
  };

  // Wire decision buttons inside adminIdDetailsModal
  const acceptBtn = $('#adminDetailAcceptBtn');
  if (acceptBtn) {
    acceptBtn.addEventListener('click', () => {
      if (activeAdminVerId) {
        window.adminSetVerificationStatus(activeAdminVerId, 'VERIFIED');
        $('#adminIdDetailsModal').classList.remove('active');
      }
    });
  }

  const rejectBtn = $('#adminDetailRejectBtn');
  if (rejectBtn) {
    rejectBtn.addEventListener('click', () => {
      if (activeAdminVerId) {
        window.adminSetVerificationStatus(activeAdminVerId, 'REJECTED');
        $('#adminIdDetailsModal').classList.remove('active');
      }
    });
  }

  const suspendBtn = $('#adminDetailSuspendBtn');
  if (suspendBtn) {
    suspendBtn.addEventListener('click', () => {
      if (activeAdminVerId) {
        window.adminSetVerificationStatus(activeAdminVerId, 'SUSPENDED');
        $('#adminIdDetailsModal').classList.remove('active');
      }
    });
  }

  const redactVerificationImagesBtn = $('#adminDetailRedactBtn');
  if (redactVerificationImagesBtn) redactVerificationImagesBtn.addEventListener('click', () => {
    if (activeAdminVerId) window.adminRedactVerificationImages(activeAdminVerId);
  });

  window.adminSetVerificationStatus = async function (verId, newStatus) {
    if (!window.firebaseAdminClaim || marbsDB.getCurrentUser()?.role !== 'ADMIN' || !window.firebaseAuth?.currentUser) {
      showToast('Sign in with the administrator account to review identity submissions.');
      return;
    }
    const ver = marbsDB.data.id_verifications.find(v => v.verification_id === verId);
    if (!ver) return;
    if (!ver.user_id) {
      showToast('This verification record has no account reference and cannot be approved. Ask the citizen to resubmit from their account.');
      return;
    }
    const wasVerified = ver.status === 'VERIFIED';

    // The verification record must resolve to one exact account. A name is not
    // an identifier: two citizens can share a legal name.
    const targetUser = marbsDB.data.users.find(u =>
      u.user_id === ver.user_id || u.email === ver.user_id
    );

    const updatedVerification = {
      ...ver,
      status: newStatus,
      reviewed_by: 'USR-ADMIN (Central Admin)',
      reviewed_at: new Date().toISOString()
    };
    const targetUid = targetUser?.user_id || ver.user_id;
    if (window.firestoreDb) {
      try {
        const batch = window.firestoreDb.batch();
        batch.set(window.firestoreDb.collection('id_verifications').doc(verId), updatedVerification, { merge: true });
        if (targetUid) batch.set(window.firestoreDb.collection('users').doc(targetUid), {
          verification_status: newStatus,
          public_alias: buildPublicAlias({ user_id: targetUid }, newStatus)
        }, { merge: true });
        await batch.commit();
      } catch (error) {
        console.error('Verification status failed to sync:', error);
        showToast(`Could not save to Firebase (${error.code || 'write failed'}). Status was not changed.`);
        return;
      }
    }
    Object.assign(ver, updatedVerification);

    if (targetUser) {
      targetUser.verification_status = newStatus;
      // Alias must follow the new status so the public label stays truthful.
      targetUser.public_alias = buildPublicAlias(targetUser, newStatus);
      if (newStatus === 'VERIFIED' && !wasVerified) {
        targetUser.points_balance = (targetUser.points_balance || 0) + 50; // Verification bonus
      }
    }

    // Also check current active user
    const curUser = marbsDB.getCurrentUser();
    if (curUser && curUser.user_id === ver.user_id) {
      curUser.verification_status = newStatus;
      curUser.public_alias = buildPublicAlias(curUser, newStatus);
      if (newStatus === 'VERIFIED' && !targetUser) {
        curUser.points_balance = (curUser.points_balance || 0) + 50;
      }
    }

    marbsDB.logAudit(`ID_${newStatus}`, `Admin updated identity verification for user ${ver.user_id || ver.full_legal_name} to ${newStatus}`);
    if (targetUid) {
      const notifTitle = newStatus === 'VERIFIED'
        ? 'ID Verification Approved'
        : newStatus === 'REJECTED'
          ? 'ID Verification Rejected'
          : `ID Verification ${newStatus}`;
      const reasonNote = ver.rejection_reason ? ` Reason: ${ver.rejection_reason}` : '';
      const notifBody = newStatus === 'VERIFIED'
        ? 'Your identity verification has been approved! You earned +50 Marbs Points.'
        : newStatus === 'REJECTED'
          ? `Your identity verification was not approved.${reasonNote} Please review and resubmit.`
          : `Your identity verification status was updated to ${newStatus}.`;
      marbsDB.addNotification(targetUid, notifTitle, notifBody, 'VERIFICATION');
      updateNotificationBadges();
    }
    marbsDB.save();
    renderAdminPortal();
    renderUserDashboard();
    showToast(`Updated verification status to ${newStatus} for ${ver.full_legal_name}`);
  };

  window.adminApproveId = function (verId) { window.adminSetVerificationStatus(verId, 'VERIFIED'); };
  window.adminRejectId = function (verId) { window.adminSetVerificationStatus(verId, 'REJECTED'); };

  function renderAdminSafePlaces() {
    const tbody = $('#adminSafePlacesTbody');
    if (!tbody) return;

    tbody.innerHTML = marbsDB.data.safe_places.map(sp => `
      <tr>
        <td><strong>${sp.place_id}</strong></td>
        <td>${escapeHtml(sp.name)}</td>
        <td>${escapeHtml(sp.address)}</td>
        <td>${escapeHtml(sp.operating_hours)}</td>
        <td><span class="activity-badge" style="background: #E4F0E6; color: #14512F;">${sp.active_status}</span></td>
      </tr>
    `).join('');
  }

  function renderAdminReports() {
    const tbody = $('#adminReportsTbody');
    if (!tbody) return;

    if (!window.firebaseAdminClaim || marbsDB.getCurrentUser()?.role !== 'ADMIN') {
      tbody.innerHTML = '<tr><td colspan="5" style="padding:24px;text-align:center">Sign in with the administrator account to review private reports.</td></tr>';
      return;
    }

    if (!marbsDB.data.reports.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="padding:24px;text-align:center;color:var(--text-muted)">No abuse reports or citizen feedback have been submitted.</td></tr>';
      return;
    }

    tbody.innerHTML = marbsDB.data.reports.slice().sort((a, b) =>
      new Date(b.created_at || 0) - new Date(a.created_at || 0)).map(r => `
      <tr>
        <td><strong>${escapeHtml(r.report_id)}</strong><br><small>${escapeHtml(r.target_type || 'GENERAL')} · ${escapeHtml(r.target_id || '—')}</small></td>
        <td>${escapeHtml(r.reason)}</td>
        <td>${escapeHtml(r.details)}</td>
        <td><span class="activity-badge" style="background: ${r.status === 'UNDER_REVIEW' ? '#F7E7E4' : '#E4F0E6'}; color: ${r.status === 'UNDER_REVIEW' ? '#7E2A22' : '#14512F'};">${escapeHtml(r.status)}</span></td>
        <td>
          ${r.status === 'UNDER_REVIEW' ? `<button class="btn btn-primary" style="padding: 2px 8px; font-size: 11px;" onclick="window.adminResolveReport('${escapeHtml(r.report_id)}')">Resolve</button><button class="btn btn-outline" style="padding: 2px 8px; font-size: 11px; margin-left:4px;" onclick="window.adminDismissReport('${escapeHtml(r.report_id)}')">Dismiss</button>` : escapeHtml(r.admin_action || 'Reviewed')}
        </td>
      </tr>
    `).join('');
  }
  window.renderAdminReports = renderAdminReports;

  async function updateAbuseReport(reportId, status, adminAction) {
    if (!window.firebaseAdminClaim || marbsDB.getCurrentUser()?.role !== 'ADMIN') {
      showToast('Only an authenticated administrator can review reports.');
      return;
    }
    const report = marbsDB.data.reports.find(r => r.report_id === reportId);
    if (!report || report.status !== 'UNDER_REVIEW') return;

    const fields = { status, admin_action: adminAction, resolved_at: new Date().toISOString() };
    if (!await marbsDB.syncFieldsToFirestore('reports', reportId, fields)) {
      showToast('Could not save the moderation decision. Please retry.');
      return;
    }

    Object.assign(report, fields);
    marbsDB.logAudit(`REPORT_${status}`, `${status === 'RESOLVED' ? 'Resolved' : 'Dismissed'} report ${reportId}`);
    marbsDB.save();
    renderAdminReports();
    showToast(`Report ${reportId} ${status === 'RESOLVED' ? 'resolved' : 'dismissed'}.`);
  }
  window.adminResolveReport = reportId => updateAbuseReport(reportId, 'RESOLVED', 'Investigated and resolved by moderator');
  window.adminDismissReport = reportId => updateAbuseReport(reportId, 'DISMISSED', 'Reviewed and dismissed by moderator');

  function renderAdminAuditLogs() {
    const tbody = $('#adminAuditLogsTbody');
    if (!tbody) return;

    tbody.innerHTML = marbsDB.data.audit_logs.slice(0, 15).map(l => `
      <tr>
        <td><strong>${l.log_id}</strong></td>
        <td><span class="activity-badge" style="background: #E5E1D8; color: #1C1A17;">${l.action_type}</span></td>
        <td>${escapeHtml(l.description)}</td>
        <td style="font-size: 11px; color: var(--text-muted);">${new Date(l.timestamp).toLocaleString()}</td>
      </tr>
    `).join('');
  }
  window.renderAdminAuditLogs = renderAdminAuditLogs;

  // Helper UI Utilities
  let lastRenderedAuthState = null;

  function renderUserPill() {
    const user = marbsDB.getCurrentUser();
    const isAdmin = user && user.role === 'ADMIN';
    const isSignedIn = !!(user && user.user_id);
    // True only on the render where the session flips signed-out -> signed-in.
    const wasSignedOut = isSignedIn && lastRenderedAuthState !== 'in';
    const wasSignedIn = !isSignedIn && lastRenderedAuthState === 'in';
    lastRenderedAuthState = isSignedIn ? 'in' : 'out';
    const pill = $('#navUserBtn');
    const signOutBtn = $('#navSignOutBtn');
    const mobileAccount = $('#mobileNavAccount');
    const mobileAccountName = $('#mobileNavAccountName');
    const loginBtn = $('#openLoginModalBtn');
    const registerBtn = $('#openRegisterModalBtn');

    // 1. Show Admin Portal only on the admin side (hidden for normal users)
    $$('[data-view="admin"]').forEach(el => {
      const parentLi = el.closest('li') || el;
      parentLi.style.display = isAdmin ? '' : 'none';
    });

    // 2. In admin side, remove Verification (visible for normal users)
    $$('[data-view="verifications"]').forEach(el => {
      const parentLi = el.closest('li') || el;
      parentLi.style.display = isAdmin ? 'none' : '';
    });

    // Calculate pending moderation queue count
    const pendingReviewPostsCount = (marbsDB.data.posts || []).filter(p => p.status === 'PENDING_REVIEW').length;
    const adminNavBadge = $('#navAdminQueueBadge');
    if (adminNavBadge) {
      if (pendingReviewPostsCount > 0) {
        adminNavBadge.style.display = 'inline-block';
        adminNavBadge.textContent = pendingReviewPostsCount;
      } else {
        adminNavBadge.style.display = 'none';
      }
    }

    // Calculate pending verification answers count on user's own posts
    const verifNavBadge = $('#navVerificationsBadge');
    if (verifNavBadge) {
      if (user && user.user_id) {
        const userPosts = (marbsDB.data.posts || []).filter(p =>
          (p.user_id && p.user_id === user.user_id) ||
          (p.poster_id && p.poster_id === user.user_id) ||
          (user.user_id === 'USR-ADMIN' && (p.user_id === 'USR-ADMIN' || p.user_id === 'USR-GUEST'))
        );
        const userPostIds = new Set(userPosts.map(p => p.post_id));
        const pendingClaimsCount = (marbsDB.data.matches || []).filter(m =>
          (userPostIds.has(m.post_id) || userPostIds.has(m.lost_post_id) || userPostIds.has(m.found_post_id)) &&
          m.claimant_id !== user.user_id &&
          m.status !== 'RESOLVED' && m.status !== 'MATCH_REJECTED'
        ).length;

        if (pendingClaimsCount > 0) {
          verifNavBadge.style.display = 'inline-block';
          verifNavBadge.textContent = pendingClaimsCount;
        } else {
          verifNavBadge.style.display = 'none';
        }
      } else {
        verifNavBadge.style.display = 'none';
      }
    }

    // Calculate active meetups count for nav badge
    const navMeetupsBadge = $('#navMeetupsBadge');
    if (navMeetupsBadge) {
      if (user && user.user_id) {
        const activeCount = (marbsDB.data.meetups || []).filter(m =>
          (user.role === 'ADMIN' || m.owner_id === user.user_id || m.finder_id === user.user_id) &&
          m.status !== 'COMPLETED' && m.status !== 'CANCELLED'
        ).length;
        if (activeCount > 0) {
          navMeetupsBadge.style.display = 'inline-block';
          navMeetupsBadge.textContent = activeCount;
        } else {
          navMeetupsBadge.style.display = 'none';
        }
      } else {
        navMeetupsBadge.style.display = 'none';
      }
    }

    if (user && user.user_id) {
      if (mobileAccount) mobileAccount.style.display = 'flex';
      if (mobileAccountName) mobileAccountName.textContent = `Signed in as ${user.first_name || 'Citizen'}`;
      if (pill) {
        pill.style.display = 'flex';
        const userRel = getUserReliability(user.user_id);
        pill.innerHTML = `
          <div class="user-avatar-sm" style="position: relative;">
            ${user.avatar_url ? `<img src="${user.avatar_url}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">` : (user.first_name[0] || 'U').toUpperCase()}
            ${(user.role === 'ADMIN' && pendingReviewPostsCount > 0) ? `
              <span style="position: absolute; top: -4px; right: -4px; width: 10px; height: 10px; background: #C4433A; border: 2px solid #fff; border-radius: 50%;"></span>
            ` : ''}
          </div>
          <span class="user-name-sm">
            ${user.role === 'ADMIN' ? 'Admin Portal' : user.first_name}
            ${user.role !== 'ADMIN' ? (userRel.hasRatings
              ? `<span style="color: #C08A1E; font-size: 11px; font-weight: 800; margin-left: 4px;" title="${userRel.countLabel}">★ ${userRel.avg}</span>`
              : `<span style="color: var(--text-muted); font-size: 11px; font-weight: 700; margin-left: 4px;" title="${userRel.countLabel}">New</span>`) : ''}
            ${(user.role === 'ADMIN' && pendingReviewPostsCount > 0) ? `
              <span style="background: #C4433A; color: #fff; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 10px;">${pendingReviewPostsCount}</span>
            ` : ''}
          </span>
        `;
      }
      if (signOutBtn) signOutBtn.style.display = 'inline-flex';
      if (loginBtn) loginBtn.style.display = 'none';
      if (registerBtn) registerBtn.style.display = 'none';

      // Animate only on an actual auth change, not on every re-render.
      if (wasSignedOut) {
        animateAuthControl(pill, true);
        animateAuthControl(signOutBtn, true);
        pulseAuthConfirmed(pill);
      }

      // A signed-in citizen must never remain on the public landing page.
      // Re-routing here is what fixes "signed up on the landing page but the
      // landing hero still shows underneath the app navbar".
      if (isRouterReady && currentView === 'landing') {
        navigateToView(isAdmin ? 'admin' : 'home');
      }
    } else {
      if (mobileAccount) mobileAccount.style.display = 'none';
      if (pill) pill.style.display = 'none';
      if (signOutBtn) signOutBtn.style.display = 'none';
      if (loginBtn) loginBtn.style.display = 'inline-flex';
      if (registerBtn) registerBtn.style.display = 'inline-flex';

      if (wasSignedIn) {
        animateAuthControl(loginBtn, true);
        animateAuthControl(registerBtn, true);
      }

      // A guest must never remain on an authenticated-only surface.
      if (isRouterReady && AUTH_GATED_VIEWS.includes(currentView)) {
        navigateToView('landing');
      }
    }
    const unverifiedBanner = $('#unverifiedBanner');
    if (unverifiedBanner) {
      const needsVerification = Boolean(user && user.user_id && !isAdmin &&
        user.verification_status !== 'VERIFIED');
      unverifiedBanner.hidden = !needsVerification;
    }

    updateVerificationNavIndicator();
  }

  window.updateAuthUI = renderUserPill;

  function updateVerificationNavIndicator() {
    const user = marbsDB.getCurrentUser();
    const unread = user ? (marbsDB.data.messages || []).filter(m =>
      m.receiver_id === user.user_id && m.status !== 'READ').length : 0;
    ['#navVerificationsBadge', '#mobileVerificationsBadge'].forEach(selector => {
      const badge = $(selector);
      if (!badge) return;
      badge.style.display = unread ? 'inline-flex' : 'none';
      badge.textContent = unread;
      badge.setAttribute('aria-label', `${unread} unread verification message${unread === 1 ? '' : 's'}`);
    });
  }

  function markVerificationMessagesRead(predicate) {
    const user = marbsDB.getCurrentUser();
    if (!user) return;
    const unread = (marbsDB.data.messages || []).filter(m =>
      m.receiver_id === user.user_id && m.status !== 'READ' && predicate(m));
    if (!unread.length) return;
    unread.forEach(m => {
      m.status = 'READ';
      marbsDB.syncFieldsToFirestore('messages', m.message_id, { status: 'READ' });
    });
    marbsDB.save();
    updateVerificationNavIndicator();
  }

  function updateNotificationBadges() {
    const user = marbsDB.getCurrentUser();
    const userNotifications = marbsDB.data.notifications.filter(n => user && n.user_id === user.user_id);
    const count = userNotifications.filter(n => !n.read).length;
    updateMessagesBadge();
    const badge = $('#notifBadge');
    if (badge) {
      if (count > 0) {
        badge.style.display = 'flex';
        badge.textContent = count;
      } else {
        badge.style.display = 'none';
      }
    }

    // Also sync admin queue badge count
    const pendingReviewPostsCount = (marbsDB.data.posts || []).filter(p => p.status === 'PENDING_REVIEW').length;
    const adminNavBadge = $('#navAdminQueueBadge');
    if (adminNavBadge) {
      if (pendingReviewPostsCount > 0) {
        adminNavBadge.style.display = 'inline-block';
        adminNavBadge.textContent = pendingReviewPostsCount;
      } else {
        adminNavBadge.style.display = 'none';
      }
    }

    // Also sync verification answers badge count
    const verifNavBadge = $('#navVerificationsBadge');
    if (verifNavBadge) {
      const user = marbsDB.getCurrentUser();
      if (user && user.user_id) {
        const userPosts = (marbsDB.data.posts || []).filter(p =>
          (p.user_id && p.user_id === user.user_id) ||
          (p.poster_id && p.poster_id === user.user_id) ||
          (user.user_id === 'USR-ADMIN' && (p.user_id === 'USR-ADMIN' || p.user_id === 'USR-GUEST'))
        );
        const userPostIds = new Set(userPosts.map(p => p.post_id));
        const pendingClaimsCount = (marbsDB.data.matches || []).filter(m =>
          (userPostIds.has(m.lost_post_id) || userPostIds.has(m.found_post_id)) &&
          m.claimant_id !== user.user_id &&
          m.status !== 'RESOLVED' && m.status !== 'MATCH_REJECTED'
        ).length;

        if (pendingClaimsCount > 0) {
          verifNavBadge.style.display = 'inline-block';
          verifNavBadge.textContent = pendingClaimsCount;
        } else {
          verifNavBadge.style.display = 'none';
        }
      } else {
        verifNavBadge.style.display = 'none';
      }
    }
    updateVerificationNavIndicator();
  }

  function updateMessagesBadge() {
    const user = marbsDB.getCurrentUser();
    const unreadCount = user && user.user_id
      ? (marbsDB.data.messages || []).filter(m => m.receiver_id === user.user_id && !m.read).length
      : 0;
    ['#messagesBadge', '#mobileMessagesBadge', '#inboxUnreadHeaderBadge'].forEach(sel => {
      const el = $(sel);
      if (!el) return;
      if (unreadCount > 0) {
        el.style.display = sel === '#messagesBadge' ? 'flex' : 'inline-block';
        el.textContent = unreadCount;
      } else {
        el.style.display = 'none';
      }
    });
  }

  let activeInboxThreadKey = null;

  function getInboxThreadsForUser(user) {
    if (!user || !user.user_id) return [];
    const threadMap = new Map();
    const allMessages = (marbsDB.data.messages || []).filter(
      m => m.sender_id === user.user_id || m.receiver_id === user.user_id
    );

    const ensureThread = (postId, counterpartyId, matchId = null) => {
      if (!postId || !counterpartyId || counterpartyId === user.user_id) return null;
      const key = `${postId}::${counterpartyId}`;
      if (!threadMap.has(key)) {
        const post = (marbsDB.data.posts || []).find(p => p.post_id === postId);
        const counterparty = marbsDB.getUserById(counterpartyId);
        threadMap.set(key, {
          key,
          postId,
          counterpartyId,
          matchId,
          postTitle: post ? `${post.item_name} (${post.post_type})` : `Report #${postId}`,
          counterpartyName: counterparty ? (counterparty.name || counterparty.alias || 'Participant') : 'Participant',
          messages: [],
          unreadCount: 0,
          lastTimestamp: 0
        });
      }
      return threadMap.get(key);
    };

    allMessages.forEach(msg => {
      const counterpartyId = msg.sender_id === user.user_id ? msg.receiver_id : msg.sender_id;
      const thread = ensureThread(msg.post_id, counterpartyId, msg.match_id || null);
      if (!thread) return;
      thread.messages.push(msg);
      if (msg.receiver_id === user.user_id && !msg.read) {
        thread.unreadCount += 1;
      }
      const ts = new Date(msg.timestamp || 0).getTime();
      if (ts > thread.lastTimestamp) thread.lastTimestamp = ts;
    });

    // Also include active meetups even if no messages have been sent yet
    (marbsDB.data.meetups || []).forEach(mt => {
      if (mt.owner_id !== user.user_id && mt.finder_id !== user.user_id) return;
      const counterpartyId = mt.owner_id === user.user_id ? mt.finder_id : mt.owner_id;
      const postId = mt.lost_post_id || mt.found_post_id;
      const thread = ensureThread(postId, counterpartyId, mt.match_id || null);
      if (thread && !thread.lastTimestamp) {
        thread.lastTimestamp = new Date(mt.created_at || 0).getTime();
      }
    });

    return Array.from(threadMap.values()).sort((a, b) => b.lastTimestamp - a.lastTimestamp);
  }

  function openUnifiedInboxModal(preselectPostId = null, preselectCounterpartyId = null) {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      showToast('Please sign in to view your messages.', 'warning');
      return;
    }
    const modal = $('#unifiedInboxModal');
    if (!modal) return;
    modal.classList.add('active');

    const threads = getInboxThreadsForUser(user);
    if (preselectPostId && preselectCounterpartyId) {
      activeInboxThreadKey = `${preselectPostId}::${preselectCounterpartyId}`;
    } else if (!activeInboxThreadKey || !threads.some(t => t.key === activeInboxThreadKey)) {
      activeInboxThreadKey = threads.length > 0 ? threads[0].key : null;
    }

    renderUnifiedInbox(true);
  }

  function renderUnifiedInbox(scrollBottom = true) {
    const modal = $('#unifiedInboxModal');
    if (!modal || !modal.classList.contains('active')) return;
    const user = marbsDB.getCurrentUser();
    if (!user) return;

    const threads = getInboxThreadsForUser(user);
    const listEl = $('#inboxThreadList');
    const bodyEl = $('#unifiedInboxBody');
    const backBtn = $('#inboxMobileBackBtn');

    if (listEl) {
      if (threads.length === 0) {
        listEl.innerHTML = `
          <div class="inbox-empty-state">
            <strong>No conversations yet</strong>
            <p style="font-size: 12px; margin-top: 6px;">When you coordinate a lost or found item with an owner or finder, your messages will appear here.</p>
          </div>
        `;
      } else {
        listEl.innerHTML = threads.map(t => {
          const lastMsg = t.messages[t.messages.length - 1];
          const preview = lastMsg ? escapeHtml(lastMsg.message) : 'Meetup scheduled — say hello!';
          const timeStr = t.lastTimestamp ? new Date(t.lastTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
          const isActive = t.key === activeInboxThreadKey;
          return `
            <button type="button" class="inbox-thread-item ${isActive ? 'active' : ''}" data-thread-key="${escapeHtml(t.key)}">
              <div class="inbox-thread-top">
                <span class="inbox-thread-name">${escapeHtml(t.counterpartyName)}</span>
                <span class="inbox-thread-time">${timeStr}</span>
              </div>
              <div class="inbox-thread-post">${escapeHtml(t.postTitle)}</div>
              <div class="inbox-thread-bottom">
                <span class="inbox-thread-preview">${preview}</span>
                ${t.unreadCount > 0 ? `<span class="inbox-thread-unread">${t.unreadCount}</span>` : ''}
              </div>
            </button>
          `;
        }).join('');

        listEl.querySelectorAll('[data-thread-key]').forEach(btn => {
          btn.addEventListener('click', () => {
            activeInboxThreadKey = btn.dataset.threadKey;
            if (bodyEl) bodyEl.classList.add('thread-selected');
            if (backBtn && window.innerWidth <= 768) backBtn.style.display = 'inline-flex';
            renderUnifiedInbox(true);
          });
        });
      }
    }

    const activeThread = threads.find(t => t.key === activeInboxThreadKey) || null;
    const headerEl = $('#inboxChatHeader');
    const composerEl = $('#inboxComposer');
    const messagesEl = $('#inboxMessagesContainer');

    if (!activeThread) {
      if (headerEl) headerEl.style.display = 'none';
      if (composerEl) composerEl.style.display = 'none';
      if (messagesEl) {
        messagesEl.innerHTML = `<div class="inbox-empty-state">${threads.length ? 'Select a conversation to start messaging.' : 'No active conversations.'}</div>`;
      }
      return;
    }

    if (headerEl) headerEl.style.display = 'flex';
    if (composerEl) composerEl.style.display = 'flex';
    if ($('#inboxCounterpartyName')) $('#inboxCounterpartyName').textContent = activeThread.counterpartyName;
    if ($('#inboxPostTitle')) $('#inboxPostTitle').textContent = activeThread.postTitle;

    // Mark unread messages in this thread as read
    const hadUnread = activeThread.messages.some(m => m.receiver_id === user.user_id && !m.read);
    if (hadUnread) {
      markVerificationMessagesRead(m => m.post_id === activeThread.postId && m.sender_id === activeThread.counterpartyId);
      updateMessagesBadge();
    }

    if (messagesEl) {
      const sorted = [...activeThread.messages].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      if (sorted.length === 0) {
        messagesEl.innerHTML = `<div class="inbox-empty-state">No messages yet. Send a message below to coordinate your safe pickup.</div>`;
      } else {
        messagesEl.innerHTML = sorted.map(msg => {
          const isMine = msg.sender_id === user.user_id;
          const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return `
            <div class="messenger-bubble ${isMine ? 'mine' : 'other'}">
              <div>${escapeHtml(msg.message)}</div>
              <div class="messenger-bubble-time">${msg._syncPending ? 'Not sent yet' : `${timeStr}${isMine ? ' · Sent' : ''}`}</div>
            </div>
          `;
        }).join('');
        if (scrollBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    }
  }

  async function handleSendInboxMessage() {
    const input = $('#inboxMessageInput');
    const sendBtn = $('#inboxSendBtn');
    const user = marbsDB.getCurrentUser();
    if (!input || !user || !activeInboxThreadKey) return;
    const text = input.value.trim();
    if (!text) return;

    const threads = getInboxThreadsForUser(user);
    const thread = threads.find(t => t.key === activeInboxThreadKey);
    if (!thread) return;

    if (sendBtn) sendBtn.disabled = true;
    input.value = '';
    try {
      const msg = marbsDB.addMessage(thread.postId, user.user_id, thread.counterpartyId, text, thread.matchId);
      renderUnifiedInbox(true);
      if (typeof marbsDB.syncRecordToFirestore === 'function') {
        const ok = await marbsDB.syncRecordToFirestore('messages', msg);
        if (!ok) {
          msg._syncPending = true;
          renderUnifiedInbox(false);
          showToast('Message saved locally; will sync when online.', 'warning');
        }
      }
    } catch (err) {
      console.error('Failed to send inbox message:', err);
      showToast('Could not send message. Please try again.', 'error');
    } finally {
      if (sendBtn) sendBtn.disabled = false;
      input.focus();
    }
  }

  function setupUnifiedInbox() {
    $('#unifiedInboxClose')?.addEventListener('click', () => {
      $('#unifiedInboxModal')?.classList.remove('active');
    });
    $('#inboxMobileBackBtn')?.addEventListener('click', () => {
      $('#unifiedInboxBody')?.classList.remove('thread-selected');
      const backBtn = $('#inboxMobileBackBtn');
      if (backBtn) backBtn.style.display = 'none';
    });
    $('#inboxSendBtn')?.addEventListener('click', handleSendInboxMessage);
    $('#inboxMessageInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendInboxMessage();
      }
    });
    $('#inboxOpenContextBtn')?.addEventListener('click', () => {
      const user = marbsDB.getCurrentUser();
      const thread = getInboxThreadsForUser(user).find(t => t.key === activeInboxThreadKey);
      if (!thread) return;
      $('#unifiedInboxModal')?.classList.remove('active');
      window.openMessengerForPost(thread.postId, thread.counterpartyId, thread.matchId);
    });
  }

  function openNotificationsModal() {
    const user = marbsDB.getCurrentUser();
    const userNotifications = marbsDB.data.notifications.filter(n => user && n.user_id === user.user_id)
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    const list = $('#notifModalList');
    if (list) {
      list.innerHTML = userNotifications.length ? userNotifications.map(n => `
        <div style="padding: 12px; border-radius: var(--radius-sm); background: ${n.read ? 'var(--surface)' : 'var(--primary-light)'}; border: 1px solid var(--border); margin-bottom: 8px;">
          <div style="font-size: 13px; font-weight: 700; color: var(--text-main);">${escapeHtml(n.title)}</div>
          <p style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(n.body)}</p>
          <div style="font-size: 10px; color: var(--text-subtle); margin-top: 4px;">${new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      `).join('') : '<p style="padding:20px;text-align:center;color:var(--text-muted);">You’re all caught up. New updates will appear here.</p>';
    }

    userNotifications.forEach(n => {
      n.read = true;
      marbsDB.syncFieldsToFirestore('notifications', n.notification_id, { read: true });
    });
    marbsDB.save();
    updateNotificationBadges();

    $('#notificationsModal').classList.add('active');
  }

  function showToast(msg) {
    let toast = document.getElementById('marbsToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'marbsToast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.setAttribute('aria-atomic', 'true');
      toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        background: #0B0B0B;
        color: #fff;
        padding: 12px 20px;
        border-radius: var(--radius-full);
        font-size: 13px;
        font-weight: 600;
        box-shadow: var(--shadow-lg);
        z-index: 9999;
        transition: opacity 0.3s ease, transform 0.3s ease;
        display: flex;
        align-items: center;
        gap: 8px;
        border: 1px solid rgba(246, 184, 25, 0.4);
      `;
      document.body.appendChild(toast);
    }

    toast.textContent = msg;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';

    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
    }, 3500);
  }

  function showNotificationModal({ title, message, btnText, onAction }) {
    $('#genericNoticeTitle').textContent = title;
    // Messages are authored by the app and may contain <strong> or <br>.
    // Escape everything first, then restore only those harmless tags so an
    // email address or user-supplied value can never inject markup.
    const safeMessage = escapeHtml(String(message || ''))
      .replace(/&lt;(\/?)(strong|b|em|i|br)&gt;/gi, '<$1$2>');
    $('#genericNoticeMessage').innerHTML = safeMessage;
    const actionBtn = $('#genericNoticeActionBtn');
    actionBtn.textContent = btnText || 'Okay';

    const handler = () => {
      $('#genericNoticeModal').classList.remove('active');
      actionBtn.removeEventListener('click', handler);
      if (onAction) onAction();
    };
    actionBtn.addEventListener('click', handler);

    $('#genericNoticeModal').classList.add('active');
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Expose global helpers to window for HTML onclick bindings
  window.$ = $;
  window.$$ = $$;
  window.showToast = showToast;
  window.showNotificationModal = showNotificationModal;
  window.renderUserPill = renderUserPill;
  window.renderFeed = renderFeed;
  window.renderUserDashboard = renderUserDashboard;
  window.renderRecentActivity = renderRecentActivity;
  window.updateNotificationBadges = updateNotificationBadges;
  window.renderMessengerThreadsList = renderMessengerThreadsList;
  window.setPostsLoading = function(loading) {
    isPostsLoading = !!loading;
    renderFeed();
  };
  window.closeModal = function(modalId) {
    const el = typeof modalId === 'string' ? document.getElementById(modalId) : modalId;
    if (el) el.classList.remove('active');
  };
  window.navigateToView = navigateToView;
  window.openWalletModal = openWalletModal;
  window.openScamReportModal = openScamReportModal;
  window.openNotificationsModal = openNotificationsModal;
  window.openLoginModal = openLoginModal;
  window.openRegisterModal = openRegisterModal;
  window.openOwnershipClaimModal = openOwnershipClaimModal;
  window.openChatModal = openChatModal;

  // Reviewer for Private Verification Answers submitted for post owner's items
  function openVerificationsModal(filterPostId = 'ALL') {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      openLoginModal();
      showToast('Please log in to view verification answers.');
      return;
    }

    const modal = $('#postVerificationsModal');
    if (!modal) return;

    // Get user's own posts
    const userPosts = (marbsDB.data.posts || []).filter(p =>
      (p.user_id && p.user_id === user.user_id) ||
      (p.poster_id && p.poster_id === user.user_id) ||
      (user.role === 'ADMIN') ||
      (user.user_id === 'USR-ADMIN' && (p.user_id === 'USR-ADMIN' || p.user_id === 'USR-GUEST'))
    );

    const userPostIds = new Set(userPosts.map(p => p.post_id));

    // Populate post dropdown filter
    const select = $('#postVerificationsFilterSelect');
    if (select) {
      select.innerHTML = `<option value="ALL">All My Posts (${userPosts.length})</option>` +
        userPosts.map(p => `<option value="${p.post_id}" ${p.post_id === filterPostId ? 'selected' : ''}>${escapeHtml(p.item_name)} (${p.post_type})</option>`).join('');

      select.onchange = (e) => {
        renderVerificationAnswersList(e.target.value);
      };
    }

    renderVerificationAnswersList(filterPostId);
    switchVerifModalTab('answers');
    modal.classList.add('active');
  }

  function renderVerificationAnswersList(targetPostId = 'ALL') {
    const user = marbsDB.getCurrentUser();
    if (!user) return;

    const list = $('#postVerificationsList');
    const countLabel = $('#postVerificationsCountLabel');
    if (!list) return;

    // Find all matches/claims where this post is owned by current user (or all if admin)
    const userPosts = (marbsDB.data.posts || []).filter(p =>
      (p.user_id && p.user_id === user.user_id) ||
      (p.poster_id && p.poster_id === user.user_id) ||
      (user.role === 'ADMIN') ||
      (user.user_id === 'USR-ADMIN' && (p.user_id === 'USR-ADMIN' || p.user_id === 'USR-GUEST'))
    );
    const userPostIds = new Set(userPosts.map(p => p.post_id));

    // Repair legacy submissions that used placeholder lost/found IDs and therefore
    // cannot be joined to the poster's real post. The private system message
    // created with the claim retains both the claimant and the real post ID.
    (marbsDB.data.matches || []).forEach(match => {
      if (match.post_id || !match.claimant_id) return;
      const candidates = (marbsDB.data.messages || []).filter(message =>
        message.sender_id === match.claimant_id && message.post_id &&
        (userPostIds.has(message.post_id) || user.role === 'ADMIN') &&
        /^\[System Notice\]/.test(message.message || '') &&
        /submitted|reported/i.test(message.message || '')
      ).sort((a, b) => Math.abs(new Date(a.timestamp) - new Date(match.created_at)) - Math.abs(new Date(b.timestamp) - new Date(match.created_at)));
      const candidate = candidates[0];
      if (!candidate || Math.abs(new Date(candidate.timestamp) - new Date(match.created_at)) > 10 * 60 * 1000) return;
      match.post_id = candidate.post_id;
      match[candidate.message?.includes('ownership claim') ? 'found_post_id' : 'lost_post_id'] = candidate.post_id;
      marbsDB.syncRecordToFirestore('matches', match);
    });

    let relevantMatches = (marbsDB.data.matches || []).filter(m => {
      // Must pertain to one of user's posts
      const isRelated = userPostIds.has(m.post_id) || userPostIds.has(m.lost_post_id) || userPostIds.has(m.found_post_id);
      // And submitted by someone else (or if admin, show all)
      return isRelated && (user.role === 'ADMIN' || m.claimant_id !== user.user_id);
    });

    if (targetPostId && targetPostId !== 'ALL') {
      relevantMatches = relevantMatches.filter(m => (m.post_id || m.lost_post_id || m.found_post_id) === targetPostId || m.lost_post_id === targetPostId || m.found_post_id === targetPostId);
    }

    if (countLabel) {
      countLabel.textContent = `Received Answers (${relevantMatches.length} response${relevantMatches.length === 1 ? '' : 's'})`;
    }

    if (relevantMatches.length === 0) {
      list.innerHTML = `
        <div style="text-align: center; padding: 36px 20px; background: var(--surface); border: 1px dashed var(--border); border-radius: var(--radius-md);">
          <strong style="color: var(--text-main); font-size: 14px;">No Private Verification Answers Yet</strong>
          <p style="font-size: 12px; color: var(--text-muted); margin-top: 4px; max-width: 400px; margin-left: auto; margin-right: auto;">
            When another citizen submits answers to verify ownership or reports finding your item, their private answers will appear securely here for your review.
          </p>
        </div>
      `;
      return;
    }

    list.innerHTML = relevantMatches.map(m => {
      // Find matching post
      const post = (marbsDB.data.posts || []).find(p => p.post_id === m.post_id) ||
        (marbsDB.data.posts || []).find(p => p.post_id === m.lost_post_id || p.post_id === m.found_post_id) || {
        item_name: 'Lost / Found Item',
        post_type: 'POST',
        image: 'assets/images.jpg',
        general_location: 'Koronadal'
      };

      const claimant = (marbsDB.data.users || []).find(u => u.user_id === m.claimant_id) || {
        first_name: 'Citizen',
        public_alias: 'Citizen Claimant',
        verification_status: 'VERIFIED'
      };

      const qna = m.qna_responses || {};
      const statusLabels = {
        VERIFICATION_IN_PROGRESS: 'Waiting for owner review',
        MORE_INFO_REQUESTED: 'More details requested',
        MORE_INFO_RECEIVED: 'Reply received · owner review',
        MATCH_CONFIRMED: 'Claim accepted · schedule return',
        RETURN_SCHEDULED: 'Safe meetup scheduled',
        MATCH_REJECTED: 'Claim declined'
      };
      const statusColor = ['MATCH_CONFIRMED', 'RETURN_SCHEDULED'].includes(m.status) ? '#2F8A53' :
                          m.status === 'MATCH_REJECTED' ? '#C4433A' :
                          m.status === 'MORE_INFO_REQUESTED' ? '#9a6a0a' : '#5A5245';
      const isClosedClaim = ['MATCH_REJECTED', 'CANCELLED', 'COMPLETED', 'RETURN_SCHEDULED'].includes(m.status);

      return `
        <div class="card" style="border: 1px solid var(--border); border-radius: var(--radius-md); padding: 16px; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
          <!-- Top info bar -->
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; flex-wrap: wrap;">
            <div style="display: flex; gap: 12px; align-items: center;">
              <img src="${post.image || 'assets/images.jpg'}" style="width: 46px; height: 46px; border-radius: 8px; object-fit: cover; border: 1px solid var(--border);" onerror="this.src='assets/images.jpg'">
              <div>
                <span class="post-badge ${post.post_type === 'LOST' ? 'badge-lost' : 'badge-found'}" style="font-size: 10px; padding: 2px 6px;">${post.post_type || 'POST'}</span>
                <strong style="display: block; font-size: 14px; margin-top: 2px; color: var(--text-main);">${escapeHtml(post.item_name)}</strong>
                <span style="font-size: 11px; color: var(--text-muted);">${escapeHtml(post.general_location || 'Koronadal')}</span>
              </div>
            </div>
            <div style="text-align: right;">
              <span style="background: ${statusColor}15; color: ${statusColor}; font-weight: 800; font-size: 11px; padding: 3px 8px; border-radius: 12px; display: inline-block;">
                ${statusLabels[m.status] || 'Waiting for owner review'}
              </span>
              <div style="font-size: 11px; color: var(--text-subtle); margin-top: 4px;">
                ${m.created_at ? new Date(m.created_at).toLocaleDateString() : 'Recent'}
              </div>
            </div>
          </div>

          <!-- Claimant Badge -->
          <div style="background: #FBFAF7; border: 1px solid #E5E1D8; border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; font-size: 12px;">
            <div>
              <span style="color: var(--text-muted);">Submitted by:</span>
              <strong style="color: var(--text-main); margin-left: 4px;">${escapeHtml(getPublicAlias(claimant))}</strong>
              ${claimant.verification_status === 'VERIFIED' ? `
                <span style="background: #E3EFE6; color: #186A3A; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 10px; margin-left: 4px;">ID VERIFIED</span>
              ` : ''}
            </div>
            <div style="font-size: 11px; color: #5A5245; font-weight: 600; text-align: right; max-width: 190px;">
              Review the private answers carefully before deciding.
            </div>
          </div>

          <!-- Verification Answer Toggle Button -->
          <button type="button" class="verif-toggle-btn" id="toggleVerifBtn_${m.match_id}" onclick="window.toggleVerificationAnswers('${m.match_id}')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
            <span>View Verification Answers</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-left: auto;"><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          <!-- Private Q&A Answers Grid (Hidden by Default) -->
          <div class="verif-answers-hidden-body" id="verifAnswersBody_${m.match_id}">
            <div style="background: #fafafa; border: 1px solid #F4F1EA; border-radius: 8px; padding: 12px; font-size: 12px; display: flex; flex-direction: column; gap: 8px; margin-top: 8px;">
              <div style="font-weight: 800; color: #1e3a8a; font-size: 12px; display: flex; align-items: center; gap: 5px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                Submitted Verification Answers:
              </div>
              
              <div style="display: grid; grid-template-columns: 1fr; gap: 8px;">
                <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                  <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">1. Location:</div>
                  <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.location_lost || 'Not provided')}</div>
                </div>

                <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                  <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">2. Approximate Time:</div>
                  <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.approx_time || 'Not provided')}</div>
                </div>

                <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                  <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">3. Color & Markings:</div>
                  <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.color || 'Not provided')}</div>
                </div>

                ${qna.identifying_marks ? `
                  <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                    <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">4. Distinct Identifying Marks:</div>
                    <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.identifying_marks)}</div>
                  </div>
                ` : ''}

                ${qna.accessories ? `
                  <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                    <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">5. Attached Accessories / Charms:</div>
                    <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.accessories)}</div>
                  </div>
                ` : ''}

                ${qna.inside_contents ? `
                  <div style="background: #fff; padding: 8px 10px; border-radius: 6px; border: 1px solid #E5E1D8;">
                    <div style="color: var(--text-muted); font-size: 11px; font-weight: 600;">6. Inside Contents (if bag/wallet):</div>
                    <div style="color: var(--text-main); font-weight: 600; margin-top: 2px;">${escapeHtml(qna.inside_contents)}</div>
                  </div>
                ` : ''}

                <div style="background: #fefce8; padding: 8px 10px; border-radius: 6px; border: 1px solid #fef08a;">
                  <div style="color: #854d0e; font-size: 11px; font-weight: 700;">★ Secret Proof / Unique Characteristic:</div>
                  <div style="color: #713f12; font-weight: 700; margin-top: 2px;">${escapeHtml(qna.private_proof || 'Not provided')}</div>
                </div>

                ${(qna.proof_photo_url || m.proof_photo_url) ? `
                  <div style="background: #EDF5EF; padding: 10px 12px; border-radius: 6px; border: 1px solid #DCEBE0; margin-top: 4px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                      <span style="color: #155630; font-size: 11px; font-weight: 700; display: flex; align-items: center; gap: 5px;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                        Captured Photo Proof:
                      </span>
                      <span style="background: #E3EFE6; color: #186A3A; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 10px;">
                        ${qna.camera_verification_status === 'GALLERY_UPLOAD' ? 'UPLOADED PHOTO' : 'LIVE CAMERA VERIFIED'}
                      </span>
                    </div>
                    <div style="display: flex; gap: 12px; align-items: center;">
                      <img src="${qna.proof_photo_url || m.proof_photo_url}" alt="Verification Proof" style="width: 90px; height: 90px; object-fit: cover; border-radius: 6px; border: 1px solid #86efac; cursor: pointer; transition: transform 0.15s ease;" onclick="window.openImageZoomModal('${qna.proof_photo_url || m.proof_photo_url}')" title="Click to inspect full photo" onmouseover="this.style.transform='scale(1.03)'" onmouseout="this.style.transform='scale(1)'">
                      <div style="font-size: 11px; color: #155630; line-height: 1.5;">
                        <div style="font-weight: 600;">Authentic photo proof submitted by claimant</div>
                        ${qna.proof_photo_hash ? `<div style="font-family: monospace; font-size: 10px; color: #186A3A; margin-top: 3px; word-break: break-all;">Hash: ${escapeHtml(qna.proof_photo_hash)}</div>` : ''}
                        <div style="margin-top: 6px;">
                          <button type="button" class="btn btn-outline" style="font-size: 10px; padding: 3px 8px; color: #186A3A; border-color: #86efac; background: #fff;" onclick="window.openImageZoomModal('${qna.proof_photo_url || m.proof_photo_url}')">
                            Inspect Full Photo
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ` : ''}
              </div>
            </div>
          </div>

          <!-- Action Buttons -->
          <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" style="font-size: 11px; padding: 6px 12px;" onclick="window.openMessengerForPost('${post.post_id}', '${m.claimant_id}', '${m.match_id}')">
              Message
            </button>
            ${['VERIFICATION_IN_PROGRESS', 'MORE_INFO_RECEIVED'].includes(m.status) ? `
              <button type="button" class="btn btn-outline" style="font-size: 11px; padding: 6px 12px;" onclick="window.requestVerificationDetails('${m.match_id}')">
                Request more details
              </button>
            ` : ''}
            ${m.status === 'MATCH_CONFIRMED' ? `
              <button type="button" class="btn btn-primary" style="font-size: 11px; padding: 6px 14px;" onclick="window.openMeetupScheduler('${m.match_id}', '${post.post_id}')">
                Schedule safe return
              </button>
            ` : !isClosedClaim ? `
              <button type="button" class="btn btn-outline" style="font-size: 11px; padding: 6px 12px; color: #C4433A; border-color: #E8BDB8;" onclick="window.rejectVerificationMatch('${m.match_id}')">
                Decline claim
              </button>
              <button type="button" class="btn btn-primary" style="font-size: 11px; padding: 6px 14px;" onclick="window.acceptVerificationMatch('${m.match_id}', '${post.post_id}')">
                Accept claim
              </button>
            ` : `<span class="activity-badge" style="background: ${statusColor}18; color: ${statusColor};">${statusLabels[m.status] || m.status}</span>`}
          </div>
        </div>
      `;
    }).join('');
  }

  window.openImageZoomModal = function (src) {
    const modal = document.getElementById('imageZoomModal');
    const img = document.getElementById('imageZoomModalImg');
    if (!modal || !img || !src) return;
    img.src = src;
    modal.classList.add('active');
  };

  window.openVerificationsModal = openVerificationsModal;
  window.openPostVerificationAnswers = function (postId) {
    openVerificationsModal(postId);
  };

  window.openMeetupScheduler = function(matchId, postId) {
    const user = marbsDB.getCurrentUser();
    const match = (marbsDB.data.matches || []).find(record => record.match_id === matchId);
    const post = (marbsDB.data.posts || []).find(record => record.post_id === postId);
    if (!user || !match || !post || post.user_id !== user.user_id || match.status !== 'MATCH_CONFIRMED') {
      showToast('Only the post owner can schedule the accepted return.');
      return;
    }
    if (pendingMeetupRecord?._syncPending && pendingMeetupRecord.match_id !== matchId) {
      showToast('Retry syncing your pending meetup before arranging another one.');
      return;
    }
    window._activeSchedulingMatchId = matchId;
    window._activeSchedulingPostId = postId;
    window._activeSchedulingClaimantId = match.claimant_id;
    activeReschedulingMeetupId = null;
    const form = $('#meetupScheduleForm');
    form?.reset();
    if (pendingMeetupRecord?.match_id === matchId) {
      $('#meetupSafePlaceSelect').value = pendingMeetupRecord.place_id;
      $('#meetupDate').value = pendingMeetupRecord.date;
      $('#meetupTime').value = pendingMeetupRecord.time;
    }
    $('#meetupDate').min = localDateInputValue();
    $('#meetupModalTitle').textContent = 'Arrange Return at Safe Pickup Place';
    const submitButton = $('#meetupScheduleForm button[type="submit"]');
    if (submitButton) {
      submitButton.textContent = 'Confirm Safe Meetup Schedule';
      submitButton.dataset.idleLabel = 'Confirm Safe Meetup Schedule';
    }
    $('#meetupSafePlaceSelect').dispatchEvent(new Event('change'));
    $('#meetupDate').dispatchEvent(new Event('change'));
    $('#meetupModal').classList.add('active');
  };

  window.rescheduleMeetup = function(meetupId) {
    const user = marbsDB.getCurrentUser();
    const meetup = (marbsDB.data.meetups || []).find(record => record.meetup_id === meetupId);
    const match = (marbsDB.data.matches || []).find(record => record.match_id === meetup?.match_id);
    if (!user || !meetup || meetup.status !== 'CONFIRMED' || meetup.owner_confirmed_return || meetup.finder_confirmed_return ||
        ![meetup.owner_id, meetup.finder_id].includes(user.user_id)) {
      showToast('This meetup can no longer be rescheduled.');
      return;
    }
    activeReschedulingMeetupId = meetup.meetup_id;
    window._activeSchedulingMatchId = meetup.match_id;
    window._activeSchedulingPostId = meetup.post_id;
    window._activeSchedulingClaimantId = match?.claimant_id || '';
    $('#meetupSafePlaceSelect').value = meetup.place_id;
    $('#meetupDate').value = meetup.date;
    $('#meetupTime').value = meetup.time;
    $('#meetupDate').min = localDateInputValue();
    $('#meetupModalTitle').textContent = 'Reschedule safe meetup';
    const submitButton = $('#meetupScheduleForm button[type="submit"]');
    if (submitButton) {
      submitButton.textContent = 'Save new meetup time';
      submitButton.dataset.idleLabel = 'Save new meetup time';
    }
    $('#meetupSafePlaceSelect').dispatchEvent(new Event('change'));
    $('#meetupDate').dispatchEvent(new Event('change'));
    $('#meetupModal').classList.add('active');
  };

  async function syncMeetupMatchState(meetup) {
    const match = (marbsDB.data.matches || []).find(record => record.match_id === meetup?.match_id);
    if (!match) return false;
    const nextStatus = meetup.status === 'CANCELLED' ? 'MATCH_CONFIRMED' : 'RETURN_SCHEDULED';
    if (meetup.status === 'CANCELLED' && match.status !== 'RETURN_SCHEDULED') return true;
    const previousStatus = match.status;
    match.status = nextStatus;
    const synced = await marbsDB.syncRecordToFirestore('matches', match);
    if (window.firestoreDb && !synced) {
      match.status = previousStatus;
      marbsDB.save();
      return false;
    }
    return true;
  }

  window.cancelScheduledMeetup = async function(meetupId) {
    const user = marbsDB.getCurrentUser();
    const meetup = (marbsDB.data.meetups || []).find(record => record.meetup_id === meetupId);
    if (!user || !meetup || meetup.status !== 'CONFIRMED' || meetup.owner_confirmed_return || meetup.finder_confirmed_return ||
        ![meetup.owner_id, meetup.finder_id].includes(user.user_id)) {
      showToast('This meetup can no longer be cancelled.');
      return;
    }
    if (!window.confirm('Cancel this safe meetup? The other participant will be notified.')) return;
    meetup.status = 'CANCELLED';
    meetup.cancelled_by = user.user_id;
    meetup.cancelled_at = new Date().toISOString();
    meetup._syncPending = true;
    meetup._noticeSent = false;
    marbsDB.save();
    const cloudRecord = { ...meetup };
    delete cloudRecord._syncPending;
    delete cloudRecord._noticeSent;
    delete cloudRecord._wasReschedule;
    const saved = await marbsDB.syncRecordToFirestore('meetups', cloudRecord);
    if (window.firestoreDb && !saved) {
      showToast('Cancellation is saved here but could not sync. It will appear as pending; retry when connected.');
      renderMeetupsView();
      return;
    }
    delete meetup._syncPending;
    const matchSynced = await syncMeetupMatchState(meetup);
    if (window.firestoreDb && !matchSynced) {
      meetup._syncPending = true;
      meetup._matchSyncPending = true;
      marbsDB.save();
      showToast('The cancellation is saved, but the claim status has not synced yet. Retry it from Meetup History.');
      renderMeetupsView();
      return;
    }
    const otherId = user.user_id === meetup.owner_id ? meetup.finder_id : meetup.owner_id;
    marbsDB.addNotification(otherId, 'Safe meetup cancelled', `The meetup for ${meetup.date} at ${meetup.place_name} was cancelled. Please arrange another time in Messages.`, 'MEETUP');
    meetup._noticeSent = true;
    marbsDB.save();
    showToast('Meetup cancelled. The other person has been notified.');
    renderUserDashboard();
    renderMeetupsView();
    updateNotificationBadges();
  };

  window.retryMeetupSync = async function(meetupId) {
    const meetup = (marbsDB.data.meetups || []).find(record => record.meetup_id === meetupId && record._syncPending);
    if (!meetup) return;
    const cloudRecord = { ...meetup };
    delete cloudRecord._syncPending;
    delete cloudRecord._noticeSent;
    delete cloudRecord._wasReschedule;
    const saved = await marbsDB.syncRecordToFirestore('meetups', cloudRecord);
    if (!saved) {
      showToast('Still unable to sync. Check your connection and retry.');
      return;
    }
    delete meetup._syncPending;
    const user = marbsDB.getCurrentUser();
    const matchSynced = await syncMeetupMatchState(meetup);
    if (window.firestoreDb && !matchSynced) {
      meetup._syncPending = true;
      meetup._matchSyncPending = true;
      marbsDB.save();
      showToast('The meetup saved, but its claim status is still waiting to sync. Retry once connected.');
      renderMeetupsView();
      return;
    }
    delete meetup._matchSyncPending;
    if (pendingMeetupRecord?.meetup_id === meetup.meetup_id) pendingMeetupRecord = null;
    if (!meetup._noticeSent && user) {
      const otherId = user.user_id === meetup.owner_id ? meetup.finder_id : meetup.owner_id;
      const cancelled = meetup.status === 'CANCELLED';
      const rescheduled = meetup._wasReschedule === true;
      marbsDB.addNotification(otherId,
        cancelled ? 'Safe meetup cancelled' : rescheduled ? 'Safe meetup updated' : 'Safe meetup scheduled',
        cancelled ? `The meetup for ${meetup.date} at ${meetup.place_name} was cancelled. Please arrange another time in Messages.` : `${meetup.place_name} on ${meetup.date} at ${meetup.time}.`,
        'MEETUP'
      );
      meetup._noticeSent = true;
    }
    marbsDB.save();
    showToast('Meetup changes synced successfully.');
    renderUserDashboard();
    renderMeetupsView();
    updateNotificationBadges();
  };

  window.acceptVerificationMatch = async function (matchId, postId) {
    const user = marbsDB.getCurrentUser();
    const match = (marbsDB.data.matches || []).find(m => m.match_id === matchId);
    const post = (marbsDB.data.posts || []).find(record => record.post_id === postId);
    if (!user || !match || !post || post.user_id !== user.user_id || match.status === 'MATCH_REJECTED') {
      showToast('Only the post owner can accept this claim.');
      return;
    }
    if (match.status === 'MATCH_CONFIRMED') {
      window.openMeetupScheduler(matchId, postId);
      return;
    }
    if (!['VERIFICATION_IN_PROGRESS', 'MORE_INFO_REQUESTED', 'MORE_INFO_RECEIVED'].includes(match.status)) return;

    const previousStatus = match.status;
    match.status = 'MATCH_CONFIRMED';
    marbsDB.save();
    const saved = await marbsDB.syncRecordToFirestore('matches', match);
    if (window.firestoreDb && !saved) {
      match.status = previousStatus;
      marbsDB.save();
      showToast('The claim could not be accepted yet. Check your connection and try again.');
      renderVerificationAnswersList($('#postVerificationsFilterSelect')?.value || 'ALL');
      return;
    }
    marbsDB.logAudit('MATCH_CONFIRMED', `Post owner confirmed match ${matchId}`);
    marbsDB.addNotification(match.claimant_id, 'Claim accepted', 'The post owner accepted your claim. You can now coordinate a safe return.', 'CLAIM');

    $('#postVerificationsModal').classList.remove('active');
    window.openMeetupScheduler(matchId, postId);
    showToast('Match accepted! Select an official Safe Pickup Place to schedule the return.');
    renderUserDashboard();
    updateNotificationBadges();
  };

  window.rejectVerificationMatch = async function (matchId) {
    if (!confirm('Are you sure the submitted answers do not match your item? This will decline the claim.')) return;
    const user = marbsDB.getCurrentUser();
    const match = (marbsDB.data.matches || []).find(m => m.match_id === matchId);
    const post = (marbsDB.data.posts || []).find(record => record.post_id === (match?.post_id || match?.lost_post_id || match?.found_post_id));
    if (!user || !match || !post || post.user_id !== user.user_id ||
        !['VERIFICATION_IN_PROGRESS', 'MORE_INFO_REQUESTED', 'MORE_INFO_RECEIVED'].includes(match.status)) {
      showToast('Only the post owner can decline an active claim.');
      return;
    }

    const previousStatus = match.status;
    match.status = 'MATCH_REJECTED';
    marbsDB.save();
    const saved = await marbsDB.syncRecordToFirestore('matches', match);
    if (window.firestoreDb && !saved) {
      match.status = previousStatus;
      marbsDB.save();
      showToast('The claim could not be declined yet. Check your connection and try again.');
      renderVerificationAnswersList($('#postVerificationsFilterSelect')?.value || 'ALL');
      return;
    }
    marbsDB.logAudit('MATCH_REJECTED', `Post owner declined claim ${matchId}`);
    marbsDB.addNotification(match.claimant_id, 'Claim update', 'The post owner could not verify this claim. Contact support if you think this was a mistake.', 'CLAIM');

    showToast('Claim was declined.');
    renderVerificationAnswersList($('#postVerificationsFilterSelect')?.value || 'ALL');
    updateNotificationBadges();
  };

  window.retryPendingPostSync = async function(postId) {
    const user = marbsDB.getCurrentUser();
    const post = (marbsDB.data.posts || []).find(record => record.post_id === postId && record._syncPending);
    if (!user || !post || post.user_id !== user.user_id || !window.firestoreDb) {
      showToast('This report is not waiting for a sync retry.');
      return;
    }
    const cloudPost = { ...post };
    delete cloudPost._syncPending;
    delete cloudPost._submissionLogged;
    delete cloudPost._syncNotified;
    const synced = await marbsDB.syncPostToFirestore(cloudPost);
    if (!synced) {
      showToast('Report still could not sync. Check your connection and retry.');
      return;
    }
    delete post._syncPending;
    delete post._submissionLogged;
    if (!post._syncNotified) {
      marbsDB.addNotification(user.user_id, 'Report sent for review', `“${post.item_name}” is now synced and waiting for administrator review.`, 'POST');
      post._syncNotified = true;
    }
    marbsDB.save();
    showToast('Report synced successfully. It is waiting for administrator review.');
    renderFeed();
    renderRecentActivity();
    renderUserDashboard();
    updateNotificationBadges();
  };

  window.requestVerificationDetails = async function(matchId) {
    const user = marbsDB.getCurrentUser();
    const match = (marbsDB.data.matches || []).find(record => record.match_id === matchId);
    const post = (marbsDB.data.posts || []).find(record => record.post_id === (match?.post_id || match?.lost_post_id || match?.found_post_id));
    if (!user || !match || !post || post.user_id !== user.user_id ||
        !['VERIFICATION_IN_PROGRESS', 'MORE_INFO_RECEIVED'].includes(match.status)) {
      showToast('This claim can no longer be updated. Refresh and review its current status.');
      return;
    }
    const previousStatus = match.status;
    const previousRequestedAt = match.more_info_requested_at;
    match.status = 'MORE_INFO_REQUESTED';
    match.more_info_requested_at = new Date().toISOString();
    marbsDB.save();
    const saved = await marbsDB.syncRecordToFirestore('matches', match);
    if (window.firestoreDb && !saved) {
      match.status = previousStatus;
      if (previousRequestedAt) match.more_info_requested_at = previousRequestedAt;
      else delete match.more_info_requested_at;
      marbsDB.save();
      showToast('Could not sync the request yet. Check your connection and retry.');
      return;
    }
    marbsDB.addNotification(
      match.claimant_id,
      'The post owner needs more details',
      `Please open Messages for “${post.item_name}” and reply with any additional details the owner needs.`,
      'CLAIM'
    );
    showToast('The claimant was asked to reply in Messages.');
    renderVerificationAnswersList($('#postVerificationsFilterSelect')?.value || 'ALL');
    renderUserDashboard();
    updateNotificationBadges();
  };

  window.retryPendingClaimSync = async function(matchId) {
    const match = (marbsDB.data.matches || []).find(record => record.match_id === matchId && record._syncPending);
    if (!match) return;
    const button = Array.from(document.querySelectorAll('[data-retry-claim]')).find(item => item.dataset.retryClaim === matchId);
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.textContent = 'Retrying…'; }
    const record = { ...match };
    delete record._syncPending;
    delete record._claimNotified;
    delete record._syncPurpose;
    delete record._replyNotificationPending;
    const saved = await marbsDB.syncRecordToFirestore('matches', record);
    if (!saved) {
      showToast('Still unable to sync this claim. Check the connection and retry.');
      if (button) { button.disabled = false; button.textContent = 'Retry saving'; }
      return;
    }
    delete match._syncPending;
    delete match._syncPurpose;
    if (match._replyNotificationPending) {
      const post = (marbsDB.data.posts || []).find(item => item.post_id === (match.post_id || match.lost_post_id || match.found_post_id));
      if (post?.user_id) marbsDB.addNotification(post.user_id, 'Claimant replied with more details',
        `The claimant replied about “${post.item_name}”. Review the conversation and their claim.`, 'CLAIM');
      delete match._replyNotificationPending;
    } else if (match.status === 'VERIFICATION_IN_PROGRESS' && !match._claimNotified) {
      const post = (marbsDB.data.posts || []).find(item => item.post_id === match.post_id);
      const isFoundPost = post?.post_type === 'FOUND';
      if (post?.user_id) {
        marbsDB.addNotification(post.user_id, isFoundPost ? 'New Ownership Claim Received' : 'Found Match Lead Received',
          `A citizen submitted private answers for “${post.item_name}”. Review them in Verification Answers.`, 'CLAIM');
      }
      const claimant = marbsDB.getCurrentUser();
      if (claimant?.user_id === match.claimant_id) {
        marbsDB.addNotification(claimant.user_id, 'Private answers submitted',
          `Your answers for “${post?.item_name || 'this item'}” were sent to the post owner.`, 'CLAIM');
      }
      match._claimNotified = true;
    }
    marbsDB.save();
    showToast('Your claim synced successfully.');
    renderUserDashboard();
    updateNotificationBadges();
  };

  function renderMyClaimUpdates(user) {
    const container = $('#myClaimsContainer');
    if (!container) return;
    const claims = (marbsDB.data.matches || [])
      .filter(match => match.claimant_id === user.user_id)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    if (!claims.length) {
      container.innerHTML = '<div class="workflow-empty">You have not submitted a private ownership answer yet. Open an item post and choose “Found this?” or “I think this is mine” to begin.</div>';
      return;
    }
    const steps = ['Answers sent', 'Owner review', 'Safe return', 'Both confirm'];
    const statusCopy = {
      VERIFICATION_IN_PROGRESS: 'Waiting for the post owner to review your private answers.',
      MORE_INFO_REQUESTED: 'The owner needs more details. Reply through Messages.',
      MORE_INFO_RECEIVED: 'Your reply was sent. The owner is reviewing it.',
      MATCH_CONFIRMED: 'Your claim was accepted. Message the other person to arrange the return.',
      RETURN_SCHEDULED: 'A safe meetup is scheduled. Check the Meetups page.',
      COMPLETED: 'Both people confirmed the return. You can leave a rating in Meetup History.',
      MATCH_REJECTED: 'The owner could not confirm this claim. Contact support if you think this is a mistake.',
      CANCELLED: 'This claim was cancelled.'
    };
    container.innerHTML = claims.map(match => {
      const postId = match.post_id || match.lost_post_id || match.found_post_id;
      const post = (marbsDB.data.posts || []).find(item => item.post_id === postId);
      const ownerId = post?.user_id || '';
      const meetup = (marbsDB.data.meetups || []).find(item => item.match_id === match.match_id && item.status !== 'CANCELLED');
      const status = match._syncPending ? 'Saved here · waiting to sync' : (statusCopy[match.status] || 'Your claim is being reviewed.');
      const stage = match.status === 'COMPLETED' ? 4 : match.status === 'RETURN_SCHEDULED' ? 3 : match.status === 'MATCH_CONFIRMED' ? 2 : 1;
      const failed = match.status === 'MATCH_REJECTED' || match.status === 'CANCELLED';
      return `<article class="workflow-claim-card">
        <div>
          <div class="workflow-claim-title">${escapeHtml(post?.item_name || 'Lost / found item')}</div>
          <div class="workflow-claim-status">${escapeHtml(status)}</div>
          <ol class="workflow-steps" aria-label="Claim progress">${steps.map((label, index) => `<li class="${!failed && index < stage ? 'is-complete' : ''} ${!failed && index === stage ? 'is-current' : ''}">${label}</li>`).join('')}</ol>
          <div class="workflow-claim-date">Submitted ${match.created_at ? new Date(match.created_at).toLocaleDateString() : 'recently'}</div>
        </div>
        <div class="workflow-claim-actions">
          ${match._syncPending ? `<button type="button" class="btn btn-outline" data-retry-claim="${escapeHtml(match.match_id)}" onclick="window.retryPendingClaimSync('${escapeHtml(match.match_id)}')">Retry saving</button>` : ''}
          ${ownerId ? `<button type="button" class="btn btn-outline" onclick="window.openMessengerForPost('${escapeHtml(postId)}', '${escapeHtml(ownerId)}', '${escapeHtml(match.match_id)}')">Open Messages</button>` : ''}
          ${meetup ? `<button type="button" class="btn btn-primary" onclick="window.navigateToView('meetups')">View meetup</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  window.showDashboardTab = function(tabName) {
    if (tabName === 'overview') {
      const el = $('#myPostsTbody');
      if (el) el.closest('.table-responsive').scrollIntoView({ behavior: 'smooth' });
    } else if (tabName === 'meetups') {
      const el = $('#myMeetupsContainer');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // =========================================================================
  // VERIFICATION ANSWERS TOGGLE
  // =========================================================================
  window.toggleVerificationAnswers = function(matchId) {
    const body = document.getElementById('verifAnswersBody_' + matchId);
    const btn = document.getElementById('toggleVerifBtn_' + matchId);
    if (!body || !btn) return;

    const isVisible = body.classList.contains('visible');
    if (isVisible) {
      body.classList.remove('visible');
      btn.classList.remove('active');
      btn.querySelector('span').textContent = 'View Verification Answers';
    } else {
      body.classList.add('visible');
      btn.classList.add('active');
      btn.querySelector('span').textContent = 'Hide Verification Answers';
    }
  };

  // =========================================================================
  // EDIT PROFILE & PHOTO
  // =========================================================================
  let _pendingAvatarDataUrl = null;

  window.openEditProfileModal = function() {
    const user = marbsDB.getCurrentUser();
    if (!user) {
      openLoginModal();
      showToast('Please log in to edit your profile.');
      return;
    }

    // Fill form fields
    const modal = $('#editProfileModal');
    if (!modal) return;

    $('#editFirstName').value = user.first_name || '';
    $('#editMiddleName').value = user.middle_name || '';
    $('#editLastName').value = user.last_name || '';
    $('#editPhone').value = user.phone || '';
    const brgySelect = $('#editBarangay');
    if (brgySelect) {
      const storedBarangay = user.outside_address ? OUTSIDE_BARANGAY : canonicalBarangay(user.barangay || '');
      brgySelect.value = Array.from(brgySelect.options).some(option => option.value === storedBarangay)
        ? storedBarangay
        : '';
      const outsideInput = $('#editOutsideAddress');
      if (outsideInput) outsideInput.value = user.outside_address || '';
      if (typeof brgySelect._csSync === 'function') brgySelect._csSync();
      syncOutsideAddressField(brgySelect);
    }

    // Preview avatar
    _pendingAvatarDataUrl = user.avatar_url || null;
    _renderEditAvatarPreview(user);

    modal.classList.add('active');
  };

  function _renderEditAvatarPreview(user) {
    const preview = $('#editProfileAvatarPreview');
    if (!preview) return;
    if (_pendingAvatarDataUrl) {
      preview.innerHTML = `<img src="${_pendingAvatarDataUrl}" alt="Profile">`;
    } else {
      preview.innerHTML = `<span id="editProfileAvatarInitial">${(user.first_name ? user.first_name[0] : 'U').toUpperCase()}</span>`;
    }
  }

  // File input handler
  const editFileInput = document.getElementById('editProfileFileInput');
  if (editFileInput) {
    editFileInput.addEventListener('change', function(e) {
      const file = e.target.files[0];
      if (!file) return;
      _compressAndSetAvatar(file);
    });
  }

  // Compress/resize to max 320x320 JPEG to prevent localStorage bloat
  function _compressAndSetAvatar(file) {
    const reader = new FileReader();
    reader.onload = function(ev) {
      const img = new Image();
      img.onload = function() {
        const maxSize = 320;
        let w = img.width, h = img.height;
        if (w > h) { if (w > maxSize) { h = Math.round(h * maxSize / w); w = maxSize; } }
        else { if (h > maxSize) { w = Math.round(w * maxSize / h); h = maxSize; } }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        _pendingAvatarDataUrl = canvas.toDataURL('image/jpeg', 0.8);

        const user = marbsDB.getCurrentUser();
        _renderEditAvatarPreview(user || { first_name: 'U' });
        showToast('Photo ready! Click Save to apply.');
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  window.takeProfilePhoto = function() {
    // Open camera modal using existing marbsCamera system
    if (window.marbsCamera) {
      window.marbsCamera.open({
        category: 'profile_photo',
        onCapture: function(payload) {
          const imgData = payload && (payload.image_data || payload.dataUrl);
          if (imgData) {
            // Compress the camera capture
            const img = new Image();
            img.onload = function() {
              const maxSize = 320;
              let w = img.width, h = img.height;
              if (w > h) { if (w > maxSize) { h = Math.round(h * maxSize / w); w = maxSize; } }
              else { if (h > maxSize) { w = Math.round(w * maxSize / h); h = maxSize; } }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              canvas.getContext('2d').drawImage(img, 0, 0, w, h);
              _pendingAvatarDataUrl = canvas.toDataURL('image/jpeg', 0.8);
              const user = marbsDB.getCurrentUser();
              _renderEditAvatarPreview(user || { first_name: 'U' });
              showToast('Photo captured! Click Save to apply.');
            };
            img.src = imgData;
          }
        }
      });
    } else {
      // Fallback: trigger file input
      document.getElementById('editProfileFileInput').click();
    }
  };

  window.removeProfilePhoto = function() {
    _pendingAvatarDataUrl = null;
    const user = marbsDB.getCurrentUser();
    _renderEditAvatarPreview(user || { first_name: 'U' });
    showToast('Photo removed. Click Save to apply.');
  };

  window.saveEditProfile = function() {
    const user = marbsDB.getCurrentUser();
    if (!user) return;

    const firstName = ($('#editFirstName').value || '').trim();
    const middleName = ($('#editMiddleName').value || '').trim();
    const lastName = ($('#editLastName').value || '').trim();
    const phone = ($('#editPhone').value || '').trim();
    const barangay = $('#editBarangay').value;
    const outsideAddress = ($('#editOutsideAddress')?.value || '').trim();

    if (!firstName || !lastName) {
      showToast('First name and last name are required.');
      return;
    }
    if (!barangay) {
      showToast('Choose your barangay, or select “Outside Koronadal City”.');
      return;
    }
    if (barangay === OUTSIDE_BARANGAY && !outsideAddress) {
      showToast('Type your city or municipality and province.');
      return;
    }

    // Update user in marbsDB
    user.first_name = firstName;
    user.middle_name = middleName;
    user.last_name = lastName;
    user.phone = phone;
    user.barangay = barangay;
    user.outside_address = outsideAddress;
    user.city = outsideAddress || 'Koronadal City';
    user.avatar_url = _pendingAvatarDataUrl || null;

    marbsDB.save();

    // Persist the profile changes to Firestore for the signed-in account.
    if (window.firestoreDb && marbsDB.syncFieldsToFirestore) {
      marbsDB.syncFieldsToFirestore('users', user.user_id, {
        first_name: firstName,
        middle_name: middleName,
        last_name: lastName,
        phone: phone,
        barangay: barangay,
        outside_address: outsideAddress,
        city: user.city,
        avatar_url: _pendingAvatarDataUrl || null
      }).catch(() => {});
    }

    // Sync to Supabase if available
    if (window.supabaseClient && user.user_id && !user.user_id.startsWith('USR-')) {
      try {
        window.supabaseClient.from('users').update({
          first_name: firstName,
          middle_name: middleName,
          last_name: lastName,
          phone: phone,
          barangay: barangay,
          avatar_url: _pendingAvatarDataUrl || null
        }).eq('user_id', user.user_id).then(() => {});
      } catch(e) { /* silent */ }
    }

    // Refresh UI
    renderUserDashboard();
    renderUserPill();
    $('#editProfileModal').classList.remove('active');
    showToast('Profile updated successfully!');
  };

  // =========================================================================
  // CONFIRMED SAFE MEETUPS & COMPLETED TRANSACTIONS
  // =========================================================================
  function switchMeetupsTab(tab) {
    const activeBtn = $('#meetupsTabActiveBtn');
    const historyBtn = $('#meetupsTabHistoryBtn');
    const activeContent = $('#meetupsActiveTabContent');
    const historyContent = $('#meetupsHistoryTabContent');

    if (tab === 'history') {
      if (activeBtn) activeBtn.classList.remove('active');
      if (historyBtn) historyBtn.classList.add('active');
      if (activeContent) activeContent.style.display = 'none';
      if (historyContent) historyContent.style.display = 'block';
    } else {
      if (historyBtn) historyBtn.classList.remove('active');
      if (activeBtn) activeBtn.classList.add('active');
      if (historyContent) historyContent.style.display = 'none';
      if (activeContent) activeContent.style.display = 'block';
    }
  }
  window.switchMeetupsTab = switchMeetupsTab;

  function renderMeetupsView() {
    const user = marbsDB.getCurrentUser();
    if (!user) return;

    const allMeetups = marbsDB.data.meetups || [];
    let userMeetups = allMeetups.filter(m =>
      user.role === 'ADMIN' || m.owner_id === user.user_id || m.finder_id === user.user_id
    );

    const activeMeetups = userMeetups.filter(m => m.status !== 'COMPLETED' && m.status !== 'CANCELLED');
    const historyMeetups = userMeetups.filter(m => m.status === 'COMPLETED' || m.status === 'CANCELLED');

    activeMeetups.forEach(meetup => {
      const start = new Date(`${meetup.date}T${meetup.time}`).getTime();
      const remaining = start - Date.now();
      if (!Number.isFinite(start) || remaining < 0 || remaining > 24 * 60 * 60 * 1000) return;
      const reminderKey = `marbslf_meetup_reminder_${user.user_id}_${meetup.meetup_id}_${meetup.date}_${meetup.time}`;
      try {
        if (localStorage.getItem(reminderKey)) return;
        marbsDB.addNotification(user.user_id, 'Safe meetup coming up',
          `Your meetup at ${meetup.place_name} is scheduled for ${meetup.date} at ${meetup.time}.`, 'MEETUP');
        localStorage.setItem(reminderKey, 'sent');
      } catch (error) {}
    });

    const activeCountBadge = $('#meetupsActiveCountBadge');
    const historyCountBadge = $('#meetupsHistoryCountBadge');
    const navBadge = $('#navMeetupsBadge');

    if (activeCountBadge) activeCountBadge.textContent = activeMeetups.length;
    if (historyCountBadge) historyCountBadge.textContent = historyMeetups.length;
    if (navBadge) {
      if (activeMeetups.length > 0) {
        navBadge.style.display = 'inline-block';
        navBadge.textContent = activeMeetups.length;
      } else {
        navBadge.style.display = 'none';
      }
    }

    const activeList = $('#activeMeetupsList');
    if (activeList) {
      if (activeMeetups.length === 0) {
        activeList.innerHTML = `
          <div style="text-align: center; padding: 48px 20px; background: #fff; border: 1px dashed var(--border); border-radius: var(--radius-md);">
            <strong style="font-size: 15px; color: var(--text-main);">No Upcoming Safe Meetups Scheduled</strong>
            <p style="font-size: 13px; color: var(--text-muted); margin-top: 4px; max-width: 440px; margin-left: auto; margin-right: auto;">
              When you confirm an ownership verification match and arrange a return at an official Safe Pickup Place, your confirmed schedule will appear securely here.
            </p>
            <div style="margin-top: 16px;">
              <button type="button" class="btn btn-primary" onclick="window.openVerificationsModal()">
                Review Verification Answers
              </button>
            </div>
          </div>
        `;
      } else {
        activeList.innerHTML = activeMeetups.map(m => {
          const post = (marbsDB.data.posts || []).find(p => p.post_id === m.post_id) || {
            item_name: 'Lost / Found Item',
            post_type: 'POST',
            image: 'assets/images.jpg',
            general_location: 'Koronadal'
          };

          const counterpartyId = (user.user_id === m.owner_id) ? m.finder_id : m.owner_id;
          const counterparty = (marbsDB.data.users || []).find(u => u.user_id === counterpartyId) || {
            first_name: 'Verified Citizen',
            public_alias: 'Citizen #vOIUJk',
            verification_status: 'VERIFIED'
          };
          const reliability = getUserReliability(counterpartyId);
          const isOwner = user.user_id === m.owner_id;
          const isFinder = user.user_id === m.finder_id;
          const bothConfirmed = m.owner_confirmed_return === true && m.finder_confirmed_return === true;
          const myReturnConfirmation = isOwner ? m.owner_confirmed_return === true : m.finder_confirmed_return === true;
          const otherReturnConfirmation = isOwner ? m.finder_confirmed_return === true : m.owner_confirmed_return === true;

          return `
            <div class="meetup-schedule-card">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;">
                <div style="display: flex; gap: 14px; align-items: center;">
                  <img src="${post.image || 'assets/images.jpg'}" alt="${escapeHtml(post.item_name)}" style="width: 64px; height: 64px; border-radius: 10px; object-fit: cover; border: 1px solid var(--border);" onerror="this.src='assets/images.jpg'">
                  <div>
                    <div style="display: flex; align-items: center; gap: 6px;">
                      <span class="post-badge ${post.post_type === 'LOST' ? 'badge-lost' : 'badge-found'}" style="font-size: 10px; padding: 2px 7px;">${post.post_type || 'POST'}</span>
                      <strong style="font-size: 16px; color: var(--text-main);">${escapeHtml(post.item_name)}</strong>
                    </div>
                    
                    <div style="display: flex; align-items: center; gap: 6px; margin-top: 4px; color: #1e3a8a; font-size: 13px; font-weight: 700;">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z"/><circle cx="12" cy="10" r="3"/></svg>
                      <span>${escapeHtml(m.place_name)}</span>
                    </div>

                    <div style="display: flex; align-items: center; gap: 12px; margin-top: 4px; font-size: 12px; color: var(--text-muted); flex-wrap: wrap;">
                      <span style="display: inline-flex; align-items: center; gap: 4px;">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
                        ${m.date}
                      </span>
                      <span style="display: inline-flex; align-items: center; gap: 4px;">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                        ${m.time}
                      </span>
                    </div>
                  </div>
                </div>

                <div style="text-align: right; min-width: 180px;">
                  <span style="background: #E3EFE6; color: #186A3A; font-weight: 800; font-size: 11px; padding: 4px 10px; border-radius: 12px; display: inline-flex; align-items: center; gap: 4px;">
                    <span style="width: 6px; height: 6px; border-radius: 50%; background: #1E7A46;"></span>
                    ${bothConfirmed ? 'RETURN CONFIRMED' : 'CONFIRMED SCHEDULE'}
                  </span>
                  
                  <div style="margin-top: 8px; font-size: 12px;">
                    <div style="color: var(--text-muted); font-size: 11px;">Exchanging with:</div>
                    <strong style="color: var(--text-main); font-size: 13px;">${escapeHtml(getPublicAlias(counterparty))}</strong>
                    <div style="color: ${reliability.hasRatings ? '#C08A1E' : 'var(--text-muted)'}; font-weight: 800; font-size: 11px; margin-top: 1px;">
                      ${reliability.hasRatings
                        ? `★ ${reliability.avg} (${reliability.count} review${reliability.count === 1 ? '' : 's'})`
                        : 'No ratings yet'}
                    </div>
                  </div>
                </div>
              </div>

              <div class="meetup-confirmation-progress" role="status" aria-live="polite">
                <strong>${myReturnConfirmation ? (otherReturnConfirmation ? 'Both participants confirmed the return.' : 'Your confirmation is recorded; waiting for the other participant.') : (otherReturnConfirmation ? 'The other participant confirmed; please confirm your side after the handover.' : 'After the handover, each participant confirms their side here.')}</strong>
                <span>Owner: ${m.owner_confirmed_return ? 'confirmed' : 'waiting'} · Finder: ${m.finder_confirmed_return ? 'confirmed' : 'waiting'}</span>
              </div>

              <div style="display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 18px; padding-top: 14px; border-top: 1px solid #F4F1EA; flex-wrap: wrap;">
                <button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px;" onclick="window.openMessengerForPost('${post.post_id}', '${counterpartyId}', '${m.match_id}')">
                  Open Messages
                </button>
                ${m._syncPending ? `<button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px;" onclick="window.retryMeetupSync('${m.meetup_id}')">Retry sync</button>` : ''}
                ${!m._syncPending && !m.owner_confirmed_return && !m.finder_confirmed_return ? `
                  <button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px;" onclick="window.rescheduleMeetup('${m.meetup_id}')">Reschedule</button>
                  <button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px; color: #a12f28; border-color: #e8bdb8;" onclick="window.cancelScheduledMeetup('${m.meetup_id}')">Cancel meetup</button>
                ` : ''}
                ${isOwner && !m.owner_confirmed_return ? `
                  <button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px; color: #1E7A46; border-color: #86efac;" onclick="window.confirmReturnStep('${m.meetup_id}', 'OWNER')">
                    Confirm I Received It
                  </button>
                ` : ''}
                ${isFinder && !m.finder_confirmed_return ? `
                  <button type="button" class="btn btn-outline" style="font-size: 12px; padding: 6px 14px; color: #1E7A46; border-color: #86efac;" onclick="window.confirmReturnStep('${m.meetup_id}', 'FINDER')">
                    Confirm I Handed It Over
                  </button>
                ` : ''}
                ${(isOwner && m.owner_confirmed_return) || (isFinder && m.finder_confirmed_return) ? `
                  <span class="activity-badge" style="background: #E3EFE6; color: #186A3A;">Your confirmation is recorded</span>
                ` : ''}
              </div>
            </div>
          `;
        }).join('');
      }
    }

    const historyList = $('#historyMeetupsList');
    if (historyList) {
      if (historyMeetups.length === 0) {
        historyList.innerHTML = `
          <div style="text-align: center; padding: 48px 20px; background: #fff; border: 1px dashed var(--border); border-radius: var(--radius-md);">
            <strong style="font-size: 15px; color: var(--text-main);">No Meetup History Yet</strong>
            <p style="font-size: 13px; color: var(--text-muted); margin-top: 4px; max-width: 440px; margin-left: auto; margin-right: auto;">
              Completed returns and cancelled meetup plans will appear here.
            </p>
          </div>
        `;
      } else {
        historyList.innerHTML = historyMeetups.map(m => {
          const cancelled = m.status === 'CANCELLED';
          const post = (marbsDB.data.posts || []).find(p => p.post_id === m.post_id) || {
            item_name: 'Returned Item',
            post_type: 'POST',
            image: 'assets/images.jpg'
          };
          const counterpartyId = (user.user_id === m.owner_id) ? m.finder_id : m.owner_id;
          const counterparty = (marbsDB.data.users || []).find(u => u.user_id === counterpartyId) || {
            first_name: 'Verified Citizen',
            public_alias: 'Citizen #vOIUJk'
          };
          const ratingObj = (marbsDB.data.ratings || []).find(r =>
            r.meetup_id === m.meetup_id && r.rater_id === user.user_id);

          return `
            <div class="meetup-schedule-card" style="border-left: 4px solid ${cancelled ? '#9b312a' : '#2F8A53'}; background: ${cancelled ? '#fffafa' : '#fbfdfc'};">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;">
                <div style="display: flex; gap: 14px; align-items: center;">
                  <img src="${post.image || 'assets/images.jpg'}" alt="${escapeHtml(post.item_name)}" style="width: 58px; height: 58px; border-radius: 8px; object-fit: cover; border: 1px solid var(--border);" onerror="this.src='assets/images.jpg'">
                  <div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <span class="activity-badge" style="background: ${cancelled ? '#f7e7e4' : '#E3EFE6'}; color: ${cancelled ? '#8b2e27' : '#155630'}; font-weight: 800; font-size: 10px;">${cancelled ? 'MEETUP CANCELLED' : 'COMPLETED & RETRIEVED'}</span>
                      <strong style="font-size: 15px; color: var(--text-main);">${escapeHtml(post.item_name)}</strong>
                    </div>
                    <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px;">
                      Location: <strong>${escapeHtml(m.place_name)}</strong> • Handover Date: ${m.date}
                    </div>
                    <div style="font-size: 12px; color: ${cancelled ? '#7a4b45' : '#186A3A'}; font-weight: 700; margin-top: 3px;">
                      ${cancelled ? `Cancelled by ${m.cancelled_by === user.user_id ? 'you' : escapeHtml(getPublicAlias(counterparty))}` : `Citizen: ${escapeHtml(getPublicAlias(counterparty))}`}
                    </div>
                  </div>
                </div>

                ${cancelled ? `<div style="text-align: right; background: #fff; border: 1px solid #E5E1D8; border-radius: 8px; padding: 8px 12px; color: #7a4b45; font-size: 12px;">No return was recorded.${m._syncPending ? `<button type="button" class="btn btn-outline" style="display:block;margin-top:8px;font-size:11px;" onclick="window.retryMeetupSync('${m.meetup_id}')">Retry sync</button>` : ''}</div>` : `
                <div style="text-align: right; background: #fff; border: 1px solid #E5E1D8; border-radius: 8px; padding: 8px 12px;">
                  <div style="color: #C08A1E; font-size: 14px; font-weight: 800;">
                    ${ratingObj ? `${'★'.repeat(ratingObj.stars)} (${ratingObj.stars}.0 Stars)` : 'Not rated yet'}
                  </div>
                  <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px; max-width: 240px; font-style: italic;">
                    ${ratingObj ? `"${escapeHtml(ratingObj.comment || 'No comment provided.')}"` : `Rate ${escapeHtml(getPublicAlias(counterparty))} for this handover.`}
                  </div>
                  ${!ratingObj && [m.owner_id, m.finder_id].includes(user.user_id) ? `<button type="button" class="btn btn-primary" style="margin-top:10px;font-size:12px" onclick="window.openRatingModal('${counterpartyId}', '${m.meetup_id}', '${m.post_id}')">Rate Citizen</button>` : ''}
                </div>
                `}
              </div>
            </div>
          `;
        }).join('');
      }
    }
  }
  window.renderMeetupsView = renderMeetupsView;

  window.markMeetupComplete = function(meetupId) {
    window.confirmReturnStep(meetupId, 'OWNER');
  };

  // =========================================================================
  // CITIZEN RELIABILITY RATING MODAL (STARS & REVIEWS)
  // =========================================================================
  let activeRatingTargetUserId = null;
  let activeRatingMeetupId = null;
  let activeRatingPostId = null;
  let selectedRatingStars = 0;

  window.openRatingModal = function(targetUserId, meetupId, postId) {
    const user = marbsDB.getCurrentUser();
    const meetup = (marbsDB.data.meetups || []).find(m => m.meetup_id === meetupId);
    if (!user || !meetup || meetup.status !== 'COMPLETED' ||
        ![meetup.owner_id, meetup.finder_id].includes(user.user_id) ||
        targetUserId !== (user.user_id === meetup.owner_id ? meetup.finder_id : meetup.owner_id) ||
        (marbsDB.data.ratings || []).some(r => r.meetup_id === meetupId && r.rater_id === user.user_id)) {
      showToast('Ratings are available once per completed handover.');
      return;
    }
    activeRatingTargetUserId = targetUserId;
    activeRatingMeetupId = meetupId;
    activeRatingPostId = postId;
    selectedRatingStars = 0;

    const targetUser = (marbsDB.data.users || []).find(u => u.user_id === activeRatingTargetUserId) || {
      first_name: 'Verified Citizen',
      public_alias: 'Citizen #vOIUJk'
    };

    const post = (marbsDB.data.posts || []).find(p => p.post_id === postId);

    const nameEl = $('#ratingTargetName');
    if (nameEl) nameEl.textContent = getPublicAlias(targetUser);

    const avatarEl = $('#ratingTargetAvatar');
    if (avatarEl) avatarEl.textContent = (targetUser.first_name[0] || 'C').toUpperCase();

    const itemTag = $('#ratingItemNameTag');
    if (itemTag && post) itemTag.textContent = `• ${post.item_name}`;

    window.setRatingStars(0);
    $$('.feedback-chip').forEach(chip => chip.classList.remove('active'));
    const commentInput = $('#ratingCommentText');
    if (commentInput) commentInput.value = '';

    const modal = $('#ratingModal');
    if (modal) modal.classList.add('active');
  };

  window.setRatingStars = function(stars) {
    selectedRatingStars = Number(stars) >= 1 && Number(stars) <= 5 ? Number(stars) : 0;
    const labels = {
      0: 'Select a star rating',
      1: '1 Star — Poor Experience / Disappointing',
      2: '2 Stars — Below Expectations',
      3: '3 Stars — Good & Honest Citizen',
      4: '4 Stars — Very Reliable & Punctual',
      5: '5 Stars — Exceptional & Highly Reliable Citizen'
    };

    const labelEl = $('#starPickerLabel');
    if (labelEl) labelEl.textContent = labels[selectedRatingStars] || `${selectedRatingStars} Stars`;

    $$('.star-btn').forEach(btn => {
      const btnStar = Number(btn.dataset.star);
      if (selectedRatingStars > 0 && btnStar <= selectedRatingStars) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
      btn.setAttribute('aria-pressed', String(selectedRatingStars === btnStar));
    });
  };

  window.toggleFeedbackChip = function(btn) {
    btn.classList.toggle('active');
  };

  window.submitCitizenRating = async function(e) {
    if (e) e.preventDefault();
    const user = marbsDB.getCurrentUser();
    const meetup = (marbsDB.data.meetups || []).find(m => m.meetup_id === activeRatingMeetupId);
    if (!user || !meetup || meetup.status !== 'COMPLETED' ||
        activeRatingTargetUserId !== (user.user_id === meetup.owner_id ? meetup.finder_id : meetup.owner_id)) return;
    if (!Number.isInteger(selectedRatingStars) || selectedRatingStars < 1 || selectedRatingStars > 5) {
      showToast('Choose a star rating before submitting.');
      return;
    }
    if ((marbsDB.data.ratings || []).some(r => r.meetup_id === meetup.meetup_id && r.rater_id === user.user_id)) return;
    if (!window.firestoreDb || !window.firebaseAuth?.currentUser) {
      showToast('Sign in to Firebase before submitting a rating.');
      return;
    }
    const submitButton = $('#citizenRatingForm button[type="submit"]');
    if (submitButton?.disabled) return;
    if (submitButton) submitButton.disabled = true;

    const comment = ($('#ratingCommentText')?.value || '').trim();
    const selectedTags = Array.from($$('.feedback-chip.active')).map(c => c.textContent.trim());

    const ratingRecord = {
      rating_id: `RAT-${activeRatingMeetupId}-${user.user_id}`,
      meetup_id: activeRatingMeetupId,
      post_id: activeRatingPostId,
      rater_id: user.user_id,
      target_user_id: activeRatingTargetUserId,
      stars: selectedRatingStars,
      tags: selectedTags,
      comment: comment,
      created_at: new Date().toISOString()
    };

    try {
      const doc = window.firestoreDb.collection('ratings').doc(ratingRecord.rating_id);
      if ((await doc.get()).exists) {
        showToast('You already rated this handover.');
        if (submitButton) submitButton.disabled = false;
        return;
      }
      await doc.set(ratingRecord);
    } catch (error) {
      console.error('Rating save failed:', error);
      showToast(`Could not save rating (${error.code || 'network error'}). Please retry.`);
      if (submitButton) submitButton.disabled = false;
      return;
    }
    if (!Array.isArray(marbsDB.data.ratings)) {
      marbsDB.data.ratings = [];
    }
    marbsDB.data.ratings.unshift(ratingRecord);

    const targetUser = (marbsDB.data.users || []).find(u => u.user_id === activeRatingTargetUserId);
    if (targetUser) {
      const allRatings = marbsDB.data.ratings.filter(r => r.target_user_id === activeRatingTargetUserId);
      const sum = allRatings.reduce((acc, r) => acc + Number(r.stars), 0);
      targetUser.rating_avg = (sum / allRatings.length).toFixed(1);
      targetUser.rating_count = allRatings.length;
    }

    marbsDB.logAudit('RATING_SUBMITTED', `User ${user.user_id} rated ${activeRatingTargetUserId} with ${selectedRatingStars} stars`);
    marbsDB.save();
    if (submitButton) submitButton.disabled = false;

    $('#ratingModal').classList.remove('active');
    showToast(`Thank you! Your ${selectedRatingStars}-star rating was saved.`);

    renderMeetupsView();
    renderUserDashboard();
    renderUserPill();
  };

  // Universal event delegation for all modal close buttons and backdrop clicks
  document.addEventListener('click', function(e) {
    // 1. If clicked a close button or element inside a close button
    const closeBtn = e.target.closest('.modal-close-btn');
    if (closeBtn) {
      const modal = closeBtn.closest('.modal-overlay');
      if (modal) {
        modal.classList.remove('active');
        if (modal.id === 'cameraModal' && window.marbsCamera) {
          window.marbsCamera.close();
        }
      }
      return;
    }

    // 2. If clicked outside the modal card (on the backdrop overlay)
    if (e.target.classList && e.target.classList.contains('modal-overlay')) {
      e.target.classList.remove('active');
      if (e.target.id === 'cameraModal' && window.marbsCamera) {
        window.marbsCamera.close();
      }
    }
  });

  // Also allow Escape key to close any active modal
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.active').forEach(m => {
        m.classList.remove('active');
        if (m.id === 'cameraModal' && window.marbsCamera) {
          window.marbsCamera.close();
        }
      });
    }
  });

  /* ==========================================================================
     CUSTOM SELECT

     A native <select> popup is drawn by the operating system, so it cannot be
     styled - every browser falls back to the same blue system list. This wraps
     each select in a styled trigger + listbox while leaving the original
     element in place, visually hidden but still holding .value and still
     form-associated. Picking an option writes to the native select and fires
     change/input, so all the existing listeners keep working untouched.

     The option list is rebuilt on every open, which is what makes this safe
     for selects that are populated dynamically after load.
     ========================================================================== */

  const CHEVRON_SVG =
    '<svg class="cs-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

  let openCustomSelect = null;

  function closeCustomSelect() {
    if (!openCustomSelect) return;
    openCustomSelect.classList.remove('is-open');
    const trigger = openCustomSelect.querySelector('.cs-trigger');
    const menu = openCustomSelect.querySelector('.cs-menu');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (menu) {
      menu.hidden = true;
      menu.classList.remove('cs-menu-up');
      menu.removeAttribute('style');
    }
    openCustomSelect = null;
  }

  /**
   * Place an open listbox against the viewport instead of its parent. Modals
   * scroll with `overflow-y: auto`, which clips an absolutely positioned menu
   * on small screens; a fixed menu escapes that clip and flips upward when the
   * trigger sits near the bottom of the phone.
   */
  function positionCustomSelectMenu(trigger, menu) {
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    const viewportW = window.innerWidth || document.documentElement.clientWidth;
    const gap = 6;
    const edge = 10;
    const spaceBelow = viewportH - rect.bottom - gap - edge;
    const spaceAbove = rect.top - gap - edge;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const width = Math.max(160, Math.min(rect.width, viewportW - edge * 2));

    menu.style.position = 'fixed';
    menu.style.left = Math.max(edge, Math.min(rect.left, viewportW - width - edge)) + 'px';
    menu.style.width = width + 'px';
    menu.style.minWidth = width + 'px';
    menu.style.maxWidth = width + 'px';
    menu.style.zIndex = '3000';
    if (openUp) {
      menu.classList.add('cs-menu-up');
      menu.style.top = 'auto';
      menu.style.bottom = (viewportH - rect.top + gap) + 'px';
      menu.style.maxHeight = Math.max(140, Math.min(260, spaceAbove)) + 'px';
    } else {
      menu.classList.remove('cs-menu-up');
      menu.style.bottom = 'auto';
      menu.style.top = (rect.bottom + gap) + 'px';
      menu.style.maxHeight = Math.max(140, Math.min(260, spaceBelow)) + 'px';
    }
  }

  function buildCustomSelect(sel) {
    if (!sel || sel.dataset.csBuilt === '1') return;
    sel.dataset.csBuilt = '1';

    const wrap = document.createElement('div');
    wrap.className = 'cs';
    // A select that starts hidden (for example a mode-specific field) must not
    // leave its custom trigger visible.
    if (sel.hidden || (sel.style && sel.style.display === 'none')) {
      wrap.style.display = 'none';
    }

    // Mirror the select's own classes so form styling still applies.
    const mirrored = (sel.className || '').trim();
    if (mirrored) wrap.className += ' ' + mirrored;

    const parent = sel.parentNode;
    parent.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('cs-native');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cs-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = '<span class="cs-value"></span>' + CHEVRON_SVG;
    wrap.appendChild(trigger);

    const menu = document.createElement('div');
    menu.className = 'cs-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    wrap.appendChild(menu);

    const syncValue = () => {
      const opt = sel.options[sel.selectedIndex];
      const label = wrap.querySelector('.cs-value');
      if (label) label.textContent = opt ? opt.textContent : '';
      wrap.classList.toggle('is-placeholder', !opt || !opt.value);
    };

    const rebuild = () => {
      menu.innerHTML = '';
      for (let i = 0; i < sel.options.length; i++) {
        const o = sel.options[i];
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'cs-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', o.selected ? 'true' : 'false');
        item.dataset.value = o.value;
        item.textContent = o.textContent;
        menu.appendChild(item);
      }
      syncValue();
    };

    const open = () => {
      if (openCustomSelect && openCustomSelect !== wrap) closeCustomSelect();
      rebuild();
      wrap.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.hidden = false;
      openCustomSelect = wrap;
      positionCustomSelectMenu(trigger, menu);
      const sel2 = menu.querySelector('.cs-option[aria-selected="true"]') || menu.querySelector('.cs-option');
      if (sel2) {
        sel2.classList.add('is-active');
        if (sel2.scrollIntoView) sel2.scrollIntoView({ block: 'nearest' });
      }
    };

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (wrap.classList.contains('is-open')) closeCustomSelect();
      else open();
    });

    menu.addEventListener('click', (e) => {
      const item = e.target.closest('.cs-option');
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      sel.value = item.dataset.value;
      // The listeners already bound to this select only care about the change.
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      closeCustomSelect();
      trigger.focus();
    });

    // Prevent document click handler from closing menu when scrolling/tapping inside it
    menu.addEventListener('mousedown', (e) => e.stopPropagation());
    menu.addEventListener('touchstart', (e) => e.stopPropagation());
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    menu.addEventListener('touchmove', (e) => e.stopPropagation());
    menu.addEventListener('wheel', (e) => e.stopPropagation());

    // Arrow keys move the highlight, Enter commits, Escape cancels.
    wrap.addEventListener('keydown', (e) => {
      const items = Array.from(menu.querySelectorAll('.cs-option'));
      if (!items.length) return;

      if (e.key === 'Escape' && wrap.classList.contains('is-open')) {
        e.preventDefault();
        e.stopPropagation();
        closeCustomSelect();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!wrap.classList.contains('is-open')) { open(); return; }
        const cur = items.findIndex(i => i.classList.contains('is-active'));
        const next = e.key === 'ArrowDown'
          ? Math.min(items.length - 1, cur + 1)
          : Math.max(0, cur <= 0 ? 0 : cur - 1);
        items.forEach(i => i.classList.remove('is-active'));
        items[next].classList.add('is-active');
        if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        if (wrap.classList.contains('is-open')) {
          const active = menu.querySelector('.cs-option.is-active');
          if (active) {
            e.preventDefault();
            e.stopPropagation();
            sel.value = active.dataset.value;
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            closeCustomSelect();
          }
        }
      }
    });

    // If some other code changes the value, reflect it in the trigger.
    sel.addEventListener('change', syncValue);

    sel._csSync = syncValue;
    syncValue();
  }

  function enhanceAllSelects(root) {
    (root || document).querySelectorAll('select').forEach(buildCustomSelect);
  }

  // One listener closes the open list, whichever one it is.
  document.addEventListener('click', (e) => {
    if (!openCustomSelect) return;
    if (!openCustomSelect.contains(e.target)) closeCustomSelect();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openCustomSelect) closeCustomSelect();
  });
  // Reposition fixed menu on page scroll instead of closing it
  window.addEventListener('scroll', () => {
    if (openCustomSelect) {
      const trigger = openCustomSelect.querySelector('.cs-trigger');
      const menu = openCustomSelect.querySelector('.cs-menu');
      if (trigger && menu && !menu.hidden) {
        positionCustomSelectMenu(trigger, menu);
      }
    }
  }, true);
  window.addEventListener('resize', () => closeCustomSelect());

  /**
   * Selects also arrive after boot - modals build their markup on demand and
   * some are populated from the database. A MutationObserver catches them as
   * they land, which is far cheaper than re-scanning on every click.
   */
  function watchForSelects() {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.tagName === 'SELECT') buildCustomSelect(node);
          else if (node.querySelectorAll) {
            const found = node.querySelectorAll('select');
            for (const s of found) buildCustomSelect(s);
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Boot on DOM Ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      initApp();
      enhanceAllSelects();
      watchForSelects();
    });
  } else {
    initApp();
    enhanceAllSelects();
    watchForSelects();
  }

  // Expose for anything that populates options late.
  window.marbsApp.enhanceSelects = enhanceAllSelects;
  window.marbsApp.syncSelect = (sel) => { if (sel && sel._csSync) sel._csSync(); };

})();
