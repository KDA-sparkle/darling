import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { messageLink } from '@shared/msgLink'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'

interface MsgLinkProps {
  guildId?: string | null
  channelId?: string | null
  messageId?: string | null
  /** Optional visible text; defaults to the translated "Open message" label. */
  label?: string
  className?: string
  /** Render this instead of the default label (e.g. an icon-only trigger). */
  children?: ReactNode
}

// External links are opened in the default browser by the main window's
// open-handler (src/main/index.ts), so window.open is all the renderer needs.
const open = (url: string): void => {
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * A clickable link that jumps to a Discord message in the user's client, used
 * across every module that logs a message (hub rework, cross-cutting). Renders
 * nothing usable (a muted dash) when the ids cannot form a valid link.
 */
export function MsgLink({ guildId, channelId, messageId, label, className, children }: MsgLinkProps): ReactNode {
  const { t } = useApp()
  const url = messageLink(guildId, channelId, messageId)
  if (!url) return <span className="text-zinc-600">·</span>
  const text = label ?? t('msglink.open')
  return (
    <a
      href={url}
      onClick={(e) => {
        e.preventDefault()
        open(url)
      }}
      title={t('msglink.open')}
      className={cx(
        'inline-flex items-center gap-1 text-violet-300 hover:text-violet-200 hover:underline cursor-pointer',
        className
      )}
    >
      {children ?? (
        <>
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{text}</span>
        </>
      )}
    </a>
  )
}
