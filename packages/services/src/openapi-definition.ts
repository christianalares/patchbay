import { isReservedUpstreamHeader } from "@patchbay/contracts/upstream-headers";
import { tryCatch } from "@patchbay/utils";
import {
  assertOpenapiPathValue,
  hasControlCharacters,
} from "./openapi-path.js";
import {
  localReference,
  normalizeOpenapiSchema,
  record,
} from "./openapi-schema.js";
import { parseStrictJson } from "./strict-json.js";

const methods = new Set(["get", "post", "put", "patch", "delete"]);
const operationKeys = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "trace",
  "connect",
]);
const scalarTypes = new Set(["string", "integer", "number", "boolean"]);
export function jsonMedia(media: string) {
  return /^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)$/.test(media);
}
function logicalOutputSchema(
  responses: { status: string; media: string; schema: unknown }[],
) {
  let alternatives = responses
    .filter(
      (response) =>
        (response.status.startsWith("2") || response.status === "default") &&
        jsonMedia(response.media),
    )
    .map((response) => response.schema);
  if (alternatives.length === 0) {
    return undefined;
  }
  while (alternatives.length > 16) {
    const grouped: unknown[] = [];
    for (let index = 0; index < alternatives.length; index += 16) {
      grouped.push({ anyOf: alternatives.slice(index, index + 16) });
    }
    alternatives = grouped;
  }
  return alternatives.length === 1 && record(alternatives[0])
    ? alternatives[0]
    : { anyOf: alternatives };
}
function fail(message: string): never {
  throw new Error(message);
}

