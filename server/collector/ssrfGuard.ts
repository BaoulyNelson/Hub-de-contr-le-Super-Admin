import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfValidationError';
  }
}

export type DnsResolver = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const defaultResolver: DnsResolver = async (hostname: string) => {
  return dns.lookup(hostname, { all: true, verbatim: true });
};

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
}

function inCidr4(ip: string, base: string, prefixLen: number): boolean {
  const ipInt = ipv4ToInt(ip);
  const baseInt = ipv4ToInt(base);
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const zoneIdx = rawIp.indexOf('%');
  const ip = (zoneIdx >= 0 ? rawIp.slice(0, zoneIdx) : rawIp).toLowerCase();

  if (net.isIPv4(ip)) {
    return (
      inCidr4(ip, '0.0.0.0', 8) ||
      inCidr4(ip, '10.0.0.0', 8) ||
      inCidr4(ip, '100.64.0.0', 10) ||
      inCidr4(ip, '127.0.0.0', 8) ||
      inCidr4(ip, '169.254.0.0', 16) ||
      inCidr4(ip, '172.16.0.0', 12) ||
      inCidr4(ip, '192.0.0.0', 24) ||
      inCidr4(ip, '192.0.2.0', 24) ||
      inCidr4(ip, '192.168.0.0', 16) ||
      inCidr4(ip, '198.18.0.0', 15) ||
      inCidr4(ip, '198.51.100.0', 24) ||
      inCidr4(ip, '203.0.113.0', 24) ||
      inCidr4(ip, '224.0.0.0', 4) ||
      inCidr4(ip, '240.0.0.0', 4)
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const rest = ip.slice(7);
      if (net.isIPv4(rest)) {
        return isPrivateOrReservedIp(rest);
      }
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(ipv4);
        }
      }
    }
    const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (Number.isNaN(firstHextet)) return true;
    // fc00::/7 (Unique Local Address: 0xfc00 .. 0xfdff)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local: 0xfe80 .. 0xfebf)
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (Multicast)
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

export function validateHttpsUrlSyntax(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfValidationError('URL invalide.');
  }

  if (parsed.protocol !== 'https:') {
    throw new SsrfValidationError('Seul le protocole HTTPS est autorisé pour les endpoints de télémétrie.');
  }

  if (parsed.username || parsed.password) {
    throw new SsrfValidationError('Les URL contenant des identifiants intégrés sont interdites.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new SsrfValidationError('Hôte local ou interne interdit.');
  }

  return parsed;
}

export async function validateSafeOutboundUrl(
  rawUrl: string,
  resolver: DnsResolver = defaultResolver,
): Promise<URL> {
  const parsed = validateHttpsUrlSyntax(rawUrl);
  const host = parsed.hostname;

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new SsrfValidationError('Adresse IP privée, loopback ou réservée interdite.');
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await resolver(host);
  } catch {
    throw new SsrfValidationError('Impossible de résoudre le nom de domaine du projet.');
  }

  if (!addresses || addresses.length === 0) {
    throw new SsrfValidationError('Aucune adresse IP résolue pour ce domaine.');
  }

  for (const entry of addresses) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new SsrfValidationError('Le domaine cible résout vers une adresse IP privée ou réservée.');
    }
  }

  return parsed;
}

export function buildProjectTelemetryUrl(baseUrl: string, telemetryPath: string): string {
  const base = validateHttpsUrlSyntax(baseUrl);
  const cleanPath = telemetryPath.startsWith('/') ? telemetryPath : `/${telemetryPath}`;
  const combined = new URL(cleanPath, `${base.origin}/`);
  if (combined.origin !== base.origin) {
    throw new SsrfValidationError('Le chemin de télémétrie ne peut pas changer l’origine cible.');
  }
  return combined.toString();
}
