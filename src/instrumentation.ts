import { validateProductionEnvironment } from "@/lib/security/env-guard";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    validateProductionEnvironment();
  }
}
