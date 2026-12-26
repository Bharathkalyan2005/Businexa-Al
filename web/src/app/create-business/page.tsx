import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function CreateBusinessPage() {
  await auth.protect();
  redirect("/onboarding");
}
