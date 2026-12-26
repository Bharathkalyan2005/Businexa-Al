import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";

export default function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <Suspense fallback={<div className="text-sm text-muted-foreground">Loading sign in...</div>}>
        <SignIn fallbackRedirectUrl="/dashboard" signUpUrl="/sign-up" />
      </Suspense>
    </div>
  );
}
