import * as crypto from "node:crypto";

export function generateId(): string {
  return crypto.randomBytes(3).toString("hex");
}

export function generateUniqueId(usedIds: ReadonlySet<string>): string {
  for (let i = 0; i < 100; i++) {
    const id = generateId();
    if (!usedIds.has(id)) return id;
  }
  throw new Error(
    "Could not generate a unique 6-hex card id after 100 attempts; the deck may be too large for this id width.",
  );
}
