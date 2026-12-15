import { connectionCredentialTypeSchema } from '@patchbay/contracts'
import { useForm, useStore } from '@tanstack/react-form'
import { ClientOnly } from '@tanstack/react-router'
import { cn } from 'cn'
import { inputValidators } from '../../server-fns'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '../ui/field'
import { RadioGroup } from '../ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { AdvancedSettings } from './advanced-settings'
import { OwnerInput } from './owner-input'
import { RadioChoiceCard } from './radio-choice-card'
import { TeamCredentialResource } from './team-credential-resource'

type FormInput = typeof inputValidators.connections.form._input
const networkOptions = [
  { value: 'public', label: 'Public target' },
  { value: 'internal', label: 'Internal target' },
] as const

export function ConnectionForm({
  id,
  defaults,
  simple = false,
  allowInternal = true,
  allowProviderOAuth = true,
  allowTeamCredential = false,
  pending,
  error,
  onSubmit,
}: {
  id: string
  defaults: FormInput
  simple?: boolean
  allowInternal?: boolean
  allowProviderOAuth?: boolean
  allowTeamCredential?: boolean
  pending: boolean
  error: string | undefined
  onSubmit: (input: FormInput) => void
}) {
  const slack = defaults.adapter === 'slack-browser'
  const form = useForm({
    defaultValues: defaults,
    validators: {
      onSubmit: inputValidators.connections.form,
    },
    onSubmit: ({ value }) => {
      return onSubmit(value)
    },
  })

  const remoteMcp = useStore(form.store, (state) => state.values.adapter === 'remote-mcp')
  const offerOAuth = allowProviderOAuth && remoteMcp

  return (
    <ClientOnly fallback={<p>Loading Connection form…</p>}>
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!pending) {
            void form.handleSubmit()
          }
        }}
      >
        <FieldGroup>
          {!simple && !slack && (
            <form.Field name="adapter">
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-adapter`}>Connection type</FieldLabel>
                    <Select
                      value={field.state.value ?? 'remote-mcp'}
                      onValueChange={(value) => {
                        if (value) {
                          if (
                            value !== 'remote-mcp' &&
                            form.getFieldValue('credentialType') === 'oauth'
                          ) {
                            form.setFieldValue('credentialType', 'none')
                          }
                          field.handleChange(value)
                        }
                      }}
                      disabled={pending}
                    >
                      <SelectTrigger
                        id={`${id}-adapter`}
                        onBlur={field.handleBlur}
                        aria-invalid={field.state.meta.errors.length > 0}
                        aria-describedby={`${id}-adapter-error`}
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="remote-mcp">Remote MCP</SelectItem>
                        <SelectItem value="openapi">OpenAPI service</SelectItem>
                      </SelectContent>
                    </Select>
                    <FieldError id={`${id}-adapter-error`} errors={field.state.meta.errors} />
                  </Field>
                )
              }}
            </form.Field>
          )}
          <form.Subscribe selector={(state) => state.values.adapter}>
            {(adapter) => {
              return (
                <>
                  {(
                    [
                      ['name', 'Connection name'],
                      ['providerName', 'Provider name'],
                      ['endpoint', 'MCP endpoint'],
                    ] as const
                  ).map(([name, label]) => {
                    if ((simple && name === 'providerName') || (slack && name !== 'name')) {
                      return null
                    }

                    return (
                      <form.Field key={name} name={name}>
                        {(field) => {
                          return (
                            <OwnerInput
                              id={`${id}-${name}`}
                              label={
                                name === 'endpoint' && adapter === 'openapi'
                                  ? 'Service base URL'
                                  : name === 'endpoint' && simple
                                    ? 'Server URL'
                                    : label
                              }
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                            />
                          )
                        }}
                      </form.Field>
                    )
                  })}
                </>
              )
            }}
          </form.Subscribe>
          <form.Subscribe selector={(state) => state.values.adapter}>
            {(adapter) => {
              return adapter === 'openapi' ? (
                <form.Field name="securityScheme">
                  {(field) => {
                    return (
                      <OwnerInput
                        id={`${id}-security-scheme`}
                        label="Security scheme key"
                        value={field.state.value ?? ''}
                        onChange={field.handleChange}
                        onBlur={field.handleBlur}
                        errors={field.state.meta.errors}
                        pending={pending}
                        description="Enter the exact security scheme key from the document for Bearer or header authentication. Leave empty only to select no authentication."
                      />
                    )
                  }}
                </form.Field>
              ) : null
            }}
          </form.Subscribe>
          {!slack && (
            <>
              <AdvancedSettings defaultOpen={!simple}>
                <form.Field name="protocolVersion">
                  {(field) => {
                    return (
                      <Field data-invalid={field.state.meta.errors.length > 0}>
                        <FieldLabel htmlFor={`${id}-protocol`}>Protocol revision</FieldLabel>
                        <Select
                          value={field.state.value}
                          onValueChange={(value) => {
                            if (value) {
                              field.handleChange(value)
                            }
                          }}
                          disabled={pending}
                        >
                          <SelectTrigger
                            id={`${id}-protocol`}
                            className="w-full"
                            onBlur={field.handleBlur}
                            aria-invalid={field.state.meta.errors.length > 0}
                            aria-describedby={
                              field.state.meta.errors.length > 0
                                ? `${id}-protocol-error`
                                : undefined
                            }
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(
                              ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'] as const
                            ).map((version) => {
                              return (
                                <SelectItem key={version} value={version}>
                                  {version}
                                </SelectItem>
                              )
                            })}
                          </SelectContent>
                        </Select>
                        <FieldError id={`${id}-protocol-error`} errors={field.state.meta.errors} />
                      </Field>
                    )
                  }}
                </form.Field>
                {allowInternal && (
                  <form.Field name="network">
                    {(field) => {
                      return (
                        <Field data-invalid={field.state.meta.errors.length > 0}>
                          <FieldLabel htmlFor={`${id}-network`}>Network access</FieldLabel>
                          <Select
                            items={networkOptions}
                            value={field.state.value}
                            onValueChange={(value) => {
                              if (value) {
                                field.handleChange(value)
                              }
                            }}
                            disabled={pending}
                          >
                            <SelectTrigger
                              id={`${id}-network`}
                              className="w-full"
                              onBlur={field.handleBlur}
                              aria-invalid={field.state.meta.errors.length > 0}
                              aria-describedby={`${id}-network-description${field.state.meta.errors.length > 0 ? ` ${id}-network-error` : ''}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {networkOptions.map(({ value, label }) => {
                                return (
                                  <SelectItem key={value} value={value}>
                                    {label}
                                  </SelectItem>
                                )
                              })}
                            </SelectContent>
                          </Select>
                          <FieldError id={`${id}-network-error`} errors={field.state.meta.errors} />
                          <FieldDescription id={`${id}-network-description`}>
                            Internal access permits this endpoint to reach private and loopback
                            addresses. Metadata and link-local destinations remain blocked.
                          </FieldDescription>
                        </Field>
                      )
                    }}
                  </form.Field>
                )}
              </AdvancedSettings>
              <form.Field name="credentialType">
                {(field) => {
                  return (
                    <Field data-invalid={field.state.meta.errors.length > 0}>
                      <p id={`${id}-credential-label`} className="text-sm font-medium">
                        Authentication
                      </p>
                      <RadioGroup
                        value={field.state.value}
                        disabled={pending}
                        onValueChange={(value) => {
                          const parsed = connectionCredentialTypeSchema.safeParse(value)
                          if (parsed.success) {
                            field.handleChange(parsed.data)
                          }
                        }}
                        onBlur={field.handleBlur}
                        aria-labelledby={`${id}-credential-label`}
                        aria-invalid={field.state.meta.errors.length > 0}
                        aria-describedby={`${id}-credential-error`}
                        className={cn(
                          'grid gap-3',
                          offerOAuth ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3',
                        )}
                      >
                        {(
                          [
                            ['none', 'No authentication'],
                            ['bearer', simple ? 'Bearer token' : 'Opaque Bearer'],
                            ['header', simple ? 'HTTP header' : 'Header API key'],
                            ['oauth', 'Sign in with OAuth'],
                          ] as const
                        )
                          .filter(([value]) => value !== 'oauth' || offerOAuth)
                          .map(([value, label]) => {
                            return (
                              <RadioChoiceCard
                                key={value}
                                id={`${id}-credential-${value}`}
                                value={value}
                                label={label}
                              />
                            )
                          })}
                      </RadioGroup>
                      {offerOAuth && field.state.value === 'oauth' && (
                        <FieldDescription>
                          {defaults.credentialType === 'oauth'
                            ? 'Changing the endpoint or protocol requires a new sign-in. Manage your account in Authentication.'
                            : defaults.credentialType === 'none'
                              ? 'Save to review the provider and sign in. The server must support dynamic client registration.'
                              : 'Saving replaces the current credential. Review the provider and sign in to restore access.'}
                        </FieldDescription>
                      )}
                      <FieldError id={`${id}-credential-error`} errors={field.state.meta.errors} />
                    </Field>
                  )
                }}
              </form.Field>
              <form.Subscribe
                selector={(state) => {
                  return state.values.credentialType
                }}
              >
                {(credentialType) => {
                  return credentialType !== 'none' && credentialType !== 'oauth' ? (
                    <>
                      <form.Field name="headerName">
                        {(field) => {
                          return credentialType === 'header' ? (
                            <OwnerInput
                              id={`${id}-header`}
                              label={simple ? 'Header name' : 'API key header name'}
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                            />
                          ) : null
                        }}
                      </form.Field>
                      <form.Field name="secret">
                        {(field) => {
                          return (
                            <OwnerInput
                              id={`${id}-secret`}
                              label={simple ? 'Header value or token' : 'Credential secret'}
                              type="password"
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                              autoComplete="new-password"
                              description="Saved secrets cannot be read back. Leave blank to retain an unchanged binding, or enter a replacement."
                            />
                          )
                        }}
                      </form.Field>
                      {allowTeamCredential &&
                        (credentialType === 'bearer' || credentialType === 'header') && (
                          <form.Field name="teamResource">
                            {(field) => {
                              return (
                                <TeamCredentialResource
                                  id={id}
                                  pending={pending}
                                  value={field.state.value}
                                  onChange={field.handleChange}
                                  onBlur={field.handleBlur}
                                  errors={field.state.meta.errors}
                                />
                              )
                            }}
                          </form.Field>
                        )}
                      <form.Subscribe
                        selector={(state) => {
                          return (
                            allowInternal &&
                            state.values.network === 'internal' &&
                            state.values.endpoint.startsWith('http:')
                          )
                        }}
                      >
                        {(showPlaintextConsent) => {
                          return showPlaintextConsent ? (
                            <form.Field name="allowPlaintextCredentials">
                              {(field) => {
                                return (
                                  <Field orientation="horizontal">
                                    <Checkbox
                                      id={`${id}-plaintext`}
                                      checked={field.state.value}
                                      onCheckedChange={(checked) => {
                                        return field.handleChange(checked === true)
                                      }}
                                      disabled={pending}
                                    />
                                    <FieldLabel htmlFor={`${id}-plaintext`}>
                                      Allow sending this token over unencrypted HTTP
                                    </FieldLabel>
                                  </Field>
                                )
                              }}
                            </form.Field>
                          ) : null
                        }}
                      </form.Subscribe>
                    </>
                  ) : null
                }}
              </form.Subscribe>
            </>
          )}
          {error && <FieldError role="alert">{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  )
}
