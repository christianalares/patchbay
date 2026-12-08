import { useQuery } from '@tanstack/react-query'
import { type QueryOutput, queryOptions } from '../../queries'
import { ClientLabel } from '../dashboard/client-label'

type Authorization = QueryOutput['consumer']['personalAuthorizations']['items'][number]

export function PersonalClientLabel({
  personalId,
  authorization,
  wrap = false,
}: {
  personalId: string
  authorization: Pick<Authorization, 'id' | 'label'>
  wrap?: boolean
}) {
  const logo = useQuery(queryOptions.consumer.personalClientLogo(personalId, authorization.id))

  return (
    <ClientLabel
      label={authorization.label}
      icon={logo.data?.icon}
      invertInDark={logo.data?.invertInDark ?? false}
      wrap={wrap}
    />
  )
}
