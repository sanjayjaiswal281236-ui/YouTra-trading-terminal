const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktopApp: true,
  platform: process.platform,
  appId: 'com.sanjay.capitalrenkobot',
  appName: 'Youtra Multi Portfolio Bot',
  version: '1.0.0',
  defaultCloudBackendUrl: 'https://ais-pre-ukiwoxzq7gyn342x7gid2o-327306794524.europe-west2.run.app',
});
