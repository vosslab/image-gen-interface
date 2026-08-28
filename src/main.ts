import { GalleryController } from "./gallery.js";
import { HttpImageApi } from "./http_image_api.js";
import {
  sessionReferenceFromName,
  type ImageApi,
  type ImageRecord,
  type SessionStore,
} from "./image_api.js";
import { MockImageApi } from "./mock_image_api.js";
import { createPromptForm, type PromptFormController } from "./prompt_form.js";
import { SessionBarController } from "./session_bar.js";

interface AppServices {
  imageApi: ImageApi;
  sessionStore: SessionStore;
}

function createAppServices(): AppServices {
  const requestedAdapter = new URLSearchParams(window.location.search).get("adapter");
  if (requestedAdapter === "mock") {
    const mockApi = new MockImageApi();
    return { imageApi: mockApi, sessionStore: mockApi };
  }
  const httpApi = new HttpImageApi();
  return { imageApi: httpApi, sessionStore: httpApi };
}

function requireElement(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`Image Studio needs ${selector}.`);
  }
  return element;
}

function focusPrompt(): void {
  const prompt = document.querySelector<HTMLTextAreaElement>("#prompt");
  prompt?.focus();
}

function startApp(): void {
  const { imageApi, sessionStore } = createAppServices();
  const sessionPanel = requireElement(".session-panel");
  const promptPanel = requireElement("#prompt-studio");
  const gallerySection = requireElement(".gallery-section");
  const gallery = new GalleryController(gallerySection, {
    onReusePrompt(record: ImageRecord): void {
      promptForm.setPrompt(record.prompt ?? "");
      focusPrompt();
    },
    onUseAsReference(record: ImageRecord): void {
      promptForm.setReference(record);
      focusPrompt();
    },
  });

  const promptForm: PromptFormController = createPromptForm(
    promptPanel,
    async function generateImage(request): Promise<void> {
      const records = await imageApi.generate(request);
      const session = sessionReferenceFromName(request.sessionName);
      promptForm.setSession(session.name);
      sessionBar?.setGeneratedSession(session);
      gallery.appendRecords(records);
      await sessionBar?.refresh();
    },
  );

  const sessionBar = new SessionBarController(sessionPanel, sessionStore, function selectSession(
    session,
    records,
  ): void {
    promptForm.setSession(session.name);
    gallery.setRecords(records);
  });
}

startApp();
