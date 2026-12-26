import type { Device } from "@goodbots/domain/device";

declare global {
  namespace App {
    interface Locals {
      /** The browser that asks, once it is signed in. */
      device?: Device;
    }

    interface PageState {
      /** How many of the page's list you asked for, as `showMore` keeps it. */
      shown?: number;
    }
  }
}
