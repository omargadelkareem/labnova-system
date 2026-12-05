# Labnova Firebase development setup

This branch adds a Firebase Realtime Database + Firebase Email/Password Auth development integration. It does **not** connect to a Firebase project until you configure it.

## 1. Create or choose a Firebase project
In Firebase Console, enable Authentication > Sign-in method > Email/Password and create a development test user. Create a Realtime Database instance. Do not use real patient information.

## 2. Configure the web client
Copy `apps/web/.env.example` to `apps/web/.env.local` and set all VITE_FIREBASE_* variables using Firebase Console > Project settings > Your apps > Web app config. Set `VITE_LABNOVA_LAB_ID` to a lab ID you choose (for example `demo-lab`). The web config values are public identifiers; **never** put service account private keys or admin secrets in the web client.

## 3. Deploy rules
Review `database.rules.json` and publish to the intended **development** Realtime Database using Firebase Console > Realtime Database > Rules. The rules deny all writes to medical results, reports, audit and QC. They require a lab membership for reads.

## 4. Bootstrap access in Firebase Console
After creating the user in Firebase Authentication, copy their UID. In Realtime Database **using the Firebase Console as the project administrator**, create:
```json
{
 "labMembers": {
  "demo-lab": {
   "YOUR_AUTH_UID": {
    "active": true,
    "role": "admin"
   }
  }
 }
}
```
Replace `demo-lab` with the exact value of VITE_LABNOVA_LAB_ID and `YOUR_AUTH_UID` with the actual user UID. Do not overwrite an existing database root when adding these paths.

## 5. Run
```sh
npm install
npm run dev:web
```
Open http://localhost:5173 and sign in. The home page now opens the Firebase workspace by default.

## Available in this development increment
- Firebase Authentication sign-in and sign-out
- Per-lab membership gate and RTDB read subscriptions
- Patient registration and listing
- Test catalog creation, search and starter import of 20 illustrative common tests
- Order registration with patient, branch and multiple tests
- Admin branch and inventory starter forms
- Dashboard counts and sidebar for planned modules

## Critical limitations
- The UI shows navigation and read-only views for other modules, but **sample tracking, medical result entry/validation, billing, reporting, QC, instrument interfaces, staff management, audit recording, and Clinova integration are not implemented**.
- This is not production-ready. Current Firebase rules are a starting security layer, not a completed medical authorization model.
- No server-side validation, immutable audit trail, electronic result sign-off, backup/restore validation, or clinical safety verification.
- Starter catalog entries are illustrative and require laboratory verification of specimen types, methods, reference intervals, and pricing.
- Never use actual patient data until these requirements have been implemented and tested.
