import { useRef } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import NavList from "@/components/shell/NavList";

function Wordmark() {
  return (
    <Link reloadDocument to="/" className="lw-word">
      Lotwise
    </Link>
  );
}

export default function AppFrame({
  nav,
  brand,
  topBarRight,
  footer,
  bottomBar,
  children,
  lang = "en",
}) {
  const { pathname } = useLocation();
  const active = nav.find(
    (item) =>
      pathname === item.to ||
      (!item.exact && pathname.startsWith(item.to + "/")),
  );
  const home = nav[0];
  const menu = useRef(null);
  const close = () => menu.current?.close();
  const labels =
    lang === "tr"
      ? ["Menüyü aç", "Kapat", "İçeriğe geç"]
      : ["Open menu", "Close", "Skip to content"];
  const navigation = (
    <>
      <div className="lw-identity">{brand}</div>
      <NavList items={nav} onNavigate={close} />
      <div className="lw-profile">{footer}</div>
    </>
  );

  return (
    <div className="lw-workspace" lang={lang}>
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-white focus:p-3"
        href="#workspace"
      >
        {labels[2]}
      </a>
      <aside className="lw-rail">
        <Wordmark />
        {navigation}
      </aside>
      <div className="lw-column">
        <header className="lw-bar">
          <button
            type="button"
            onClick={() => menu.current.showModal()}
            aria-haspopup="dialog"
            aria-label={labels[0]}
          >
            <Menu aria-hidden="true" />
          </button>
          <Wordmark />
          <div className="hidden lw-trail">
            <Link to={home.to} className="hover:underline">
              {bottomBar
                ? "Member"
                : lang === "tr"
                  ? "Ekip konsolu"
                  : "Team console"}
            </Link>
            <span aria-hidden="true">/</span>
            <span>
              {active?.label ??
                (pathname === "/account" ? "Account" : home.label)}
            </span>
          </div>
          <div className="lw-tools">{topBarRight}</div>
        </header>
        <main
          id="workspace"
          tabIndex={-1}
          className={bottomBar ? "lw-member" : ""}
        >
          {children}
        </main>
      </div>
      {bottomBar}
      <dialog className="lw-menu" ref={menu} aria-label="Lotwise">
        <div className="flex items-center justify-between">
          <Wordmark />
          <button
            type="button"
            className="flex min-h-11 items-center gap-1"
            onClick={close}
          >
            {labels[1]} <X aria-hidden="true" size={20} />
          </button>
        </div>
        {navigation}
      </dialog>
    </div>
  );
}
