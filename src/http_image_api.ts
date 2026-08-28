import {
  type AspectRatio,
  type GenerationRequest,
  type GenerationSettings,
  type ImageApi,
  type ImageRecord,
  type SessionRef,
  type SessionStore,
  composePrompt,
  pairDirectoryEntries,
  parseSidecar,
  sessionReferenceFromName,
  validateGenerationRequest,
} from "./image_api";

export const GALLERY_INDEX_URL = "/gallery/index.json";
export const GENERATE_URL = "/api/generate";

export type HermesImageShape = "square" | "portrait" | "landscape";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Normalized contract implemented by the same-origin backend.  `entries` is
 * deliberately only filenames: the server can write each index directly from
 * the session folders without requiring a database.
 */
export interface GalleryIndexWire {
  entries: string[];
}

/**
 * POST /api/generate receives this data as multipart form fields. A selected
 * local file is sent as `referenceFile`; a gallery image is sent as
 * `referenceImageUrl`. The backend writes image plus sidecar before replying.
 */
export interface GenerateRequestWire {
  sessionName: string;
  prompt: string;
  negativePrompt: string;
  composedPrompt: string;
  shape: HermesImageShape;
  aspectRatio: AspectRatio;
  resolution: GenerationSettings["resolution"];
  outputCount: number;
  preset: GenerationSettings["preset"];
}

/** The backend returns records only after its hosted result has been copied into the session. */
export interface GenerateResponseWire {
  images: ImageRecord[];
}

export interface HttpImageApiOptions {
  fetch?: FetchLike;
}

export class HttpImageApi implements ImageApi, SessionStore {
  private readonly fetch: FetchLike;

  public constructor(options: HttpImageApiOptions = {}) {
    this.fetch = options.fetch ?? defaultFetch;
  }

  public async generate(request: GenerationRequest): Promise<ImageRecord[]> {
    validateGenerationRequest(request);
    const formData = createGenerationFormData(request);
    const response = await this.fetch(GENERATE_URL, { method: "POST", body: formData });
    const payload = await readJsonResponse(response, "generate images");
    const generated = parseGenerateResponse(payload);
    return generated.images;
  }

  public async listSessions(): Promise<SessionRef[]> {
    const payload = await this.getJson(GALLERY_INDEX_URL, "load the session list");
    const index = parseGalleryIndex(payload, "session list");
    const sessions = index.entries.map(parseSessionReference);
    const sorted = sessions.sort(compareSessionReferences);
    return sorted;
  }

  public async listImages(sessionName: string): Promise<ImageRecord[]> {
    assertSessionName(sessionName);
    const sessionUrl = galleryUrl(sessionName, "index.json");
    const payload = await this.getJson(sessionUrl, `load session "${sessionName}"`);
    const index = parseGalleryIndex(payload, `session "${sessionName}"`);
    const pairs = pairDirectoryEntries(index.entries);
    const fetch = this.fetch;
    const records = await Promise.all(
      pairs.map(async function loadImage(pair): Promise<ImageRecord> {
        const imageUrl = galleryUrl(sessionName, pair.imageName);
        const sidecarUrl =
          pair.sidecarName === undefined ? undefined : galleryUrl(sessionName, pair.sidecarName);
        const metadata =
          sidecarUrl === undefined ? undefined : await tryReadSidecar(sidecarUrl, fetch);
        const record = recordFromDirectoryEntry(imageUrl, sidecarUrl, sessionName, metadata);
        return record;
      }),
    );
    return records;
  }

  private async getJson(url: string, action: string): Promise<unknown> {
    const response = await this.fetch(url);
    const payload = await readJsonResponse(response, action);
    return payload;
  }
}

export function mapAspectRatioToHermesShape(aspectRatio: AspectRatio): HermesImageShape {
  switch (aspectRatio) {
    case "1:1":
      return "square";
    case "3:4":
    case "9:16":
      return "portrait";
    case "4:3":
    case "16:9":
      return "landscape";
  }
}

export function createGenerationFormData(request: GenerationRequest): FormData {
  const formData = new FormData();
  const wireRequest: GenerateRequestWire = {
    sessionName: request.sessionName,
    prompt: request.prompt,
    negativePrompt: request.negativePrompt,
    composedPrompt: composePrompt(request),
    shape: mapAspectRatioToHermesShape(request.aspectRatio),
    aspectRatio: request.aspectRatio,
    resolution: request.resolution,
    outputCount: request.outputCount,
    preset: request.preset,
  };
  appendWireFields(formData, wireRequest);
  appendReference(formData, request.reference);
  return formData;
}

function defaultFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = globalThis.fetch(url, init);
  return response;
}

function appendWireFields(formData: FormData, request: GenerateRequestWire): void {
  formData.set("sessionName", request.sessionName);
  formData.set("prompt", request.prompt);
  formData.set("negativePrompt", request.negativePrompt);
  formData.set("composedPrompt", request.composedPrompt);
  formData.set("shape", request.shape);
  formData.set("aspectRatio", request.aspectRatio);
  formData.set("resolution", request.resolution);
  formData.set("outputCount", String(request.outputCount));
  formData.set("preset", request.preset);
}

function appendReference(formData: FormData, reference: GenerationRequest["reference"]): void {
  if (reference === undefined) {
    return;
  }
  if (isImageRecord(reference)) {
    formData.set("referenceImageUrl", reference.imageUrl);
    return;
  }
  formData.set("referenceFile", reference, reference.name);
}

