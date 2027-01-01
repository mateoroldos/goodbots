const drawings = import.meta.glob<string>("./logos/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** A service's logo, in its own colours. */
export interface Brand {
  /** Its drawing's file in `logos`. */
  readonly name: string;
  /** Its picture, as an address an `<img>` takes, so nothing in it can run or meet the page's styles. */
  readonly src: string;
  /** It is black alone, which its service turns white on dark. */
  readonly isBlack: boolean;
}

const black: ReadonlySet<string> = new Set(["github", "medium", "vercel", "wikipedia", "x"]);

/**
 * The services you know by their logo, by their site, and the start of a path where one site holds many. A logo names
 * the service a link opens, never who wrote the page: anyone can put up a page on buy.stripe.com, or a Google Form.
 */
const brands: ReadonlyMap<string, string> = new Map([
  ["airbnb.com", "airbnb"],
  ["airtable.com", "airtable"],
  ["amazon.com", "amazon"],
  ["asana.com", "asana"],
  ["atlassian.net", "jira"],
  ["atlassian.net/wiki", "confluence"],
  ["bitbucket.org", "bitbucket"],
  ["booking.com", "booking"],
  ["calendar.google.com", "google-calendar"],
  ["calendly.com", "calendly"],
  ["canva.com", "canva"],
  ["clickup.com", "clickup"],
  ["cloudflare.com", "cloudflare"],
  ["discord.com", "discord"],
  ["discord.gg", "discord"],
  ["docs.google.com", "google-docs"],
  ["docs.google.com/forms", "google-forms"],
  ["docs.google.com/presentation", "google-slides"],
  ["docs.google.com/spreadsheets", "google-sheets"],
  ["drive.google.com", "google-drive"],
  ["dropbox.com", "dropbox"],
  ["facebook.com", "facebook"],
  ["figma.com", "figma"],
  ["github.com", "github"],
  ["gitlab.com", "gitlab"],
  ["google.com/maps", "google-maps"],
  ["huggingface.co", "hugging-face"],
  ["instagram.com", "instagram"],
  ["linear.app", "linear"],
  ["linkedin.com", "linkedin"],
  ["loom.com", "loom"],
  ["mail.google.com", "gmail"],
  ["maps.app.goo.gl", "google-maps"],
  ["maps.google.com", "google-maps"],
  ["medium.com", "medium"],
  ["meet.google.com", "google-meet"],
  ["microsoft.com", "microsoft"],
  ["miro.com", "miro"],
  ["notion.com", "notion"],
  ["notion.so", "notion"],
  ["npmjs.com", "npm"],
  ["obsidian.md", "obsidian"],
  ["reddit.com", "reddit"],
  ["slack.com", "slack"],
  ["spotify.com", "spotify"],
  ["stackoverflow.com", "stack-overflow"],
  ["stripe.com", "stripe"],
  ["t.me", "telegram"],
  ["todoist.com", "todoist"],
  ["trello.com", "trello"],
  ["tripadvisor.com", "tripadvisor"],
  ["vercel.com", "vercel"],
  ["wa.me", "whatsapp"],
  ["whatsapp.com", "whatsapp"],
  ["wikipedia.org", "wikipedia"],
  ["x.com", "x"],
  ["youtu.be", "youtube"],
  ["youtube.com", "youtube"],
  ["zoom.com", "zoom"],
  ["zoom.us", "zoom"],
]);

/** The service at `url`, when it is one you know by its logo. The server asks: the logos together are too much for a page. */
export const brandOf = (url: string): Brand | undefined => {
  const { hostname, pathname } = new URL(url);
  const [, start = ""] = pathname.split("/");
  const labels = hostname.split(".");

  // docs.google.com, then google.com: a site stands for those under it.
  const sites = labels.map((_, index) => labels.slice(index).join("."));

  const name = sites
    .flatMap((site) => [brands.get(`${site}/${start}`), brands.get(site)])
    .find((brand) => brand !== undefined);

  const drawing = drawings[`./logos/${name}.svg`];

  if (name === undefined || drawing === undefined) {
    return undefined;
  }

  return {
    name,
    src: `data:image/svg+xml,${encodeURIComponent(drawing)}`,
    isBlack: black.has(name),
  };
};
