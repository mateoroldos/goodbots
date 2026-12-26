import type { Adding, Asking } from "@goodbots/core/passkeys";
import { startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";

/** What came of asking the browser: its answer, or why there is none. Neither when you closed its window. */
export interface Answered<Answer> {
  readonly answer?: Answer;
  readonly why?: string;
}

const asked = async <Answer>(ask: () => Promise<Answer>): Promise<Answered<Answer>> => {
  try {
    return { answer: await ask() };
  } catch (error) {
    if (error instanceof WebAuthnError) {
      if (error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") {
        return { why: "This device already has a passkey for goodbots." };
      }

      if (error.code === "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT") {
        return {
          why: "This device has no face, finger or screen lock set up to check it's you.",
        };
      }
    }

    // A browser says no more than this when you close its window, or let it run out.
    return error instanceof Error && error.name === "NotAllowedError"
      ? {}
      : { why: "This browser couldn't use a passkey here." };
  }
};

/** Has the browser make a passkey that it can offer without being told who signs in, and that checks it's you each time. */
export const makePasskey = ({ host, challenge, known }: Adding) =>
  asked(() =>
    startRegistration({
      optionsJSON: {
        challenge,
        rp: { id: host, name: "goodbots" },
        // It tells people apart, and goodbots has one: "goodbots" in base64url.
        user: { id: "Z29vZGJvdHM", name: "goodbots", displayName: "goodbots" },
        // ES256, EdDSA and RS256, which every device has one of.
        pubKeyCredParams: [-7, -8, -257].map((alg) => ({ alg, type: "public-key" })),
        excludeCredentials: known.map((id) => ({ id, type: "public-key" })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        attestation: "none",
      },
    }),
  );

/** Has the browser answer with a passkey of yours. */
export const usePasskey = ({ host, challenge }: Asking) =>
  asked(() =>
    startAuthentication({
      optionsJSON: { challenge, rpId: host, userVerification: "required" },
    }),
  );
