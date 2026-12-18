# Gmail Guardian

Clean up a Gmail inbox from the browser: find the newsletters you never read and unsubscribe, empty Spam, clear old Promotions, and sort senders into their own folders.

It is a static React + Vite single-page app with **no backend**. Google sign-in goes through Firebase Authentication, and the browser then calls the Gmail REST API directly with the user's OAuth token.

![Subscriptions view](docs/subscriptions.png)

**Live demo:** https://gmail-guardian-one.vercel.app/?demo

**Try it without a Google account:** open the app with `?demo` (for example `http://localhost:5173/?demo`), or click *"Or try the demo with a sample mailbox"* on the sign-in page. Demo mode uses a made-up mailbox held in memory. It makes no Google or Gmail calls and nothing leaves the tab.

## Features

- **Overview**: Inbox, Unread, Promotions, Social, Updates, Spam and Trash counts at a glance. Each figure opens the place to act on it (Spam opens the Empty Spam sweep, Inbox opens a scan of your inbox, and so on), shows the change since your last visit (stored in this browser only), and a **You could clear** panel estimates how much Spam, Trash and month-old Promotions/Social mail a clean-up would remove. Counts marked ≈ are Gmail's own search estimates. The storage figure is a floor: Gmail has no size total for a search, so it counts only emails over 1 MB.
- **Subscriptions**: scans recent mail headers, groups them by sender, ranks senders by volume and unread rate, and unsubscribes:
  - **1-click** (RFC 8058 `List-Unsubscribe-Post`): fully automatic.
  - **Email** (`mailto:` unsubscribe): sends the unsubscribe email from the user's Gmail.
  - **Web page**: opens the sender's unsubscribe page in a new tab.
  - **Find link in email**: for senders without an unsubscribe header, reads their latest email and finds the unsubscribe link in the footer (several languages supported).
  - Trash all, archive all, report as spam, or **block** a sender with a Gmail filter. Bulk selection works too.
  - **Check if they stopped**: after the 2-day grace period, finds senders that ignored the unsubscribe.
- **Quick clean**: empty Spam, trash Promotions/Social older than 30 days, archive stale Updates, mark Promotions read, remove large old attachments, or run any Gmail search. **Empty Trash** deletes permanently, so it needs one extra Google permission and asks you to type `DELETE` first.
- **Organize**: give a sender its own folder. The app creates a coloured Gmail label, moves existing emails into it, and adds a Gmail filter so new emails are sorted automatically. It also suggests the senders that crowd your inbox the most.
- **Activity**: a log of every change, with **Undo** for recent actions.
- **Light and dark themes**: follows your device by default; the System / Light / Dark switch in the top bar (and on the sign-in page) remembers your choice in this browser.

| Overview | Quick clean |
| --- | --- |
| ![Overview](docs/overview.png) | ![Quick clean](docs/quick-clean.png) |

## Privacy and safety

- **Your mail stays in your browser.** There is no server: the app talks to the Gmail API straight from the browser. No email content, headers or tokens are sent anywhere else or stored on a server.
- The Gmail access token is kept in `sessionStorage` and is cleared when the tab closes. The unsubscribe history, sorting rules and activity log live in the browser's `localStorage`.
- By default the app asks only for the `gmail.modify` scope, which **cannot permanently delete** mail, so every clean-up moves messages to Gmail's Trash (recoverable for 30 days). Only **Empty Trash** deletes permanently. It asks for the full `https://mail.google.com/` scope at that moment.
- Revoke access at any time at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Tech stack

React 19, Vite, Firebase Authentication (Google provider), Gmail REST API, plain CSS. Firebase Hosting for deployment.

## Design and credits

