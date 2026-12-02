import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { modals } from '../../overlays'

export function useDismissInvitationOnNavigation(name: 'createInvitation' | 'shareInvitation') {
  const router = useRouter()

  useEffect(() => {
    return router.subscribe('onBeforeNavigate', ({ pathChanged }) => {
      if (pathChanged) {
        modals.popModal(name)
      }
    })
  }, [router, name])
}
