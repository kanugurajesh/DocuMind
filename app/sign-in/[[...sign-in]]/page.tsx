import { SignIn } from "@clerk/nextjs";
import { AuthHeading, AuthPage } from "@/components/auth/auth-page";
import { LocalSignInForm } from "@/components/auth/local-sign-in-form";
import { clerkFormAppearance } from "@/lib/clerk-appearance";

const isLocalAuth = process.env.NEXT_PUBLIC_AUTH_MODE === "local";

export default function Page() {
  return (
    <AuthPage>
      {isLocalAuth ? (
        <>
          <AuthHeading
            title="Welcome back"
            description="Sign in to your documents."
          />
          <LocalSignInForm />
        </>
      ) : (
        <SignIn appearance={clerkFormAppearance} />
      )}
    </AuthPage>
  );
}
