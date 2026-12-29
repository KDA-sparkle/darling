// Empreintes non réversibles, pour comparer et tracer des secrets sans jamais
// les écrire. Huit caractères hex + la longueur : assez pour voir qu'un token a
// changé, rien pour le retrouver.
import { createHash } from 'node:crypto'

const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

export const fp = (secret: string): string => sha(secret).slice(0, 8) + ':' + secret.length

/** Identifiant de compte dans les journaux : 8 hex du sha256 de l'id du coffre. */
export const accountHash = (id: string): string => sha(id).slice(0, 8)

/** Empreinte d'un user-agent, pour vérifier que collecte et API présentent le même. */
export const uaHash = (ua: string): string => sha(ua).slice(0, 8)
