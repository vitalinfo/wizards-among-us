import { DeleteObjectsCommand } from "@aws-sdk/client-s3";

import { getStorage, storageBucket } from "@/lib/storage/client";

// For the hand-run scripts, after their rows are committed. Not
// deleteStoredObjects: that one logs a failure by count and carries on, which
// is right inside a request but here would leave the person running this
// believing the files are gone. The rows are already committed, so a failure
// only needs the object deleted by hand — and for that, the key. Sets a
// failing exit code. Returns how many objects were removed.
export async function deleteObjectsOrReport(keys: string[]): Promise<number> {
  if (keys.length === 0) {
    return 0;
  }
  let failed = keys;
  try {
    const result = await getStorage().send(
      new DeleteObjectsCommand({
        Bucket: storageBucket(),
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    failed = (result.Errors ?? []).map((error) => error.Key ?? "(no key)");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
  }
  if (failed.length > 0) {
    console.error(
      `${failed.length} objects were NOT removed from the bucket — delete by hand:`,
    );
    for (const key of failed) {
      console.error(`  ${key}`);
    }
    process.exitCode = 1;
  }
  return keys.length - failed.length;
}
