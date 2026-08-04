import {
  deriveSessionName,
  type ImageRecord,
  type SessionRef,
  type SessionStore,
} from "./image_api";

export type SessionSelectedHandler = (
  session: SessionRef,
  records: ImageRecord[],
) => Promise<void> | void;

interface SessionBarElements {
  heading: HTMLElement;
  input: HTMLInputElement;
  startButton: HTMLButtonElement;
  status: HTMLElement;
  history: HTMLElement;
  historyMessage: HTMLElement;
  sessionList: HTMLUListElement;
  refreshButton: HTMLButtonElement;
}

/**
 * Owns the server-backed session picker in the existing session panel.
 *
 * The controller deliberately retains no browser storage: the SessionStore is
 * the source of truth for both old sessions and their image records.
 */
export class SessionBarController {
  private currentSession: SessionRef | undefined;
  private readonly elements: SessionBarElements;
  private retryAction: (() => Promise<void>) | undefined;

  public constructor(
    panel: HTMLElement,
    private readonly sessionStore: SessionStore,
    private readonly onSessionSelected: SessionSelectedHandler,
  ) {
    this.elements = findSessionBarElements(panel);
    this.elements.startButton.addEventListener("click", () => {
      void this.startNamedSession();
    });
    this.elements.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void this.startNamedSession();
      }
    });
    this.elements.refreshButton.addEventListener("click", () => {
      void this.refresh();
    });
    void this.refresh();
  }

  public async refresh(): Promise<void> {
    this.setHistoryLoading();
    try {
      const sessions = await this.sessionStore.listSessions();
      this.renderSessionList(sortSessionsNewestFirst(sessions));
      this.setHistorySuccess(sessions.length);
    } catch (error: unknown) {
      this.setHistoryError(errorMessage(error, "Could not load past sessions."), () =>
        this.refresh(),
      );
    }
  }

  private async startNamedSession(): Promise<void> {
    let sessionName: string;
    try {
      sessionName = deriveSessionName(this.elements.input.value);
    } catch (error: unknown) {
      this.setStatus(errorMessage(error, "Enter a session name with letters or numbers."));
      this.elements.input.focus();
      return;
    }

    const displayName = this.elements.input.value.trim();
    const session: SessionRef = {
      name: sessionName,
      displayName,
      createdAt: sessionName.slice(0, 10),
    };
    await this.activateNewSession(session);
  }

  private async activateNewSession(session: SessionRef): Promise<void> {
    this.clearRetry();
    this.setStatus(`Starting ${session.displayName}...`);
    this.setBusy(true);
    this.currentSession = session;
    this.renderCurrentSession();
    try {
      await this.onSessionSelected(session, []);
      this.clearRetry();
      this.setStatus(`${session.displayName} is ready for your first image.`);
    } catch (error: unknown) {
      this.setStatus(errorMessage(error, "Could not start that session."));
    } finally {
      this.setBusy(false);
    }
  }

  private async openSession(session: SessionRef): Promise<void> {
    this.clearRetry();
    this.setStatus(`Opening ${session.displayName}...`);
    this.setBusy(true);
    try {
      const records = await this.sessionStore.listImages(session.name);
      this.currentSession = session;
      this.renderCurrentSession();
      await this.onSessionSelected(session, records);
      this.clearRetry();
      const imageNoun = records.length === 1 ? "image" : "images";
      this.setStatus(`${session.displayName} is open with ${records.length} ${imageNoun}.`);
    } catch (error: unknown) {
      this.setStatus(errorMessage(error, "Could not open that session."));
      this.retryAction = (): Promise<void> => this.openSession(session);
      this.renderRetryButton();
    } finally {
      this.setBusy(false);
    }
  }

  private setHistoryLoading(): void {
    this.clearRetry();
    this.elements.refreshButton.disabled = true;
    this.elements.history.dataset.state = "loading";
    this.elements.historyMessage.textContent = "Loading past sessions...";
    this.elements.sessionList.replaceChildren();
  }

  private setHistorySuccess(sessionCount: number): void {
    this.elements.refreshButton.disabled = false;
    this.elements.history.dataset.state = sessionCount === 0 ? "empty" : "ready";
    this.elements.historyMessage.textContent =
      sessionCount === 0
        ? "No past sessions yet. Start one above and your images will be easy to find."
        : "Pick a past session to reopen it.";
  }

  private setHistoryError(message: string, retryAction: () => Promise<void>): void {
    this.elements.refreshButton.disabled = false;
    this.elements.history.dataset.state = "error";
    this.elements.historyMessage.textContent = message;
    this.elements.sessionList.replaceChildren();
    this.retryAction = retryAction;
    this.renderRetryButton();
  }

  private renderSessionList(sessions: readonly SessionRef[]): void {
    const items = sessions.map((session) => this.createSessionItem(session));
    this.elements.sessionList.replaceChildren(...items);
  }

  private createSessionItem(session: SessionRef): HTMLLIElement {
    const item = document.createElement("li");
    item.className = "session-history-item";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "session-history-button";
    button.textContent = session.displayName;
    button.setAttribute("aria-label", `Open past session ${session.displayName}`);
    button.addEventListener("click", () => {
      void this.openSession(session);
    });
    item.append(button);
    return item;
  }

  private renderCurrentSession(): void {
    const session = this.currentSession;
    if (session === undefined) {
      this.elements.heading.textContent = "Start a session";
      return;
    }
    this.elements.heading.textContent = `Current session: ${session.displayName}`;
  }

  private renderRetryButton(): void {
    const retryAction = this.retryAction;
    if (retryAction === undefined) {
      return;
    }
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.className = "secondary-button session-retry-button";
    retryButton.textContent = "Retry";
    retryButton.addEventListener("click", () => {
      void retryAction();
    });
    this.elements.historyMessage.append(" ", retryButton);
  }

  private clearRetry(): void {
    this.retryAction = undefined;
    this.elements.history.querySelector(".session-retry-button")?.remove();
  }

  private setStatus(message: string): void {
    this.elements.status.textContent = message;
  }

  private setBusy(isBusy: boolean): void {
    this.elements.startButton.disabled = isBusy;
    this.elements.refreshButton.disabled = isBusy;
    this.elements.history.setAttribute("aria-busy", String(isBusy));
  }
}

