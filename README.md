# marbslf

## Email verification

Registration and unverified sign-ins try the branded EmailJS message first and
automatically fall back to Firebase's own verification email. For EmailJS to
deliver to the person who registered:

1. Open the template `template_waxreim` in the EmailJS dashboard.
2. Set **To Email** to `{{to_email}}` exactly (not a fixed address).
3. Set **From Name** to `{{from_name}}`, **Reply To** to `{{reply_to}}`, and the
   subject to `Verify your MarbsLF email`.
4. Paste the body from `emailjs-template.html`.

If EmailJS rejects the recipient (`422 The recipients address is corrupted`),
the app uses Firebase's email instead, so registration is never blocked. For the
branded link to return to the deployed site, add the production domain (for
example `marbslf.vercel.app`) to **Firebase Console → Authentication → Settings
→ Authorized domains**.
