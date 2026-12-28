/** Browser UI prefs scoped per signed-in user (not shared across accounts on one device). */

export function userPrefKey(base: string, userId: string): string {
  return `${base}:${userId}`;
}

export function readUserPref(userId: string | undefined, base: string): string | null {
  if (!userId) return null;
  return localStorage.getItem(userPrefKey(base, userId));
}

export function removeUserPref(userId: string | undefined, base: string): void {
  if (!userId) return;
  localStorage.removeItem(userPrefKey(base, userId));
}

export function writeUserPref(userId: string | undefined, base: string, value: string): void {
  if (!userId) return;
  localStorage.setItem(userPrefKey(base, userId), value);
}