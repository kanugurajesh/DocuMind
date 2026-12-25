import type { Metadata } from "next";
import { Literata, Schibsted_Grotesk } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { AuthProvider } from "@/components/providers/auth-provider";
import "./globals.css";

const ui = Schibsted_Grotesk({
  variable: "--font-ui",
  subsets: ["latin", "latin-ext"],
});

// Only for text quoted from documents
const documentText = Literata({
  variable: "--font-document",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Documind: ask your documents",
  description:
    "Upload PDF, Word and text files, ask questions in plain language, and see the exact passages behind every answer.",
  authors: [{ name: "Kanugu Rajesh", url: "https://github.com/kanugurajesh" }],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${ui.variable} ${documentText.variable} antialiased`}>
        <AuthProvider>
          {children}
          <Toaster
            toastOptions={{
              style: {
                background: "var(--color-foreground)",
                color: "#fff",
                borderRadius: "8px",
                fontSize: "0.9375rem",
                maxWidth: "26rem",
              },
              success: {
                iconTheme: {
                  primary: "var(--color-marker-4)",
                  secondary: "var(--color-foreground)",
                },
              },
              error: {
                iconTheme: {
                  primary: "var(--color-marker-2)",
                  secondary: "var(--color-foreground)",
                },
              },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
