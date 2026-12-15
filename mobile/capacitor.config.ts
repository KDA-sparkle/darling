import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'dev.darling.remote',
  appName: 'Darling Remote',
  webDir: 'dist',
  // Never log requests: the webhook URL contains a secret.
  loggingBehavior: 'none',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false }
}

export default config
