// Grants (or revokes) admin access to an existing Firebase Auth user.
//
//   npm run set-admin -- someone@example.com            grant
//   npm run set-admin -- someone@example.com --revoke   revoke
//
// Create the user first: Firebase Console → Authentication → Users → Add user.
// Needs the same FIREBASE_SERVICE_ACCOUNT as the API (reads server/.env).
import { auth } from '../src/firebase.js';

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error('Usage: npm run set-admin -- <email> [--revoke]');
  process.exit(1);
}

const revoke = flag === '--revoke';
const user = await auth.getUserByEmail(email).catch(() => null);
if (!user) {
  console.error(`No Firebase user with email ${email}. Add them in Firebase Console → Authentication first.`);
  process.exit(1);
}

const claims = { ...(user.customClaims || {}) };
if (revoke) delete claims.admin;
else claims.admin = true;

await auth.setCustomUserClaims(user.uid, claims);
// Revoking refresh tokens forces existing sessions to pick up the change.
await auth.revokeRefreshTokens(user.uid);
console.log(`${revoke ? 'Revoked' : 'Granted'} admin for ${email} (uid ${user.uid}). They must sign in again.`);
process.exit(0);
