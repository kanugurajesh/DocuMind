import mammoth from "mammoth";
import { downloadFile } from "../storage/s3";

export interface ExtractedContent {
  text: string;
  metadata: {
    pageCount?: number;
    wordCount?: number;
    title?: string;
    author?: string;
    subject?: string;
  };
}

// Extract text content from different file types
export async function extractTextFromFile(
  blobName: string,
  fileType: string,
): Promise<ExtractedContent> {
  try {
    const fileBuffer = await downloadFile(blobName);

    switch (fileType) {
      case "application/pdf":
        return await extractTextFromPDF(fileBuffer);

      case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        return await extractTextFromWord(fileBuffer);

      case "text/plain":
        return extractTextFromTxt(fileBuffer);

      default:
        throw new Error(`Unsupported file type: ${fileType}`);
    }
  } catch (error) {
    console.error("Error extracting text from file:", error);
    throw error;
  }
}

// Extract text from PDF using LangChain
async function extractTextFromPDF(buffer: Buffer): Promise<ExtractedContent> {
  try {
    // Ensure buffer is valid
    if (!buffer || !Buffer.isBuffer(buffer)) {
      throw new Error("Invalid buffer provided to PDF parser");
    }

    console.log(`Processing PDF buffer of size: ${buffer.length} bytes`);

    // Use LangChain's PDF loader
    const { PDFLoader } = await import(
      "@langchain/community/document_loaders/fs/pdf"
    );

    // Create a Blob from the buffer for LangChain
    const blob = new Blob([new Uint8Array(buffer)], { type: "application/pdf" });

    // Create PDF loader instance
    const loader = new PDFLoader(blob, {
      splitPages: false, // We want all text in one document
      parsedItemSeparator: "\n", // Separate items with newlines
    });

    // Load and parse the PDF
    const docs = await loader.load();

    // Combine all document content
    const extractedText = docs.map((doc) => doc.pageContent).join("\n\n");

    // The loader nests PDF details under `pdf`; `docs` is always one entry
    // because the pages are merged, so it can't be used to count them
    const pdf = docs[0]?.metadata?.pdf;

    return {
      text: extractedText,
      metadata: {
        pageCount: pdf?.totalPages,
        wordCount: countWords(extractedText),
        title: pdf?.info?.Title || undefined,
        author: pdf?.info?.Author || undefined,
        subject: pdf?.info?.Subject || undefined,
      },
    };
  } catch (error) {
    console.error("Error parsing PDF with LangChain:", error);
    console.error(
      "Buffer info:",
      buffer ? `Buffer length: ${buffer.length}` : "No buffer provided",
    );

    throw new Error(
      `Failed to extract text from PDF: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

// Extract text from Word documents
async function extractTextFromWord(buffer: Buffer): Promise<ExtractedContent> {
  try {
    const result = await mammoth.extractRawText({ buffer });

    const text = result.value;
    const wordCount = countWords(text);

    return {
      text,
      metadata: {
        wordCount,
      },
    };
  } catch (error) {
    console.error("Error parsing Word document:", error);
    throw new Error("Failed to extract text from Word document");
  }
}

// Extract text from plain text files
function extractTextFromTxt(buffer: Buffer): ExtractedContent {
  const text = buffer.toString("utf-8");
  const wordCount = countWords(text);

  return {
    text,
    metadata: {
      wordCount,
    },
  };
}

// `"".split(/\s+/)` yields [""] and leading/trailing whitespace yields empty
// entries, so count only non-empty tokens
function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => word.length > 0).length;
}

// Split text into chunks
export interface TextChunk {
  id: string;
  text: string;
  startPosition: number;
  endPosition: number;
  chunkIndex: number;
  metadata?: Record<string, any>;
}

// 150 words, not more: small chunks rank the right passage higher, and ten of
// them fit a local model's context window (measured in eval/README.md)
export const DEFAULT_CHUNK_SIZE = 150;

export function chunkText(
  text: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
  overlap: number = 50,
): TextChunk[] {
  const chunks: TextChunk[] = [];
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  // Overlap must be smaller than the chunk, or the window would never advance
  const step = Math.max(1, chunkSize - Math.max(0, overlap));

  // No text at all (e.g. a scanned PDF with no text layer): no chunks, so the
  // pipeline reports a clear error instead of embedding an empty string
  if (words.length === 0) return chunks;

  if (words.length <= chunkSize) {
    // If text is smaller than chunk size, return as single chunk
    chunks.push({
      id: `chunk_0`,
      text: text.trim(),
      startPosition: 0,
      endPosition: text.length,
      chunkIndex: 0,
    });
    return chunks;
  }

  // Character offset of each word in the space-joined text, computed once
  // rather than re-joining every preceding word for each chunk (O(n²))
  const wordOffsets: number[] = [];
  let offset = 0;
  for (const word of words) {
    wordOffsets.push(offset);
    offset += word.length + 1;
  }

  let chunkIndex = 0;

  for (let startIndex = 0; startIndex < words.length; startIndex += step) {
    const endIndex = Math.min(startIndex + chunkSize, words.length);
    const chunkText = words.slice(startIndex, endIndex).join(" ");
    const startPosition = wordOffsets[startIndex];

    chunks.push({
      id: `chunk_${chunkIndex}`,
      text: chunkText,
      startPosition,
      endPosition: startPosition + chunkText.length,
      chunkIndex,
    });
    chunkIndex++;

    // The last window reached the end of the text; another would only
    // repeat words already covered by the overlap
    if (endIndex === words.length) break;
  }

  return chunks;
}

// Merge neighbouring chunks into groups of at most maxWords. Search wants small
// chunks, but entity extraction makes one LLM call per piece of text and works
// better with more context, so it runs on groups instead.
export function groupChunks<T extends { text: string }>(
  chunks: T[],
  maxWords: number = 600,
): T[][] {
  const groups: T[][] = [];
  let groupWords = 0;

  for (const chunk of chunks) {
    const words = countWords(chunk.text);
    const current = groups[groups.length - 1];
    if (current && groupWords + words <= maxWords) {
      current.push(chunk);
      groupWords += words;
    } else {
      groups.push([chunk]);
      groupWords = words;
    }
  }

  return groups;
}

// Clean and preprocess text
export function preprocessText(text: string): string {
  // Remove excessive whitespace
  let cleaned = text.replace(/\s+/g, " ").trim();

  // Remove common PDF artifacts
  cleaned = cleaned.replace(/\f/g, " "); // Form feed characters
  cleaned = cleaned.replace(/\r\n|\r|\n/g, " "); // Line breaks
  cleaned = cleaned.replace(/\u00A0/g, " "); // Non-breaking spaces

  // Remove excessive punctuation
  cleaned = cleaned.replace(/\.{3,}/g, "...");
  cleaned = cleaned.replace(/-{3,}/g, "---");

  // Normalize curly/backtick quotes to their ASCII equivalents
  cleaned = cleaned.replace(/[“”„]|``/g, '"');
  cleaned = cleaned.replace(/[‘’‚]|`/g, "'");

  return cleaned.trim();
}

export default {
  extractTextFromFile,
  chunkText,
  preprocessText,
};
