import { BlockList, isIP } from "node:net";

function normalizeAddress(value: string | undefined) {
  const address = value?.split("%", 1)[0];
  const mapped = address?.startsWith("::ffff:") ? address.slice(7) : "";
  const normalized = isIP(mapped) === 4 ? mapped : address;
  return normalized && isIP(normalized) ? normalized : null;
}

export function createActivityClientAddress(trustedProxies: readonly string[]) {
  const trusted = new BlockList();
  for (const address of trustedProxies) {
    trusted.addAddress(address, isIP(address) === 4 ? "ipv4" : "ipv6");
  }
  const isTrusted = (address: string) => {
    return trusted.check(address, isIP(address) === 4 ? "ipv4" : "ipv6");
  };

  return (remoteAddress: string | undefined, headers: Headers) => {
    const peer = normalizeAddress(remoteAddress);
    if (!peer || !isTrusted(peer)) {
      return peer;
    }
    const forwarded = headers.get("x-forwarded-for");
    if (!forwarded || forwarded.length > 1024) {
      return peer;
    }
    const chain = forwarded.split(",").map((value) => value.trim());
    if (chain.length > 16 || chain.some((address) => !isIP(address))) {
      return peer;
    }
    let address = peer;
    // Walk from the socket towards the caller. Stop at the first untrusted
    // hop so a caller's prepended address cannot override its observed IP.
    for (const hop of chain.reverse()) {
      if (!isTrusted(address)) {
        break;
      }
      address = normalizeAddress(hop) ?? peer;
    }
    return address;
  };
}