The interface follows the design method of [Darkroom](https://github.com/alexandruiftimi-ns/darkroom) by Alexandru Iftimi (MIT licence): colours named by job with one action accent, a single spacing scale, hairline rules instead of shadows and card stripes, sentence-case labels, tabular figures, skeletons while data loads, and state-only motion with a reduced-motion path. No Darkroom code or assets are included.

Fonts are self-hosted from npm (no Google Fonts requests): [Public Sans](https://github.com/uswds/public-sans) and [Source Serif 4](https://github.com/adobe-fonts/source-serif), both under the SIL Open Font License 1.1, via `@fontsource-variable`.

## Run it locally

Requires Node.js 20 or later.

```bash
npm install
npm run dev          # http://localhost:5173  (demo: http://localhost:5173/?demo)
```

Without Firebase config the app shows a setup screen, and demo mode still works. To sign in with a real Gmail account, set up Firebase first (below), then:

```bash
cp .env.example .env.local   # paste your Firebase web app config values
npm run dev
```

`.env.local` is git-ignored. Never commit real values.

## Firebase and Google Cloud setup (one-time)

1. **Create a Firebase project** in the [Firebase console](https://console.firebase.google.com).
2. **Add a Web app**: Project settings → General → *Your apps* → `</>`. Copy the config values into `.env.local`.
3. **Enable Google sign-in**: Authentication → Sign-in method → Google → Enable.
4. **Enable the Gmail API**: in the [Google Cloud console](https://console.cloud.google.com), with the **same project** selected, go to APIs & Services → Library → *Gmail API* → Enable.
5. **Configure the OAuth consent screen** (Google Auth Platform → Branding / Audience / Data access):
   - Fill in the app name, support email and authorized domain (`<project>.web.app` plus any custom domain).
   - Under **Data access**, add these scopes:
     - `https://www.googleapis.com/auth/gmail.modify`: the main permission.
     - `https://www.googleapis.com/auth/gmail.settings.basic`: requested only when a user creates a filter (Organize, Block).
     - `https://mail.google.com/`: requested only when a user clicks **Empty Trash**.
   - Under **Audience**, keep the app in **Testing** and add your own Gmail address (and up to 100 testers) as **test users**.
6. **Authorized domains**: Authentication → Settings → Authorized domains. `localhost` and `<project>.web.app` are listed by default. Add any custom domain.

> **Going public.** `gmail.modify` is a *restricted* scope. While the app is in Testing, only listed test users can sign in, and they see an "unverified app" warning. Opening it to everyone requires Google's OAuth verification, which for restricted scopes includes a yearly third-party security assessment (CASA), a privacy policy and a homepage on a verified domain. Google's branding rules also limit using "Gmail" in an app's name.

## Deploy to Firebase Hosting

```bash
npm install -g firebase-tools
firebase login
firebase use --add      # pick your project (writes .firebaserc, which is git-ignored)
npm run deploy          # builds and deploys to https://<project>.web.app
```

## Project structure

| Path | Purpose |
| --- | --- |
| `src/firebase.js` | Firebase init and the Google provider with the Gmail scopes |
| `src/auth.jsx` | Sign-in, token storage (sessionStorage, about 1 hour) and the reconnect flow |
| `src/lib/gmail.js` | Gmail REST client with retry and back-off for rate limits |
| `src/lib/scanner.js` | Reads message headers and groups them by sender |
| `src/lib/unsubscribe.js` | Parses `List-Unsubscribe`, sends one-click POSTs, builds unsubscribe emails, finds links in email bodies |
| `src/lib/storage.js` | Per-user `localStorage` for history, rules and activity |
| `src/demo/` | Demo mode: a sample mailbox behind the same client interface as `lib/gmail.js` |
| `src/components/` | UI: Login, Dashboard, Overview, Subscriptions, QuickClean, Organize, Activity |

## How it works

**Token lifetime.** Firebase returns a Google access token that lasts 1 hour and is not refreshed. When it expires, the app shows a "Reconnect" screen and the user clicks once. Silent refresh would need a backend holding refresh tokens.

**One-click unsubscribe from the browser.** The POST is sent with `mode: 'no-cors'`. The sender receives the request, but browsers hide the response, so the app records the unsubscribe as *requested*. When the sender also offers a `mailto:` address, the app uses both channels.

**Limits.** Each bulk action processes up to 10,000 messages per run (run it again for more). Scans read up to 5,000 messages' headers at about 40–50 per second, within Gmail's per-user quota.

## License

[MIT](LICENSE)
