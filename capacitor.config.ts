import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.itx3010.kinovault',
  appName: 'KinoVault',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    backgroundColor: '#141414',
    allowMixedContent: true
  }
};

export default config;
