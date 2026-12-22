declare global {
  namespace App {
    interface PageState {
      /** How many of the page's list you asked for, as `showMore` keeps it. */
      shown?: number;
    }
  }
}

export {};
