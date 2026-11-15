import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { CrawlError } from "./error";

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) blocked.addSubnet(address, prefix);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("3fff::", 20, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? !blocked.check(address) :
    family === 6 && globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

/** Check every redirect and pin the connection to the checked DNS result. */
export async function publicFetch(url: URL, headers: Record<string, string>, signal: AbortSignal, body?: URLSearchParams): Promise<Response> {
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        (url.port && url.port !== "80" && url.port !== "443")) throw new CrawlError("Link không hợp lệ");
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(hostname)
      ? [{ address: hostname, family: isIP(hostname) }]
      : await lookup(hostname, { all: true });
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
      throw new CrawlError("Không được truy cập địa chỉ mạng nội bộ");
    }
    const selected = addresses[0];
    const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
        headers, signal, agent: false, method: body ? "POST" : "GET",
        lookup: (_hostname, _options, callback) => callback(null, selected.address, selected.family),
        family: selected.family,
      }, resolve);
      request.on("error", reject);
      request.end(body?.toString());
    });
    const status = response.statusCode ?? 502;
    if ([301, 302, 303, 307, 308].includes(status)) {
      response.destroy();
      if (!response.headers.location || redirects === 5) throw new CrawlError("Quá nhiều chuyển hướng", 502);
      const next = new URL(response.headers.location, url);
      // Keep session cookies and CSRF tokens on the source site.
      if (next.origin !== url.origin && (body || headers.Cookie)) throw new CrawlError("Không được chuyển phiên crawl sang tên miền khác", 502);
      if ([301, 302, 303].includes(status)) body = undefined;
      url = next;
      continue;
    }
    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(response.headers)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) responseHeaders.append(key, item);
    }
    return new Response([204, 205, 304].includes(status) ? null : Readable.toWeb(response) as ReadableStream<Uint8Array>, {
      status, headers: responseHeaders,
    });
  }
  throw new CrawlError("Quá nhiều chuyển hướng", 502);
}
