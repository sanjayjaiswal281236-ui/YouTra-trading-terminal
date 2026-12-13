const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktopApp: true,
  platform: process.platform,
  appId: 'com.sanjay.capitalrenkobot',
  appName: 'Youtra Multi Portfolio Bot',
  version: '1.0.0',
  defaultCloudBackendUrl: 'https://youtrabot.dynv6.net',
});
