import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.expensetracker.app',
  appName: 'Expense Tracker',
  webDir: 'www',
  server: { androidScheme: 'https' }
};

export default config;
