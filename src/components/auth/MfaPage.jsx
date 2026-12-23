import { useEffect, useState } from "react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { MfaFlow } from "@/components/auth/MfaFlow";
import { MfaManage } from "@/components/auth/MfaManage";
import { MfaScreen } from "@/components/auth/MfaParts";
import { finishSignIn, resumeMfa } from "@/lib/authMfaFlow";
import { safeReturnTo } from "@/lib/authReturnTo";

// Preserve pending provider challenges. Direct visits have no challenge to
// verify and must never request credentials from the retired provider.
export function MfaPage() {
  const returnTo = safeReturnTo();
  const [challenge, setChallenge] = useState(null);
  const [managing, setManaging] = useState(null);
  const [resuming, setResuming] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    resumeMfa()
      .then((result) => {
        // A remembered device signs in straight away; otherwise continue the second step here.
        if (result?.access_token)
          return finishSignIn(result.access_token, returnTo);
        if (result) setChallenge(result);
        setResuming(false);
      })
      .catch((err) => {
        setError(err);
        setResuming(false);
      });
  }, []);

  if (!managing && !challenge) {
    return (
      <AuthLayout
        title="Two-step sign-in"
        subtitle={
          resuming
            ? "Checking your sign-in…"
            : error
              ? "This sign-in link could not be verified. Start again from Lotwise."
              : "There’s no verification request open. Start from the sign-in page to access your account."
        }
      >
        {!resuming && (
          <a href="/login" className="underline underline-offset-4">
            Go to sign in →
          </a>
        )}
      </AuthLayout>
    );
  }
  return (
    <MfaScreen>
      {managing ? (
        <MfaManage session={managing} returnTo={returnTo} />
      ) : (
        <MfaFlow
          challenge={challenge}
          returnTo={returnTo}
          onManage={setManaging}
        />
      )}
    </MfaScreen>
  );
}
