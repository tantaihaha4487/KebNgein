const PLACEHOLDER_PATTERN = /(replace_with|change_me|your_|example)/i;

function isPlaceholderOrWeak(value: string | undefined, minLength: number): boolean {
  const trimmed = value?.trim() ?? "";
  if (trimmed.length < minLength) return true;
  return PLACEHOLDER_PATTERN.test(trimmed);
}

/**
 * Fails closed at production server boot if critical secrets are missing,
 * templated, reused across boundaries, or if test-only mock auth is enabled.
 */
export function validateProductionEnvironment(
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV !== "production") return;
  if (env.NEXT_PHASE === "phase-production-build") return;

  const errors: string[] = [];

  if (env.ALLOW_MOCK_AUTH?.trim().toLowerCase() === "true") {
    errors.push("ALLOW_MOCK_AUTH must never be enabled in production.");
  }

  if (isPlaceholderOrWeak(env.AUTH_SECRET, 32)) {
    errors.push("AUTH_SECRET must be set to a random secret (>= 32 chars).");
  }

  if (isPlaceholderOrWeak(env.CRON_SECRET, 16)) {
    errors.push("CRON_SECRET must be set to a random secret (>= 16 chars).");
  }

  if (isPlaceholderOrWeak(env.SLIP_API_ENCRYPTION_KEY, 32)) {
    errors.push("SLIP_API_ENCRYPTION_KEY must be set to a random secret (>= 32 chars).");
  } else if (env.SLIP_API_ENCRYPTION_KEY?.trim() === env.AUTH_SECRET?.trim()) {
    errors.push("SLIP_API_ENCRYPTION_KEY must differ from AUTH_SECRET.");
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production security configuration:\n- ${errors.join("\n- ")}`);
  }
}
