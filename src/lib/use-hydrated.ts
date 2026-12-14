import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False in server HTML and the first client render, true once React can handle input. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
