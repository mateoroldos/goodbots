import { v7 } from "uuid";

/**
 * A fresh message id, `msg_` and a UUIDv7 from this browser's clock. The page names each message it sends, so
 * sending it again stores it once.
 */
export const nextMessageId = () => `msg_${v7()}`;
