import type { WebContents } from "electron";

// An unknown capture state on a conferencing service is protected until its preload is ready.
export class SessionMedia {
  private captures = new WeakMap<WebContents, "unknown" | "active" | "idle">();

  observe(contents: WebContents, changed: () => void): void {
    this.captures.set(contents, "unknown");
    contents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) {
        this.captures.set(contents, "unknown");
        changed();
      }
    });
    contents.ipc.on("bira:capture-state", (event, state: unknown) => {
      if (contents.isDestroyed() || event.senderFrame !== contents.mainFrame) return;
      if (state !== "unknown" && state !== "active" && state !== "idle") return;
      if (this.captures.get(contents) === state) return;
      this.captures.set(contents, state);
      changed();
    });
  }

  protected(contents: WebContents, inCall: boolean): boolean {
    const capture = this.captures.get(contents);
    return capture === "unknown" || capture === "active" || inCall || contents.isCurrentlyAudible();
  }
}
