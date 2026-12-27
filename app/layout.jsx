import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "Rolefold — Job workspace",
  description: "Review your resume, skills and job preferences.",
  icons: { icon: "/favicon.svg" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
