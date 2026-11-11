import type { QueryOutput } from "../../queries";

type Connection = QueryOutput["connections"]["inspect"];

export function credentialInventory(connection: Connection) {
  return [
    {
      id: "primary",
      label:
        connection.credential.type === "oauth"
          ? "Account authorization"
          : connection.credential.type === "none"
            ? "Public access"
            : "Default token",
      type: connection.credential.type,
      headerName: connection.credential.headerName,
      configured: connection.credential.configured,
      status: connection.credential.status,
    },
    ...connection.credentialScopes.map((scope) => {
      return {
        id: scope.id,
        label: scope.label,
        type: scope.credentialType,
        headerName: scope.headerName,
        configured: scope.configured,
        status: scope.credentialStatus,
      };
    }),
  ].map((credential) => {
    return {
      ...credential,
      tools: connection.tools.filter((tool) => {
        return (
          tool.available && (tool.credentialId ?? "primary") === credential.id
        );
      }),
    };
  });
}

export function toolTitle(name: string) {
  const operation = name.match(
    /^\["openapi","(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)","(.+)"\]$/,
  );
  if (operation?.[1] && operation[2]) {
    return `${operation[1]} ${operation[2]}`;
  }
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}
