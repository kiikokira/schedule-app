import type { ReactNode } from 'react'
import type { BoardLanguage } from '../hooks/useLanguageCycle'

export interface LanguageTextProps {
  language: BoardLanguage
  children: ReactNode
  className?: string
}

/**
 * Wraps translated text in a span keyed by the active board language so the
 * short CSS crossfade restarts when the language switches. Never used for
 * numeric/data values (times, flight numbers, airline names, gates, etc.).
 */
export function LanguageText({
  language,
  children,
  className,
}: LanguageTextProps) {
  return (
    <span
      key={language}
      className={className ? `fb-lang-fade ${className}` : 'fb-lang-fade'}
    >
      {children}
    </span>
  )
}

export default LanguageText
