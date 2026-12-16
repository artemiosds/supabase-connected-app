import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

// Only object content and metadata go into the private staging directory.
// Hashed filenames prevent S3 object names from escaping that directory.
export async function backupR2({ client, commands, bucket, outputDir }) {
  const objectDir = join(outputDir, "objects");
  await mkdir(objectDir, { recursive: true, mode: 0o700 });
  const seenKeys = new Set();
  const seenTokens = new Set();
  const objects = [];
  let continuationToken;
  do {
    const page = await client.send(
      new commands.ListObjectsV2Command({
        Bucket: bucket,
        ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
      }),
    );
    for (const item of page.Contents ?? []) {
      if (
        typeof item.Key !== "string" ||
        !item.Key ||
        typeof item.ETag !== "string" ||
        !Number.isSafeInteger(item.Size) ||
        item.Size < 0 ||
        seenKeys.has(item.Key)
      ) {
        throw new Error("Invalid or repeated R2 object metadata.");
      }
      seenKeys.add(item.Key);
      const result = await client.send(
        new commands.GetObjectCommand({ Bucket: bucket, Key: item.Key, IfMatch: item.ETag }),
      );
      if (!result.Body || result.ETag !== item.ETag || result.ContentLength !== item.Size) {
        throw new Error("R2 object changed or has inconsistent metadata during backup.");
      }
      const filename = createHash("sha256").update(item.Key, "utf8").digest("hex");
      const digest = createHash("sha256");
      let bytes = 0;
      const measure = new Transform({
        transform(chunk, _encoding, callback) {
          bytes += chunk.length;
          digest.update(chunk);
          callback(null, chunk);
        },
      });
      const source = result.Body instanceof Readable ? result.Body : Readable.from(result.Body);
      await pipeline(
        source,
        measure,
        createWriteStream(join(objectDir, filename), { flags: "wx", mode: 0o600 }),
      );
      if (bytes !== item.Size) throw new Error("Incomplete R2 object download.");
      objects.push({
        key: item.Key,
        file: "objects/" + filename,
        size_bytes: bytes,
        sha256: digest.digest("hex"),
        content_type: result.ContentType ?? null,
        etag: item.ETag,
      });
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    if (page.IsTruncated && (!continuationToken || seenTokens.has(continuationToken))) {
      throw new Error("Invalid R2 pagination token.");
    }
    if (continuationToken) seenTokens.add(continuationToken);
  } while (continuationToken);

  objects.sort((a, b) => a.key.localeCompare(b.key));
  const manifest = {
    bucket,
    object_count: objects.length,
    total_size_bytes: objects.reduce((sum, item) => sum + item.size_bytes, 0),
    objects,
  };
  await writeFile(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  return manifest;
}

async function main() {
  const account = process.env.R2_BACKUP_ACCOUNT_ID ?? "";
  const bucket = process.env.R2_BACKUP_BUCKET_NAME ?? "";
  const accessKeyId = process.env.R2_BACKUP_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.R2_BACKUP_SECRET_ACCESS_KEY ?? "";
  if (!/^[a-f0-9]{32}$/i.test(account) || !/^[a-z0-9][a-z0-9.-]{1,62}$/.test(bucket)) {
    throw new Error("Invalid R2 backup account or bucket configuration.");
  }
  if (!accessKeyId || !secretAccessKey) throw new Error("Missing R2 read-only credentials.");
  const sdk = await import("@aws-sdk/client-s3");
  const client = new sdk.S3Client({
    region: "auto",
    endpoint: "https://" + account + ".r2.cloudflarestorage.com",
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  try {
    const manifest = await backupR2({
      client,
      commands: sdk,
      bucket,
      outputDir: process.argv[2] ?? "backup/storage/r2",
    });
    console.log(
      "R2 backup: " + manifest.object_count + " objects; " + manifest.total_size_bytes + " bytes.",
    );
  } finally {
    client.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    // Never print object keys, signed URLs, response bodies or credentials to CI logs.
    console.error("R2 backup failed; no complete encrypted artifact should be published.");
    process.exitCode = 1;
  });
}
