import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Document } from "@/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatFileSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }

  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(date));
}

export function isBeingProcessed(document: Document): boolean {
  return (
    document.processingStatus === "pending" ||
    document.processingStatus === "processing"
  );
}

export function getFileKind(fileType: string): "PDF" | "DOCX" | "TXT" {
  if (fileType.includes("pdf")) return "PDF";
  return fileType.includes("word") ? "DOCX" : "TXT";
}
