/** Keep the current cohort section while dropping entity-specific path segments. */
export function rewriteCohortSwitchPath(pathname: string, cohortCode: string): string {
  const segments = pathname.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  if (segments[0] !== "admin" || !/^\d{2}$/.test(segments[1] ?? "")) {
    return `/admin/${cohortCode}`;
  }

  const currentSection = segments[2];
  return currentSection ? `/admin/${cohortCode}/${currentSection}` : `/admin/${cohortCode}`;
}
