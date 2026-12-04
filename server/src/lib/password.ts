/** Why a new password is not acceptable, or null when it is fine. bcrypt only reads the first 72 bytes, so longer is rejected, not silently cut. */
export function passwordProblem(next: string, current: string, username: string): string | null {
  if (next.length < 10) return "Use at least 10 characters.";
  if (Buffer.byteLength(next, "utf8") > 72) return "Use at most 72 characters.";
  if (next === current) return "Choose a password that is different from your current one.";
  if (username && next.toLowerCase().includes(username.toLowerCase())) return "The password must not contain your username.";
  if (/^(.)\1+$/.test(next)) return "Use more than one repeated character.";
  return null;
}
