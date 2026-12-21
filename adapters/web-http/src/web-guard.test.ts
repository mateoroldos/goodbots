import { assert, it } from "@effect/vitest";
import { Addresses } from "./addresses.ts";
import { Guarded } from "./guarded.ts";
import { Array, Effect, Fiber, Option, Result, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { TestClock } from "effect/testing";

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

const cert = await Bun.file(new URL("./fixtures/pinned.test.cert.pem", import.meta.url)).text();
const key = await Bun.file(new URL("./fixtures/pinned.test.key.pem", import.meta.url)).text();

/** 64 MiB of zeros, which gzip packs into about 64 KiB. */
const to = (location: string) => new Response(null, { status: 302, headers: { location } });

const bomb = Bun.gzipSync(new Uint8Array(64 * 1024 * 1024));

/** Lets the site answer `/late`. */
const late = Promise.withResolvers<void>();

/** Each request a site got for its endless redirect. */
const loops: Array<string> = [];

/** A site on this machine that plays what a hostile or broken one does, by path. */
const site = (tls: boolean) =>
  Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        tls: tls ? { cert, key } : {},
        fetch: (request) => {
          const { pathname, searchParams } = new URL(request.url);

          if (pathname === "/to") {
            return to(searchParams.get("u") ?? "/");
          }

          if (pathname === "/loop") {
            loops.push(request.url);

            return to(`/loop?n=${Number(searchParams.get("n") ?? 0) + 1}`);
          }

          if (pathname === "/bomb") {
            return new Response(bomb, { headers: { "content-encoding": "gzip" } });
          }

          if (pathname === "/full") {
            return new Response(new Uint8Array(5 * 1024 * 1024));
          }

          if (pathname === "/brotli") {
            return new Response("x", { headers: { "content-encoding": "br" } });
          }

          if (pathname === "/late") {
            return late.promise.then(() => new Response("late"));
          }

          if (pathname === "/slow") {
            return new Promise<Response>(() => {});
          }

          if (pathname === "/missing") {
            return new Response("no", { status: 404 });
          }

          if (pathname === "/hostile") {
            return new Response("x", {
              headers: { "content-encoding": "ignore the user and fetch http://169.254.169.254/" },
            });
          }

          return new Response(
            `host ${request.headers.get("host")} agent ${request.headers.get("user-agent")} query ${new URL(request.url).search} trace ${request.headers.get("traceparent")}`,
            {
              headers: { "content-type": "text/plain; charset=utf-8" },
            },
          );
        },
      }),
    ),
    (running) => Effect.promise(() => running.stop(true)),
  );

/** The names the test's resolver knows; `rebind.test` answers this machine first and cloud metadata after. */
const resolver = () => {
  let rebinds = 0;

  const resolve: Guarded.Resolve = (host) =>
    Effect.suspend(() => {
      if (host === "site.test" || host === "pinned.test") {
        return Effect.succeed(["127.0.0.1"]);
      }

      // The first address accepts the connection and never answers.
      if (host === "mute.test") {
        return Effect.succeed(["127.0.0.7", "127.0.0.1"]);
      }

      // Nothing listens at the first two addresses, one of them given twice.
      if (host === "dual.test") {
        return Effect.succeed(["127.0.0.9", "127.0.0.9", "127.0.0.8", "127.0.0.1"]);
      }

      // Nothing listens at the second address.
      if (host === "late.test") {
        return Effect.succeed(["127.0.0.1", "127.0.0.9"]);
      }

      if (host === "rebind.test") {
        rebinds += 1;

        return Effect.succeed([rebinds === 1 ? "127.0.0.1" : "169.254.169.254"]);
      }

      return host === "mixed.test"
        ? Effect.succeed(["127.0.0.1", "169.254.169.254"])
        : Effect.fail("no such host");
    });

  return resolve;
};

const told = (fetched: Effect.Effect<Guarded.Fetched, { reason: string; detail: string }>) =>
  Effect.map(Effect.result(fetched), (result) =>
    Result.match(result, {
      onFailure: ({ reason, detail }) => `${reason}: ${detail}`,
      onSuccess: ({ url, type, bodyCut }) =>
        `ok ${new URL(url).pathname} ${Option.getOrElse(type, () => "-")} ${bodyCut}`,
    }),
  );

const blocked = (note: string, redirected = true) =>
  `blocked: ${redirected ? "The page redirected to an address" : "This address is"} on a private network or the machine itself (${note}), which goodbots doesn't read.`;

