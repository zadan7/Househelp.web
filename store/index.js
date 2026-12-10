import { useStore } from './store';

export { store, useStore, useActions } from './store';

// Convenience selectors
export const useUser = () => useStore((s) => s.user);
export const useRole = () => useStore((s) => s.role);
export const useIsHydrated = () => useStore((s) => s.hydrated);
