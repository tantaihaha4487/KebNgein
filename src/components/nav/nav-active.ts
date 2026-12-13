export type NavItem = {
  href: string;
  label: string;
  badge?: number;
  badgeLabel?: string;
  activePathPrefixes?: string[];
  exact?: boolean;
  hideOnPath?: string;
};

/** Select the most specific matching navigation item for the current URL. */
export function resolveActiveItem<T extends NavItem>(items: T[], pathname: string): T | undefined {
  return items
    .map((item) => {
      const matchingPathLength = [
        ...(item.exact ? [] : [item.href]),
        ...(item.activePathPrefixes ?? []),
      ]
        .filter((path) => pathname === path || pathname.startsWith(`${path}/`))
        .concat(item.exact && pathname === item.href ? [item.href] : [])
        .reduce((longest, path) => Math.max(longest, path.length), 0);
      return { item, matchingPathLength };
    })
    .filter(({ matchingPathLength }) => matchingPathLength > 0)
    .sort((a, b) => b.matchingPathLength - a.matchingPathLength)[0]?.item;
}
