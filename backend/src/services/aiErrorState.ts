const loggedErrors = new WeakSet<object>();

export function markAIErrorLogged(error: unknown): void {
  if (error && typeof error === 'object') loggedErrors.add(error);
}

export function wasAIErrorLogged(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && loggedErrors.has(error));
}
