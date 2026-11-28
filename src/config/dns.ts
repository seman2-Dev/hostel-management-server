import dns from "node:dns";

/**
 * MongoDB Atlas `mongodb+srv://` connections need SRV resolution. On some
 * Windows machines Node's c-ares resolver is pointed at a loopback stub that
 * refuses those queries (`querySrv ECONNREFUSED`). DNS_SERVERS lets us point
 * it at the real system resolver, e.g. the LAN router.
 */
export function configureDns(): void {
  const servers = (process.env.DNS_SERVERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (servers.length) dns.setServers(servers);
}
