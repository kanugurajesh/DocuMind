import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
  PutObjectCommand,
  type PutObjectCommandOutput,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { logError, logInfo } from "../log";

let s3Client: S3Client | null = null;
let bucketReady: Promise<void> | null = null;

function getStorageMode(): "local" | "cloud" {
  return process.env.STORAGE_MODE === "local" ? "local" : "cloud";
}

function getLocalEndpoint(): string {
  return process.env.STORAGE_LOCAL_ENDPOINT ?? "http://localhost:9000";
}

// Set for Backblaze B2, and unset for AWS S3
function getCloudEndpoint(): string | undefined {
  return process.env.AWS_S3_ENDPOINT || undefined;
}

// Backblaze B2 keeps every version of a file, so a plain delete only hides it
function keepsDeletedFiles(): boolean {
  return getStorageMode() === "cloud" && getCloudEndpoint() !== undefined;
}

export function getS3Client(): S3Client {
  if (!s3Client) {
    if (getStorageMode() === "local") {
      s3Client = new S3Client({
        region: "us-east-1",
        endpoint: getLocalEndpoint(),
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.STORAGE_LOCAL_ACCESS_KEY ?? "minioadmin",
          secretAccessKey: process.env.STORAGE_LOCAL_SECRET_KEY ?? "minioadmin",
        },
      });
    } else {
      const endpoint = getCloudEndpoint();
      s3Client = new S3Client({
        region: process.env.AWS_REGION!,
        ...(endpoint && {
          endpoint,
          forcePathStyle: true,
          // B2 refuses requests with the checksum headers the SDK adds by default
          requestChecksumCalculation: "WHEN_REQUIRED",
          responseChecksumValidation: "WHEN_REQUIRED",
        }),
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
        },
      });
    }
  }
  return s3Client;
}

export function getBucketName(): string {
  if (getStorageMode() === "local") {
    return process.env.STORAGE_LOCAL_BUCKET_NAME ?? "documind";
  }
  return process.env.AWS_S3_BUCKET_NAME!;
}

// Initialize bucket (create if doesn't exist)
export async function initializeBucket() {
  const s3 = getS3Client();
  const bucketName = getBucketName();

  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
    logInfo("Storage bucket exists and is accessible");
  } catch (error: any) {
    const notFound =
      error.name === "NotFound" || error.$metadata?.httpStatusCode === 404;

    if (notFound && getStorageMode() === "local") {
      // MinIO doesn't pre-provision buckets like AWS accounts typically do
      await s3.send(new CreateBucketCommand({ Bucket: bucketName }));
      logInfo("Local storage bucket created", { bucket: bucketName });
    } else if (notFound) {
      logError("S3 bucket not found", error, { bucket: bucketName });
      throw error;
    } else {
      logError("Error accessing storage bucket", error);
      throw error;
    }
  }
}

