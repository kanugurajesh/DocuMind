// Makes Clerk's own forms and dialogs look like the rest of the app. Styles are
// objects because Clerk's CSS wins over Tailwind's classes, which are layered.
export const clerkAppearance = {
  variables: {
    colorPrimary: "#1d3fbb",
    colorText: "#141c33",
    colorTextSecondary: "#505b75",
    colorDanger: "#b3261e",
    borderRadius: "8px",
    fontFamily: "var(--font-ui), system-ui, sans-serif",
    fontSize: "0.9375rem",
  },
  elements: {
    formButtonPrimary: {
      backgroundImage: "none",
      boxShadow: "none",
      "&::after": { display: "none" },
    },
  },
};

// The first step of each form. Clerk would name the app as its dashboard does.
export const clerkLocalization = {
  signIn: {
    start: {
      title: "Welcome back",
      titleCombined: "Welcome back",
      subtitle: "Sign in to your documents.",
      subtitleCombined: "Sign in to your documents.",
    },
  },
  signUp: {
    start: {
      title: "Create an account",
      subtitle: "It's free. You can start with sample documents.",
    },
  },
};

// For a form that fills a page. Its heading is the page's title, because it
// changes with each step, such as "Check your email".
export const clerkFormAppearance = {
  elements: {
    rootBox: { width: "100%" },
    cardBox: { width: "100%", maxWidth: "100%", boxShadow: "none" },
    card: {
      padding: "2px", // room for the focus rings
      background: "transparent",
      border: "none",
      boxShadow: "none",
    },
    header: { textAlign: "left", gap: "0.5rem" },
    headerTitle: {
      fontSize: "2.25rem",
      fontWeight: 700,
      lineHeight: 1.1,
      letterSpacing: "-0.02em",
    },
    headerSubtitle: { fontSize: "1.125rem", lineHeight: 1.55 },
    footer: { background: "none" },
  },
};
