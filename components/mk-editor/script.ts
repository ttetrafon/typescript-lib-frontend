import { Logger } from "library/lib/services/logger";
import { Translations, Translator } from "library/lib-fe/services/translator";
import { resolveStyles } from "library/lib-fe/services/styles";
import type { MkDocument, MkEditorLineUpdatedDetail, MkLine, MkLineChange, MkLineUpdatedDetail } from "library/lib-fe/types/mkEditor";
import { diffMkDocuments } from "library/lib-fe/helper/mkEditor";
import { HTMLMkLineElement } from "../mk-line/script";
import { emitCustomEvent } from "library/lib-fe/helper/dom";
import { eventNamesLib } from "library/lib-fe/data/enum";
import resetStyles from 'library/lib-fe/styles/reset.css?inline';
import componentStyles from './styles.css?inline';
import templateHtml from './doc.html?raw';

const template: HTMLTemplateElement = document.createElement('template');
const componentName: string = "mk-editor";

const sheet: CSSStyleSheet = new CSSStyleSheet();
sheet.replaceSync(`${resetStyles}\n${componentStyles}`);

template.innerHTML = templateHtml;

/**
 * Edits a markdown document, one mk-line per line. It knows nothing about where the document comes from or goes to.
 * In:
 * - the `mkDocument` property: a whole document, kept by reference (not serialised); setting the same document again updates only the lines that differ;
 * - `applyLineChanges()`: only the lines that changed, when the caller already knows them;
 * - the 'mk-document' attribute (a JSON MkDocument): the same as the property, for markup-only use; prefer the property for large documents.
 * Out: an `eventNamesLib.MK_EDITOR_LINE_UPDATED` event (detail: MkEditorLineUpdatedDetail) whenever the user changes a line.
 */
export class HTMLMkEditorElement extends HTMLElement {
  #shadow: ShadowRoot;
  private initialised: boolean = false;
  private l: Logger;
  private t: Translator;

  private textElements: Record<string, HTMLElement> = {};
  private translations: Record<string, Translations> = {};

  private current: MkDocument | null = null;
  private container: HTMLElement | null = null;
  private lines: Record<string, HTMLMkLineElement> = {}; // { id -> mk-line element }

  constructor() {
    super();

    this.#shadow = this.attachShadow({ mode: 'open', delegatesFocus: true });
    this.#shadow.adoptedStyleSheets = [sheet];
    this.#shadow.appendChild(template.content.cloneNode(true));

    this.l = Logger.getInstance();
    this.t = Translator.getInstance();
  }

  static get observedAttributes() { return ['debounce-ms', 'i18n', 'mk-document', 'styles']; }

