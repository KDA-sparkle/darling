// Contract for the Quick Messages module, a fully local library of reusable
// messages (quick replies, announcements, recruitment, support…) that you copy
// to the clipboard in one click. No Discord connection, no token: pure local
// storage. needsToken:false, group 'comms'.

export interface QmMessage {
  id: string
  title: string
  body: string
  category: string
  createdAt: number
  uses: number
}

export interface QmState {
  messages: QmMessage[]
}

export const QM = {
  getState: 'qm:getState',
  save: 'qm:save',
  remove: 'qm:remove',
  bumpUse: 'qm:bumpUse',
  importMessages: 'qm:import',
  exportAll: 'qm:export',
  event: 'qm:event'
} as const

export interface QmApi {
  getState(): Promise<QmState>
  save(msg: Partial<QmMessage>): Promise<QmMessage>
  remove(id: string): Promise<QmState>
  bumpUse(id: string): Promise<void>
  importMessages(list: Partial<QmMessage>[]): Promise<QmState>
  exportAll(): Promise<{ ok: boolean; path?: string; count?: number }>
  onEvent(cb: (s: QmState) => void): () => void
}

// Default library seeded on first run so the module is never empty.
export const QM_SEED: Omit<QmMessage, 'id' | 'createdAt' | 'uses'>[] = [
  {
    category: 'Bienvenue',
    title: 'Accueil simple',
    body: 'Bienvenue sur le serveur ! 🎉 Pense à lire les règles et à te présenter, on est content de t’avoir parmi nous.'
  },
  {
    category: 'Recrutement',
    title: 'Annonce staff',
    body: '📢 **Recrutement ouvert !** On cherche des modérateurs actifs et motivés. Si tu es intéressé·e, ouvre un ticket dans #support avec un petit mot sur toi.'
  },
  {
    category: 'Support',
    title: 'Demande de détails',
    body: 'Merci pour ton message ! Peux-tu nous donner un peu plus de détails (captures, étapes, ce que tu attendais) pour qu’on puisse t’aider au mieux ?'
  },
  {
    category: 'Support',
    title: 'Résolu',
    body: 'Super, content que ce soit réglé ! ✅ Je ferme le ticket, n’hésite pas à en rouvrir un si besoin.'
  },
  {
    category: 'Modération',
    title: 'Avertissement calme',
    body: 'Petit rappel amical : merci de rester respectueux dans le chat. On garde une bonne ambiance pour tout le monde 🙏'
  }
]

export const QM_SEED_EN: typeof QM_SEED = [
  {
    category: 'Welcome',
    title: 'Simple greeting',
    body: 'Welcome to the server! 🎉 Remember to read the rules and introduce yourself, we are glad to have you with us.'
  },
  {
    category: 'Recruitment',
    title: 'Staff announcement',
    body: '📢 **We are recruiting!** We are looking for active, motivated moderators. If you are interested, open a ticket in #support with a few words about yourself.'
  },
  {
    category: 'Support',
    title: 'Ask for details',
    body: 'Thanks for your message! Could you give us a few more details (screenshots, steps, what you expected) so we can help you best?'
  },
  {
    category: 'Support',
    title: 'Solved',
    body: 'Great, glad it is sorted! ✅ I am closing the ticket, feel free to open a new one if needed.'
  },
  {
    category: 'Moderation',
    title: 'Calm warning',
    body: 'A friendly reminder: please stay respectful in the chat. Let us keep a good mood for everyone 🙏'
  }
]
