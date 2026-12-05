import type { ApplicationStatus } from "@/db/enums";
import { isUuid } from "@/lib/uuid";

// `pnpm applications:purge`: every application of ONE status in ONE campaign
// removed, rows and stored files. The pure half — the arguments, and when an
// application must be left alone. The writes are in purgeQueries.ts.

// Only statuses nobody is acting on. A draft was never submitted; a rejection
// is final for the parent (CLAUDE.md, Phase 5). Anything past `submitted` has
// been decided in a family's favour or is with a volunteer.
export const PURGEABLE_STATUSES = [
  "draft",
  "rejected",
] as const satisfies readonly ApplicationStatus[];
export type PurgeableStatus = (typeof PURGEABLE_STATUSES)[number];

export const PURGE_USAGE =
  "Usage: pnpm applications:purge <campaign id> <draft|rejected> [--apply --admin <email>]";

export type PurgeArgs = {
  campaignId: string;
  status: PurgeableStatus;
  apply: boolean;
  adminEmail: string | undefined;
};

// Throws the usage line on anything it does not understand: a script that
// deletes must not guess what it was asked to delete.
export function parsePurgeArgs(argv: readonly string[]): PurgeArgs {
  const apply = argv.includes("--apply");
  const adminFlag = argv.indexOf("--admin");
  const adminValue = adminFlag === -1 ? undefined : argv[adminFlag + 1];
  const positional = argv.filter(
    (arg, index) =>
      !arg.startsWith("--") && (adminFlag === -1 || index !== adminFlag + 1),
  );
  const unknownFlag = argv.find(
    (arg) => arg.startsWith("--") && arg !== "--apply" && arg !== "--admin",
  );

  const [campaignId, status] = positional;
  if (
    positional.length !== 2 ||
    unknownFlag ||
    campaignId === undefined ||
    !isUuid(campaignId) ||
    !isPurgeableStatus(status)
  ) {
    throw new Error(PURGE_USAGE);
  }
  const adminEmail = adminValue?.startsWith("--") ? undefined : adminValue;
  if (apply && !adminEmail) {
    throw new Error(
      "--apply needs --admin <email>, the admin it is logged as.",
    );
  }

  return { campaignId, status, apply, adminEmail };
}

function isPurgeableStatus(
  value: string | undefined,
): value is PurgeableStatus {
  return (PURGEABLE_STATUSES as readonly string[]).includes(value ?? "");
}

// Neither should exist for a draft or a rejected application. Both are refused
// rather than removed along with it, because each means the application was
// somewhere this script does not expect:
// - an ACTIVE claim — a volunteer is holding the child;
// - a review about it — written after a fulfilment, so a history no purge of
//   rejected applications should be quietly erasing.
// A RELEASED claim is not a blocker: an approved application released and then
// reopened and rejected keeps its claim row, which goes with it (the row is
// the only thing the FK would otherwise refuse the delete over).
export type PurgeBlocker = "active_claim" | "has_reviews";

export function purgeBlocker(input: {
  claim: { releasedAt: Date | null } | null;
  reviewCount: number;
}): PurgeBlocker | null {
  if (input.claim && input.claim.releasedAt === null) {
    return "active_claim";
  }
  if (input.reviewCount > 0) {
    return "has_reviews";
  }
  return null;
}
