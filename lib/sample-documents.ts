// Served from public/examples
export const SAMPLE_FILES = [
  "calder-bridge-profile.txt",
  "ferry-operations-report.txt",
  "festival-handbook.txt",
  "supplier-review.txt",
];

// Joins facts from three of the files, so it shows citations and, when the
// first search misses one, a follow-up search
export const SAMPLE_QUESTION =
  "How much did the flood barrier cost in the town where the festival's lantern kits are made?";

// Its message is written for the user
export class UploadLimitError extends Error {}

// Upload the samples as the user's own documents, like any other file
export async function addSampleDocuments(): Promise<void> {
  // Settled, not all: the caller refreshes its list after a failure, by which
  // time the other uploads must have finished
  const results = await Promise.allSettled(
    SAMPLE_FILES.map(async (name) => {
      const file = await fetch(`/examples/${name}`);
      if (!file.ok) throw new Error(`Could not load ${name}`);

      const form = new FormData();
      form.append(
        "file",
        new File([await file.blob()], name, { type: "text/plain" }),
      );
      const upload = await fetch("/api/upload", { method: "POST", body: form });
      if (upload.status === 403 || upload.status === 429) {
        throw new UploadLimitError((await upload.json()).error);
      }
      if (!upload.ok) throw new Error(`Could not upload ${name}`);
    }),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}
