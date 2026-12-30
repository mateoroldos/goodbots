import { WebUrl } from "@goodbots/domain/web";
import { Option, Schema } from "effect";

/** What you typed as a link's address, when it can be one. Without a scheme, a name with a dot in it is a site's. */
export const addressOf = (typed: string) => {
  const text = typed.trim();
  const isWhole = /^https?:\/\//i.test(text);

  return isWhole || /^[^/?#]+\.[^/?#]/.test(text)
    ? Option.getOrUndefined(Schema.decodeOption(WebUrl)(isWhole ? text : `https://${text}`))
    : undefined;
};
