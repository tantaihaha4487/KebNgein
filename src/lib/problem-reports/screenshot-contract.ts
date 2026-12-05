export const REPORT_SCREENSHOT_MAX_MB = 3;
export const REPORT_SCREENSHOT_MAX_BYTES = REPORT_SCREENSHOT_MAX_MB * 1024 * 1024;
export const REPORT_SCREENSHOT_LIFETIME_MAX_BYTES = 15 * 1024 * 1024;
export const REPORT_SCREENSHOT_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export function reportScreenshotPath(id: string) {
  return `/api/member/problem-reports/${id}/screenshot`;
}

