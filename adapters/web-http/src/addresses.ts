import os from "node:os";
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
 * The networks this machine sits on, such as `2a02:8109:aa00:1::/64`, as its interfaces state them now, but for a
 * network wider than /8. A machine
 * with a public address, as most have over IPv6, shares that network with its neighbours behind the same firewall.
 */
export const own = (): ReadonlyArray<string> =>
  Array.filter(
    Array.flatMap(Object.values(os.networkInterfaces()), (addresses) =>
      Array.map(addresses ?? [], ({ cidr }) => cidr ?? ""),
    ),
    // A tunnel can state a mask as wide as /0, which would make every address the machine's own.
    (cidr) => ipaddr.isValidCIDR(cidr) && ipaddr.parseCIDR(cidr)[1] >= 8,
  );

/**
 * `entry` as a network: an address written in full, alone or with a prefix length, such as `203.0.113.0/24`. Nothing
 * when it is anything else, or wider than /8, which a slip of the hand makes of every address. An IPv4 address
 * written as IPv6 (`::ffff:203.0.113.7`) is the IPv4 network, as `refusal` judges the address.
 */
const network = (entry: string) => {
  const [written = "", length, ...more] = entry.split("/");

  if (
    !isAddress(written) ||
    more.length > 0 ||
    (length !== undefined && !/^\d{1,3}$/.test(length))
  ) {
    return Option.none();
  }

  const address = ipaddr.process(written);
  const whole = address.kind() === "ipv4" ? 32 : 128;
  // The prefix of an IPv4 address written as IPv6 counts the 96 bits before it.
  const mapped = written.includes(":") && address.kind() === "ipv4" ? 96 : 0;
  const bits = length === undefined ? whole : Number(length) - mapped;

  return bits >= 8 && bits <= whole ? Option.some(`${address.toString()}/${bits}`) : Option.none();
};

/**
 * The networks `text` lists, such as `203.0.113.7, 2001:db8::/32`: a lone address is the network of that one address.
 * `skipped` holds the entries that aren't a network goodbots can use.
 */
export const listed = (text: string) => {
  const entries = Array.filter(
    Array.map(text.split(","), (entry) => entry.trim()),
    (entry) => entry !== "",
  );

  return {
    networks: Array.getSomes(Array.map(entries, network)),
    skipped: Array.filter(entries, (entry) => Option.isNone(network(entry))),
  };
};

/**
 * `addresses` in the order to try them: as resolved, but IPv4 first on a machine none of whose `networks` is a public
 * IPv6 one. A lookup answers IPv6 first, and a machine with no IPv6 route, as a container usually is, reaches none of
 * those.
 */
export const ordered = (
  addresses: ReadonlyArray<string>,
  networks: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const routed = Array.some(networks, (network) => {
    if (!ipaddr.isValidCIDR(network)) {
      return false;
    }

    const [address] = ipaddr.parseCIDR(network);

    return address.kind() === "ipv6" && address.range() === "unicast";
  });

  return routed
    ? addresses
    : [
        ...Array.filter(addresses, (address) => !address.includes(":")),
        ...Array.filter(addresses, (address) => address.includes(":")),
      ];
};

/**
 * Why goodbots won't connect to `address`, or nothing when it may: the kind of address it is, for the sentence the
 * model reads. Only public addresses pass, and none on one of `networks`, the machine's own; with `privateOk`
 * (`GOODBOTS_WEB_PRIVATE=allow`) your own network passes too. Nothing on one of `refused`, the networks this install
 * lists (`GOODBOTS_WEB_REFUSE`), passes either way. Anything that isn't an address is refused.
 */
export const refusal = (
  address: string,
  privateOk: boolean,
  networks: ReadonlyArray<string>,
  refused: ReadonlyArray<string> = [],
): Option.Option<string> => {
  // An address with a zone, such as `fe80::1%eth0`, can't be written into the request.
  if (!isAddress(address) || address.includes("%")) {
    return Option.some("not an address");
  }

  // An IPv4 address written as IPv6 (`::ffff:7f00:1`) is judged as the IPv4 address it reaches.
  const parsed = ipaddr.process(address);

  if (Array.some(metadata, (range) => within(parsed, range))) {
    return Option.some("cloud metadata");
  }

  if (Array.some(refused, (network) => within(parsed, ipaddr.parseCIDR(network)))) {
    return Option.some("an address this install refuses");
  }

  const range = parsed.range();

  if (range === "unicast") {
    if (within(parsed, compatible)) {
      return Option.some("IPv4-compatible IPv6");
    }

    // A public address can still be this machine, or its neighbour behind the same firewall.
    return !privateOk &&
      Array.some(networks, (network) => within(parsed, ipaddr.parseCIDR(network)))
      ? Option.some("this machine's own network")
      : Option.none();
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
