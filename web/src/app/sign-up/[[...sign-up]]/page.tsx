import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <Suspense fallback={<div className="text-sm text-muted-foreground">Loading sign up...</div>}>
        <SignUp fallbackRedirectUrl="/onboarding" signInUrl="/sign-in" />
      </Suspense>
    </div>
  );
}
