export function isReservedUpstreamHeader(name: string) {
  return /^(authorization|cookie|host|origin|proxy|forwarded|x-forwarded|connection|keep-alive|transfer-encoding|te$|trailer|upgrade|content-|accept|sec-|mcp-)/i.test(
    name,
  );
}
