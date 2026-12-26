import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.itx3010.kinovault',
  appName: '101',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    backgroundColor: '#0b0b0f',
    allowMixedContent: true
  }
};

export default config;
