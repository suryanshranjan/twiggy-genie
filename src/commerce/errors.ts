export type ErrorCode =
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_AREA"
  | "DIFFERENT_RESTAURANT"
  | "OVER_LIMIT"
  | "TOO_SLOW"
  | "CART_EMPTY"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "TOO_LATE_TO_CANCEL"
  | "TOO_MANY_REQUESTS";

/** A rule said no. The message is written for the user; the code is for programs. */
export class CommerceError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}
