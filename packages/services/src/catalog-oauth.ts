import type {
  catalogOAuthSchema,
  UpstreamOAuthSetup,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { canonical } from "./catalog-validation.js";

export function assertCatalogOAuthSetup(
  proposed: typeof catalogOAuthSchema._output,
  selected: UpstreamOAuthSetup,
) {
  const {
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    metadataEndpoint,
    resourceMetadataEndpoint,
    ...expectedAuth
  } = proposed;
  const {
    clientId: _clientId,
    clientSecret: _clientSecret,
    metadataEndpoint: selectedMetadata,
    resourceMetadataEndpoint: selectedResourceMetadata,
    guidance: _guidance,
    authorizationEndpoint: authorization,
    tokenEndpoint: token,
    registrationEndpoint: registration,
    ...chosen
  } = selected;
  if (
    canonical(expectedAuth) !== canonical(chosen) ||
    (metadataEndpoint !== undefined &&
      selectedMetadata?.url !== metadataEndpoint) ||
    (resourceMetadataEndpoint !== undefined &&
      selectedResourceMetadata?.url !== resourceMetadataEndpoint) ||
    authorization.url !== authorizationEndpoint ||
    token.url !== tokenEndpoint ||
    registration?.url !== registrationEndpoint
  ) {
    throw new OperationError(
      "UPSTREAM_OAUTH_INVALID",
      "App setup must match the pinned recipe's issuer, app binding, endpoints, method, resource, scopes and parameters. Apply a reviewed Provider revision to change them. Choose network authority independently for every destination.",
    );
  }
}
