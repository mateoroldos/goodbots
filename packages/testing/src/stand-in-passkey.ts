import type { MadePasskey, SignedAnswer } from "@goodbots/domain/passkey";
import { Base64Url } from "effect/encoding";

/** What a real one gets right, for a test to get wrong. */
export interface Ceremony {
  readonly challenge: string;
  /** The page that asks, as the browser says it. */
  readonly origin: string;
  readonly host: string;
  /** Whether it checked who holds it. */
  readonly isVerified?: boolean;
  readonly uses?: number;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

const clientData = (type: string, { challenge, origin }: Ceremony) =>
  utf8(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

/** The host, what was checked, and the count. */
const authenticatorData = async (
  { host, isVerified = true, uses = 0 }: Ceremony,
  hasCredential: boolean,
) => {
  const counted = new Uint8Array(4);

  new DataView(counted.buffer).setUint32(0, uses);

  const flags = 0x01 | (isVerified ? 0x04 : 0) | (hasCredential ? 0x40 : 0);

  return new Uint8Array([...(await sha256(utf8(host))), flags, ...counted]);
};

/** One half of an ECDSA signature as DER writes a number: no needless zeros, and never negative. */
const derNumber = (half: Uint8Array) => {
  const start = half.findIndex((byte) => byte !== 0);
  const digits = half.slice(start);

  return (digits[0] ?? 0) > 0x7f
    ? [0x02, digits.length + 1, 0, ...digits]
    : [0x02, digits.length, ...digits];
};

/** A passkey on a device of its own: a key that signs what a browser asks. */
export const make = async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);

  const rawId = crypto.getRandomValues(new Uint8Array(16));
  const id = Base64Url.encode(rawId);

  /** What the browser brings once it made the passkey. */
  const made = async (ceremony: Ceremony): Promise<MadePasskey> => {
    // 0x04, then x and y.
    const point = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));

    const publicKey = [
      [0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01],
      [0x21, 0x58, 32, ...point.slice(1, 33)],
      [0x22, 0x58, 32, ...point.slice(33)],
    ].flat();

    const data = [
      ...(await authenticatorData(ceremony, true)),
      ...new Uint8Array(16),
      0,
      rawId.length,
      ...rawId,
      ...publicKey,
    ];

    const attestation = [
      [0xa3],
      [0x63, ...utf8("fmt"), 0x64, ...utf8("none")],
      [0x67, ...utf8("attStmt"), 0xa0],
      [0x68, ...utf8("authData"), 0x58, data.length, ...data],
    ].flat();

    return {
      id,
      rawId: id,
      type: "public-key",
      response: {
        clientDataJSON: Base64Url.encode(clientData("webauthn.create", ceremony)),
        attestationObject: Base64Url.encode(new Uint8Array(attestation)),
      },
    };
  };

  /** What the browser brings once the passkey answered. */
  const signed = async (ceremony: Ceremony): Promise<SignedAnswer> => {
    const client = clientData("webauthn.get", ceremony);
    const data = await authenticatorData(ceremony, false);

    const halves = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        keys.privateKey,
        new Uint8Array([...data, ...(await sha256(client))]),
      ),
    );

    const numbers = [...derNumber(halves.slice(0, 32)), ...derNumber(halves.slice(32))];

    return {
      id,
      rawId: id,
      type: "public-key",
      response: {
        clientDataJSON: Base64Url.encode(client),
        authenticatorData: Base64Url.encode(data),
        signature: Base64Url.encode(new Uint8Array([0x30, numbers.length, ...numbers])),
      },
    };
  };

  return { made, signed };
};

export * as StandInPasskey from "./stand-in-passkey.ts";
