// Server logs: one JSON object per line in production, so that log tools can
// filter by field, and plain text elsewhere.
//
// Never pass document text, questions, entity names or file names. Use IDs,
// counts and timings.

type Fields = Record<string, string | number | boolean | null | undefined>;

export function logInfo(message: string, fields?: Fields): void {
  write("info", message, fields);
}

// The one place every server error passes through
export function logError(
  message: string,
  error: unknown,
  fields?: Fields,
): void {
  write("error", message, fields, describeError(error));
}

interface ErrorDescription {
  name: string;
  message: string;
  code?: string | number;
  status?: number;
  stack?: string;
  cause?: ErrorDescription;
}

const MAX_CAUSES = 3;

// Only chosen fields: errors from HTTP clients and databases can also carry the
// request or response, and with it the text of a document
export function describeError(error: unknown, depth = 0): ErrorDescription {
  if (!(error instanceof Error)) {
    return { name: "Unknown", message: `Threw a ${typeof error}` };
  }
  const { code, status } = error as { code?: unknown; status?: unknown };
  const frames = error.stack
    ?.split("\n")
    .filter((line) => /^\s+at /.test(line))
    .join("\n");
  return {
    name: error.name,
    // The JSON parser quotes the text it couldn't read
    message: error instanceof SyntaxError ? "Invalid syntax" : error.message,
    ...((typeof code === "string" || typeof code === "number") && { code }),
    ...(typeof status === "number" && { status }),
    ...(frames && { stack: frames }),
    ...(error.cause !== undefined &&
      depth < MAX_CAUSES && { cause: describeError(error.cause, depth + 1) }),
  };
}

function write(
  level: "info" | "error",
  message: string,
  fields: Fields = {},
  error?: ErrorDescription,
): void {
  const print = level === "error" ? console.error : console.log;
  if (process.env.NODE_ENV === "production") {
    const time = new Date().toISOString();
    print(JSON.stringify({ ...fields, level, time, message, error }));
    return;
  }
  const details = Object.entries(fields).map(
    ([key, value]) => `${key}=${value}`,
  );
  print([message, ...details].join(" ") + (error ? formatError(error) : ""));
}

function formatError({
  name,
  message,
  stack,
  cause,
}: ErrorDescription): string {
  return `\n${name}: ${message}${stack ? `\n${stack}` : ""}${
    cause ? `\nCaused by:${formatError(cause)}` : ""
  }`;
}
