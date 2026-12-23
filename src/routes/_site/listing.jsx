import { createFileRoute } from "@tanstack/react-router";
import { storefront } from "@/storefront/document.server";
import StorefrontNavigation from "@/storefront/StorefrontNavigation";

export const Route = createFileRoute("/_site/listing")({
  server: { handlers: { GET: storefront, HEAD: storefront } },
  component: StorefrontNavigation,
});
