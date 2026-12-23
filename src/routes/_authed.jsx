import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AuthGateError, requireSignedIn } from "@/components/auth/AuthGate";
import { AdminLangProvider } from "@/lib/adminI18n";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  head: () => ({
    meta: [{ name: "theme-color", content: "#38450f" }],
    links: [{ rel: "stylesheet", href: "https://api.fontshare.com/v2/css?f[]=switzer@400,500&display=swap" }],
  }),
  beforeLoad: requireSignedIn,
  errorComponent: AuthGateError,
  component: () => (
    <AdminLangProvider>
      <Outlet />
    </AdminLangProvider>
  ),
});
