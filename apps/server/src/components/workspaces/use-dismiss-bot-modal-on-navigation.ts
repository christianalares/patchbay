import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { modals } from '../../overlays'

export function useDismissBotModalOnNavigation(
  name: 'createBot' | 'editBot' | 'manageBotToken' | 'revealBotToken',
) {
  const router = useRouter()

  useEffect(() => {
    return router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
      if (hrefChanged) {
        modals.popModal(name)
      }
    })
  }, [router, name])
}
