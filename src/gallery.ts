import type { ImageRecord } from "./image_api";
import { createImageLightbox } from "./image_lightbox";

export interface GalleryCallbacks {
  onReusePrompt: (record: ImageRecord) => void;
  onUseAsReference: (record: ImageRecord) => void;
}

//============================================

function copyTextToClipboard(text: string): boolean {
  const previousFocus = document.activeElement;
  const selection = document.createElement("textarea");
  selection.value = text;
  selection.setAttribute("readonly", "");
  selection.className = "clipboard-helper";
  document.body.append(selection);
  selection.select();
  try {
    const copied = document.execCommand("copy");
    return copied;
  } catch (_error: unknown) {
    return false;
  } finally {
    selection.remove();
    if (previousFocus instanceof HTMLElement) {
      previousFocus.focus({ preventScroll: true });
    }
  }
}

//============================================

export class GalleryController {
  private readonly callbacks: GalleryCallbacks;
  private readonly cards: HTMLElement;
  private readonly feedback: HTMLElement;
  private readonly lightbox: ReturnType<typeof createImageLightbox>;
  private records: ImageRecord[];

  public constructor(section: HTMLElement, callbacks: GalleryCallbacks) {
    this.callbacks = callbacks;
    this.cards = document.createElement("div");
    this.cards.className = "gallery-grid";
    this.feedback = document.createElement("p");
    this.feedback.className = "gallery-feedback";
    this.feedback.setAttribute("role", "status");
    this.records = [];

    const existingContent = section.querySelector(".empty-gallery");
    if (existingContent !== null) {
      existingContent.remove();
    }
    section.append(this.feedback, this.cards);

    this.lightbox = createImageLightbox(this.cards);
    this.render();
  }

  public setRecords(records: readonly ImageRecord[]): void {
    this.records = sortRecordsNewestFirst(records);
    this.render();
  }

  public appendRecords(records: readonly ImageRecord[]): void {
    const combined = [...this.records, ...records];
    this.records = sortRecordsNewestFirst(combined);
    this.render();
  }

  public destroy(): void {
    this.lightbox.destroy();
    this.cards.remove();
    this.feedback.remove();
  }

  private render(): void {
    this.cards.replaceChildren();
    this.feedback.textContent =
      this.records.length === 0 ? "" : `${this.records.length} images in this session.`;
    if (this.records.length === 0) {
      this.renderEmptyState();
      return;
    }

    const cardElements = this.records.map(this.createCard.bind(this));
    this.cards.append(...cardElements);
  }

  private renderEmptyState(): void {
    const empty = document.createElement("div");
    empty.className = "empty-gallery";
    const heading = document.createElement("h3");
    heading.textContent = "Your first image will appear here.";
    const explanation = document.createElement("p");
    explanation.textContent = "Write a prompt and generate; a session will start automatically.";
    empty.append(heading, explanation);
    this.cards.append(empty);
  }

  private createCard(record: ImageRecord): HTMLElement {
    const card = document.createElement("article");
    card.className = "gallery-card";
    const preview = this.createPreview(record);
    const details = document.createElement("div");
    details.className = "gallery-card-details";
    const prompt = document.createElement("p");
    prompt.className = "gallery-card-prompt";
    prompt.textContent = record.prompt ?? "Metadata unavailable";
    const metadata = document.createElement("p");
    metadata.className = "gallery-card-metadata";
    metadata.textContent = describeRecord(record);
    const actions = this.createActions(record);
    details.append(prompt, metadata, actions);
    card.append(preview, details);
    return card;
  }

  private createPreview(record: ImageRecord): HTMLElement {
    const link = document.createElement("a");
    link.className = "gallery-lightbox-link";
    link.href = record.imageUrl;
    link.setAttribute("aria-label", "Open image full size");

    const image = document.createElement("img");
    image.className = "gallery-card-image";
    image.src = record.imageUrl;
    image.alt =
      record.prompt === undefined ? "Generated image with unavailable metadata" : record.prompt;
    image.addEventListener("load", () => {
      link.dataset.pswpWidth = String(image.naturalWidth);
      link.dataset.pswpHeight = String(image.naturalHeight);
    });
    image.addEventListener("error", () => {
      const unavailable = createUnavailableTile();
      link.replaceWith(unavailable);
    });
    link.append(image);
    return link;
  }

