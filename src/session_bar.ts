import { type ImageRecord, type SessionRef, type SessionStore } from "./image_api";

export type SessionSelectedHandler = (
  session: SessionRef,
  records: ImageRecord[],
) => Promise<void> | void;

interface SessionBarElements {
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
  private readonly elements: SessionBarElements;
  private retryAction: (() => Promise<void>) | undefined;
  private busy = false;
  private selectedSession: string | undefined;

  public constructor(
    panel: HTMLElement,
    private readonly sessionStore: SessionStore,
    private readonly onSessionSelected: SessionSelectedHandler,
  ) {
    this.elements = findSessionBarElements(panel);
    this.elements.refreshButton.addEventListener("click", () => {
      void this.refresh();
    });
    void this.refresh();
  }

  public setGeneratedSession(session: SessionRef): void {
    this.selectedSession = session.name;
    this.updateSelectedSession();
    this.setStatus(`Current session: ${session.displayName}`);
  }

  public async refresh(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.setHistoryLoading();
    try {
      const sessions = await this.sessionStore.listSessions();
      this.renderSessionList(sortSessionsNewestFirst(sessions));
      this.setHistorySuccess(sessions.length);
    } catch (error: unknown) {
      this.setHistoryError(errorMessage(error, "Could not load past sessions."), () =>
        this.refresh(),
      );
    } finally {
      this.setBusy(false);
    }
  }

  private async openSession(session: SessionRef): Promise<void> {
    if (this.busy) {
      return;
    }
    this.clearRetry();
    this.setStatus(`Opening ${session.displayName}...`);
    this.setBusy(true);
    try {
      const records = await this.sessionStore.listImages(session.name);
      await this.onSessionSelected(session, records);
      this.selectedSession = session.name;
      this.updateSelectedSession();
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
    this.setBusy(true);
    this.elements.history.dataset.state = "loading";
    this.elements.historyMessage.textContent = "Loading past sessions...";
  }

  private setHistorySuccess(sessionCount: number): void {
    this.elements.refreshButton.disabled = false;
    this.elements.history.dataset.state = sessionCount === 0 ? "empty" : "ready";
    this.elements.historyMessage.textContent =
      sessionCount === 0
        ? "No past sessions yet. Generate an image and one will be created automatically."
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
    this.updateSelectedSession();
  }

  private createSessionItem(session: SessionRef): HTMLLIElement {
    const item = document.createElement("li");
    item.className = "session-history-item";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "session-history-button";
    button.dataset.sessionName = session.name;
    button.textContent = session.displayName;
    button.setAttribute("aria-label", `Open past session ${session.displayName}`);
    button.addEventListener("click", () => {
      void this.openSession(session);
    });
    item.append(button);
    return item;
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
      void this.retry(retryAction);
    });
    this.elements.historyMessage.append(" ", retryButton);
  }

  private clearRetry(): void {
    this.retryAction = undefined;
    this.elements.history.querySelector(".session-retry-button")?.remove();
  }

  private async retry(action: () => Promise<void>): Promise<void> {
    await action();
    // The old retry control is removed as the request starts; restore a useful stop.
    const target = this.elements.history.querySelector<HTMLButtonElement>(
      '.session-retry-button, button[aria-pressed="true"]',
    );
    (target ?? this.elements.refreshButton).focus();
  }

  private setStatus(message: string): void {
    this.elements.status.textContent = message;
  }

  private setBusy(isBusy: boolean): void {
    this.busy = isBusy;
    this.elements.refreshButton.disabled = isBusy;
    for (const button of this.elements.sessionList.querySelectorAll("button")) {
      button.disabled = isBusy;
    }
    this.elements.sessionList.setAttribute("aria-busy", String(isBusy));
  }

  private updateSelectedSession(): void {
    for (const button of this.elements.sessionList.querySelectorAll("button")) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.sessionName === this.selectedSession),
      );
    }
  }
}

export function sortSessionsNewestFirst(sessions: readonly SessionRef[]): SessionRef[] {
  return [...sessions].sort((first, second) => second.name.localeCompare(first.name));
}

function findSessionBarElements(panel: HTMLElement): SessionBarElements {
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
