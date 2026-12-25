import { SignUp } from "@clerk/nextjs";
import { AuthHeading, AuthPage } from "@/components/auth/auth-page";
import { LocalSignUpForm } from "@/components/auth/local-sign-up-form";
import { clerkFormAppearance } from "@/lib/clerk-appearance";

const isLocalAuth = process.env.NEXT_PUBLIC_AUTH_MODE === "local";

export default function Page() {
  return (
    <AuthPage>
      {isLocalAuth ? (
        <>
          <AuthHeading
            title="Create an account"
            description="It's free. You can start with sample documents."
          />
          <LocalSignUpForm />
        </>
      ) : (
        <SignUp appearance={clerkFormAppearance} />
      )}
    </AuthPage>
  );
}
