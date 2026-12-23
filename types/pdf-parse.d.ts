// The PDF.js build that ships inside pdf-parse, which has no types of its own.
// Only what lib/ai/processing.ts uses is declared.
declare module "pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js" {
  interface PdfPage {
    getTextContent(): Promise<{
      items: Array<{ str: string; transform: number[] }>;
    }>;
  }

  interface PdfDocument {
    numPages: number;
    getPage(pageNumber: number): Promise<PdfPage>;
    getMetadata(): Promise<{
      info?: { Title?: string; Author?: string; Subject?: string };
    }>;
    destroy(): Promise<void>;
  }

  const pdfjs: {
    getDocument(options: {
      data: Uint8Array;
      isEvalSupported?: boolean;
      useSystemFonts?: boolean;
    }): { promise: Promise<PdfDocument> };
  };
  export default pdfjs;
}
