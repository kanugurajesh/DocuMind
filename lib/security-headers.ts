// Headers sent with every response, set in next.config.ts. They are fixed when
// the app is built, so changing the login mode or the Clerk key needs a rebuild.

export function getSecurityHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "Content-Security-Policy", value: getContentSecurityPolicy() },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" }, // for older browsers
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=()",
    },
  ];
}

function getContentSecurityPolicy(): string {
  const isDev = process.env.NODE_ENV === "development";
  const policy: Record<string, string[]> = {
    "default-src": ["'self'"],
    // Next.js puts inline scripts in its pages. Allowing only those needs a
    // nonce, which would stop every page from being rendered ahead of time.
    "script-src": ["'self'", "'unsafe-inline'"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "connect-src": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  if (isDev) {
    policy["script-src"].push("'unsafe-eval'"); // React's debugging tools
    policy["connect-src"].push("ws:"); // reloading on changes
  }

  if (process.env.NEXT_PUBLIC_AUTH_MODE !== "local") {
    // What Clerk lists for its sign-in forms and bot check, without the parts
    // for payments: https://clerk.com/docs/guides/secure/best-practices/csp-headers
    const clerk = getClerkOrigin();
    const botCheck = "https://challenges.cloudflare.com";
    const protect = "https://*.protect.clerk.com";
    policy["script-src"].push(...clerk, botCheck, protect);
    policy["connect-src"].push(
      ...clerk,
      `${protect}:*`,
      "https://clerk-telemetry.com",
      "https://*.clerk-telemetry.com",
    );
    policy["img-src"].push("https://img.clerk.com");
    policy["frame-src"] = ["'self'", botCheck, protect];
  }

  return Object.entries(policy)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

// The Clerk server this app talks to, which its publishable key contains:
// pk_test_ or pk_live_, then "<host>$" in base64
function getClerkOrigin(): string[] {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const encoded = key.match(/^pk_(?:test|live)_(.+)$/)?.[1] ?? "";
  const host = Buffer.from(encoded, "base64").toString().replace(/\$$/, "");
  return /^[a-z0-9.-]+\.[a-z]+$/i.test(host) ? [`https://${host}`] : [];
}