export function sortSessionsNewestFirst(sessions: readonly SessionRef[]): SessionRef[] {
  return [...sessions].sort((first, second) => second.name.localeCompare(first.name));
}

function findSessionBarElements(panel: HTMLElement): SessionBarElements {
  const heading = requireElement(panel, "#session-heading", HTMLHeadingElement);
  const input = requireElement(panel, "#session-name", HTMLInputElement);
  const startButton = requireElement(panel, ".session-controls button", HTMLButtonElement);
  const status = requireElement(panel, "#session-state", HTMLParagraphElement);

  const history = document.createElement("section");
  history.className = "session-history";
  history.setAttribute("aria-label", "Past sessions");
  history.dataset.state = "idle";
  const historyHeading = document.createElement("h3");
  historyHeading.textContent = "Past sessions";
  const refreshButton = document.createElement("button");
  refreshButton.type = "button";
  refreshButton.className = "secondary-button session-refresh-button";
  refreshButton.textContent = "Refresh sessions";
  const historyMessage = document.createElement("p");
  historyMessage.className = "session-history-message";
  historyMessage.setAttribute("role", "status");
  const sessionList = document.createElement("ul");
  sessionList.className = "session-history-list";
  history.append(historyHeading, refreshButton, historyMessage, sessionList);
  panel.append(history);

  return {
    heading,
    input,
    startButton,
    status,
    history,
    historyMessage,
    sessionList,
    refreshButton,
  };
}

function requireElement<ElementType extends Element>(
  parent: ParentNode,
  selector: string,
  expectedType: { new (): ElementType },
): ElementType {
  const element = parent.querySelector(selector);
  if (element === null) {
    throw new Error(`Session bar needs ${selector}.`);
  }
  if (!(element instanceof expectedType)) {
    throw new Error(
      `Session bar needs ${selector} to be a ${expectedType.name}, not <${element.tagName.toLowerCase()}>.`,
    );
  }
  return element;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return fallback;
}
