import { Link } from "@tanstack/react-router";

export function Go({ view = "catalogue", id, children, ...props }) {
  return (
    <Link to="/member-preview" search={{ view, id }} {...props}>
      {children}
    </Link>
  );
}
