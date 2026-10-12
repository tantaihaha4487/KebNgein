/** Keeps connection diagnostics useful without printing MongoDB credentials or options. */
export function redactMongoUri(uri: string): string {
  try {
    const parsed = new URL(uri);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "[invalid MongoDB URI]";
  }
}
