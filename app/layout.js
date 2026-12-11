import "./globals.css";
export const metadata = { title: "Smart Expense Tracker" };
export default function RootLayout({ children }) {
  return (<html lang="en-IN"><body><meta name="viewport" content="width=device-width, initial-scale=1" />{children}</body></html>);
}
