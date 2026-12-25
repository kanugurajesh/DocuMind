import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { getSecurityHeaders } from "./security-headers";

const KEY = `pk_test_${Buffer.from("happy-cat-1.clerk.accounts.dev$").toString("base64")}`;

function getPolicy() {
  const value = getSecurityHeaders().find(
    ({ key }) => key === "Content-Security-Policy",
  )?.value;
  return Object.fromEntries(
    (value ?? "").split("; ").map((directive) => {
      const [name, ...values] = directive.split(" ");
      return [name, values];
    }),
  );
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_AUTH_MODE = "local";
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = KEY;
  Object.assign(process.env, { NODE_ENV: "production" });
});

test("with local login the page can only talk to this app", () => {
  const policy = getPolicy();
  assert.deepEqual(policy["connect-src"], ["'self'"]);
  assert.deepEqual(policy["script-src"], ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(policy["frame-ancestors"], ["'none'"]);
});

test("Clerk's server is taken from the publishable key", () => {
  process.env.NEXT_PUBLIC_AUTH_MODE = "cloud";
  const policy = getPolicy();
  for (const name of ["script-src", "connect-src"]) {
    assert.ok(policy[name].includes("https://happy-cat-1.clerk.accounts.dev"));
  }
});

test("a malformed key can't add anything to the policy", () => {
  process.env.NEXT_PUBLIC_AUTH_MODE = "cloud";
  for (const host of ["*", "evil.com; script-src *", ""]) {
    const encoded = Buffer.from(`${host}$`).toString("base64");
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_test_${encoded}`;
    assert.deepEqual(getPolicy()["script-src"], [
      "'self'",
      "'unsafe-inline'",
      "https://challenges.cloudflare.com",
      "https://*.protect.clerk.com",
    ]);
  }
});

test("eval is only allowed in development", () => {
  assert.ok(!getPolicy()["script-src"].includes("'unsafe-eval'"));
  Object.assign(process.env, { NODE_ENV: "development" });
  assert.ok(getPolicy()["script-src"].includes("'unsafe-eval'"));
});