  private createActions(record: ImageRecord): HTMLElement {
    const actions = document.createElement("div");
    actions.className = "gallery-card-actions";
    const download = document.createElement("a");
    download.href = record.imageUrl;
    download.download = "generated-image";
    download.textContent = "Download";
    download.className = "gallery-action-button";

    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy prompt";
    copy.className = "gallery-action-button";
    const reuse = document.createElement("button");
    reuse.type = "button";
    reuse.textContent = "Reuse prompt";
    reuse.className = "gallery-action-button";
    const canUsePrompt = record.prompt !== undefined && record.prompt.trim().length > 0;
    copy.disabled = !canUsePrompt;
    reuse.disabled = !canUsePrompt;
    if (!canUsePrompt) {
      copy.title = "Prompt metadata is unavailable.";
      reuse.title = "Prompt metadata is unavailable.";
    }
    copy.addEventListener("click", () => {
      void this.copyPrompt(record);
    });
    reuse.addEventListener("click", () => {
      this.callbacks.onReusePrompt(record);
    });

    const reference = document.createElement("button");
    reference.type = "button";
    reference.textContent = "Use as reference";
    reference.className = "gallery-action-button";
    reference.addEventListener("click", () => {
      this.callbacks.onUseAsReference(record);
    });
    actions.append(download, copy, reuse, reference);
    return actions;
  }

  private async copyPrompt(record: ImageRecord): Promise<void> {
    const prompt = record.prompt;
    if (prompt === undefined || prompt.trim().length === 0) {
      this.feedback.textContent = "This image has no prompt metadata to copy.";
      return;
    }

    try {
      await navigator.clipboard.writeText(prompt);
      this.feedback.textContent =
        "Prompt copied. Paste it into the prompt box whenever you are ready.";
      return;
    } catch (_error: unknown) {
      // Fall back to the legacy textarea path, which works on plain-HTTP origins.
      if (copyTextToClipboard(prompt)) {
        this.feedback.textContent =
          "Prompt copied. Paste it into the prompt box whenever you are ready.";
        return;
      }
    }
    this.feedback.textContent =
      "Your browser did not allow copying. Use Reuse prompt to place it in the prompt box.";
  }
}

//============================================

export function sortRecordsNewestFirst(records: readonly ImageRecord[]): ImageRecord[] {
  const indexed = records.map(function indexRecord(record: ImageRecord, index: number) {
    return { record, index, timestamp: Date.parse(record.createdAt) };
  });
  indexed.sort(compareIndexedRecords);
  const sorted = indexed.map(function getRecord(item): ImageRecord {
    return item.record;
  });
  return sorted;
}

export function hasUsableMetadata(record: ImageRecord): boolean {
  const hasPrompt = record.prompt !== undefined && record.prompt.trim().length > 0;
  const hasSettings = record.settings !== undefined;
  const isUsable = hasPrompt && hasSettings;
  return isUsable;
}

function compareIndexedRecords(
  first: { record: ImageRecord; index: number; timestamp: number },
  second: { record: ImageRecord; index: number; timestamp: number },
): number {
  // An unparsable createdAt sorts after every valid date instead of poisoning the comparison.
  const firstTimestamp = Number.isNaN(first.timestamp) ? Number.NEGATIVE_INFINITY : first.timestamp;
  const secondTimestamp = Number.isNaN(second.timestamp)
    ? Number.NEGATIVE_INFINITY
    : second.timestamp;
  const newestFirst = secondTimestamp - firstTimestamp;
  if (newestFirst !== 0) {
    return newestFirst;
  }
  const originalOrder = first.index - second.index;
  return originalOrder;
}

function describeRecord(record: ImageRecord): string {
  if (!hasUsableMetadata(record)) {
    return "Metadata unavailable";
  }
  const settings = record.settings;
  if (settings === undefined) {
    return "Metadata unavailable";
  }
  const details = `${settings.aspectRatio} | ${settings.resolution}`;
  return details;
}

function createUnavailableTile(): HTMLElement {
  const tile = document.createElement("div");
  tile.className = "gallery-image-unavailable";
  tile.setAttribute("role", "img");
  tile.setAttribute("aria-label", "Image unavailable");
  tile.textContent = "Image unavailable";
  return tile;
}
