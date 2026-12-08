export type MkLine = {
  id: string;
  next?: string;
  previous?: string;
  contents?: string;
}

export type MkDocument = {
  id: string;
  name: string;
  lines: Record<string, MkLine>; // a plain object: a Map does not survive JSON or structuredClone-based state
}

export const EmptyDocument = {
  id: "00000000-0000-0000-0000-000000000000",
  name: "Empty Document",
  lines: {},
}

/** The detail of the event an mk-line emits when its contents change. */
export type MkLineUpdatedDetail = {
  lineId: string;
  contents: string;
}

/** The detail of the event an mk-editor emits when one of its lines changes. */
export type MkEditorLineUpdatedDetail = {
  documentId: string;
  lineId: string;
  contents: string;
}

/** One change to a document's lines, as passed to the mk-editor's applyLineChanges(). */
export type MkLineChange =
  | { type: "set"; line: MkLine }       // add a line, or replace an existing one (contents and/or position)
  | { type: "remove"; lineId: string };
