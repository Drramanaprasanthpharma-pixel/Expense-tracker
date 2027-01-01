import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.expensetracker.app',
  appName: 'Expense Tracker',
  webDir: '.',
  server: { androidScheme: 'https' }
};

export default config;
