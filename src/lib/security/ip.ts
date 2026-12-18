import { BlockList, isIP } from "node:net";

/**
 * Address policy for outbound requests the server makes on behalf of users
 * (company research). Only public unicast addresses are allowed: loopback,
 * private, link-local (cloud metadata), carrier-grade NAT, multicast,
 * documentation, benchmarking and reserved ranges are refused, in IPv4 and
 * IPv6, including IPv4 addresses embedded in IPv6 (mapped, NAT64, 6to4).
 */

const V4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata (169.254.169.254)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

const V6_BLOCKED: [string, number][] = [
  ["100::", 64], // discard
  ["2001::", 23], // IETF protocol assignments (Teredo, ORCHIDv2, …)
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (embeds IPv4)
  ["3fff::", 20], // documentation
  ["5f00::", 16], // segment routing
];

const v4 = new BlockList();
for (const [net, prefix] of V4_BLOCKED) v4.addSubnet(net, prefix, "ipv4");
const v6 = new BlockList();
for (const [net, prefix] of V6_BLOCKED) v6.addSubnet(net, prefix, "ipv6");

/** Expands an IPv6 address (with optional trailing dotted IPv4) to 8 hextets. */
function hextets(address: string): number[] | null {
  let addr = address.toLowerCase().split("%")[0]!; // drop a zone id
  const dotted = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const parts = dotted[1]!.split(".").map(Number);
    if (parts.some((p) => p > 255)) return null;
    const hi = ((parts[0]! << 8) | parts[1]!).toString(16);
    const lo = ((parts[2]! << 8) | parts[3]!).toString(16);
    addr = addr.slice(0, -dotted[1]!.length) + `${hi}:${lo}`;
  }
  const [head, tail, ...rest] = addr.split("::");
  if (rest.length) return null;
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? missing !== 0 : missing < 1) return null;
  const all = [...left, ...Array<string>(tail === undefined ? 0 : missing).fill("0"), ...right];
  const nums = all.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True when a server-side request must not connect to this address. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address.split("%")[0]!);
  if (family === 4) return v4.check(address, "ipv4");
  if (family !== 6) return true; // not an IP at all: refuse

  const h = hextets(address);
  if (!h) return true;
  const zeroPrefix = (n: number) => h.slice(0, n).every((x) => x === 0);
  // ::/128 unspecified, ::1 loopback, ::/96 IPv4-compatible (deprecated)
  if (zeroPrefix(6)) return true;
  // ::ffff:a.b.c.d IPv4-mapped → judge the IPv4 address
  if (zeroPrefix(5) && h[5] === 0xffff) return isBlockedAddress(v4From(h[6]!, h[7]!));
  // 64:ff9b::/96 well-known NAT64 prefix, 64:ff9b:1::/48 local-use NAT64
  if (h[0] === 0x64 && h[1] === 0xff9b) {
    if (h[2] === 1) return true;
    if (h.slice(2, 6).every((x) => x === 0)) return isBlockedAddress(v4From(h[6]!, h[7]!));
  }
  // Only global unicast (2000::/3) is reachable; that excludes fc00::/7 (ULA),
  // fe80::/10 (link-local), fec0::/10 (site-local) and ff00::/8 (multicast).
  if ((h[0]! & 0xe000) !== 0x2000) return true;
  return v6.check(h.map((x) => x.toString(16)).join(":"), "ipv6");
}
