import { AuthLayout } from "@/components/auth/AuthLayout";
import { Link, rootRouteId, useMatch, useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export function DefaultCatchBoundary() {
  const router = useRouter();
  const isRoot = useMatch({ strict: false, select: (state) => state.id === rootRouteId });

  return (
    <AuthLayout title="We couldn’t load this page" subtitle="Try again or go back to the previous page.">
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => router.invalidate()}>
          Try again
        </Button>
        <Button asChild>{isRoot ? <Link reloadDocument to="/">Home</Link> : <Link reloadDocument to="/" onClick={(e) => { e.preventDefault(); window.history.back(); }}>Go back</Link>}</Button>
      </div>
    </AuthLayout>
  );
}
