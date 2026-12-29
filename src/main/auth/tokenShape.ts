// Ce qu'on peut lire d'un token utilisateur sans l'envoyer nulle part.

/** Forme d'un token utilisateur Discord : `mfa.<...>` ou trois segments base64url. */
export const USER_TOKEN_RE = /^(mfa\.[\w-]{20,}|[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{25,})$/

/** L'ID du compte encodé dans le premier segment, ou null (token mfa, forme inconnue). */
export function userIdFromToken(token: string | null | undefined): string | null {
  if (!token) return null
  const first = token.split('.')[0]
  if (!first || first === 'mfa') return null
  try {
    const id = Buffer.from(first.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    return /^\d{15,25}$/.test(id) ? id : null
  } catch {
    return null
  }
}
