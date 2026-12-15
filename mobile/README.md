# Darling Remote (Android)

Phone remote for the Darling desktop app. The PC stays the host: it runs the
bots and keeps the tokens. The phone shows the PC's state and flips its module
toggles, through a private Discord channel reached by a webhook. Everything on
the channel is encrypted end to end (AES-256-GCM) with the key from the pairing
QR. Protocol: `src/shared/link.ts` (shared with the desktop).

## Develop

```
npm install
npm run dev      # http://localhost:5199/?pair=1 links a fake PC
npm test         # client against a fake relay and the REAL desktop crypto
npm run build
```

In dev, `/dev/pc` switches the fake PC on and off, `/dev/payload` prints its
pairing code.

## Android build

No Android SDK is needed locally: `.github/workflows/android.yml` builds the
APK. On each published release it signs the APK and attaches it with
`darling-remote.json` (version, url, sha256), which the app reads to update
itself. Run the workflow by hand for a debug test build.

The version comes from `version` in `mobile/package.json`: bump it to ship an
update to phones. The signing key must never change.
