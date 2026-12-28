import "@fontsource-variable/inter";
import "./globals.css";
import { Navigation } from "./navigation.jsx";
export const metadata = {
  title: "Rolefold — Job workspace",
  description: "Browse technology jobs in India and manage your job search profile.",
  icons: { icon: "/favicon.svg" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body><Navigation />{children}</body>
    </html>
  );
}
