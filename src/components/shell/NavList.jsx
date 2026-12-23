import { Link } from "@tanstack/react-router";

export default function NavList({ items, onNavigate }) {
  return (
    <nav className="lw-links">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          activeOptions={{ exact: item.exact === true }}
          activeProps={{ "aria-current": "page" }}
        >
          <span>{item.label}</span>
          {item.count ? <span className="tabular">{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
