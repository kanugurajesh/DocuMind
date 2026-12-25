import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { PaperScene } from "@/components/motion/paper-scene";

interface AuthPageProps {
  children: ReactNode;
}

export function AuthPage({ children }: AuthPageProps) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-2 lg:grid-rows-1">
      <div className="relative isolate flex flex-col justify-between gap-10 bg-primary px-5 py-6 text-white sm:px-8 lg:p-12 [&_:focus-visible]:outline-white">
        <PaperScene
          arrangement="panel"
          className="absolute inset-0 -z-10 bg-primary max-lg:hidden"
        />
        <Link href="/" className="self-start rounded-md">
          <Logo />
        </Link>
        <blockquote className="page land hidden max-w-md -rotate-1 p-8 font-serif text-xl leading-relaxed text-foreground shadow-lifted lg:block">
          The river rose 3.6 metres in the winter of 2020 and damaged 112 homes.{" "}
          <mark className="mark mark-sweep [--delay:1100ms] [--marker:var(--color-marker-1)]">
            A flood barrier upstream of the old bridge was completed in 2023 at
            a cost of 14 million euros
          </mark>
          , and the town has not flooded since.
        </blockquote>
        <p className="hidden max-w-60 text-lg text-white/90 lg:block">
          Every answer shows the passage it came from.
        </p>
      </div>
      <main className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}

// Clerk's forms bring their own
export function AuthHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <>
      <h1 className="mb-2 text-4xl font-bold">{title}</h1>
      <p className="mb-8 text-lg text-muted-foreground">{description}</p>
    </>
  );
}
