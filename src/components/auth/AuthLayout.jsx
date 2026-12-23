// Keep the account forms in the Lotwise storefront without changing the auth flow.
export function AuthLayout({ title, subtitle, footer, children }) {
  return (
    <main className="lotwise-entry lotwise-access">
      <div className="access-form">
        <a className="lotwise-word" href="/" aria-label="Lotwise, home">Lotwise</a>
        <h1>{title}</h1>
        {subtitle && <p className="mt-3">{subtitle}</p>}
        <div className="access-sheet">{children}</div>
        {footer && <p className="mt-6">{footer}</p>}
      </div>
      <figure className="access-photo">
        <img src="/media/images/hub-orange-racking.jpg" alt="" width="1600" height="2400" />
        <figcaption>Illustrative photograph</figcaption>
      </figure>
    </main>
  );
}