// This module is imported by the bounded worker, never by an HTTP request handler.
export async function compileOpenapi(text: string, setup: unknown) {
  const doc = parseStrictJson(text);
  if (
    !record(doc) ||
    !/^3\.(?:0\.[0-4]|1\.[0-2])$/.test(String(doc.openapi)) ||
    !record(doc.paths) ||
    !record(doc.info) ||
    typeof doc.info.title !== "string" ||
    typeof doc.info.version !== "string" ||
    !record(setup)
  ) {
    fail("Unsupported JSON OpenAPI version or document structure.");
  }
  if (
    doc.jsonSchemaDialect !== undefined &&
    doc.jsonSchemaDialect !== "https://json-schema.org/draft/2020-12/schema"
  ) {
    fail("Unsupported schema dialect.");
  }
  if (
    doc.webhooks !== undefined ||
    Object.keys(doc).some((key) => key.startsWith("x-"))
  ) {
    fail("Executable extensions and webhooks are unsupported.");
  }
  if (doc.servers !== undefined) {
    if (!Array.isArray(doc.servers) || doc.servers.length === 0) {
      fail("Declare a supported absolute server base URL.");
    }
    const matched = doc.servers.some((server) => {
      if (!record(server) || typeof server.url !== "string") {
        return false;
      }
      const resolved = server.url.replace(
        /\{([^{}]+)\}/g,
        (_match, key: string) => {
          const variable = record(server.variables)
            ? server.variables[key]
            : undefined;
          if (
            !record(variable) ||
            typeof variable.default !== "string" ||
            (variable.enum !== undefined &&
              (!Array.isArray(variable.enum) ||
                !variable.enum.includes(variable.default)))
          ) {
            fail("Resolve fixed server variables at setup.");
          }
          return variable.default;
        },
      );
      return (
        !/[{}]/.test(resolved) &&
        resolved.replace(/\/$/, "") ===
          String(setup.endpoint).replace(/\/$/, "")
      );
    });
    if (!matched) {
      fail(
        "The description's server must match the saved absolute Connection base URL.",
      );
    }
  }
  const old = String(doc.openapi).startsWith("3.0.");
  function reference(value: unknown, kind: string): Record<string, unknown> {
    let resolved = value;
    const seen = new Set<string>();
    while (record(resolved) && "$ref" in resolved) {
      if (
        typeof resolved.$ref !== "string" ||
        Object.keys(resolved).length !== 1 ||
        seen.has(resolved.$ref)
      ) {
        fail("Ambiguous or cyclic reference.");
      }
      seen.add(resolved.$ref);
      resolved = localReference(doc, resolved.$ref, [`components/${kind}`]);
    }
    if (!record(resolved)) {
      fail("Invalid OpenAPI object.");
    }
    return resolved;
  }
  function parameters(value: unknown) {
    if (value === undefined) {
      return [];
    }
    if (!Array.isArray(value)) {
      fail("Parameters must be an array.");
    }
    const seen = new Set<string>();
    return value.map((item) => {
      const parameter = reference(item, "parameters");
      if (
        typeof parameter.name !== "string" ||
        !["path", "query", "header", "cookie"].includes(String(parameter.in))
      ) {
        fail("Invalid parameter identity.");
      }
      const key = JSON.stringify([
        parameter.in,
        parameter.in === "header"
          ? parameter.name.toLowerCase()
          : parameter.name,
      ]);
      if (seen.has(key)) {
        fail("Duplicate effective parameter identity.");
      }
      seen.add(key);
      return { key, parameter };
    });
  }
  const patterns = new Set<string>();
  const tools = [];
  for (const [path, rawPath] of Object.entries(doc.paths)) {
    if (
      !path.startsWith("/") ||
      path.length > 2048 ||
      /[?#\\ ]/.test(path) ||
      hasControlCharacters(path) ||
      /%(?![a-fA-F0-9]{2})/.test(path)
    ) {
      fail("Invalid operation path.");
    }
    const names = [...path.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
    if (
      path.replace(/\{[^{}]+\}/g, "").match(/[{}]/) ||
      names.length !== new Set(names).size
    ) {
      fail("Inconsistent path placeholders.");
    }
    for (const segment of path
      .replace(/\{[^{}]+\}/g, "value")
      .split("/")
      .slice(1)) {
      assertOpenapiPathValue(segment);
    }
    const pattern = path.replace(/\{[^{}]+\}/g, "{}");
    if (patterns.has(pattern)) {
      fail("Ambiguous path templates.");
    }
    patterns.add(pattern);
    const pathItem = reference(rawPath, "pathItems");
    const inherited = parameters(pathItem.parameters);
    for (const [method, rawOperation] of Object.entries(pathItem)) {
      if (!operationKeys.has(method)) {
        if (
          !["parameters", "summary", "description", "servers"].includes(method)
        ) {
          fail("Unsupported path-item field.");
        }
        continue;
      }
      const name = JSON.stringify(["openapi", method.toUpperCase(), path]);
      if (!record(rawOperation)) {
        fail("Invalid operation object.");
      }
      const operation = rawOperation;
      const local = parameters(operation.parameters);
      const merged = [
        ...inherited.filter(
          (item) => !local.some((override) => override.key === item.key),
        ),
        ...local,
      ].map((item) => item.parameter);
      const pathParameters = merged.filter(
        (parameter) => parameter.in === "path",
      );
      if (
        pathParameters.length !== names.length ||
        pathParameters.some((parameter) => {
          return (
            !names.includes(String(parameter.name)) ||
            parameter.required !== true
          );
        })
      ) {
        fail("Path placeholders must match required parameters.");
      }
      const [error, tool] = await tryCatch(() => {
        if (
          !methods.has(method) ||
          pathItem.servers !== undefined ||
          operation.servers !== undefined ||
          operation.callbacks !== undefined ||
          Object.keys(operation).some((key) => key.startsWith("x-"))
        ) {
          fail(
            "Unsupported HTTP method, alternate server, callback or extension.",
          );
        }
        const security = Object.hasOwn(operation, "security")
          ? operation.security
          : Object.hasOwn(doc, "security")
            ? doc.security
            : [];
        if (!Array.isArray(security)) {
          fail("Unsupported security requirement.");
        }
        const alternatives = security.length === 0 ? [{}] : security;
        const override =
          record(setup.securitySelections) &&
          Object.hasOwn(setup.securitySelections, name)
            ? setup.securitySelections[name]
            : undefined;
        const selectedScheme =
          typeof override === "string"
            ? override
            : typeof setup.securityScheme === "string"
              ? setup.securityScheme
              : "";
        const selected = alternatives.find((branch) => {
          if (!record(branch)) {
            return false;
          }
          const names = Object.keys(branch);
          return selectedScheme === ""
            ? names.length === 0
            : names.length === 1 && names[0] === selectedScheme;
        });
        if (!record(selected)) {
          fail(
            "Select a supported security alternative in Connection settings.",
          );
        }
        if (selectedScheme === "") {
          if (setup.credentialType !== "none" && override !== "") {
            fail(
              "No-auth operations cannot use an authenticated Connection profile.",
            );
          }
        } else {
          const schemes =
            record(doc.components) && record(doc.components.securitySchemes)
              ? doc.components.securitySchemes
              : {};
          const scheme = reference(schemes[selectedScheme], "securitySchemes");
          const scopes = selected[selectedScheme];
          if (
            !Array.isArray(scopes) ||
            scopes.some((scope) => typeof scope !== "string") ||
            (scopes.length > 0 && setup.credentialType !== "oauth")
          ) {
            fail(
              "This security alternative requires unsupported scopes or OAuth setup.",
            );
          }
          const bearer =
            scheme.type === "http" &&
            typeof scheme.scheme === "string" &&
            scheme.scheme.toLowerCase() === "bearer" &&
            setup.credentialType === "bearer";
          const header =
            scheme.type === "apiKey" &&
            scheme.in === "header" &&
            typeof scheme.name === "string" &&
            typeof setup.credentialHeader === "string" &&
            scheme.name.toLowerCase() ===
              setup.credentialHeader.toLowerCase() &&
            setup.credentialType === "header";
          const oauth = record(setup.oauth) ? setup.oauth : null;
          const flow =
            record(scheme.flows) && record(scheme.flows.authorizationCode)
              ? scheme.flows.authorizationCode
              : null;
          const grantedScopes =
            oauth && Array.isArray(oauth.scopes) ? oauth.scopes : [];
          const declaredScopes = flow && record(flow.scopes) ? flow.scopes : {};
          const oauthMatches =
            setup.credentialType === "oauth" &&
            scheme.type === "oauth2" &&
            oauth &&
            flow &&
            flow.authorizationUrl === oauth.authorizationEndpoint &&
            flow.tokenUrl === oauth.tokenEndpoint &&
            scopes.every((scope) => grantedScopes.includes(scope)) &&
            scopes.every((scope) => Object.hasOwn(declaredScopes, scope));
          if (!bearer && !header && !oauthMatches) {
            fail(
              "The selected security scheme does not match the saved credential profile.",
            );
          }
        }
        const schemaBudget = { nodes: 0, bytes: 0 };
        const normalize = (value: unknown) => {
          return normalizeOpenapiSchema(doc, value, old, schemaBudget);
        };
        const properties: Record<string, unknown> = {};
        const required: string[] = [];
        const locations = new Map<
          string,
          {
            type: string;
            properties: Record<string, unknown>;
            required: string[];
            additionalProperties: boolean;
          }
        >();
        const mapped = [];
        for (const parameter of merged) {
          if (
            ["required", "allowReserved", "allowEmptyValue"].some((key) => {
              return (
                parameter[key] !== undefined &&
                typeof parameter[key] !== "boolean"
              );
            })
          ) {
            fail(
              "Parameter requirement and serialization flags must be booleans.",
            );
          }
          const location = String(parameter.in);
          const parameterName = String(parameter.name);
          const style =
            parameter.style ?? (location === "query" ? "form" : "simple");
          const explode = parameter.explode ?? style === "form";
          if (
            parameter.content !== undefined ||
            parameter.allowReserved === true ||
            parameter.allowEmptyValue === true ||
            typeof explode !== "boolean"
          ) {
            fail(
              "Unsupported content-based or reserved parameter serialization.",
            );
          }
          const schema = normalize(parameter.schema);
          if (!record(schema)) {
            fail(
              "Parameters require an explicit scalar or scalar-array schema.",
            );
          }
          const scalar = scalarTypes.has(String(schema.type));
          const array =
            schema.type === "array" &&
            record(schema.items) &&
            scalarTypes.has(String(schema.items.type));
          if (location === "query") {
            if (style !== "form" || (!scalar && !array)) {
              fail("Unsupported query serialization.");
            }
          } else if (["path", "header"].includes(location)) {
            if (style !== "simple" || explode !== false || !scalar) {
              fail("Unsupported path or header serialization.");
            }
          } else {
            fail("Cookie parameters are unsupported.");
          }
          if (
            location === "header" &&
            (!/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(parameterName) ||
              isReservedUpstreamHeader(parameterName) ||
              parameterName.toLowerCase() ===
                String(setup.credentialHeader).toLowerCase())
          ) {
            fail("Reserved or credential-shadowing header parameter.");
          }
          const key = location === "header" ? "headers" : location;
          let group = locations.get(key);
          if (!group) {
            group = {
              type: "object",
              properties: {},
              required: [],
              additionalProperties: false,
            };
            locations.set(key, group);
          }
          Object.defineProperty(group.properties, parameterName, {
            value: schema,
            enumerable: true,
          });
          if (parameter.required === true) {
            group.required.push(parameterName);
          }
          mapped.push({ in: location, name: parameterName, explode });
        }
        for (const [key, group] of locations) {
          properties[key] = group;
          if (group.required.length > 0) {
            required.push(key);
          }
        }
        let bodyMedia: string | undefined;
        if (operation.requestBody !== undefined) {
          if (method === "get") {
            fail("GET request bodies are unsupported.");
          }
          const body = reference(operation.requestBody, "requestBodies");
          if (
            body.required !== undefined &&
            typeof body.required !== "boolean"
          ) {
            fail("Request-body required must be boolean.");
          }
          if (!record(body.content) || Object.keys(body.content).length !== 1) {
            fail("Select exactly one JSON request media type.");
          }
          const media = Object.keys(body.content)[0];
          if (!media || !jsonMedia(media) || !record(body.content[media])) {
            fail("Unsupported request media type.");
          }
          if (body.content[media].encoding !== undefined) {
            fail("Request-body encoding overrides are unsupported.");
          }
          bodyMedia = media;
          properties.body = normalize(body.content[media].schema);
          if (body.required === true) {
            required.push("body");
          }
        }
        if (
          !record(operation.responses) ||
          Object.keys(operation.responses).length === 0
        ) {
          fail("Declare supported operation responses.");
        }
        const responses = [];
        for (const [status, rawResponse] of Object.entries(
          operation.responses,
        )) {
          if (!/^(?:[1-5][0-9]{2}|[1-5]XX|default)$/.test(status)) {
            fail("Unsupported response status.");
          }
          const response = reference(rawResponse, "responses");
          if (response.links !== undefined) {
            fail("Executable response links are unsupported.");
          }
          if (
            status === "204" &&
            (response.content === undefined ||
              (record(response.content) &&
                Object.keys(response.content).length === 0))
          ) {
            responses.push({ status, media: "", schema: true });
            continue;
          }
          if (
            !record(response.content) ||
            Object.keys(response.content).length === 0
          ) {
            fail("Declare supported response content.");
          }
          for (const [media, content] of Object.entries(response.content)) {
            if (
              (!jsonMedia(media) && media !== "text/plain") ||
              !record(content)
            ) {
              fail("Unsupported response media type.");
            }
            responses.push({
              status,
              media,
              schema:
                content.schema === undefined ? true : normalize(content.schema),
            });
          }
        }
        const outputSchema = logicalOutputSchema(responses);
        return {
          ...(outputSchema === undefined ? {} : { outputSchema }),
          name,
          title:
            typeof operation.operationId === "string"
              ? operation.operationId
              : undefined,
          description: [operation.summary, operation.description]
            .filter((value) => typeof value === "string")
            .join("\n"),
          inputSchema: {
            type: "object",
            properties,
            required,
            additionalProperties: false,
          },
          openapi: {
            reviewedOperation: operation,
            reviewedParameters: merged,
            reviewedSecurity: security,
            endpoint: setup.endpoint,
            securityScheme: selectedScheme,
            method: method.toUpperCase(),
            path,
            parameters: mapped,
            ...(bodyMedia ? { bodyMedia } : {}),
            responses,
          },
        };
      });
      tools.push(error ? { name, unavailableReason: error.message } : tool);
      if (tools.length > 2000) {
        fail("Operation count exceeds the supported bound.");
      }
    }
  }
  if (tools.length === 0) {
    fail("No operations in description.");
  }
  return tools;
}