// Upload file buffer to S3
export async function uploadFileBuffer(
  fileName: string,
  fileBuffer: Buffer,
  contentType: string,
  userId: string,
  docId: string,
): Promise<{ blobUrl: string; uploadResponse: PutObjectCommandOutput }> {
  // MinIO doesn't pre-provision buckets; ensure it exists before the first upload.
  if (!bucketReady) {
    bucketReady = initializeBucket().catch((error) => {
      bucketReady = null;
      throw error;
    });
  }
  await bucketReady;

  const s3 = getS3Client();
  const bucketName = getBucketName();

  // Create a unique key with user and document context
  const key = `${userId}/${docId}/${fileName}`;

  // Sanitize metadata values for HTTP headers - remove control characters and non-ASCII
  const sanitizeHeaderValue = (value: string): string => {
    return (
      value
        // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is removed
        .replace(/[\x00-\x1F\x7F-\xFF]/g, "") // Remove control chars and non-ASCII
        .replace(/[\r\n]/g, "") // Remove line breaks
        .trim()
    );
  };

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    Body: fileBuffer,
    ContentType: contentType,
    Metadata: {
      userId: sanitizeHeaderValue(userId),
      docId: sanitizeHeaderValue(docId),
      originalName: sanitizeHeaderValue(fileName),
      uploadedAt: new Date().toISOString(),
    },
  });

  try {
    const uploadResponse = await s3.send(command);

    // Construct the storage URL (path-style for MinIO and B2, virtual-hosted-style for AWS)
    const endpoint =
      getStorageMode() === "local" ? getLocalEndpoint() : getCloudEndpoint();
    const blobUrl = endpoint
      ? `${endpoint}/${bucketName}/${key}`
      : `https://${bucketName}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;

    return {
      blobUrl,
      uploadResponse,
    };
  } catch (error) {
    logError("Error uploading file to S3", error);
    throw error;
  }
}

// Download file from S3
export async function downloadFile(key: string): Promise<Buffer> {
  const s3 = getS3Client();
  const bucketName = getBucketName();

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  try {
    const response = await s3.send(command);

    if (!response.Body) {
      throw new Error("No body in S3 response");
    }

    // Convert stream to buffer
    const chunks: Uint8Array[] = [];
    const reader = response.Body.transformToWebStream().getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }

    // Calculate total length
    const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);

    // Create buffer and copy data
    const buffer = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }

    return Buffer.from(buffer);
  } catch (error) {
    logError("Error downloading file from S3", error);
    throw error;
  }
}

// Get file download URL (with presigned URL for temporary access)
export async function getFileDownloadUrl(
  key: string,
  expiresInMinutes: number = 60,
): Promise<string> {
  const s3 = getS3Client();
  const bucketName = getBucketName();

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  try {
    const signedUrl = await getSignedUrl(s3, command, {
      expiresIn: expiresInMinutes * 60, // Convert minutes to seconds
    });

    return signedUrl;
  } catch (error) {
    logError("Error generating download URL", error);
    throw error;
  }
}

// Delete every version of the files under a prefix, and the markers that hide
// them. With `onlyKey`, of that one file.
async function deleteVersions(prefix: string, onlyKey?: string): Promise<void> {
  const s3 = getS3Client();
  const bucketName = getBucketName();
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;

  do {
    const page: ListObjectVersionsCommandOutput = await s3.send(
      new ListObjectVersionsCommand({
        Bucket: bucketName,
        Prefix: prefix,
        KeyMarker: keyMarker,
        VersionIdMarker: versionIdMarker,
      }),
    );
    await Promise.all(
      [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]
        .filter(({ Key }) => onlyKey === undefined || Key === onlyKey)
        .map(({ Key, VersionId }) =>
          s3.send(
            new DeleteObjectCommand({ Bucket: bucketName, Key, VersionId }),
          ),
        ),
    );
    keyMarker = page.NextKeyMarker;
    versionIdMarker = page.NextVersionIdMarker;
  } while (keyMarker);
}

// Delete file from S3
export async function deleteFile(key: string): Promise<void> {
  if (keepsDeletedFiles()) {
    try {
      return await deleteVersions(key, key);
    } catch (error) {
      logError("Error deleting file from S3", error);
      throw error;
    }
  }

  const s3 = getS3Client();
  const bucketName = getBucketName();

  const command = new DeleteObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  try {
    await s3.send(command);
  } catch (error) {
    logError("Error deleting file from S3", error);
    throw error;
  }
}

// Delete all of a user's files, including any with no document record
export async function deleteUserFiles(userId: string): Promise<void> {
  if (keepsDeletedFiles()) {
    try {
      // The slash keeps "user_1" from matching "user_10"
      return await deleteVersions(`${userId}/`);
    } catch (error) {
      logError("Error deleting user files", error);
      throw error;
    }
  }

  const s3 = getS3Client();
  let continuationToken: string | undefined;

  do {
    let page: ListObjectsV2CommandOutput;
    try {
      page = await s3.send(
        new ListObjectsV2Command({
          Bucket: getBucketName(),
          // The slash keeps "user_1" from matching "user_10"
          Prefix: `${userId}/`,
          ContinuationToken: continuationToken,
        }),
      );
    } catch (error) {
      // The local bucket is only created by the first upload
      if (
        getStorageMode() === "local" &&
        (error as Error).name === "NoSuchBucket"
      ) {
        return;
      }
      logError("Error listing user files", error);
      throw error;
    }

    await Promise.all(
      (page.Contents ?? []).map(({ Key }) => Key && deleteFile(Key)),
    );
    continuationToken = page.NextContinuationToken;
  } while (continuationToken);
}

// Get file metadata
export async function getFileMetadata(key: string) {
  const s3 = getS3Client();
  const bucketName = getBucketName();

  const command = new HeadObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  try {
    const response = await s3.send(command);
    return {
      contentLength: response.ContentLength,
      contentType: response.ContentType,
      lastModified: response.LastModified,
      metadata: response.Metadata,
    };
  } catch (error) {
    logError("Error getting file metadata", error);
    throw error;
  }
}

// List files for a user
export async function listUserFiles(userId: string) {
  const s3 = getS3Client();
  const bucketName = getBucketName();

  const command = new ListObjectsV2Command({
    Bucket: bucketName,
    Prefix: `${userId}/`,
  });

  try {
    const response = await s3.send(command);
    return response.Contents || [];
  } catch (error) {
    logError("Error listing user files", error);
    throw error;
  }
}

export default {
  getS3Client,
  getBucketName,
  initializeBucket,
  uploadFileBuffer,
  downloadFile,
  getFileDownloadUrl,
  deleteFile,
  deleteUserFiles,
  getFileMetadata,
  listUserFiles,
};
