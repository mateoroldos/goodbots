import type { ChannelId } from "@goodbots/domain/channel";

const names = new Map([["telegram", "Telegram"]]);

/** What a channel's service calls itself. */
export const channelName = (channelId: ChannelId) => names.get(channelId) ?? channelId;
