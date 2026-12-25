import { SignInButton, SignUpButton } from "@clerk/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Connections } from "@/components/landing/connections";
import { Demo } from "@/components/landing/demo";
import { Button, type ButtonProps } from "@/components/ui/button";
import { currentUser } from "@/lib/auth";

const isLocalAuth = process.env.NEXT_PUBLIC_AUTH_MODE === "local";
const REPOSITORY = "https://github.com/kanugurajesh/DocuMind";
const DEVELOPER_LINKS = [
  { label: "GitHub", href: "https://github.com/kanugurajesh" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/kanugurajesh" },
  { label: "Email", href: "mailto:rajeshkanugu.work@gmail.com" },
];

const steps = [
  {
    title: "Add your files",
    description:
      "PDF, Word or plain text, up to 4.5 MB each. Documind reads them in the background and tells you when they're ready.",
  },
  {
    title: "Ask in your own words",
    description:
      "It searches by meaning, not by matching words. If the first search leaves a gap, it searches again with what it learned.",
  },
  {
    title: "Check the passage",
    description:
      "Every number in an answer opens the text it came from. If your files don't cover a question, the answer says so.",
  },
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
      <div className="bg-primary text-white [&_:focus-visible]:outline-white">
        <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <SignIn variant="inverse">Sign in</SignIn>
        </header>

        <main className="mx-auto max-w-7xl px-5 pb-20 pt-8 sm:px-8 lg:pb-28 lg:pt-12">
          <h1 className="text-[clamp(2.5rem,8.2vw,7.25rem)] font-bold leading-[0.95] tracking-[-0.045em]">
            <span className="block">Ask your documents.</span>
            <span className="block">See where it says so.</span>
          </h1>
          <div className="mb-14 mt-8 flex flex-col items-start gap-6 lg:mb-16 lg:flex-row lg:items-center lg:gap-12">
            <p className="max-w-xl text-pretty text-lg leading-relaxed text-white/90 sm:text-xl">
              Documind answers questions about your files in plain language, and
              marks the exact passages behind every answer.
            </p>
            <SignUp variant="paper" size="lg">
              Create a free account
            </SignUp>
          </div>
          <Demo />
        </main>
      </div>

      <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-28">
        <h2 className="mb-12 max-w-2xl text-3xl font-bold leading-tight sm:text-4xl">
          From a pile of files to an answer you can check
        </h2>
        <ol className="grid gap-10 md:grid-cols-3 md:gap-12">
          {steps.map(({ title, description }, index) => (
            <li key={title}>
              <h3 className="mb-2 text-xl font-bold">
                {index + 1}. {title}
              </h3>
              <p className="max-w-prose leading-relaxed text-muted-foreground">
                {description}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-card">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20 lg:py-28">
          <div>
            <h2 className="mb-5 text-3xl font-bold leading-tight sm:text-4xl">
              The same name turns up in more than one file
            </h2>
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
        <h2 className="mb-10 text-3xl font-bold leading-tight sm:text-4xl">
          What happens to your documents
        </h2>
        <dl className="border-t border-input">
          {facts.map(({ title, description }) => (
            <div
              key={title}
              className="grid gap-2 border-b border-input py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12"
            >
              <dt className="text-xl font-bold">{title}</dt>
              <dd className="max-w-prose text-lg leading-relaxed text-muted-foreground">
                {description}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="bg-primary text-white [&_:focus-visible]:outline-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-8 px-5 py-20 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:py-24">
          <div>
            <h2 className="mb-3 text-3xl font-bold leading-tight sm:text-5xl">
              Ask your first question
            </h2>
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
