import PhotoSwipeLightbox from "photoswipe/lightbox";

/** Keep PhotoSwipe's image gestures, but let the browser own modal behavior. */
export function createImageLightbox(cards: HTMLElement): { destroy(): void } {
  const dialog = document.createElement("dialog");
  dialog.className = "image-dialog";
  dialog.setAttribute("aria-label", "Image preview");
  document.body.append(dialog);

  const lightbox = new PhotoSwipeLightbox({
    gallery: cards,
    children: ".gallery-lightbox-link",
    appendToEl: dialog,
    trapFocus: false,
    returnFocus: false,
    escKey: false,
    showHideAnimationType: "none",
    preloadFirstSlide: false,
    openPromise: async (): Promise<void> => {
      // The gallery wire contract has no pixel dimensions. Read decoded pixels, not
      // generation settings (legacy metadata can disagree with the actual image).
      const links = cards.querySelectorAll<HTMLAnchorElement>(".gallery-lightbox-link");
      const link = links[lightbox.options.index ?? 0];
      const image = link?.querySelector("img");
      if (link === undefined || image === null || image === undefined) {
        return;
      }
      try {
        await image.decode();
      } catch {
        // PhotoSwipe retains its own image-unavailable UI for failed downloads.
        return;
      }
      link.dataset.pswpWidth = String(image.naturalWidth);
      link.dataset.pswpHeight = String(image.naturalHeight);
    },
    pswpModule: (): Promise<typeof import("photoswipe")> => import("photoswipe"),
  });
  lightbox.on("afterInit", () => {
    // Avoid a second dialog role inside the native modal.
    const root = lightbox.pswp?.element;
    root?.removeAttribute("role");
    root?.removeAttribute("aria-modal");
    root?.removeAttribute("aria-label");
    const close = dialog.querySelector<HTMLButtonElement>(".pswp__button--close");
    close?.setAttribute("autofocus", "");
    dialog.showModal();
  });
  lightbox.on("keydown", (event) => {
    // PhotoSwipe otherwise refocuses its root on the first Tab even with trapFocus off.
    // Cancel its handler only; do not cancel the browser's native Tab navigation.
    if (event.originalEvent.key === "Tab") {
      event.preventDefault();
    }
  });
  dialog.addEventListener("close", () => {
    lightbox.pswp?.close();
  });
  lightbox.on("destroy", () => {
    if (dialog.open) {
      dialog.close();
    }
  });
  lightbox.init();

  return {
    destroy(): void {
      lightbox.destroy();
      dialog.remove();
    },
  };
}
