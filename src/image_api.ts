// All five ratios are accepted when READING saved sidecars (backward
// compatibility); only the three native FAL ratios are offered for generation.
export const ASPECT_RATIOS = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;
export const GENERATABLE_ASPECT_RATIOS = ["1:1", "9:16", "16:9"] as const;
export const RESOLUTIONS = ["1K"] as const;
// Legacy sidecars may hold any FAL resolution tier. Generation stays fixed at
// 1K, but reading 2K/4K metadata must not drop a card's prompt and actions.
export const READ_RESOLUTIONS = ["1K", "2K", "4K"] as const;
export const GENERATION_PRESETS = ["creative", "balanced", "precise"] as const;
export const MIN_OUTPUT_COUNT = 1;
export const MAX_OUTPUT_COUNT = 4;

export type AspectRatio = (typeof ASPECT_RATIOS)[number];
export type Resolution = (typeof READ_RESOLUTIONS)[number];
export type GenerationPreset = (typeof GENERATION_PRESETS)[number];

export interface GenerationSettings {
  aspectRatio: AspectRatio;
  resolution: Resolution;
  outputCount: number;
  preset: GenerationPreset;
}

export interface ImageRecord {
  imageUrl: string;
  sidecarUrl: string | undefined;
  prompt: string | undefined;
  negativePrompt: string | undefined;
  settings: GenerationSettings | undefined;
  createdAt: string;
  backendId: string | undefined;
  sourceImageUrl: string | undefined;
}

export interface GenerationRequest extends GenerationSettings {
  sessionName: string;
  prompt: string;
  negativePrompt: string;
  reference: File | ImageRecord | undefined;
}

export interface SessionRef {
  name: string;
  displayName: string;
  createdAt: string;
}

export interface ImageApi {
  generate(request: GenerationRequest): Promise<ImageRecord[]>;
}

export interface SessionStore {
  listSessions(): Promise<SessionRef[]>;
  listImages(sessionName: string): Promise<ImageRecord[]>;
}

export interface SidecarMetadata {
  prompt: string;
  negativePrompt: string | undefined;
  settings: GenerationSettings;
  createdAt: string;
  backendId: string | undefined;
  sourceImageUrl: string | undefined;
}

export interface DirectoryImagePair {
  imageName: string;
  sidecarName: string | undefined;
}

const IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp)$/i;
const PRESET_INSTRUCTIONS: Record<GenerationPreset, string> = {
  creative: "Be imaginative and explore surprising visual choices.",
  balanced: "Use a clear, appealing composition with balanced detail.",
  precise: "Follow the requested details closely and keep the result focused.",
};

//============================================

export function defaultGenerationSettings(): GenerationSettings {
  const settings: GenerationSettings = {
    aspectRatio: "1:1",
    resolution: "1K",
    outputCount: 1,
    preset: "balanced",
  };
  return settings;
}

export function deriveSessionName(displayName: string, date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) {
    throw new Error("A valid session date is required.");
  }

  const slug = toAsciiSlug(displayName);
  if (slug.length === 0) {
    throw new Error("Enter a session name with letters or numbers.");
  }

  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const sessionName = `${year}-${month}-${day}_${slug}`;
  return sessionName;
}

export function deriveAutomaticSession(prompt: string, date: Date = new Date()): SessionRef {
  const words = prompt.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    throw new Error("Enter a prompt before generating an image.");
  }
  const summary = words.slice(0, 6).join(" ");
  const promptSlug = toAsciiSlug(summary) || "image-session";
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join("");
  const name = deriveSessionName(`${promptSlug}-at-${time}`, date);
  return sessionReferenceFromName(name);
}

