/** The start of the passwords guessed first, everywhere. Compared with only the letters and digits kept. */
const COMMON = /^(password|passw0rd|p4ssword|qwerty|asdfgh|iloveyou|letmein|welcome|admin|encoder|finance|alaeh|12345|01234|98765|abc123|abcdef)[0-9]*$/;

/** Why a new password is not acceptable, or null when it is fine. bcrypt only reads the first 72 bytes, so longer is rejected, not silently cut. */
export function passwordProblem(next: string, current: string, username: string): string | null {
  if (next.length < 10) return "Use at least 10 characters.";
  if (Buffer.byteLength(next, "utf8") > 72) return "Use at most 72 characters.";
  if (next === current) return "Choose a password that is different from your current one.";
  if (username && next.toLowerCase().includes(username.toLowerCase())) return "The password must not contain your username.";
  if (/^(.)\1+$/.test(next)) return "Use more than one repeated character.";
  if (COMMON.test(next.toLowerCase().replace(/[^a-z0-9]/g, "")) || /^(qwertyuiop|asdfghjkl|1q2w3e4r)/i.test(next)) return "That password is too easy to guess. Use a few unrelated words.";
  return null;
}
