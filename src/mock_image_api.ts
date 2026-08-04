import {
  type GenerationRequest,
  type ImageApi,
  type ImageRecord,
  type SessionRef,
  type SessionStore,
  validateGenerationRequest,
} from "./image_api";

export const MOCK_FAILURE_TRIGGER = "mock failure";
const DEFAULT_DELAY_MS = 30;

interface MockSession {
  ref: SessionRef;
  images: ImageRecord[];
}

export class MockImageApi implements ImageApi, SessionStore {
  private readonly delayMs: number;
  private readonly sessions: Map<string, MockSession>;

  public constructor(delayMs: number = DEFAULT_DELAY_MS) {
    this.delayMs = delayMs;
    this.sessions = createSeedSessions();
  }

  public async generate(request: GenerationRequest): Promise<ImageRecord[]> {
    validateGenerationRequest(request);
    await waitForMockResponse(this.delayMs);

    if (request.prompt.toLowerCase().includes(MOCK_FAILURE_TRIGGER)) {
      throw new Error(
        `Mock generator failed because the prompt contains "${MOCK_FAILURE_TRIGGER}".`,
      );
    }

    const session = this.getOrCreateSession(request.sessionName);
    const images = createGeneratedImages(request, session.images.length);
    const newestFirst = [...images].reverse();
    session.images.unshift(...newestFirst);
    return copyImages(newestFirst);
  }

  public async listSessions(): Promise<SessionRef[]> {
    await waitForMockResponse(this.delayMs);
    const sessions = [...this.sessions.values()]
      .map(function sessionRef(session: MockSession): SessionRef {
        return { ...session.ref };
      })
      .sort(compareSessionsNewestFirst);
    return sessions;
  }

  public async listImages(sessionName: string): Promise<ImageRecord[]> {
    await waitForMockResponse(this.delayMs);
    const session = this.sessions.get(sessionName);
    if (session === undefined) {
      return [];
    }
    const images = copyImages(session.images);
    return images;
  }

  private getOrCreateSession(sessionName: string): MockSession {
    const existing = this.sessions.get(sessionName);
    if (existing !== undefined) {
      return existing;
    }

    const createdAt = sessionName.slice(0, 10);
    const displayName = sessionName.slice(11).replace(/-/g, " ");
    const session: MockSession = {
      ref: { name: sessionName, displayName, createdAt },
      images: [],
    };
    this.sessions.set(sessionName, session);
    return session;
  }
}

function createSeedSessions(): Map<string, MockSession> {
  const sessions = new Map<string, MockSession>();
  const labSafetySession = "2026-07-28_lab-safety-icons";
  addSeedSession(sessions, labSafetySession, "Lab safety icons", [
    createSeedImage(
      labSafetySession,
      2,
      "Put on safety goggles before beginning the experiment.",
      "2026-07-28T15:20:00.000Z",
    ),
    createSeedImage(
      labSafetySession,
      1,
      "A friendly laboratory glove reminder icon.",
      "2026-07-28T15:00:00.000Z",
    ),
  ]);
  const spaceCatsSession = "2026-07-21_space-cats";
  addSeedSession(sessions, spaceCatsSession, "Space cats", [
    createSeedImage(
      spaceCatsSession,
      1,
      "A curious orange cat floating beside a tiny purple planet.",
      "2026-07-21T18:00:00.000Z",
    ),
  ]);
  return sessions;
}

function addSeedSession(
  sessions: Map<string, MockSession>,
  name: string,
  displayName: string,
  images: ImageRecord[],
): void {
  const createdAt = name.slice(0, 10);
  const session: MockSession = { ref: { name, displayName, createdAt }, images };
  sessions.set(name, session);
}

function createSeedImage(
  sessionSlug: string,
  sequence: number,
  prompt: string,
  createdAt: string,
): ImageRecord {
  const fileName = `${String(sequence).padStart(3, "0")}_${sessionSlug}.svg`;
  const record: ImageRecord = {
    imageUrl: createMockImageUrl(prompt, sequence),
    sidecarUrl: `/gallery/${sessionSlug}/${fileName.replace(/\.svg$/, ".json")}`,
    prompt,
    negativePrompt: undefined,
    settings: {
      aspectRatio: "1:1",
      resolution: "1K",
      outputCount: 1,
      preset: "balanced",
    },
    createdAt,
    backendId: "mock-nano-banana",
    sourceImageUrl: undefined,
  };
  return record;
}

function createGeneratedImages(request: GenerationRequest, previousCount: number): ImageRecord[] {
  const images: ImageRecord[] = [];
  for (let index = 0; index < request.outputCount; index += 1) {
    const sequence = previousCount + index + 1;
    const createdAt = nextGeneratedAt(previousCount + index);
    const record: ImageRecord = {
      imageUrl: createMockImageUrl(request.prompt, sequence),
      sidecarUrl: `/gallery/${request.sessionName}/${String(sequence).padStart(3, "0")}_generated.json`,
      prompt: request.prompt,
      negativePrompt: request.negativePrompt.length > 0 ? request.negativePrompt : undefined,
      settings: {
        aspectRatio: request.aspectRatio,
        resolution: request.resolution,
        outputCount: request.outputCount,
        preset: request.preset,
      },
      createdAt,
      backendId: "mock-nano-banana",
      sourceImageUrl: getReferenceImageUrl(request),
    };
    images.push(record);
  }
  return images;
}

function getReferenceImageUrl(request: GenerationRequest): string | undefined {
  if (request.reference === undefined) {
    return undefined;
  }
  if (isImageRecord(request.reference)) {
    return request.reference.imageUrl;
  }
  return undefined;
}

function isImageRecord(reference: File | ImageRecord): reference is ImageRecord {
  const isRecord = "imageUrl" in reference;
  return isRecord;
}

function createMockImageUrl(prompt: string, sequence: number): string {
  const safePrompt = escapeSvgText(prompt.slice(0, 48));
  const hue = (sequence * 67) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="hsl(${hue} 85% 66%)"/><stop offset="1" stop-color="hsl(${(hue + 85) % 360} 80% 52%)"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><circle cx="512" cy="430" r="250" fill="rgba(255,255,255,.3)"/><text x="512" y="790" text-anchor="middle" font-family="sans-serif" font-size="42" fill="white">${safePrompt}</text><text x="512" y="850" text-anchor="middle" font-family="sans-serif" font-size="28" fill="white">Mock image ${sequence}</text></svg>`;
  const encodedSvg = encodeURIComponent(svg);
  const imageUrl = `data:image/svg+xml;charset=utf-8,${encodedSvg}`;
  return imageUrl;
}

function escapeSvgText(value: string): string {
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped;
}

function nextGeneratedAt(previousCount: number): string {
  const seconds = String(10 + previousCount).padStart(2, "0");
  const createdAt = `2026-08-03T12:00:${seconds}.000Z`;
  return createdAt;
}

function copyImages(images: readonly ImageRecord[]): ImageRecord[] {
  const copies = images.map(function copyImage(image: ImageRecord): ImageRecord {
    const settings = image.settings === undefined ? undefined : { ...image.settings };
    const copy: ImageRecord = { ...image, settings };
    return copy;
  });
  return copies;
}

function compareSessionsNewestFirst(first: SessionRef, second: SessionRef): number {
  const comparison = second.name.localeCompare(first.name);
  return comparison;
}

async function waitForMockResponse(delayMs: number): Promise<void> {
  await new Promise<void>(function finishAfterDelay(resolve): void {
    setTimeout(resolve, delayMs);
  });
}