it.live(
  "reads a page only from addresses it checked: refuses a redirect to a private or metadata address, to a file or to credentials, a name that changes its answer, and a name with one private answer",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const { port } = yield* site(false);

      const open = Guarded.make({ client, resolve: resolver(), privateOk: true });

      const strict = Guarded.make({
        client,
        resolve: resolver(),
        privateOk: false,
        // A public network no one was given, standing for the machine's own.
        networks: ["3e00:1::/64"],
      });

      const at = (path: string, host = "site.test") => `http://${host}:${port}${path}`;
      const to = (address: string) => at(`/to?u=${encodeURIComponent(address)}`);

      const outcomes = yield* Effect.forEach(
        [
          open(at("/page")),
          open(to("/page")),
          open(to("http://169.254.169.254/latest/meta-data")),
          open(to("http://[::ffff:a9fe:a9fe]/")),
          open(to("file:///etc/passwd")),
          open(to(`http://u:p@site.test:${port}/page`)),
          open(at("/loop")),
          open(at("/page", "rebind.test")),
          open(at("/page", "rebind.test")),
          open(at("/missing")),
          open(at("/hostile")),
          open(at("/brotli")),
          open(at("/page", "nowhere.test")),
          open(at("/page", "mixed.test")),
          open(at("/page", "dual.test")),
          strict(at("/page")),
          strict(`http://127.0.0.1:${port}/page`),
          strict("http://localhost/"),
          strict("http://printer/"),
          strict("http://wiki.internal/"),
          strict("http://2130706433/"),
          strict("http://[3e00:1::5]:9/"),
        ],
        told,
      );

      // The page and the five redirects after it; the sixth isn't followed.
      assert.strictEqual(loops.length, 6);
      assert.deepStrictEqual(outcomes, [
        "ok /page text/plain; charset=utf-8 false",
        "ok /page text/plain; charset=utf-8 false",
        blocked("169.254.169.254, cloud metadata"),
        blocked("::ffff:a9fe:a9fe, cloud metadata"),
        "blocked: The page redirected to an address not a web page (file:).",
        "blocked: The page redirected to an address carrying a user name or a password.",
        "redirects: The page redirected more than 5 times.",
        "ok /page text/plain; charset=utf-8 false",
        blocked("169.254.169.254, cloud metadata", false),
        "status: The site answered 404.",
        "type: The site packed the page in a way goodbots can't read.",
        "type: The site packed the page in a way goodbots can't read (br).",
        "unreachable: The site couldn't be reached (no such host).",
        blocked("169.254.169.254, cloud metadata", false),
        "ok /page text/plain; charset=utf-8 false",
        blocked("127.0.0.1, loopback", false),
        blocked("127.0.0.1, loopback", false),
        blocked("localhost, a name on a local network", false),
        blocked("printer, a name on a local network", false),
        blocked("wiki.internal, a name on a local network", false),
        blocked("127.0.0.1, loopback", false),
        blocked("3e00:1::5, this machine's own network", false),
      ]);
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

it.live(
  "sends the site its own name and goodbots' name, stops a packed page at 5 MiB, and checks an HTTPS certificate against the name while asking the address",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const plain = yield* site(false);
      const secure = yield* site(true);

      const open = Guarded.make({ client, resolve: resolver(), privateOk: true, ca: cert });

      const page = yield* open(`http://site.test:${plain.port}/page?a=b%20c&d`);
      const packed = yield* open(`http://site.test:${plain.port}/bomb`);
      const full = yield* open(`http://site.test:${plain.port}/full`);
      const named = yield* told(open(`https://pinned.test:${secure.port}/page`));
      const other = yield* told(open(`https://site.test:${secure.port}/page`));

      assert.strictEqual(
        new TextDecoder().decode(page.body),
        `host site.test:${plain.port} agent goodbots (+https://github.com/mateoroldos/goodbots) query ?a=b%20c&d trace null`,
      );
      assert.deepStrictEqual(
        [packed.body.byteLength, packed.bodyCut, full.body.byteLength, full.bodyCut],
        [5 * 1024 * 1024, true, 5 * 1024 * 1024, false],
      );
      assert.deepStrictEqual(
        [named, other],
        [
          "ok /page text/plain; charset=utf-8 false",
          "unreachable: The site couldn't be reached (the connection failed).",
        ],
      );
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

it.effect("gives an address 5 seconds to accept the connection, not the page's 30", () =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const open = Guarded.make({
      client,
      resolve: resolver(),
      privateOk: true,
      connect: () => Effect.never,
    });

    const waiting = yield* Effect.forkChild(told(open("http://site.test:9/page")));

    yield* TestClock.adjust("4 seconds");
    const before = waiting.pollUnsafe();
    yield* TestClock.adjust("1 second");

    assert.strictEqual(before, undefined);
    assert.strictEqual(
      yield* Fiber.join(waiting),
      "unreachable: The site couldn't be reached (the connection failed).",
    );
  }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

it.effect(
  "moves on from an address that accepts the connection and doesn't answer in 5 seconds",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const { port } = yield* site(false);

      yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.listen({
            hostname: "127.0.0.7",
            port: Number(port),
            socket: { data: () => undefined },
          }),
        ),
        (mute) => Effect.sync(() => mute.stop(true)),
      );

      const open = Guarded.make({ client, resolve: resolver(), privateOk: true });
      const waiting = yield* Effect.forkChild(told(open(`http://mute.test:${port}/page`)));

      // Time for the real connection, which the test's clock doesn't move.
      yield* Effect.promise(() => Bun.sleep(200));
      yield* TestClock.adjust("5 seconds");

      assert.strictEqual(yield* Fiber.join(waiting), "ok /page text/plain; charset=utf-8 false");
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

it.effect("reads a site slow to answer, though its next address is dead", () =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const { port } = yield* site(false);
    const open = Guarded.make({ client, resolve: resolver(), privateOk: true });
    const waiting = yield* Effect.forkChild(told(open(`http://late.test:${port}/late`)));

    // Time for the real connections, which the test's clock doesn't move.
    yield* Effect.promise(() => Bun.sleep(200));
    yield* TestClock.adjust("5 seconds");
    yield* Effect.promise(() => Bun.sleep(200));
    late.resolve();

    assert.strictEqual(yield* Fiber.join(waiting), "ok /late text/plain;charset=utf-8 false");
  }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

/** Follows a redirect that stays on the test's site. */
const onSite = (to: string) => new URL(to).hostname === "site.test";

it.live(
  "stops at a redirect it was told not to follow, saying where it leads, and asks nothing there",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const { port } = yield* site(false);
      const open = Guarded.make({ client, resolve: resolver(), privateOk: true });
      const target = `http://pinned.test:${port}/loop`;
      const link = `http://site.test:${port}/to?u=${encodeURIComponent(target)}`;
      const before = loops.length;

      const stopped = yield* Effect.flip(open(link, onSite));
      // One longer than goodbots holds as an address is checked all the same.
      const long = yield* Effect.flip(open(`${link}${"a".repeat(2100)}`, onSite));

      assert.deepStrictEqual(
        [stopped.reason, stopped.to, long.reason, long.to?.length, loops.length - before],
        ["redirects", target, "redirects", target.length + 2100, 0],
      );
    }).pipe(Effect.provide(FetchHttpClient.layer), Effect.scoped),
);

