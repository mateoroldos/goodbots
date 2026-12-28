import { PrefixedId } from "./id.ts";

/** In a file of its own, as a thread names its schedule and a schedule's run names its thread. */
export const ScheduleId = PrefixedId("sch", "ScheduleId");

export type ScheduleId = typeof ScheduleId.Type;
