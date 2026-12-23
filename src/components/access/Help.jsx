import { useReleaseFeatures } from "@/services/releaseFeatures";
import { useEffect, useState } from "react";
import "./help.css";

const links = {
  install: "Install Lotwise",
  support: "Support",
  privacy: "Your data",
  terms: "Terms",
  "delete-account": "Delete account",
};
export function HelpLinks({ current }) {
  const { requests, draftTerms } = useReleaseFeatures();
  return (
    <nav className="lw-help-links" aria-label="Help and account controls">
      {Object.entries(links)
        .filter(([slug]) => (slug !== "delete-account" || requests) && (slug !== "terms" || draftTerms))
        .map(([slug, title]) => (
          <a key={slug} href={"/" + slug} aria-current={slug === current ? "page" : undefined}>
            {title}
          </a>
        ))}
    </nav>
  );
}
export function Help({ slug, title, note, children }) {
  return (
    <div className="lw-help">
      <header>
        <a href="/" className="lw-word">
          Lotwise
        </a>
        <a href="/browse">Member area →</a>
      </header>
      <main>
        <div className="lw-help-title">
          <h1>{title}</h1>
          <p>{note}</p>
        </div>
        <div className="lw-help-layout">
          <HelpLinks current={slug} />
          <div className="lw-help-content">{children}</div>
        </div>
      </main>
    </div>
  );
}
export function Install() {
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    const sync = () =>
      setState(
        display.matches || navigator.standalone || window.lotwiseInstalled
          ? "installed"
          : window.lotwisePrompt
            ? "ready"
            : "",
      );
    sync();
    window.addEventListener("lotwise:install", sync);
    display.addEventListener("change", sync);
    return () => {
      window.removeEventListener("lotwise:install", sync);
      display.removeEventListener("change", sync);
    };
  }, []);
  async function install() {
    const prompt = window.lotwisePrompt;
    if (!prompt || busy) return;
    window.lotwisePrompt = null;
    setBusy(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      setState(
        window.lotwiseInstalled ? "installed" : choice.outcome === "accepted" ? "accepted" : "cancelled",
      );
    } catch {
      setState("cancelled");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Help
      slug="install"
      title="Install Lotwise"
      note="Keep the catalogue, your sample requests and your orders one tap away."
    >
      <div className="lw-help-band">
        <h2>On this device</h2>
        <p role="status">
          {state === "installed"
            ? "Lotwise is installed on this device."
            : state === "accepted"
              ? "Your browser accepted the request. Look for Lotwise in your apps."
              : state === "cancelled"
                ? "Installation didn’t finish. You can try again from your browser menu."
                : "Open this page in your usual browser. You can keep using Lotwise online without installing it."}
        </p>
        {state === "ready" ? (
          <button disabled={busy} onClick={install}>
            Install on this device
          </button>
        ) : (
          <a href="/browse">Open catalogue →</a>
        )}
      </div>
      <section>
        <h2>iPhone and iPad</h2>
        <p>
          In Safari, open Share and choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.
        </p>
      </section>
      <section>
        <h2>Android</h2>
        <p>
          In Chrome, open the menu and select Add to Home screen or Install app. Confirm the installation.
        </p>
      </section>
      <section>
        <h2>Windows</h2>
        <p>
          In Microsoft Edge, open the menu, choose More tools, then Apps and Install this site as an app. Pin
          Lotwise to the taskbar for quick access.
        </p>
      </section>
      <section>
        <h2>Mac</h2>
        <p>On macOS Sonoma or later, open Safari and choose File → Add to Dock.</p>
      </section>
      <section>
        <h2>When you’re offline</h2>
        <p>
          The member app needs an internet connection. Reopen it online for the latest version. If a request
          was interrupted, check your samples or orders before submitting it again.
        </p>
      </section>
    </Help>
  );
}
