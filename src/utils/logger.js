// print a warning in dev mode, so errors are not hidden
const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

export function logWarn(scope, error) {
  if (!isDev) return;
  const message = error?.message || String(error);
  // eslint-disable-next-line no-console
  console.warn(`[PulseCorp:${scope}] ${message}`);
}
