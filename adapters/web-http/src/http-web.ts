import { Web } from "@goodbots/core/web";
import { Layer, Option } from "effect";

/** The web over HTTP. No search service is set up yet, so WebSearch isn't offered. */
export const layer = Layer.succeed(Web.Service, Web.Service.of({ searcher: Option.none() }));

export * as HttpWeb from "./http-web.ts";
