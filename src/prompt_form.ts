import {
  defaultGenerationSettings,
  deriveAutomaticSession,
  GENERATABLE_ASPECT_RATIOS,
  GENERATION_PRESETS,
  MAX_OUTPUT_COUNT,
  MIN_OUTPUT_COUNT,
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
  form: HTMLFormElement;
  prompt: HTMLTextAreaElement;
  promptError: HTMLElement;
  negativePrompt: HTMLTextAreaElement;
  aspectRatio: HTMLSelectElement;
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
    // Keep the result live region outside the busy element so it is not silenced.
    elements.generate.setAttribute("aria-busy", String(busy));
  }

  function showPromptError(): void {
    elements.promptError.hidden = false;
    elements.prompt.setAttribute("aria-invalid", "true");
    elements.prompt.setAttribute("aria-describedby", "prompt-error");
  }

  function clearPromptError(): void {
    elements.promptError.hidden = true;
    elements.prompt.removeAttribute("aria-invalid");
    elements.prompt.removeAttribute("aria-describedby");
  }

  async function submit(): Promise<void> {
    if (busy) {
      return;
    }
    const requestOrMessage = buildRequest(sessionName, elements, reference);
    if (typeof requestOrMessage === "string") {
      showStatus(requestOrMessage, true);
      if (elements.prompt.value.trim().length === 0) {
        showPromptError();
        elements.prompt.focus();
      }
      return;
    }

    clearPromptError();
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

  elements.form.addEventListener("submit", function handleGenerateSubmit(event): void {
    event.preventDefault();
    void submit();
  });
  elements.prompt.addEventListener("invalid", showPromptError);
  elements.prompt.addEventListener("input", function handlePromptInput(): void {
    if (elements.prompt.value.trim().length > 0) {
      clearPromptError();
    }
  });
  elements.referenceInput.addEventListener("change", function handleReferenceChange(): void {
    updateReference(elements.referenceInput.files?.[0]);
  });
  elements.clearReference.addEventListener("click", function handleClearReference(): void {
    elements.referenceInput.value = "";
    updateReference(undefined);
    showStatus("Reference image cleared. You can choose another one whenever you like.", false);
    elements.prompt.focus();
  });
  root.addEventListener("keydown", function handleKeyboardShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !busy) {
      event.preventDefault();
      elements.form.requestSubmit();
    }
  });

  updateReference(undefined);
  return {
    setSession(nextSessionName: string | undefined): void {
      sessionName = nextSessionName;
      showStatus(
        sessionName === undefined
          ? "Write an idea and your session will start automatically."
          : `Ready to add an image to this session.`,
        false,
      );
    },
    setPrompt(text: string): void {
      elements.prompt.value = text;
      if (text.trim().length > 0) {
        clearPromptError();
      }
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
    outputCount: string;
    preset: string;
  },
  reference: File | ImageRecord | undefined,
): GenerationRequest | string {
  if (values.prompt.trim().length === 0) {
    return "Write what you want to make in the Prompt box, then try Generate again.";
  }

  const resolvedSessionName =
    sessionName === undefined || sessionName.length === 0
      ? deriveAutomaticSession(values.prompt).name
      : sessionName;

  if (!isSupportedValue(values.aspectRatio, GENERATABLE_ASPECT_RATIOS)) {
    return "Choose one of the listed image shapes, then try Generate again.";
  }
  if (!isSupportedValue(values.preset, GENERATION_PRESETS)) {
    return "Choose Creative, Balanced, or Precise, then try Generate again.";
  }

  const request: GenerationRequest = {
    sessionName: resolvedSessionName,
    prompt: values.prompt,
    negativePrompt: values.negativePrompt.trim(),
    aspectRatio: values.aspectRatio,
    resolution: "1K",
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
    form: requireElement(root, "#generation-form", isForm),
    prompt: requireElement(root, "#prompt", isTextArea),
    promptError: requireElement(root, "#prompt-error", isHtmlElement),
    negativePrompt: requireElement(root, "#negative-prompt", isTextArea),
    aspectRatio: requireElement(root, "#aspect-ratio", isSelect),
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

function isForm(element: Element): element is HTMLFormElement {
  return element instanceof HTMLFormElement;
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

function isSupportedValue<Value extends string | number>(
  value: string | number,
  supportedValues: readonly Value[],
): value is Value {
  return supportedValues.some((supportedValue) => supportedValue === value);
}

function renderPromptForm(settings: ReturnType<typeof defaultGenerationSettings>): string {
  const outputOptions = Array.from(
    { length: MAX_OUTPUT_COUNT - MIN_OUTPUT_COUNT + 1 },
    (_, index) => MIN_OUTPUT_COUNT + index,
  );
  return `<form id="generation-form" aria-labelledby="prompt-heading" action="/api/generate" method="post" enctype="multipart/form-data"><div class="section-heading">
    <div><p class="section-label">Generator</p><h2 id="prompt-heading" tabindex="-1">Create an image</h2></div>
    <p class="shortcut">Ctrl / Cmd + Enter</p>
  </div>
  <label for="prompt">Prompt <span>(required)</span></label>
  <textarea id="prompt" name="prompt" rows="6" required placeholder="Describe the subject, setting, composition, lighting, and style..."></textarea>
  <p id="prompt-error" class="field-error" hidden>Write what you want to make in the Prompt box.</p>
  <label for="negative-prompt">Avoid <span>(optional)</span></label>
  <textarea id="negative-prompt" name="negative-prompt" rows="2" placeholder="Elements you do not want in the image"></textarea>
  <details><summary>Image settings</summary><div class="setting-grid">
    <label for="aspect-ratio">Aspect ratio <select id="aspect-ratio" name="aspect-ratio">${selectOptions(GENERATABLE_ASPECT_RATIOS, settings.aspectRatio, shapeLabel)}</select></label>
    <label for="output-count">Outputs <select id="output-count" name="output-count">${selectOptions(outputOptions, settings.outputCount)}</select></label>
    <label class="reference-input" for="reference-image">Reference <input id="reference-image" name="reference-image" type="file" accept="image/png,image/jpeg,image/webp" /></label>
  </div></details>
  <select id="generation-preset" name="generation-preset" hidden>${selectOptions(GENERATION_PRESETS, settings.preset)}</select>
  <div class="reference-summary"><p id="reference-summary" role="status"></p><button id="clear-reference" class="secondary-button tap-target" type="button">Clear</button></div>
  <div class="generate-row"><p id="generation-status" role="status" aria-live="polite" aria-atomic="true">Your first image starts a new session automatically.</p><button id="generate-image" class="generate-button tap-target" type="submit">Generate image</button></div></form>`;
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
