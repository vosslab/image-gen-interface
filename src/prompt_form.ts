import {
  ASPECT_RATIOS,
  defaultGenerationSettings,
  GENERATION_PRESETS,
  MAX_OUTPUT_COUNT,
  MIN_OUTPUT_COUNT,
  RESOLUTIONS,
  validateGenerationRequest,
  type AspectRatio,
  type GenerationRequest,
  type ImageRecord,
} from "./image_api.js";

export interface PromptFormController {
  setSession(sessionName: string | undefined): void;
  setPrompt(text: string): void;
  setReference(reference: File | ImageRecord | undefined): void;
}

export type GenerateHandler = (request: GenerationRequest) => Promise<void>;

interface PromptFormElements {
  prompt: HTMLTextAreaElement;
  negativePrompt: HTMLTextAreaElement;
  aspectRatio: HTMLSelectElement;
  resolution: HTMLSelectElement;
  outputCount: HTMLSelectElement;
  preset: HTMLSelectElement;
  referenceInput: HTMLInputElement;
  referenceSummary: HTMLElement;
  clearReference: HTMLButtonElement;
  status: HTMLElement;
  generate: HTMLButtonElement;
}

const REFERENCE_EMPTY_TEXT = "No reference image selected.";

//============================================

export function createPromptForm(
  root: HTMLElement,
  onGenerate: GenerateHandler,
): PromptFormController {
  const settings = defaultGenerationSettings();
  root.innerHTML = renderPromptForm(settings);

  const elements = findElements(root);
  let sessionName: string | undefined;
  let reference: File | ImageRecord | undefined;
  let busy = false;

  function updateReference(nextReference: File | ImageRecord | undefined): void {
    reference = nextReference;
    elements.clearReference.hidden = reference === undefined;
    elements.referenceSummary.textContent = formatReferenceSummary(reference);
  }

  function showStatus(message: string, isError: boolean): void {
    elements.status.textContent = message;
    elements.status.setAttribute("role", isError ? "alert" : "status");
    elements.status.dataset.state = isError ? "error" : "ready";
  }

  function setBusy(nextBusy: boolean): void {
    busy = nextBusy;
    elements.generate.disabled = busy;
    elements.generate.textContent = busy ? "Making your image..." : "Generate image";
    root.setAttribute("aria-busy", String(busy));
  }

  async function submit(): Promise<void> {
    const requestOrMessage = buildRequest(sessionName, elements, reference);
    if (typeof requestOrMessage === "string") {
      showStatus(requestOrMessage, true);
      return;
    }

    setBusy(true);
    showStatus("Making your image now. This can take a moment.", false);
    try {
      await onGenerate(requestOrMessage);
      showStatus("Your image is ready in the gallery.", false);
    } catch (error: unknown) {
      showStatus(generationErrorMessage(error), true);
    } finally {
      setBusy(false);
    }
  }

  elements.generate.addEventListener("click", function handleGenerateClick(): void {
    void submit();
  });
  elements.referenceInput.addEventListener("change", function handleReferenceChange(): void {
    updateReference(elements.referenceInput.files?.[0]);
  });
  elements.clearReference.addEventListener("click", function handleClearReference(): void {
    elements.referenceInput.value = "";
    updateReference(undefined);
    showStatus("Reference image cleared. You can choose another one whenever you like.", false);
  });
  root.addEventListener("keydown", function handleKeyboardShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !busy) {
      event.preventDefault();
      void submit();
    }
  });

  updateReference(undefined);
  return {
    setSession(nextSessionName: string | undefined): void {
      sessionName = nextSessionName;
      showStatus(
        sessionName === undefined
          ? "Start or open a session, then write an idea to generate an image."
          : `Ready to add an image to this session.`,
        false,
      );
    },
    setPrompt(text: string): void {
      elements.prompt.value = text;
    },
    setReference(nextReference: File | ImageRecord | undefined): void {
      elements.referenceInput.value = "";
      updateReference(nextReference);
    },
  };
}

export function buildGenerationRequest(
  sessionName: string | undefined,
  values: {
    prompt: string;
    negativePrompt: string;
    aspectRatio: string;
    resolution: string;
    outputCount: string;
    preset: string;
  },
  reference: File | ImageRecord | undefined,
): GenerationRequest | string {
  if (sessionName === undefined || sessionName.length === 0) {
    return "Start or open a session first, then try Generate again.";
  }
  if (values.prompt.trim().length === 0) {
    return "Write what you want to make in the Prompt box, then try Generate again.";
  }

  if (!isSupportedValue(values.aspectRatio, ASPECT_RATIOS)) {
    return "Choose one of the listed image shapes, then try Generate again.";
  }
  if (!isSupportedValue(values.resolution, RESOLUTIONS)) {
    return "Choose one of the listed resolutions, then try Generate again.";
  }
  if (!isSupportedValue(values.preset, GENERATION_PRESETS)) {
    return "Choose Creative, Balanced, or Precise, then try Generate again.";
  }

  const request: GenerationRequest = {
    sessionName,
    prompt: values.prompt,
    negativePrompt: values.negativePrompt,
    aspectRatio: values.aspectRatio,
    resolution: values.resolution,
    outputCount: Number(values.outputCount),
    preset: values.preset,
    reference,
  };
  try {
    validateGenerationRequest(request);
  } catch (error: unknown) {
    return generationErrorMessage(error);
  }
  return request;
}

