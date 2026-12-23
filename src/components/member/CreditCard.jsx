import { Link } from "@tanstack/react-router";

export default function CreditCard({ balance, loading, error }) {
  const amount = balance === 1 ? "1 sample credit" : `${balance} sample credits`;
  return (
    <Link to="/samples" className="lw-credits">
      <span>{loading ? "Checking credits…" : error ? "Credit balance unavailable" : amount}</span>
      <span>My samples <span aria-hidden="true">→</span></span>
    </Link>
  );
}
