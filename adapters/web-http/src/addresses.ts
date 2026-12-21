import { Array, Option } from "effect";
import ipaddr from "ipaddr.js";

/**
 * Where clouds serve a machine's own credentials: never read, whatever the settings. Link-local (AWS, Google, Azure,
 * Oracle), then AWS, Google and Oracle over IPv6, Alibaba, and Azure's WireServer, which is a public address.
 */
const metadata = Array.map(
  [
    "169.254.0.0/16",
    "fd00:ec2::/32",
    "fd20:ce::254/128",
    "fd00:c1::a9fe:a9fe/128",
    "100.100.100.200/32",
    "168.63.129.16/32",
  ],
  (range) => ipaddr.parseCIDR(range),
);

/** IPv4-compatible IPv6, such as `::7f00:1`: an IPv4 address in disguise, which ipaddr.js calls unicast. */
const compatible = ipaddr.parseCIDR("::/96");

/** The ranges `GOODBOTS_WEB_PRIVATE=allow` opens: your own network and machine. */
const yours = new Set(["private", "uniqueLocal", "loopback", "carrierGradeNat"]);

const within = (
  address: ipaddr.IPv4 | ipaddr.IPv6,
  [network, bits]: [ipaddr.IPv4 | ipaddr.IPv6, number],
) => address.kind() === network.kind() && address.match(network, bits);

/** Whether `host`, as WHATWG `URL` writes a hostname without its brackets, is an address and no name. */
export const isAddress = (host: string) =>
  ipaddr.IPv4.isValidFourPartDecimal(host) || ipaddr.IPv6.isValid(host);

/**
 * Why goodbots won't connect to `address`, or nothing when it may: the kind of address it is, for the sentence the
 * model reads. Only public addresses pass, and with `privateOk` (`GOODBOTS_WEB_PRIVATE=allow`) your own network too.
 * Anything that isn't an address is refused.
 */
export const refusal = (address: string, privateOk: boolean): Option.Option<string> => {
  // An address with a zone, such as `fe80::1%eth0`, can't be written into the request.
  if (!isAddress(address) || address.includes("%")) {
    return Option.some("not an address");
  }

  // An IPv4 address written as IPv6 (`::ffff:7f00:1`) is judged as the IPv4 address it reaches.
  const parsed = ipaddr.process(address);

  if (Array.some(metadata, (range) => within(parsed, range))) {
    return Option.some("cloud metadata");
  }

  const range = parsed.range();

  if (range === "unicast") {
    return within(parsed, compatible) ? Option.some("IPv4-compatible IPv6") : Option.none();
  }

  return privateOk && yours.has(range) ? Option.none() : Option.some(range);
};

/** Names only a local network answers. */
const local = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/;

/**
 * Why goodbots won't look `host` up at all, or nothing when it may: a name only a local network answers, or one with
 * no dot. `host` is lowercase with no trailing dot. With `privateOk` every name is looked up; its addresses are still
 * checked.
 */
export const nameRefusal = (host: string, privateOk: boolean): Option.Option<string> =>
  !privateOk && (local.test(host) || !host.includes("."))
    ? Option.some("a name on a local network")
    : Option.none();

export * as Addresses from "./addresses.ts";
