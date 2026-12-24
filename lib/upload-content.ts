import JSZip from "jszip";

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// A Word document is compressed, and a small file can unpack to gigabytes.
// Reading the text of one that unpacks to 10 MB, enough for hundreds of pages,
// takes about 800 MB of memory, and it grows with the size.
const MAX_UNPACKED_MB = 10;

const INVALID_DOCX = "This file isn't a valid Word document (.docx).";

// Why a file isn't what its type claims, or can't be processed. Null if it looks
// right. Only reads the parts that identify the format, so a damaged file can
// still fail later.
export async function getContentError(
  type: string,
  content: Buffer,
): Promise<string | null> {
  switch (type) {
    case "application/pdf":
      // PDF readers accept a few bytes before the header
      return content.subarray(0, 1024).includes("%PDF-")
        ? null
        : "This file isn't a valid PDF.";
    case DOCX:
      // A ZIP archive, where the names of the files inside aren't compressed
      if (
        !content.subarray(0, 4).equals(Buffer.from("PK\x03\x04")) ||
        !content.includes("[Content_Types].xml") ||
        !content.includes("word/")
      ) {
        return INVALID_DOCX;
      }
      return getUnpackedError(content);
    case "text/plain":
      // Binary files contain zero bytes, and so does text saved as UTF-16
      return content.includes(0)
        ? "This isn't a plain text file. If it is text, save it as UTF-8 and try again."
        : null;
    default:
      return "Unsupported file type.";
  }
}

// Unpacks the archive to measure it, since the sizes it states can be false.
// Nothing is kept, and it stops at the limit. Uses the library that reads the
// document later, so both see the same files in it.
async function getUnpackedError(content: Buffer): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(content);
    let left = MAX_UNPACKED_MB * 1024 * 1024;
    for (const file of Object.values(zip.files)) {
      left -= await measure(file, left);
      if (left < 0) {
        return "This Word document is too large once unpacked. Split it into smaller files and try again.";
      }
    }
    return null;
  } catch {
    return INVALID_DOCX;
  }
}

// The unpacked size of a file, or a number above the limit if it is larger
function measure(file: JSZip.JSZipObject, limit: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const stream = file.nodeStream();
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        stream.pause(); // unpacks no more
        resolve(size);
      }
    });
    stream.on("end", () => resolve(size));
    stream.on("error", reject);
  });
}
