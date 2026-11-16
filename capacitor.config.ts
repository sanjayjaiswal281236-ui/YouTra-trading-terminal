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
      'ais-pre-ukiwoxzq7gyn342x7gid2o-327306794524.europe-west2.run.app',
      'ais-dev-ukiwoxzq7gyn342x7gid2o-327306794524.europe-west2.run.app',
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
