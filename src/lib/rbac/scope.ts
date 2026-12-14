/** Utilidades de alcance por sitio, puras para poder probarlas sin BD. */
export interface ScopedUser {
  siteIds: string[] | null;
}

export function canAccessSite(user: ScopedUser, siteId: string): boolean {
  return user.siteIds === null || user.siteIds.includes(siteId);
}

/** Filtro Prisma `where` para modelos con columna siteId. */
export function siteScopeWhere(user: ScopedUser): { siteId?: { in: string[] } } {
  return user.siteIds === null ? {} : { siteId: { in: user.siteIds } };
}

/** Intersección del filtro solicitado con el alcance del usuario. */
export function resolveSiteFilter(user: ScopedUser, requested?: string | null): string[] | null {
  if (requested) {
    return canAccessSite(user, requested) ? [requested] : [];
  }
  return user.siteIds;
}
