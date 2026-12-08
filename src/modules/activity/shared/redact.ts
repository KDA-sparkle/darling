/**
 * Scrubs values before they go into an exported diagnostic report.
 * The app never stores tokens, but reports may include error messages and paths from the OS,
 * so everything is passed through here as a second line of defence.
 */

const SECRET_KEY = /token|secret|password|passwd|cookie|authorization|session|private.?key|credential|api.?key/i;
const PERSONAL_KEY = /^(user(name)?|global_?name|email|avatar|discriminator|user_?id)$/i;

const PATTERNS: [RegExp, string][] = [
  // Windows / POSIX home directories
  [/([A-Za-z]:\\Users\\)[^\\/\s"']+/g, "$1<user>"],
  [/(\/(?:home|Users)\/)[^/\s"']+/g, "$1<user>"],
  // Discord tokens look like base64.base64.base64 (or mfa.xxx)
  [/\b(mfa\.[\w-]{20,}|[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,})\b/g, "<redacted-token>"],
  // Bearer / Bot authorization headers
  [/\b(Bearer|Bot)\s+[\w.-]{10,}/gi, "$1 <redacted>"],
  // email addresses
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>"]
];

export function redactString(s: string): string {
  return PATTERNS.reduce((acc, [re, rep]) => acc.replace(re, rep), s);
}

export function redact<T>(value: T, depth = 0): T {
  if (depth > 20) return "<truncated>" as T;
  if (typeof value === "string") return redactString(value) as T;
  if (Array.isArray(value)) return value.map(v => redact(v, depth + 1)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) out[k] = "<redacted>";
      else if (PERSONAL_KEY.test(k)) out[k] = "<omitted>";
      else out[k] = redact(v, depth + 1);
    }
    return out as T;
  }
  return value;
}