export function sessionReferenceFromName(name: string): SessionRef {
  if (!/^\d{4}-\d{2}-\d{2}_[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error(`Invalid session folder name "${name}".`);
  }
  const createdAt = name.slice(0, 10);
  // Automatic sessions append an -at-HHMMSS suffix (see deriveAutomaticSession);
  // strip it for display.
  const slug = name.slice(11).replace(/-at-\d{6}$/, "");
  const displayName = slug.replace(/-/g, " ");
  return { name, displayName, createdAt };
}

export function toAsciiSlug(value: string): string {
  const normalized = value.normalize("NFKD");
  const withoutMarks = normalized.replace(/[\u0300-\u036f]/g, "");
  const slug = withoutMarks
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug;
}

export function composePrompt(
  request: Pick<GenerationRequest, "prompt" | "negativePrompt" | "preset">,
): string {
  const prompt = request.prompt.trim();
  if (prompt.length === 0) {
    throw new Error("Enter a prompt before generating an image.");
  }

  const approach = PRESET_INSTRUCTIONS[request.preset];
  const lines = [`Create: ${prompt}`, `Approach: ${approach}`];
  const negativePrompt = request.negativePrompt.trim();
  if (negativePrompt.length > 0) {
    lines.push(`Avoid including: ${negativePrompt}`);
  }
  const composedPrompt = lines.join("\n");
  return composedPrompt;
}

export function validateGenerationRequest(request: GenerationRequest): void {
  if (!/^\d{4}-\d{2}-\d{2}_[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.sessionName)) {
    throw new Error("Session names must use the YYYY-MM-DD_ascii-slug format.");
  }
  composePrompt(request);
  validateGenerationSettings(request);
}

export function validateGenerationSettings(settings: GenerationSettings): void {
  if (!isGeneratableAspectRatio(settings.aspectRatio)) {
    throw new Error("Choose one of the supported aspect ratios.");
  }
  if (!isResolution(settings.resolution)) {
    throw new Error("Choose one of the supported resolutions.");
  }
  if (
    !Number.isInteger(settings.outputCount) ||
    settings.outputCount < MIN_OUTPUT_COUNT ||
    settings.outputCount > MAX_OUTPUT_COUNT
  ) {
    throw new Error(`Choose between ${MIN_OUTPUT_COUNT} and ${MAX_OUTPUT_COUNT} outputs.`);
  }
  if (!isGenerationPreset(settings.preset)) {
    throw new Error("Choose a supported generation preset.");
  }
}

export function parseSidecar(value: unknown): SidecarMetadata | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const prompt = value.prompt;
  const createdAt = value.createdAt;
  const settings = parseGenerationSettings(value.settings);
  if (typeof prompt !== "string" || typeof createdAt !== "string" || settings === undefined) {
    return undefined;
  }

  const negativePrompt = optionalString(value.negativePrompt);
  const backendId = optionalString(value.backendId);
  const sourceImageUrl = optionalString(value.sourceImageUrl);
  if (negativePrompt === null || backendId === null || sourceImageUrl === null) {
    return undefined;
  }

  const metadata: SidecarMetadata = {
    prompt,
    negativePrompt,
    settings,
    createdAt,
    backendId,
    sourceImageUrl,
  };
  return metadata;
}

export function pairDirectoryEntries(entries: readonly string[]): DirectoryImagePair[] {
  const fileNames = new Set(entries);
  const imageNames = entries.filter(isImageFileName).sort(compareText);
  const pairs = imageNames.map(function makePair(imageName: string): DirectoryImagePair {
    const baseName = imageName.replace(IMAGE_FILE_PATTERN, "");
    const sidecarName = `${baseName}.json`;
    const pair: DirectoryImagePair = {
      imageName,
      sidecarName: fileNames.has(sidecarName) ? sidecarName : undefined,
    };
    return pair;
  });
  return pairs;
}

export function isImageFileName(fileName: string): boolean {
  const isImage = IMAGE_FILE_PATTERN.test(fileName);
  return isImage;
}

function parseGenerationSettings(value: unknown): GenerationSettings | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const { aspectRatio, resolution, outputCount, preset } = value;
  if (
    !isAspectRatio(aspectRatio) ||
    !isReadResolution(resolution) ||
    typeof outputCount !== "number" ||
    !Number.isInteger(outputCount) ||
    outputCount < MIN_OUTPUT_COUNT ||
    outputCount > MAX_OUTPUT_COUNT ||
    !isGenerationPreset(preset)
  ) {
    return undefined;
  }

  const settings: GenerationSettings = { aspectRatio, resolution, outputCount, preset };
  return settings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  return isObject;
}

function optionalString(value: unknown): string | undefined | null {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  return null;
}

function isAspectRatio(value: unknown): value is AspectRatio {
  const isValid = typeof value === "string" && ASPECT_RATIOS.includes(value as AspectRatio);
  return isValid;
}

function isGeneratableAspectRatio(value: unknown): value is AspectRatio {
  const isValid =
    typeof value === "string" &&
    GENERATABLE_ASPECT_RATIOS.includes(value as (typeof GENERATABLE_ASPECT_RATIOS)[number]);
  return isValid;
}

function isResolution(value: unknown): value is Resolution {
  const isValid =
    typeof value === "string" && RESOLUTIONS.includes(value as (typeof RESOLUTIONS)[number]);
  return isValid;
}

function isReadResolution(value: unknown): value is Resolution {
  const isValid = typeof value === "string" && READ_RESOLUTIONS.includes(value as Resolution);
  return isValid;
}

function isGenerationPreset(value: unknown): value is GenerationPreset {
  const isValid =
    typeof value === "string" && GENERATION_PRESETS.includes(value as GenerationPreset);
  return isValid;
}

function compareText(first: string, second: string): number {
  const comparison = first.localeCompare(second);
  return comparison;
}
