# BuzzMaster – Real-Time Multiplayer Buzzer Application

**Fastest Finger First – Real-Time Buzzer Challenge**

BuzzMaster is a responsive, real-time multiplayer buzzer web application built with **React.js**, **Vite**, **JavaScript (ES6+)**, **CSS3**, **Lucide React**, and **Supabase** (PostgreSQL, Auth, Realtime, and atomic `SECURITY DEFINER` RPC functions).

---

## Project Structure

```text
buzzmaster/
├── public/
│   └── favicon.svg
├── supabase/
│   └── schema.sql               # Complete DB schema, indexes, RLS, Realtime, and atomic RPCs
├── src/
│   ├── components/
│   │   ├── ConnectionBanner.jsx # Loading, error, env-check, and Realtime status alerts
│   │   ├── Header.jsx           # Top navigation bar, live sync pill, mute toggle, sign out
│   │   ├── HomePage.jsx         # Landing page with Create Session, Join Session, Quick Join
│   │   ├── HostAuth.jsx         # Supabase email/password authentication for hosts
│   │   ├── HostDashboard.jsx    # Multi-host controls, codes, invites, roster, warnings, history
│   │   ├── JoinSession.jsx      # Participant join form with duplicate-name & reconnect checks
│   │   ├── ParticipantDashboard.jsx # Waiting room, giant BUZZ button, winner lock, tab monitor
│   │   └── RoundHistory.jsx     # Shared round history & previous winners list
│   ├── hooks/
│   │   ├── useSessionRealtime.js # Supabase Postgres Changes + Presence live state sync
│   │   └── useTabSwitchDetector.js # document.visibilitychange + window blur/focus detection
│   ├── lib/
│   │   ├── sessionStorage.js    # Reconnect-safe participant token & active session persistence
│   │   ├── sound.js             # Web Audio API synthesizer for buzzer/winner/countdown SFX
│   │   └── supabaseClient.js    # Safe Supabase client initialization
│   ├── test/
│   │   ├── setup.js
│   │   └── buzzmaster.test.jsx  # Component, tab-switch, and concurrency unit tests
│   ├── App.jsx
│   ├── index.css
│   └── main.jsx
├── .env.example
├── index.html
├── netlify.toml
├── package.json
├── vercel.json
└── vite.config.js
```

---

## Supabase Setup Instructions

1. **Create a Supabase Project**
   - Go to [https://supabase.com](https://supabase.com) and create a new project.
2. **Run the Database Schema & RPC Script**
   - Open **SQL Editor** in your Supabase Dashboard.
   - Copy the entire contents of `supabase/schema.sql` and click **Run**.
   - This creates:
     - Tables: `sessions`, `hosts`, `host_invites`, `participants`, `participant_secrets`, `rounds`, `buzzer_winners`, `buzzer_attempts`, `tab_switch_warnings`
     - Row Level Security (RLS) policies protecting mutations and host-only data
     - Atomic PostgreSQL functions (`submit_buzz` using `SELECT ... FOR UPDATE` + `UNIQUE(round_id)`, `create_buzz_session`, `create_host_invite`, `accept_host_invite`, `join_buzz_session`, `host_control_round`, `record_tab_switch`, `update_participant_status`, `end_buzz_session`)
     - `supabase_realtime` publication entries with `REPLICA IDENTITY FULL`
3. **Configure Authentication**
   - In **Authentication -> Providers -> Email**, ensure Email provider is enabled.
   - *(Optional for quick testing)*: If you want newly registered hosts to sign in immediately without email verification, toggle off **Confirm email** under **Authentication -> Providers -> Email**.
4. **Configure Environment Variables**
   - Copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
   - Fill in your project's public keys from **Project Settings -> API**:
     ```env
     VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
     VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
     ```
   - **Security Note:** Never expose your `service_role` or secret key in `.env` or frontend code.

---

## Local Development & Testing

```bash
npm install
npm run dev
```

Run automated tests and production build verification:

```bash
npm test
npm run build
```

---

## Deployment (Netlify or Vercel)

Both `netlify.toml` and `vercel.json` are included for SPA routing (`/* -> /index.html`).

### Deploy to Vercel
1. Import the repository/folder in Vercel.
2. Framework Preset: **Vite** (Build Command: `npm run build`, Output Directory: `dist`).
3. Add Environment Variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy.

### Deploy to Netlify
1. Connect the repository/folder in Netlify (`netlify.toml` is auto-detected).
2. Add Environment Variables in **Site configuration -> Environment variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Deploy.

### Post-Deployment Auth URL Setup
In Supabase **Authentication -> URL Configuration**, add your deployed Netlify/Vercel URL to **Site URL** and **Redirect URLs**.
