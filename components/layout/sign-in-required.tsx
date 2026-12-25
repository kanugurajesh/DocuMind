import Link from "next/link";
import { Button } from "@/components/ui/button";

export function SignInRequired({ reason }: { reason: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="mb-3 text-3xl font-bold">You're signed out</h1>
        <p className="mb-6 text-lg text-muted-foreground">{reason}</p>
        <Button asChild>
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </div>
    </div>
  );
}
