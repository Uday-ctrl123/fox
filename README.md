# Med-Bridge — Seamless Health Record System for Medical Emergencies

> **Academic prototype. Not clinically validated. Use synthetic data only.**
> Med-Bridge does not diagnose, prescribe, or direct clinical treatment. Identity resolution always runs in parallel with emergency care.

---

## Architecture Overview

- **Frontend:** Vite + React 18 + TypeScript (strict) + Tailwind CSS + `react-router-dom`
- **Backend:** Supabase (Auth, Postgres with strict Row Level Security, Deno/TypeScript Edge Functions)
- **Deployment:** Netlify (`netlify.toml` SPA fallback `/* -> /index.html 200`)
- **Dual Auth Clients:**
  - Hospital client (`hospitalSupabase`) uses `localStorage`.
  - Admin client (`adminSupabase`) uses a `sessionStorage` adapter (non-persistent across browser/tab closes).

---

## Environment Variables

Frontend (`.env` / Netlify Environment Variables — **never** put `service_role` here):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Supabase Edge Functions & `face-service` Secrets (set via `supabase secrets set` / `face-service` host — **never** in frontend `.env`):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `WEBAUTHN_RP_ID` (dev: `localhost`; prod: your Netlify hostname, e.g. `med-bridge.netlify.app`)
- `WEBAUTHN_ORIGINS` (comma-separated, e.g. `http://localhost:5173,https://med-bridge.netlify.app`)
- `FACE_SERVICE_URL` (dev: `http://localhost:8000`; prod: your Render/Railway/HF Spaces HTTPS URL)
- `FACE_SERVICE_KEY` (shared secret sent in `X-Face-Service-Key`)
- `FACE_DISTANCE_THRESHOLD` (default `0.68`)

---

## Setup, Migration & Deploy Commands

