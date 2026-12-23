import { useEffect } from "react";

// A client-side navigation (for instance, after logout) needs the full
// document too. The server handler responds without mounting React.
export default function StorefrontNavigation() {
  useEffect(() => {
    window.location.reload();
  }, []);
  return <a href="/">Lotwise</a>;
}
