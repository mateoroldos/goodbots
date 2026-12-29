import { FileContent } from "@goodbots/domain/file";

/** What is worth knowing of a file beside its name: how much of it its agent gets. */
export const noteOf = FileContent.match({
  Picture: () => undefined,
  Text: () => undefined,
  Pdf: ({ pages, chars, pictures, unread }) => {
    if (unread === 0) {
      return pages === 1 ? "1 page" : `${pages} pages`;
    }

    return chars === 0
      ? `Pages 1 to ${pictures.at(-1)?.page ?? 0} of ${pages}`
      : `${pages} pages, ${unread} not read`;
  },
});
