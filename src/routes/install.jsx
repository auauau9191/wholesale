import { createFileRoute } from "@tanstack/react-router";
import { Install } from "@/components/access/Help";
export const Route = createFileRoute("/install")({
  head: () => ({ meta: [{ title: "Install Lotwise" }] }),
  component: Install,
});