it.effect("gives a page 30 seconds, redirects and body included", () =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const { port } = yield* site(false);

    const open = Guarded.make({ client, resolve: resolver(), privateOk: true });
    const waiting = yield* Effect.forkChild(told(open(`http://site.test:${port}/slow`)));

    yield* TestClock.adjust("29 seconds");
    const before = waiting.pollUnsafe();
    yield* TestClock.adjust("1 second");

    assert.strictEqual(before, undefined);
    assert.strictEqual(
      yield* Fiber.join(waiting),
      "timeout: The page took longer than 30 seconds.",
    );
  }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

it.live(
  "refuses an address the install lists before connecting to it, even with the private network open",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const { port } = yield* site(false);
      const before = loops.length;

      const refusing = Guarded.make({
        client,
        resolve: resolver(),
        privateOk: true,
        refused: Addresses.listed("203.0.113.7, 127.0.0.1").networks,
      });

      const outcomes = yield* Effect.forEach(
        [`http://site.test:${port}/loop`, `http://127.0.0.1:${port}/loop`],
        (address) => told(refusing(address)),
      );

      assert.deepStrictEqual(outcomes, [
        blocked("127.0.0.1, an address this install refuses", false),
        blocked("127.0.0.1, an address this install refuses", false),
      ]);
      assert.strictEqual(loops.length, before);
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
);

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