export function formatReferenceSummary(reference: File | ImageRecord | undefined): string {
  if (reference === undefined) {
    return REFERENCE_EMPTY_TEXT;
  }
  if ("imageUrl" in reference) {
    return reference.prompt === undefined
      ? "Using an image from your gallery as a reference."
      : `Using gallery reference: ${reference.prompt}`;
  }
  return `Using uploaded reference: ${reference.name}`;
}

function buildRequest(
  sessionName: string | undefined,
  elements: PromptFormElements,
  reference: File | ImageRecord | undefined,
): GenerationRequest | string {
  return buildGenerationRequest(
    sessionName,
    {
      prompt: elements.prompt.value,
      negativePrompt: elements.negativePrompt.value,
      aspectRatio: elements.aspectRatio.value,
      resolution: elements.resolution.value,
      outputCount: elements.outputCount.value,
      preset: elements.preset.value,
    },
    reference,
  );
}

function generationErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Your prompt is still here; try again.";
}

function findElements(root: HTMLElement): PromptFormElements {
  return {
    prompt: requireElement(root, "#prompt", isTextArea),
    negativePrompt: requireElement(root, "#negative-prompt", isTextArea),
    aspectRatio: requireElement(root, "#aspect-ratio", isSelect),
    resolution: requireElement(root, "#resolution", isSelect),
    outputCount: requireElement(root, "#output-count", isSelect),
    preset: requireElement(root, "#generation-preset", isSelect),
    referenceInput: requireElement(root, "#reference-image", isFileInput),
    referenceSummary: requireElement(root, "#reference-summary", isHtmlElement),
    clearReference: requireElement(root, "#clear-reference", isButton),
    status: requireElement(root, "#generation-status", isHtmlElement),
    generate: requireElement(root, "#generate-image", isButton),
  };
}

function requireElement<ElementType extends HTMLElement>(
  root: HTMLElement,
  selector: string,
  isExpectedType: (element: Element) => element is ElementType,
): ElementType {
  const element = root.querySelector(selector);
  if (element === null || !isExpectedType(element)) {
    throw new Error(`Prompt form has the wrong element at ${selector}.`);
  }
  return element;
}

function isTextArea(element: Element): element is HTMLTextAreaElement {
  return element instanceof HTMLTextAreaElement;
}

function isSelect(element: Element): element is HTMLSelectElement {
  return element instanceof HTMLSelectElement;
}

function isFileInput(element: Element): element is HTMLInputElement {
  return element instanceof HTMLInputElement && element.type === "file";
}

function isButton(element: Element): element is HTMLButtonElement {
  return element instanceof HTMLButtonElement;
}

function isHtmlElement(element: Element): element is HTMLElement {
  return element instanceof HTMLElement;
}

function isSupportedValue<Value extends string>(
  value: string,
  supportedValues: readonly Value[],
): value is Value {
  return supportedValues.some((supportedValue) => supportedValue === value);
}

function renderPromptForm(settings: ReturnType<typeof defaultGenerationSettings>): string {
  const outputOptions = Array.from(
    { length: MAX_OUTPUT_COUNT - MIN_OUTPUT_COUNT + 1 },
    (_, index) => MIN_OUTPUT_COUNT + index,
  );
  return `<div class="section-heading">
    <div><p class="eyebrow">THE GOOD STUFF</p><h2 id="prompt-heading">Describe your image</h2></div>
    <p class="shortcut" aria-label="Keyboard shortcut">Ctrl + Enter to generate</p>
  </div>
  <label for="prompt">Prompt</label>
  <textarea id="prompt" name="prompt" rows="5" placeholder="A tiny dragon riding a skateboard through a neon city at sunset..."></textarea>
  <label for="negative-prompt">Things to avoid <span>(optional)</span></label>
  <textarea id="negative-prompt" name="negative-prompt" rows="2" placeholder="Blurry faces, extra limbs, boring backgrounds..."></textarea>
  <details><summary>Image settings</summary><div class="setting-grid">
    <label for="aspect-ratio">Shape <select id="aspect-ratio" name="aspect-ratio">${selectOptions(ASPECT_RATIOS, settings.aspectRatio, shapeLabel)}</select></label>
    <label for="resolution">Resolution <select id="resolution" name="resolution">${selectOptions(RESOLUTIONS, settings.resolution)}</select></label>
    <label for="output-count">How many images <select id="output-count" name="output-count">${selectOptions(outputOptions, settings.outputCount)}</select></label>
    <label for="generation-preset">Style approach <select id="generation-preset" name="generation-preset">${selectOptions(GENERATION_PRESETS, settings.preset)}</select></label>
    <label for="reference-image">Reference image <input id="reference-image" name="reference-image" type="file" accept="image/*" /></label>
  </div></details>
  <div class="reference-summary"><p id="reference-summary" role="status"></p><button id="clear-reference" class="secondary-button tap-target" type="button">Clear reference</button></div>
  <div class="generate-row"><p id="generation-status" role="status" aria-live="polite">Pick a session, write an idea, then make it real.</p><button id="generate-image" class="generate-button tap-target" type="button">Generate image</button></div>`;
}

function selectOptions<Value extends string | number>(
  values: readonly Value[],
  selectedValue: Value,
  label: (value: Value) => string = String,
): string {
  return values
    .map(
      (value) =>
        `<option value="${value}"${value === selectedValue ? " selected" : ""}>${label(value)}</option>`,
    )
    .join("");
}

function shapeLabel(value: AspectRatio): string {
  switch (value) {
    case "1:1":
      return "Square (1:1)";
    case "3:4":
      return "Portrait (3:4)";
    case "4:3":
      return "Landscape (4:3)";
    case "9:16":
      return "Tall (9:16)";
    case "16:9":
      return "Wide (16:9)";
  }
}
