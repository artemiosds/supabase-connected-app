import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { backupR2 } from "./backup-r2-storage.mjs";

class ListObjectsV2Command {
  constructor(input) {
    this.input = input;
  }
}
class GetObjectCommand {
  constructor(input) {
    this.input = input;
  }
}
const commands = { ListObjectsV2Command, GetObjectCommand };
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("exports paginated objects, preserves original keys, and verifies SHA-256", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "primus-r2-backup-"));
  try {
    const files = new Map([
      ["tenant/contrato.pdf", Buffer.from("fixture A")],
      ["../manifest.json", Buffer.from("fixture B")],
    ]);
    const client = {
      async send(command) {
        if (command instanceof ListObjectsV2Command) {
          const key = command.input.ContinuationToken ? "../manifest.json" : "tenant/contrato.pdf";
          return {
            Contents: [{ Key: key, ETag: '"fixture"', Size: files.get(key).length }],
            IsTruncated: !command.input.ContinuationToken,
            NextContinuationToken: "page2",
          };
        }
        assert.equal(command.input.IfMatch, '"fixture"');
        const data = files.get(command.input.Key);
        return {
          Body: Readable.from([data]),
          ETag: '"fixture"',
          ContentLength: data.length,
          ContentType: "application/octet-stream",
        };
      },
    };
    const manifest = await backupR2({ client, commands, bucket: "private-fixture", outputDir });
    assert.equal(manifest.object_count, 2);
    for (const item of manifest.objects) {
      assert.match(item.file, /^objects\/[a-f0-9]{64}$/);
      const bytes = await readFile(join(outputDir, item.file));
      assert.deepEqual(bytes, files.get(item.key));
      assert.equal(item.sha256, digest(bytes));
    }
    assert.deepEqual(
      JSON.parse(await readFile(join(outputDir, "manifest.json"), "utf8")),
      manifest,
    );
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("rejects a modified object rather than creating a successful manifest", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "primus-r2-backup-"));
  try {
    const client = {
      async send(command) {
        if (command instanceof ListObjectsV2Command) {
          return { Contents: [{ Key: "fixture", ETag: '"old"', Size: 1 }] };
        }
        return { Body: Readable.from([Buffer.from("x")]), ETag: '"new"', ContentLength: 1 };
      },
    };
    await assert.rejects(
      backupR2({ client, commands, bucket: "private-fixture", outputDir }),
      /changed or has inconsistent metadata/,
    );
    await assert.rejects(readFile(join(outputDir, "manifest.json")), { code: "ENOENT" });
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
