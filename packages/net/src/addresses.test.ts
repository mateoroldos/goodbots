import { assert, it } from "@effect/vitest";
import { Array, Option, Schema } from "effect";
import { Addresses } from "./addresses.ts";

const Byte = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 }));

/** The ways one IPv4 address reaches the check: as written, inside IPv6, and as `URL` reads its odd spellings. */
const hex = (high: number, low: number) => (high * 256 + low).toString(16);

/** The second byte that keeps an address inside the private or reserved part of the network `first`. */
const second = (first: number, any: number) => {
  if (first === 100) {
    return 64 + (any % 64);
  }

  if (first === 172) {
    return 16 + (any % 16);
  }

  if (first === 192) {
    return 168;
  }

  return first === 198 ? 18 + (any % 2) : any;
};

const spellings = (a: number, b: number, c: number, d: number) => {
  return [
    `${a}.${b}.${c}.${d}`,
    `::ffff:${hex(a, b)}:${hex(c, d)}`,
    new URL(`http://${a * 16_777_216 + b * 65_536 + c * 256 + d}/`).hostname,
    new URL(`http://0x${a.toString(16)}.${b}.${c}.${d}/`).hostname,
    new URL(`http://0${a.toString(8)}.${b}.${c}.${d}/`).hostname,
  ];
};

it.prop(
  "refuses every address of this machine, a private network, a carrier's network or a reserved range, however it is spelt",
  [Schema.Literals([0, 10, 127, 100, 172, 192, 198, 224, 240, 255]), Byte, Byte, Byte],
  ([network, low, c, d]) => {
    const b = second(network, low);

    assert.deepStrictEqual(
      Array.map(spellings(network, b, c, d), (address) =>
        Option.isSome(Addresses.refusal(address, false, [])),
      ),
      [true, true, true, true, true],
    );
  },
);

it.prop(
  "refuses cloud metadata addresses even when your own network is allowed",
  [Byte, Byte],
  ([c, d]) => {
    assert.deepStrictEqual(
      Array.map(
        [
          ...spellings(169, 254, c, d),
          `fd00:ec2:${c.toString(16)}::${d.toString(16)}`,
          "fd20:ce::254",
          "fd00:c1::a9fe:a9fe",
          "100.100.100.200",
          "168.63.129.16",
        ],
        (address) => Addresses.refusal(address, true, []),
      ),
      Array.makeBy(10, () => Option.some("cloud metadata")),
    );
  },
);

it("lets public addresses through, but not on the machine's own network; your own network only when allowed; and never an IPv4 address dressed as IPv6", () => {
  assert.deepStrictEqual(
    Array.map(
      [
        ["8.8.8.8", false],
        ["93.184.216.14", false],
        ["2606:4700::1111", false],
        ["10.0.0.5", true],
        ["127.0.0.1", true],
        ["::1", true],
        ["fc00::1", true],
        ["100.64.0.1", true],
        ["::1", false],
        ["fe80::1", true],
        ["::7f00:1", true],
        ["64:ff9b::7f00:1", true],
        ["0.0.0.0", true],
        ["example.org", true],
        ["2606:4700::1111%lo", true],
        ["93.184.215.14", true],
        ["2a02:8109:aa00:1::5", false],
        ["2a02:8109:aa00:1::5", true],
        ["2a02:8109:aa00:2::5", false],
      ] as const,
      ([address, privateOk]) =>
        Option.getOrElse(
          Addresses.refusal(address, privateOk, ["93.184.215.0/24", "2a02:8109:aa00:1::/64"]),
          () => "ok",
        ),
    ),
    [
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "loopback",
      "linkLocal",
      "IPv4-compatible IPv6",
      "rfc6052",
      "unspecified",
      "not an address",
      "not an address",
      "ok",
      "this machine's own network",
      "ok",
      "ok",
    ],
  );
});

it("tries IPv4 first on a machine with no public IPv6 network, and keeps the resolver's order on one that has it", () => {
  const resolved = [
    "2606:2800:21f:cb07::1",
    "93.184.215.14",
    "2606:2800:21f:cb07::2",
    "93.184.215.15",
  ];

  assert.deepStrictEqual(
    [
      ["not a network"],
      ["127.0.0.1/8", "::1/128", "172.17.0.2/16", "fe80::42:acff:fe11:2/64", "fd00:1::2/64"],
      ["172.17.0.2/16", "2a02:8109:aa00:1::5/64"],
    ].map((networks) => Addresses.ordered(resolved, networks)),
    [
      ["93.184.215.14", "93.184.215.15", "2606:2800:21f:cb07::1", "2606:2800:21f:cb07::2"],
      ["93.184.215.14", "93.184.215.15", "2606:2800:21f:cb07::1", "2606:2800:21f:cb07::2"],
      resolved,
    ],
  );
});

it("reads the machine's networks from its interfaces: the loopback one is always there", () => {
  assert.isTrue(Array.some(Addresses.own(), (network) => /^127\.0\.0\.1\/8$/.test(network)));
});

it("reads a list of addresses and networks, and sets aside what is neither, or too wide to be meant", () => {
  assert.deepStrictEqual(
    Addresses.listed(
      " 203.0.113.7,203.0.113.9/24 ,, 2001:DB8::1,fd00::/8,::ffff:198.51.100.7,::ffff:198.51.100.0/120,host.example,10.0.0.0/33,8.8.8/24,010.8.8.8/32,0.0.0.0/0,::/0,[2001:db8::1],203.0.113.7:80,1.2.3.4/8/8",
    ),
    {
      networks: [
        "203.0.113.7/32",
        "203.0.113.9/24",
        "2001:db8::1/128",
        "fd00::/8",
        "198.51.100.7/32",
        "198.51.100.0/24",
      ],
      skipped: [
        "host.example",
        "10.0.0.0/33",
        "8.8.8/24",
        "010.8.8.8/32",
        "0.0.0.0/0",
        "::/0",
        "[2001:db8::1]",
        "203.0.113.7:80",
        "1.2.3.4/8/8",
      ],
    },
  );

  // A listed IPv4 address is refused however it is written, in the list or in the request.
  assert.deepStrictEqual(
    ["198.51.100.7", "::ffff:198.51.100.9", "198.51.101.1"].map((address) =>
      Option.getOrElse(
        Addresses.refusal(address, true, [], Addresses.listed("::ffff:198.51.100.0/120").networks),
        () => "passes",
      ),
    ),
    ["an address this install refuses", "an address this install refuses", "passes"],
  );
});
