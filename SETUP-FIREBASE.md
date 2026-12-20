# Turning on free sign-in (Firebase, about 10 minutes)

Firebase's free **Spark** plan needs no card. Steps 1 to 7 are already done for the project `celestial-constitution`.

1. Go to <https://console.firebase.google.com>, click **Create a project**, name it `ccc-study-guide`, and turn Google Analytics off.
2. **Build → Authentication → Get started → Email/Password → Enable → Save.**
3. **Authentication → Settings → Authorized domains → Add domain:** `onnijoseph.github.io`
4. **Build → Firestore Database → Create database.** Pick a location close to your readers (for example `europe-west2`, London). Start in **production mode**.
5. **Firestore Database → Rules:** replace everything with the contents of [`firestore.rules`](firestore.rules), then click **Publish**.
6. **Project settings (gear icon) → General → Your apps → Web (`</>`)**: name it `study-guide` and click **Register app**. Do not tick Firebase Hosting.
7. Copy the `firebaseConfig = { ... }` values into [`firebase-config.js`](firebase-config.js), replacing `null`:

```js
window.CCC_FIREBASE = {
  apiKey: "…",
  authDomain: "ccc-study-guide-xxxx.firebaseapp.com",
  projectId: "ccc-study-guide-xxxx",
  storageBucket: "…",
  messagingSenderId: "…",
  appId: "…"
};
```

These values only identify the project and are safe to publish. Who can read what is enforced by `firestore.rules`: each reader can read, change and delete only their own record.

## Launch gate (must be in place before 31 December 2026)

The book on the website is encrypted. The key is kept in Firestore in the record `users/Boa1626rwBW0kEqUX73zCLrHFtE3`, which belongs to the account `book-release-key@example.com`. **Do not delete that account or that record**, or nobody will be able to open the book.

**Firestore Database → Rules:** replace everything with the current contents of [`firestore.rules`](firestore.rules), then click **Publish**. These rules:

- give the key only to signed-in readers, and only from 31 December 2026, 00:00 West Africa Time (`timestamp.value(1798671600000)`);
- let new readers save a profile only from launch;
- let each reader read and change only their own record.

Until these rules are published the book stays locked for everyone, even after launch. To move the launch time, change the number in both `firestore.rules` and `gate.js` (milliseconds since 1 January 1970 UTC), then publish the rules again.

## What readers get

- **Create account** (from launch, on the first page): full name, email, password, parish and role (Member, Worker-in-Training, Evangelist / Leader, Shepherd, Teacher / Class Leader, Other), with a consent tick box.
- **Sign in** on any device. Completed chapters, ticked steps and notes sync automatically, and anything done before signing in is added to the account.
- **My account:** progress per volume, "Continue" to the next chapter, edit details, sign out (back to the sign-in page), password reset by email, and delete account (password required).
- **Printable edition:** "Download the PDF" on the book's home page.

## Free-plan limits

These are well beyond a parish's needs: 50,000 sign-ins a month, 50,000 reads and 20,000 writes a day, and 1 GB of storage.

Password-reset emails come from `noreply@<project>.firebaseapp.com`. You can change the sender name under **Authentication → Templates**.
