/** Scope browser caches to the signed-in account to prevent shared-browser leaks. */
export function authenticatedStorageKey(prefix: string): string {
  if (typeof window === 'undefined') return `${prefix}_anonymous`;
  try {
    const parsed = JSON.parse(window.localStorage.getItem('exclaw_auth_session') || '{}') as {
      user?: { id?: unknown };
    };
    const userId = typeof parsed.user?.id === 'string' ? parsed.user.id.trim() : '';
    return `${prefix}_${userId || 'anonymous'}`;
  } catch {
    return `${prefix}_anonymous`;
  }
}
