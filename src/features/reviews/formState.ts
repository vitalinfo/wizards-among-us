// Result shape for the review form. Outside the "use server" module, which may
// only export async functions.
//
// A refusal always says why: the reason is the key of the sentence the form
// shows (`errors.<reason>` in the author's own messages).
export type ReviewActionState =
  | { status: "idle" | "invalid" | "done" }
  | { status: "blocked"; reason: string };

export const initialReviewActionState: ReviewActionState = { status: "idle" };
