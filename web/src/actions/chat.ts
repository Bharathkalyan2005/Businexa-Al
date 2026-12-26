"use server";

import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { sendChatMessage as apiSendChatMessage } from "@/lib/api/python-client";
import { getCurrentUser, getOwnedBusiness } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { chatMessages } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function getChatMessages(businessId: string) {
  await auth.protect();
  const business = await getOwnedBusiness(businessId);
  if (!business) return [];

  return db.query.chatMessages.findMany({
    where: eq(chatMessages.businessId, business.id),
    orderBy: [chatMessages.createdAt],
  });
}

export async function askBusinessQuestion(businessId: string, question: string) {
  await auth.protect();
  const user = await getCurrentUser();
  if (!user) return { error: "Unauthorized" };

  const business = await getOwnedBusiness(businessId, user.id);
  if (!business) return { error: "Business not found" };

  const rl = checkRateLimit(`chat:${user.id}`, 12, 60_000);
  if (!rl.allowed) {
    return { error: "Rate limit exceeded. Please wait a moment before sending another question." };
  }

  if (!question.trim()) {
    return { error: "Question cannot be empty" };
  }

  try {
    const res = await apiSendChatMessage(business.id, question.trim());
    revalidatePath(`/dashboard/${business.id}`);
    return { answer: res.answer };
  } catch (error) {
    console.error("Chat error:", error);
    const msg = error instanceof Error ? error.message : "Failed to get AI answer";
    if (msg.includes("fetch failed") || msg.includes("ECONNREFUSED")) {
      return {
        error:
          "Analytics service is currently unreachable. Please try again shortly.",
      };
    }
    return { error: msg };
  }
}
