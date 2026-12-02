// Publishes ../firestore.rules to the Firebase project in FIREBASE_SERVICE_ACCOUNT.
//   npm run deploy-rules
import { readFile } from 'node:fs/promises';
import { getSecurityRules } from 'firebase-admin/security-rules';
import '../src/firebase.js';

const source = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8');
const ruleset = await getSecurityRules().releaseFirestoreRulesetFromSource(source);
console.log(`Published Firestore rules (ruleset ${ruleset.name.split('/').pop()})`);
process.exit(0);