async function readJsonResponse(response: Response, action: string): Promise<unknown> {
  if (!response.ok) {
    const message = await readErrorMessage(response);
    throw new Error(`Could not ${action} (${response.status}): ${message}`);
  }
  try {
    const payload: unknown = await response.json();
    return payload;
  } catch {
    throw new Error(`Could not ${action}: the server did not return JSON.`);
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && typeof payload.error === "string" && payload.error.trim().length > 0) {
      return payload.error;
    }
  } catch {
    // A plain-text proxy error still receives a useful status-based message.
  }
  const fallback = response.statusText.trim();
  return fallback.length > 0 ? fallback : "request failed";
}

function parseGenerateResponse(value: unknown): GenerateResponseWire {
  if (!isRecord(value) || !Array.isArray(value.images)) {
    throw new Error("Could not generate images: expected a JSON object with an images array.");
  }
  const images = value.images.map(parseImageRecord);
  if (images.length === 0) {
    throw new Error("Could not generate images: the backend returned no saved images.");
  }
  const response: GenerateResponseWire = { images };
  return response;
}

function parseImageRecord(value: unknown): ImageRecord {
  if (!isRecord(value)) {
    throw new Error("Could not generate images: one returned image record is invalid.");
  }
  const imageUrl = requiredString(value.imageUrl, "imageUrl");
  const createdAt = requiredString(value.createdAt, "createdAt");
  const sidecarUrl = optionalString(value.sidecarUrl, "sidecarUrl");
  const prompt = optionalString(value.prompt, "prompt");
  const negativePrompt = optionalString(value.negativePrompt, "negativePrompt");
  const backendId = optionalString(value.backendId, "backendId");
  const sourceImageUrl = optionalString(value.sourceImageUrl, "sourceImageUrl");
  const settings = optionalSettings(value.settings);
  const record: ImageRecord = {
    imageUrl,
    sidecarUrl,
    prompt,
    negativePrompt,
    settings,
    createdAt,
    backendId,
    sourceImageUrl,
  };
  return record;
}

function parseGalleryIndex(value: unknown, label: string): GalleryIndexWire {
  if (!isRecord(value) || !Array.isArray(value.entries) || !value.entries.every(isNonEmptyString)) {
    throw new Error(
      `Could not load ${label}: expected a JSON object with an entries string array.`,
    );
  }
  const entries = [...value.entries];
  const index: GalleryIndexWire = { entries };
  return index;
}

function parseSessionReference(entry: string): SessionRef {
  try {
    return sessionReferenceFromName(entry);
  } catch {
    throw new Error(`Invalid session folder name "${entry}" in gallery index.`);
  }
}

function assertSessionName(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}_[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error(`Invalid session folder name "${value}" in gallery index.`);
  }
}

function galleryUrl(sessionName: string, fileName: string): string {
  const encodedSession = encodeURIComponent(sessionName);
  const encodedFile = encodeURIComponent(fileName);
  const url = `/gallery/${encodedSession}/${encodedFile}`;
  return url;
}

async function tryReadSidecar(
  sidecarUrl: string,
  fetch: FetchLike,
): Promise<ReturnType<typeof parseSidecar>> {
  const response = await fetch(sidecarUrl);
  if (!response.ok) {
    return undefined;
  }
  try {
    const payload: unknown = await response.json();
    const metadata = parseSidecar(payload);
    return metadata;
  } catch {
    return undefined;
  }
}

function recordFromDirectoryEntry(
  imageUrl: string,
  sidecarUrl: string | undefined,
  sessionName: string,
  metadata: ReturnType<typeof parseSidecar>,
): ImageRecord {
  const createdAt = metadata?.createdAt ?? `${sessionName.slice(0, 10)}T00:00:00.000Z`;
  const record: ImageRecord = {
    imageUrl,
    sidecarUrl,
    prompt: metadata?.prompt,
    negativePrompt: metadata?.negativePrompt,
    settings: metadata?.settings,
    createdAt,
    backendId: metadata?.backendId,
    sourceImageUrl: metadata?.sourceImageUrl,
  };
  return record;
}

function optionalSettings(value: unknown): GenerationSettings | undefined {
  if (value === undefined) {
    return undefined;
  }
  // Validation-only reuse of the sidecar parser: the placeholder prompt and
  // createdAt satisfy its required fields and are discarded with the result.
  const parsed = parseSidecar({
    prompt: "response validation",
    createdAt: "1970-01-01T00:00:00.000Z",
    settings: value,
  });
  if (parsed === undefined) {
    throw new Error("Could not generate images: settings is not a supported image setting object.");
  }
  return parsed.settings;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Could not generate images: ${field} must be a string when present.`);
  }
  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Could not generate images: ${field} must be a non-empty string.`);
  }
  return value;
}

function isImageRecord(value: File | ImageRecord): value is ImageRecord {
  const imageRecord = "imageUrl" in value;
  return imageRecord;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  const record = typeof value === "object" && value !== null && !Array.isArray(value);
  return record;
}

function isNonEmptyString(value: unknown): value is string {
  const isString = typeof value === "string" && value.length > 0;
  return isString;
}

function compareSessionReferences(first: SessionRef, second: SessionRef): number {
  const comparison = second.name.localeCompare(first.name);
  return comparison;
}
