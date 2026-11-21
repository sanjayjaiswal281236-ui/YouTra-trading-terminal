import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sanjay.capitalrenkobot',
  appName: 'Youtra Multi Portfolio Bot',
  webDir: 'dist',
  backgroundColor: '#050811',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
    allowNavigation: [
      'youtra-multi-portfolio-bot-294365060456.europe-west3.run.app',
    ],
  },
  ios: {
    contentInset: 'always',
    allowsLinkPreview: false,
    scrollEnabled: true,
    backgroundColor: '#050811',
    preferredContentMode: 'mobile',
  },
  android: {
    backgroundColor: '#050811',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
