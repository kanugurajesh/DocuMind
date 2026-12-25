import { SignInButton, SignUpButton } from "@clerk/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Connections } from "@/components/landing/connections";
import { Demo } from "@/components/landing/demo";
import { Steps } from "@/components/landing/steps";
import { PaperScene } from "@/components/motion/paper-scene";
import { RevealHeading, RevealRows } from "@/components/motion/reveal";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { Button, type ButtonProps } from "@/components/ui/button";
import { currentUser } from "@/lib/auth";

const isLocalAuth = process.env.NEXT_PUBLIC_AUTH_MODE === "local";
const REPOSITORY = "https://github.com/kanugurajesh/DocuMind";
const DEVELOPER_LINKS = [
  { label: "GitHub", href: "https://github.com/kanugurajesh" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/kanugurajesh" },
  { label: "Email", href: "mailto:rajeshkanugu.work@gmail.com" },
];

const facts = [
  {
    title: "Your files stay yours",
    description:
      "Other users can't search, open or see them. Files are private, and download links expire after 10 minutes.",
  },
  {
    title: "Deleting means deleting",
    description:
      "The file goes, and so do its passages and its place in the graph. Deleting your account removes everything.",
  },
  {
    title: "Who reads your text",
    description:
      "Google Gemini processes your documents and questions to answer them. Run Documind yourself with local models, and nothing leaves your machine.",
  },
];

function SignUp({ children, ...props }: ButtonProps) {
  return isLocalAuth ? (
    <Button asChild {...props}>
      <Link href="/sign-up">{children}</Link>
    </Button>
  ) : (
    <SignUpButton mode="modal">
      <Button {...props}>{children}</Button>
    </SignUpButton>
  );
}

function SignIn({ children, ...props }: ButtonProps) {
  return isLocalAuth ? (
    <Button asChild {...props}>
      <Link href="/sign-in">{children}</Link>
    </Button>
  ) : (
    <SignInButton mode="modal">
      <Button {...props}>{children}</Button>
    </SignInButton>
  );
}

export default async function Home() {
  const user = await currentUser();

  if (user) {
    redirect("/dashboard");
  }

  return (
    <div className="overflow-x-clip">
      <SmoothScroll />
      <div className="bg-primary text-white [&_:focus-visible]:outline-white">
        <div className="relative isolate flex min-h-[max(100svh,38rem)] flex-col">
          <PaperScene
            arrangement="hero"
            drops
            className="absolute inset-0 -z-10 bg-primary [mask-image:linear-gradient(#000_82%,transparent)]"
          />
          <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
            <Logo />
            <SignIn className="bg-foreground hover:bg-foreground/85">
              Sign in
            </SignIn>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 px-5 pb-[46svh] pt-6 sm:px-8 landscape:flex landscape:flex-col landscape:justify-center landscape:pb-16 landscape:pt-0">
            <h1 className="text-[clamp(3.25rem,min(15vw,11svh),7rem)] font-bold leading-[0.92] tracking-[-0.045em] landscape:text-[clamp(3rem,min(7.6vw,14.5svh),8rem)]">
              {["Ask your", "documents.", "See where", "it says so."].map(
                (line, index) => (
                  <span key={line} className="rise-line">
                    <span style={{ animationDelay: `${index * 90}ms` }}>
                      {line}{" "}
                    </span>
                  </span>
                ),
              )}
            </h1>
            <p className="enter mt-6 max-w-md text-pretty text-lg leading-relaxed text-white/90 [--delay:450ms] sm:text-xl">
              Documind answers questions about your files in plain language, and
              marks the exact passages behind every answer.
            </p>
            <div className="enter mt-7 flex flex-wrap items-center gap-3 [--delay:560ms]">
              <SignUp variant="paper" size="lg">
                Create a free account
              </SignUp>
              <Button asChild variant="inverse" size="lg">
                <a href="#demo">See it answer</a>
              </Button>
            </div>
          </main>
        </div>

        <section
          id="demo"
          aria-label="An example"
          className="mx-auto max-w-7xl px-5 pb-20 pt-10 sm:px-8 lg:pb-28 lg:pt-16"
        >
          <Demo />
        </section>
      </div>

      <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-28">
        <RevealHeading className="mb-14 max-w-2xl text-3xl font-bold leading-tight sm:text-5xl">
          From a pile of files to an answer you can check
        </RevealHeading>
        <Steps />
      </section>

      <section className="bg-card">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20 lg:py-28">
          <div>
            <RevealHeading className="mb-5 text-3xl font-bold leading-tight sm:text-4xl">
              The same name turns up in more than one file
            </RevealHeading>
            <p className="max-w-prose text-lg leading-relaxed text-muted-foreground">
              Documind notes the people, places and organizations in everything
              you add, and draws how your files connect. Open the graph to find
              links you didn't know to ask about.
            </p>
          </div>
          <div>
            <Connections layout="wide" className="max-sm:hidden" />
            <Connections layout="tall" className="mx-auto max-w-md sm:hidden" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-28">
        <RevealHeading className="mb-10 text-3xl font-bold leading-tight sm:text-5xl">
          What happens to your documents
        </RevealHeading>
        <RevealRows>
          {facts.map(({ title, description }) => (
            <div
              key={title}
              className="relative grid gap-2 py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12"
            >
              <span
                data-line=""
                className="absolute inset-x-0 top-0 h-px origin-left bg-input"
              />
              <dt className="text-xl font-bold">{title}</dt>
              <dd className="max-w-prose text-lg leading-relaxed text-muted-foreground">
                {description}
              </dd>
            </div>
          ))}
        </RevealRows>
      </section>

      <section className="relative isolate bg-primary text-white [&_:focus-visible]:outline-white">
        <PaperScene
          arrangement="around"
          className="absolute inset-0 -z-10 bg-primary"
        />
        <div className="mx-auto flex min-h-[80svh] max-w-7xl flex-col items-center justify-center gap-8 px-5 py-24 text-center sm:px-8">
          <div>
            <RevealHeading className="mb-4 text-4xl font-bold leading-[1.05] sm:text-7xl">
              Ask your first question
            </RevealHeading>
            <p className="text-lg text-white/90">
              No files to hand? Start with the four sample documents.
            </p>
          </div>
          <SignUp variant="paper" size="lg">
            Create a free account
          </SignUp>
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Logo className="text-base" />
          <a href={REPOSITORY} className="link py-2">
            Source code
          </a>
        </div>
        <address className="flex flex-wrap items-center gap-x-5 not-italic">
          <span className="w-full py-2 sm:w-auto">
            Developed by Kanugu Rajesh
          </span>
          {DEVELOPER_LINKS.map(({ label, href }) => (
            <a key={label} href={href} className="link py-2">
              {label}
            </a>
          ))}
        </address>
      </footer>
    </div>
  );
}