### 1. Local Frontend Setup
```bash
npm install
cp .env.example .env
# Edit .env with your VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

### 2. Run Database Migrations & Synthetic Seed (Supabase CLI)
```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>
supabase db push
```
Or execute `supabase/schema.sql` followed by `supabase/seed.sql` in the Supabase SQL Editor, then create your initial Admin Auth user and link it in `public.profiles`:
```sql
INSERT INTO public.profiles (user_id, role, hospital_id, full_name, must_change_password, account_status)
VALUES ('<ADMIN_AUTH_USER_UUID>', 'admin', NULL, 'System Administrator', FALSE, 'active');
```

### 3. Deploy Edge Functions
```bash
npx supabase functions deploy --use-api
```
*(Deploys `enroll-patient`, `enroll-dna`, `identify-patient`, `verify-dna`, `admin-manage-hospital`, `webauthn-register-options`, `webauthn-register-verify`, `webauthn-auth-options`, `webauthn-auth-verify`, `face-enroll`, `face-identify`, and `face-verify`.)*

### 3b. Run Face Recognition Service Locally (for Webcam Face Flow)
```powershell
cd face-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:FACE_SERVICE_KEY = "dev-local-face-secret"
uvicorn main:app --host 0.0.0.0 --port 8000
```
In a second terminal, serve Edge Functions locally (or set `FACE_SERVICE_URL` to a tunnel/hosted URL for remote functions):
```powershell
npx supabase secrets set WEBAUTHN_RP_ID=localhost WEBAUTHN_ORIGINS=http://localhost:5173 FACE_SERVICE_KEY=dev-local-face-secret FACE_DISTANCE_THRESHOLD=0.68
npx supabase functions serve --env-file supabase/.env
```

### 4. Verify & Build
```bash
npm run typecheck
npm test
npm run build
```

### 5. Deploy to Netlify
- Connect repository in Netlify (or run `netlify deploy --prod --dir=dist`).
- Build command: `npm run build`
- Publish directory: `dist`
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Netlify Site Settings -> Environment variables.

---

## Manual Verification Checklist (14 Test Cases — None Pre-Marked)

- [ ] **TC-01 Landing to Login Navigation:** From `/`, verify Hospital Staff Portal navigates to `/hospital/login` and System Admin Portal navigates to `/admin/login`.
- [ ] **TC-02 Enrolment Valid:** Sign in as an active hospital, complete `/hospital/enrol` with synthetic demographics + allergies/meds + consent checkbox, verify `MB-XXXX-XXXX-XXXX` Health Record ID is issued.
- [ ] **TC-03 Enrolment Missing Fields / Missing Consent:** Submit `/hospital/enrol` without required fields or without checking revocable consent; verify validation errors block submission.
- [ ] **TC-04 Duplicate Prevention:** Re-submit `/hospital/enrol` with the exact same synthetic full name, DOB, and emergency contact; verify 409 rejection and audit log entry.
- [ ] **TC-05 Biometric Match (Synthetic):** Enrol a synthetic biometric token via `BiometricsScannerModal`, then run `/hospital/identify` with the same token; verify candidate appears above threshold and requires explicit human confirmation before unlocking `/hospital/records/:patientId`.
- [ ] **TC-06 Biometric Poor Quality / Failure:** Trigger "Simulate Poor Quality" or "Simulate Timeout" in `BiometricsScannerModal`; verify case stays `open` and "Escalate to DNA fallback" becomes available.
- [ ] **TC-07 DNA Match (Synthetic):** Enrol or use seeded CODIS-13 STR profile, run `/hospital/dna/verify`, confirm match score meets threshold, and perform explicit human confirmation to link case.
- [ ] **TC-08 DNA Non-Match Reveals Nothing:** Submit a randomized non-matching CODIS-13 STR profile on `/hospital/dna/verify`; verify result shows `"Identity not confirmed"` with zero patient details exposed.
- [ ] **TC-09 Unauthenticated Function Call Rejected:** Call any Edge Function without a Bearer JWT (`curl` without Authorization header); verify HTTP 401 rejection.
- [ ] **TC-10 Cross-Hospital Access Denied:** Sign in as Hospital A and attempt to open `/hospital/records/<patient-from-hospital-B>` without a resolved emergency case at Hospital A; verify access denied and `RECORD_VIEW_DENIED` audit log.
- [ ] **TC-11 Audit Entry Created Without Sensitive Payload:** Inspect `/admin/audit` (and exported CSV) after enrolment, biometric lookup, DNA verify, and hospital management; verify no passwords, tokens, raw images, or DNA sequences appear.
- [ ] **TC-12 Supabase Outage Keeps Case Unresolved:** Temporarily point `VITE_SUPABASE_URL` to an unreachable host or offline network on `/hospital/identify`; verify clear outage message appears and emergency case remains unresolved without blocking care.
- [ ] **TC-13 Unauthorised Role Denied:** Attempt to sign in with a hospital email at `/admin/login` and an admin email at `/hospital/login`; verify immediate sign-out and clear rejection message. Also verify deactivated hospitals are blocked.
- [ ] **TC-14 Case Can Remain Unresolved:** Open an emergency case on `/hospital/identify`, click "Keep Case Unresolved & Continue Care", and verify case persists as `unresolved` on `/hospital` and `/admin/cases`.

---

## Real Webcam & WebAuthn Biometrics Manual Checklist (None Pre-Marked)

- [ ] **BM-01 Camera permission denied:** Deny webcam access; verify clear error message, tracks stopped, emergency case remains open.
- [ ] **BM-02 Camera busy:** Open webcam in another app, then scan; verify `NotReadableError` handled gracefully.
- [ ] **BM-03 No face:** Capture blank wall/empty frame; verify `422` rejection ("No face detected").
- [ ] **BM-04 Two faces:** Put two faces in frame; verify rejection ("Multiple faces detected").
- [ ] **BM-05 Spoof rejected:** Hold printed photo or phone-screen photo to webcam; verify anti-spoofing rejects and audits.
- [ ] **BM-06 Enrolled face found in IdentifyPatient:** Enrol face (3 frames), then identify with webcam; verify candidate appears and requires human confirm click.
- [ ] **BM-07 Different person not matched:** Scan an unenrolled person; verify `"Identity not confirmed"` and case stays unresolved.
- [ ] **BM-08 Fingerprint register succeeds:** Register via Windows Hello / Touch ID; verify `Fingerprint enrolled` chip.
- [ ] **BM-09 Fingerprint login returns right record:** Use Fingerprint Only mode; verify discoverable credential returns matching Health Record ID after server signature + counter verification.
- [ ] **BM-10 WebAuthn cancelled:** Cancel Windows Hello / Touch ID prompt; verify friendly cancellation message and case stays open.
- [ ] **BM-11 Replayed or expired challenge rejected:** Reuse or expire a challenge (>5 min); verify HTTP 400 rejection and audit log.
- [ ] **BM-12 Counter regression rejected:** Replay an assertion with `newCounter <= storedCounter` when `storedCounter > 0`; verify rejection.
- [ ] **BM-13 Revoked credential rejected:** Delete/revoke biometrics, then try authenticating with old passkey; verify rejection.
- [ ] **BM-14 Face-service offline:** Stop `uvicorn`, attempt face scan; verify clear error without blocking emergency care.
- [ ] **BM-15 Face + Fingerprint strong-match path:** Run default `Face + Finger (Rec.)` mode; verify both pass and `"Strong match"` badge renders before human confirm.
- [ ] **BM-16 Delete biometrics removes both:** Click `"Delete this person's biometrics"` on `PatientRecordView`; verify both `face_templates` and `webauthn_credentials` become inactive/revoked.

---

## Known Limitations

- **Laptop WebAuthn Is Device-Bound:** Platform WebAuthn credentials are bound to the enrolling laptop's TPM/Secure Enclave and accept any finger (or Windows Hello PIN, which the browser cannot distinguish from a finger) configured in that laptop's OS profile. It is **not** a 1:N cross-device biometric fingerprint database.
- **Unvalidated Face Recognition & Anti-Spoofing:** ArcFace cosine distance (`0.68` default) and MiniFASNet anti-spoofing are unvalidated academic prototype baselines and are **not** clinically or forensically validated.
- **DNA Matching Is Simulated:** 13-locus CODIS STR verification uses synthetic allele-overlap scoring.
- **Synthetic Data Only:** No real personally identifiable health information (PHI), raw biometric imagery, or real genetic sequences should ever be entered into this prototype.
