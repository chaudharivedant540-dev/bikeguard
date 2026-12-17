import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Brand, head, request } from "../common";
export const Route = createFileRoute("/auth")({
  component: Auth,
  head: head("Sign in", "Sign in or create a BikeGuard owner account."),
});
function Auth() {
  const [rider, asRider] = useState(false),
    [signup, mode] = useState(false),
    [busy, wait] = useState(false),
    [ownerOnly, setOwnerOnly] = useState<boolean | null>(null),
    [google, enable] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.has("verified"))
      p.get("verified") === "yes"
        ? toast.success("Email confirmed. Sign in to continue.")
        : toast.error("Confirmation link expired");
    if (p.has("code")) {
      history.replaceState(null, "", "/auth");
      request("oauth", Object.fromEntries(p))
        .then(() => location.replace("/app"))
        .catch((e) => toast.error(e.message));
    } else
      request("session")
        .then((s) => {
          enable(s.google);
          setOwnerOnly(!!s.ownerOnly);
          if (s.active) location.replace("/app");
        })
        .catch(() => toast.error("Unable to connect"));
  }, []);
  return (
    <div className="patrol center">
      <article className="auth">
        <Brand />
        <h1>{signup ? "Create account" : "Sign in"}</h1>
        {ownerOnly === null ? (
          <p>Connecting…</p>
        ) : (
          <>
            <form
              key={String(rider)}
              onSubmit={async (e) => {
                e.preventDefault();
                wait(true);
                try {
                  await request(
                    rider ? "rider-login" : signup ? "signup" : "login",
                    Object.fromEntries(new FormData(e.currentTarget)),
                  );
                  if (signup) {
                    toast.success("Check your email to confirm your account");
                    mode(false);
                  } else location.replace("/app");
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  wait(false);
                }
              }}
            >
              {rider ? (
                <label>
                  Username
                  <input name="username" required autoComplete="username" />
                </label>
              ) : ownerOnly ? (
                <p>
                  Use the BG_OWNER_KEY from your Render service’s Environment
                  tab.
                </p>
              ) : (
                <label>
                  Email
                  <input
                    type="email"
                    required
                    name="email"
                    autoComplete="email"
                  />
                </label>
              )}
              <label>
                {ownerOnly && !rider ? "Owner key" : "Password"}
                <input
                  type="password"
                  required
                  name="password"
                  minLength={6}
                  autoComplete={signup ? "new-password" : "current-password"}
                />
              </label>
              <button className="primary" disabled={busy}>
                {signup ? "Sign up" : "Sign in"}
              </button>
            </form>
            <a className="btn" href="/pair">
              Add device · Scan QR
            </a>
            <button
              className="plain"
              onClick={() => {
                mode(false);
                asRider(!rider);
              }}
            >
              {rider
                ? ownerOnly
                  ? "Owner sign-in"
                  : "Email sign-in"
                : "Rider sign-in"}
            </button>
            {!rider && !ownerOnly && (
              <>
                <button
                  onClick={() =>
                    google
                      ? location.assign("/api/google")
                      : toast.info(
                          "Google sign-in requires OAuth credentials on the server.",
                        )
                  }
                >
                  Continue with Google
                </button>
                <button className="plain" onClick={() => mode(!signup)}>
                  {signup
                    ? "Already registered? Sign in"
                    : "New to BikeGuard? Sign up"}
                </button>
              </>
            )}
          </>
        )}
      </article>
    </div>
  );
}
