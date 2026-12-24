import type { NextRequest } from "next/server";
import { handlers, RATE_LIMITED_CODE } from "@/auth";

export const { GET } = handlers;

// Auth.js reports a refused sign-in as a redirect URL with status 200 or 302.
// Answer 429 when the reason is the rate limit, keeping the URL that
// next-auth's signIn() reads the error from.
export async function POST(request: NextRequest) {
  const response = await handlers.POST(request);
  const url =
    response.headers.get("Location") ??
    (
      await response
        .clone()
        .json()
        .catch(() => null)
    )?.url;
  if (!url) return response;

  const code = new URL(url, request.url).searchParams.get("code");
  if (!code?.startsWith(RATE_LIMITED_CODE)) return response;
  return Response.json(
    { url },
    {
      status: 429,
      headers: { "Retry-After": code.slice(RATE_LIMITED_CODE.length) },
    },
  );
}