  /** How long a line's input has to be quiet before it is reported; null = the mk-line default. */
  get debounceMs(): number | null {
    const value: number = Number.parseInt(this.getAttribute('debounce-ms') ?? "", 10);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  get i18n() { return this.getAttribute('i18n'); }
  /** The document shown, including the user's edits; treat it as read-only. */
  get mkDocument(): MkDocument | null { return this.current; }
  get styles() { return this.getAttribute('styles'); }

  set debounceMs(value: number | null) {
    if (value === null) this.removeAttribute('debounce-ms');
    else this.setAttribute('debounce-ms', value.toString());
  }
  /** Show a document; the editor keeps the object as given and never changes it (its own updates make copies). */
  set mkDocument(value: MkDocument | null) { this.showDocument(value); }
  set styles(value: string | null) { this.setAttribute('styles', value ?? ""); }
  set i18n(value: string | null) { this.setAttribute('i18n', value ?? 'en'); }

  attributeChangedCallback(name: string, oldVal: string, newVal: string) {
    this.l.debug(`---> attributeChangedCallback(${name}, ${oldVal}, ${newVal})`, componentName);
    if (oldVal == newVal) return;
    switch (name) {
      case 'mk-document':
        this.showDocument(HTMLMkEditorElement.parseDocument(newVal));
        break;
      case 'debounce-ms':
        Object.values(this.lines).forEach((el: HTMLMkLineElement) => this.passDebounceTo(el));
        break;
      case 'i18n':
        this.t?.registerElementsForTranslations(newVal, this.textElements, this.translations);
        break;
      case 'styles':
        this.#shadow.adoptedStyleSheets = [sheet, ...resolveStyles(newVal)];
        break;
      default:
        break;
    }
  }
  connectedCallback() {
    if (!this.initialised) {
      this.container = this.#shadow.querySelector("article");
      this.container?.addEventListener(eventNamesLib.MK_LINE_UPDATED.description!, this.onLineUpdated.bind(this));

      this.initialised = true;
    }

    Object.keys(this.translations).forEach((t: string) => {
      const el: HTMLElement | null = this.#shadow.getElementById(t);
      if (!el) return;

      this.textElements[t] = el;
    });

    this.upgradeProperty('mkDocument');
    this.rebuild();
  }
  disconnectedCallback() {
    if (this.i18n && this.t) this.t.unregisterElementsForTranslations(this.i18n, this.textElements);
  }
  adoptedCallback() {
  }

  ///////////////
  //   SETUP   //
  ///////////////

  /**
   * A property set on the element before it was upgraded hides the class's setter: re-apply it through the setter.
   * @param {string} name: the property's name
   */
  private upgradeProperty(name: 'mkDocument') {
    if (!Object.hasOwn(this, name)) return;
    const value: MkDocument | null = this[name];
    Reflect.deleteProperty(this, name);
    this[name] = value;
  }

  private static parseDocument(value: string | null): MkDocument | null {
    if (!value) return null;
    try {
      return JSON.parse(value) as MkDocument;
    }
    catch (e) {
      Logger.getInstance().error(`${componentName}: the 'mk-document' attribute is not valid JSON.`, e);
      return null;
    }
  }

  /** Pass the editor's 'debounce-ms' on to a line; without it, the line uses its own default. */
  private passDebounceTo(el: HTMLMkLineElement) {
    const value: number | null = this.debounceMs;
    if (value === null) el.removeAttribute('debounce-ms');
    else el.debounceMs = value;
  }

  ////////////////
  //   PUBLIC   //
  ////////////////

  /**
   * Apply changes to some of the document's lines, touching only their elements; lines are re-ordered only if a change moves, adds or removes one.
   * Ignored without a document.
   * @param {MkLineChange[]} changes: applied in order; a "set" of a line that is not in the document adds it
   */
  public applyLineChanges(changes: MkLineChange[]) {
    this.l.debug(`---> applyLineChanges()`, componentName, changes);
    if (!this.current) {
      this.l.warn(`${componentName}: line changes ignored, as there is no document.`);
      return;
    }
    if (changes.length === 0) return;

    const lines: Record<string, MkLine> = { ...this.current.lines };
    const written: Set<string> = new Set();
    let structural: boolean = false;

    for (const change of changes) {
      if (change.type === "remove") {
        if (!Object.hasOwn(lines, change.lineId)) continue;
        delete lines[change.lineId];
        written.delete(change.lineId);
        structural = true;
        continue;
      }

      const { line } = change;
      const known: MkLine | undefined = lines[line.id];
      if (!known || known.previous !== line.previous || known.next !== line.next) structural = true;
      if (!known || (known.contents ?? "") !== (line.contents ?? "")) written.add(line.id);
      lines[line.id] = line;
    }

    this.current = { ...this.current, lines };
    if (!this.initialised) return;

    if (structural) this.syncLineElements();
    written.forEach((id: string) => this.lines[id]?.setInputValue(lines[id].contents ?? ""));
  }

  ///////////////////////
  //   DATA HANDLING   //
  ///////////////////////

  /**
   * Show a whole document. The same document again (same id) is diffed against the one shown, so only the lines that differ are touched:
   * a document coming back with the user's own (older) update does not overwrite what has been typed since.
   */
  private showDocument(doc: MkDocument | null) {
    this.l.debug(`---> showDocument()`, componentName, doc);
    if (doc === this.current) return;

    if (!doc || !this.current || doc.id !== this.current.id) {
      // a different document starts from scratch, as its line ids say nothing about the current ones
      this.current = doc;
      this.rebuild();
      return;
    }

    this.applyLineChanges(diffMkDocuments(this.current, doc));
    this.current = doc;
  }

  /** Recreate every line element from the current document. */
  private rebuild() {
    if (!this.initialised) return;

    Object.values(this.lines).forEach((el: HTMLMkLineElement) => el.remove());
    this.lines = {};
    if (!this.current) return;

    this.syncLineElements();
    Object.values(this.current.lines).forEach((line: MkLine) => this.lines[line.id]?.setInputValue(line.contents ?? ""));
  }

  /** Make the line elements match the current document's lines: remove deleted ones, create new ones (empty), and put them all in document order. */
  private syncLineElements() {
    if (!this.current || !this.container) return;
    const lines: Record<string, MkLine> = this.current.lines;

    Object.keys(this.lines).forEach((id: string) => {
      if (Object.hasOwn(lines, id)) return;
      this.lines[id].remove();
      delete this.lines[id];
    });

    const ordered: MkLine[] = this.orderedLines(this.current);
    let ref: Element | null = this.container.firstElementChild;
    for (const line of ordered) {
      const el: HTMLMkLineElement = this.lines[line.id] ?? this.createLine(line.id);
      if (el === ref) ref = ref.nextElementSibling;
      else this.container.insertBefore(el, ref);
    }
  }

  private createLine(id: string): HTMLMkLineElement {
    this.l.debug(`---> createLine(${id})`, componentName);
    const el = document.createElement("mk-line") as HTMLMkLineElement;
    el.id = id;
    this.passDebounceTo(el);
    this.lines[id] = el;
    return el;
  }

  /** Walk the previous/next linked list from the head; unreachable lines go last. */
  private orderedLines(doc: MkDocument): MkLine[] {
    const lines = doc.lines;
    const head = Object.values(lines).find(l => !l.previous || !lines[l.previous]);
    const ordered: MkLine[] = [];
    const seen = new Set<string>();
    for (let l = head; l && !seen.has(l.id); l = l.next ? lines[l.next] : undefined) {
      seen.add(l.id);
      ordered.push(l);
    }
    for (const l of Object.values(lines)) if (!seen.has(l.id)) ordered.push(l);
    return ordered;
  }

  /** A line reports its new contents: keep the event inside the editor, and report it as the editor's own. */
  private onLineUpdated(e: Event) {
    e.stopPropagation();
    const { lineId, contents } = (e as CustomEvent<MkLineUpdatedDetail>).detail;
    this.l.debug(`---> onLineUpdated(lineId='${lineId}', contents='${contents}')`, componentName);

    const line: MkLine | undefined = this.current?.lines[lineId];
    if (!this.current || !line) return;

    // remember the update (in a copy: the document given is never changed), so that the document coming back with it is not written over the line again
    this.current = {
      ...this.current,
      lines: { ...this.current.lines, [lineId]: { ...line, contents } }
    };

    const detail: MkEditorLineUpdatedDetail = { documentId: this.current.id, lineId, contents };
    emitCustomEvent(this, eventNamesLib.MK_EDITOR_LINE_UPDATED.description!, detail);
  }
}

window.customElements.define(componentName, HTMLMkEditorElement);