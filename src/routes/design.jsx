import { createFileRoute } from "@tanstack/react-router";
import { guide } from "@/storefront/guide.server";
import StorefrontNavigation from "@/storefront/StorefrontNavigation";

export const Route = createFileRoute("/design")({
  server: { handlers: { GET: guide, HEAD: guide } },
  component: StorefrontNavigation,
});
