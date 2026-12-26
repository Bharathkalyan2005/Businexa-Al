import Link from "next/link";
import { ArrowLeft, FolderX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function WorkspaceNotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FolderX className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight">Workspace not found</h1>
            <p className="text-sm text-muted-foreground">
              This workspace does not exist or belongs to another account.
            </p>
          </div>
          <Link href="/dashboard" className="pt-2">
            <Button variant="outline" size="sm" className="gap-2">
              <ArrowLeft className="size-4" />
              Back to my workspaces
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
