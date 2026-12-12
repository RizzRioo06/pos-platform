import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.CAPACITOR_SERVER_URL?.trim() || "https://admin.example.invalid";
const cleartext = process.env.CAPACITOR_SERVER_CLEARTEXT === "true";

const config: CapacitorConfig = {
  appId: 'com.ahnyarhouse.pos',
  appName: 'AhnyarHousePOS',
  webDir: 'dist',
  server: {
    url: serverUrl,
    cleartext,
  },
};

export default config;
