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

// For a form that is part of a page with its own title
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
    header: { display: "none" },
    footer: { background: "none" },
  },
};
