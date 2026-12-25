const target = process.env.VELO_APK_TARGET || 'ops';
const isEss = target === 'ess';

const config = {
  appId: isEss ? 'com.eightstudio.velo.ess' : 'com.eightstudio.velo.ops',
  appName: isEss ? 'Velo ESS' : 'Velo Operations',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
