import { useQuery } from "@tanstack/react-query";

// Absence, an old config response and network failures all leave the controls off.
// The API independently checks the server binding before executing any command.
export function useReleaseFeatures() {
  const { data } = useQuery({
    queryKey: ["release-features"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/public-config", { signal, redirect: "error", credentials: "omit" });
      if (!response.ok) throw Error("Configuration unavailable");
      const flags = await response.json();
      return { requests: flags.requests === true, draftTerms: flags.draftTerms === true };
    },
    staleTime: 60000,
    retry: false,
  });
  return data ?? { requests: false, draftTerms: false };
}
