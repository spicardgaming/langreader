import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getRequestUser } from "@/lib/security/getRequestUser";

// Permanently deletes the signed-in person's account and ALL their data (nothing is kept, retellings
// included): books (with parts and progress via cascade), uploaded files and covers, saved words and
// collections, reading progress, profile, sign-in.
// An active Pro subscription must be cancelled first (Stripe keeps the cancelled subscription and invoices).
// Every step can be repeated safely, so a failed request can simply be sent again.
export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  if (body.confirm !== "DELETE") {
    return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400 });
  }

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const userId = user.id;
  const fail = (step: string, error: unknown) => {
    console.error(`Account deletion failed at "${step}" for ${userId}:`, error);
    return NextResponse.json(
      { error: "We couldn't finish deleting your account. Please try again; nothing you already deleted comes back." },
      { status: 500 },
    );
  };

  // 1) A subscription that would still renew blocks the deletion
  const { data: profile } = await admin
    .from("profiles")
    .select("stripe_subscription_id")
    .eq("id", userId)
    .maybeSingle();
  if (profile?.stripe_subscription_id) {
    if (!process.env.STRIPE_SECRET_KEY) return fail("stripe config", "STRIPE_SECRET_KEY missing");
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    try {
      const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
      const stillRenews =
        ["active", "trialing", "past_due", "unpaid"].includes(subscription.status) &&
        !subscription.cancel_at_period_end &&
        !subscription.cancel_at;
      if (stillRenews) {
        return NextResponse.json(
          { error: "Please cancel your Pro subscription first, then delete your account." },
          { status: 409 },
        );
      }
    } catch (error) {
      // A subscription Stripe no longer knows can't renew; anything else stops the deletion
      if ((error as { code?: string }).code !== "resource_missing") return fail("stripe check", error);
    }
  }

  // 2) Covers of the person's books (removed from storage in the next step)
  const { data: books, error: booksError } = await admin.from("books").select("cover_url").eq("user_id", userId);
  if (booksError) return fail("read books", booksError);

  // 3) Uploaded files: book-sources/<userId>/… and the covers of the person's books
  const { data: sourceFiles, error: listError } = await admin.storage.from("book-sources").list(userId, { limit: 1000 });
  if (listError) return fail("list files", listError);
  if (sourceFiles && sourceFiles.length > 0) {
    const { error } = await admin.storage.from("book-sources").remove(sourceFiles.map((f) => `${userId}/${f.name}`));
    if (error) return fail("remove files", error);
  }
  const coverNames = (books || [])
    .map((b) => (b.cover_url as string | null)?.split("/covers/")[1])
    .filter((name): name is string => Boolean(name));
  if (coverNames.length > 0) {
    const { error } = await admin.storage.from("covers").remove(coverNames);
    if (error) return fail("remove covers", error);
  }

  // 4) Rows (card_collections, book_parts and reading_progress of the books go by cascade)
  for (const table of ["cards", "collections", "reading_progress", "books"]) {
    const { error } = await admin.from(table).delete().eq("user_id", userId);
    if (error) return fail(`delete ${table}`, error);
  }
  const { error: profileError } = await admin.from("profiles").delete().eq("id", userId);
  if (profileError) return fail("delete profile", profileError);

  // 5) The sign-in itself, last: until here the person can still sign in and retry
  const { error: authError } = await admin.auth.admin.deleteUser(userId);
  if (authError) return fail("delete sign-in", authError);

  return NextResponse.json({ deleted: true });
}
