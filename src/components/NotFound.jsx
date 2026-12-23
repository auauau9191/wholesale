import { AuthLayout } from "@/components/auth/AuthLayout";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export function NotFound({ children }) {
  return (
    <AuthLayout title="Page not found" subtitle={children ?? "This address doesn’t match a Lotwise page."}>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => window.history.back()}>
          Go back
        </Button>
        <Button asChild>
          <Link reloadDocument to="/">Start over</Link>
        </Button>
      </div>
    </AuthLayout>
  );
}
