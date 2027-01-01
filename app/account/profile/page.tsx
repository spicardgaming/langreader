"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import AccountTabs from "@/app/components/AccountTabs";
import { FREE_FEATURES, PRO_FEATURES, PRO_PRICES, type BillingInterval } from "@/lib/plans";

type Profile = {
  plan: string;
  subscription_cancel_at: string | null;
  subscription_period_end: string | null;
  subscription_interval: BillingInterval | null;
  subscription_next_interval: BillingInterval | null;
  subscription_next_change_at: string | null;
  card_brand: string | null;
  card_last4: string | null;
  card_exp: string | null;
  payment_email: string | null;
  subscription_status: string | null;
};

// Stripe statuses that mean the last payment failed and Stripe is retrying it
const PAYMENT_FAILED_STATUSES = ["past_due", "unpaid"];

const PROFILE_COLUMNS =
  "plan, subscription_cancel_at, subscription_period_end, subscription_interval, subscription_next_interval, subscription_next_change_at, card_brand, card_last4, card_exp, payment_email, subscription_status";

const CARD_BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  jcb: "JCB",
  unionpay: "UnionPay",
  diners: "Diners Club",
};

const FAQ = [
  {
    q: "When will I be charged?",
    a: "Your subscription renews automatically on the date shown in “Your plan”: every month on the monthly plan, every year on the yearly plan.",
  },
  {
    q: "How do I cancel?",
    a: "Use “Click here to cancel” on this page. You keep Pro until the end of the period you have already paid for and you won't be charged again. You can resume at any time before that date.",
  },
  {
    q: "Can I switch between monthly and yearly?",
    a: "Yes, with the switch button in “Your plan”. Switching to yearly starts right away and you only pay the difference. Switching to monthly starts when your current year ends.",
  },
  {
    q: "What happens to my books and saved words if I cancel?",
    a: "They stay in your account. Pro features, such as uploading your own texts, become available again when you resubscribe.",
  },
  {
    q: "Where can I find my invoices?",
    a: "Open “Invoices” in the payment information block. It opens your secure billing page on Stripe, our payment provider.",
  },
];

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

// API routes take the user from the session token, never from the request body
async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${data.session?.access_token ?? ""}`,
  };
}

const cardClass = "rounded-lg border border-[#e7e5e4] bg-white p-6";
const primaryButton =
  "rounded bg-[#2c2c2c] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "rounded-full border border-[#d6d3d1] bg-white px-4 py-1.5 text-sm font-medium text-[#1a1a1a] hover:bg-[#f5f5f4] disabled:opacity-50";
const linkButton = "text-sm text-[#1a1a1a] underline hover:opacity-70 disabled:opacity-50";
const inputClass =
  "w-full rounded-md border border-[#e0ddd6] bg-white px-4 py-2.5 text-[#2c2c2c] outline-none transition-colors placeholder:text-[#a8a29e] focus:border-[#8a8580]";

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState<null | "cancel" | "resume" | "portal">(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [justSubscribed, setJustSubscribed] = useState(false);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordState, setPasswordState] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadProfile = useCallback(async (id: string) => {
    const { data } = await supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", id).single();
    if (data) setProfile(data as Profile);
    return data as Profile | null;
  }, []);

  useEffect(() => {
    async function init() {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        router.push("/auth");
        return;
      }
      const id = data.session.user.id;
      setUserEmail(data.session.user.email || null);
      setUserId(id);
      const loaded = await loadProfile(id);
      setLoading(false);

      // Back from Stripe checkout: the webhook may need a few seconds to switch the plan to Pro
      if (new URLSearchParams(window.location.search).get("success") === "true") {
        setJustSubscribed(true);
        if (loaded?.plan !== "pro") {
          for (let attempt = 0; attempt < 5; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            const fresh = await loadProfile(id);
            if (fresh?.plan === "pro") break;
          }
        }
      }
    }
    init();
  }, [router, loadProfile]);

  // Opens the Stripe billing page: card update, plan switch or invoices.
  // newTab: the tab is opened right on the click (browsers block tabs opened after a server reply)
  // and gets the Stripe address when it arrives.
  const openPortal = async (flow?: "payment_method_update" | "subscription_update", newTab = false) => {
    setBusy("portal");
    setMessage(null);
    const tab = newTab ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      const response = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify(flow ? { flow } : {}),
      });
      const data = await response.json();
      if (data.url) {
        if (tab) {
          tab.location.href = data.url;
          setBusy(null);
        } else {
          window.location.href = data.url;
        }
        return;
      }
      tab?.close();
      setMessage({ type: "error", text: data.error || "Could not open billing settings. Please try again." });
    } catch {
      tab?.close();
      setMessage({ type: "error", text: "Could not reach the server. Check your connection and try again." });
    }
    setBusy(null);
  };

  const handleCancel = async () => {
    if (!userId) return;
    const confirmed = window.confirm(
      "Cancel your Pro subscription? You'll keep Pro until the end of your current billing period, and it won't renew after that."
    );
    if (!confirmed) return;
    setBusy("cancel");
    setMessage(null);
    try {
      const response = await fetch("/api/stripe/cancel", { method: "POST", headers: await authHeaders() });
      if (response.ok) {
        await loadProfile(userId);
        setMessage({ type: "ok", text: "Your subscription is cancelled. You keep Pro until the end of the current billing period." });
      } else {
        setMessage({ type: "error", text: "Something went wrong. Please try again or contact support." });
      }
    } catch {
      setMessage({ type: "error", text: "Could not reach the server. Check your connection and try again." });
    }
    setBusy(null);
  };

  const handleResume = async () => {
    if (!userId) return;
    setBusy("resume");
    setMessage(null);
    try {
      const response = await fetch("/api/stripe/resume", { method: "POST", headers: await authHeaders() });
      if (response.ok) {
        await loadProfile(userId);
        setMessage({ type: "ok", text: "Your subscription is resumed and will renew as usual." });
      } else {
        setMessage({ type: "error", text: "Something went wrong. Please try again or contact support." });
      }
    } catch {
      setMessage({ type: "error", text: "Could not reach the server. Check your connection and try again." });
    }
    setBusy(null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordState(null);
    if (newPassword !== confirmPassword) {
      setPasswordState({ type: "error", text: "The passwords don't match." });
      return;
    }
    setPasswordSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPasswordSaving(false);
    if (error) {
      setPasswordState({ type: "error", text: error.message });
      return;
    }
    setPasswordState({ type: "ok", text: "Your password has been changed." });
    setNewPassword("");
    setConfirmPassword("");
  };

  // Permanently deletes the account on the server, then signs out locally
  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirm !== "DELETE") return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ confirm: deleteConfirm }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setDeleteError(data.error || "Something went wrong. Please try again.");
        setDeleting(false);
        return;
      }
      await supabase.auth.signOut();
      router.push("/?account=deleted");
    } catch {
      setDeleteError("Could not reach the server. Check your connection and try again.");
      setDeleting(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/");
  };

  const isPro = profile?.plan === "pro";
  const interval: BillingInterval = profile?.subscription_interval === "year" ? "year" : "month";
  const price = PRO_PRICES[interval];
  const otherInterval: BillingInterval = interval === "year" ? "month" : "year";
  const cancelAt = profile?.subscription_cancel_at ?? null;
  // A switch planned for the end of the paid period (yearly → monthly)
  const plannedInterval =
    profile?.subscription_next_interval && profile.subscription_next_interval !== interval
      ? profile.subscription_next_interval
      : null;
  const plannedAt = plannedInterval ? profile?.subscription_next_change_at ?? null : null;

  return (
    <>
      <AccountTabs />

      {loading ? (
        // Placeholder keeps the card height so the page does not jump
        <div className={`mb-8 flex min-h-[98px] items-center justify-center ${cardClass}`}>
          <p className="text-sm text-[#78716c]">Loading...</p>
        </div>
      ) : (
        <div className="mb-8 flex flex-col gap-4">
          {justSubscribed && (
            <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 text-sm text-[#166534]">
              {isPro ? "Welcome to Pro! Your subscription is active." : "Thank you! Your payment is being confirmed, this takes a few seconds."}
            </div>
          )}
          {isPro && PAYMENT_FAILED_STATUSES.includes(profile?.subscription_status ?? "") && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm text-[#991b1b] sm:flex-row sm:items-center sm:justify-between"
            >
              <span>
                <strong className="font-semibold">Your last payment failed.</strong> We will try again automatically.
                Update your card to keep Pro: if all attempts fail, the subscription ends.
              </span>
              <button
                type="button"
                onClick={() => openPortal("payment_method_update", true)}
                disabled={busy !== null}
                className="shrink-0 rounded bg-[#991b1b] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                Update card
              </button>
            </div>
          )}
          {message && (
            <div
              className={`rounded-lg border px-4 py-3 text-sm ${
                message.type === "ok"
                  ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                  : "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
              }`}
            >
              {message.text}
            </div>
          )}

          <div className={`grid gap-4 ${isPro ? "md:grid-cols-[1fr_320px]" : ""}`}>
            {/* Your plan */}
            <section className={cardClass}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-[#78716c]">Your plan</p>
                  <p className="mt-1 text-xl font-semibold text-[#1a1a1a]">
                    {isPro ? `Pro · ${price.label}` : "Free"}
                  </p>
                </div>
                {isPro && !cancelAt && !plannedInterval && (
                  <button
                    type="button"
                    onClick={() => openPortal("subscription_update")}
                    disabled={busy !== null}
                    className={secondaryButton}
                  >
                    Switch to {PRO_PRICES[otherInterval].label}
                  </button>
                )}
              </div>

              {isPro ? (
                <>
                  <div className="mt-5 border-t border-[#e7e5e4] pt-4">
                    <p className="text-sm font-medium text-[#1a1a1a]">Details</p>
                    <div className="mt-2 flex items-center justify-between gap-4 text-sm text-[#57534e]">
                      <span>Pro, {price.label.toLowerCase()} plan</span>
                      <span>
                        {price.amount} / {price.period}
                        {interval === "year" && ` (${price.perMonth}/month)`}
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-[#e7e5e4] pt-4 text-sm text-[#57534e]">
                    {cancelAt ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span>
                          Your Pro access ends on <strong className="text-[#1a1a1a]">{formatDate(cancelAt)}</strong>. You
                          won&apos;t be charged again.
                        </span>
                        <button type="button" onClick={handleResume} disabled={busy !== null} className={linkButton}>
                          {busy === "resume" ? "Resuming..." : "Resume subscription"}
                        </button>
                      </div>
                    ) : plannedInterval && plannedAt ? (
                      <span>
                        <strong className="text-[#1a1a1a]">{price.billed}.</strong> Switches to{" "}
                        {PRO_PRICES[plannedInterval].label.toLowerCase()} ({PRO_PRICES[plannedInterval].amount}/
                        {PRO_PRICES[plannedInterval].period}) on{" "}
                        <strong className="text-[#1a1a1a]">{formatDate(plannedAt)}</strong>.
                      </span>
                    ) : (
                      <span>
                        <strong className="text-[#1a1a1a]">{price.billed}.</strong>
                        {profile?.subscription_period_end && (
                          <>
                            {" "}
                            Next billing on <strong className="text-[#1a1a1a]">{formatDate(profile.subscription_period_end)}</strong>.
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <ul className="mt-4 space-y-1.5 text-sm text-[#57534e]">
                    {FREE_FEATURES.map((feature) => (
                      <li key={feature}>✓ {feature}</li>
                    ))}
                  </ul>
                  <div className="mt-5 border-t border-[#e7e5e4] pt-4">
                    <p className="text-sm font-medium text-[#1a1a1a]">Pro adds</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-[#57534e]">
                      {PRO_FEATURES.map((feature) => (
                        <li key={feature}>✓ {feature}</li>
                      ))}
                    </ul>
                    <p className="mt-3 text-sm text-[#78716c]">
                      From {PRO_PRICES.year.perMonth}/month on the yearly plan or {PRO_PRICES.month.amount}/month.
                    </p>
                    <Link href="/pricing" className={`mt-4 inline-block ${primaryButton}`}>
                      Upgrade to Pro
                    </Link>
                  </div>
                </>
              )}
            </section>

            {/* Payment information (no Stripe request: brand, last 4 digits and expiry are saved by the webhook) */}
            {isPro && (
              <section className={cardClass}>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-[#1a1a1a]">Payment information</p>
                  <button
                    type="button"
                    onClick={() => openPortal("payment_method_update", true)}
                    disabled={busy !== null}
                    className={linkButton}
                  >
                    Edit
                  </button>
                </div>
                <div className="mt-4 rounded-xl border border-[#e7e5e4] bg-[#fafaf9] px-5 py-6">
                  {profile?.card_brand === "link" ? (
                    // Link: Stripe's saved payment details, identified by email (no card digits)
                    <>
                      <p className="text-base font-medium text-[#1a1a1a]">Link</p>
                      <p className="mt-2 text-sm text-[#78716c]">
                        {profile.payment_email ? `Saved with Link · ${profile.payment_email}` : "Saved with Link"}
                      </p>
                    </>
                  ) : profile?.card_last4 ? (
                    <>
                      <p className="font-mono text-base tracking-widest text-[#1a1a1a]">
                        •••• •••• •••• {profile.card_last4}
                      </p>
                      <p className="mt-2 text-sm text-[#78716c]">
                        {CARD_BRANDS[profile.card_brand ?? ""] ?? profile.card_brand ?? "Card"}
                        {profile.card_exp && ` · Expires ${profile.card_exp}`}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-[#78716c]">Your card is stored securely by Stripe.</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openPortal(undefined, true)}
                  disabled={busy !== null}
                  className={`mt-4 ${linkButton}`}
                >
                  {busy === "portal" ? "Opening..." : "Invoices"}
                </button>
              </section>
            )}
          </div>

          {isPro && !cancelAt && (
            <div className="rounded-lg bg-[#f5f5f4] px-6 py-4 text-sm text-[#57534e]">
              Want to stop your Balaka subscription?{" "}
              <button type="button" onClick={handleCancel} disabled={busy !== null} className={linkButton}>
                {busy === "cancel" ? "Cancelling..." : "Click here to cancel"}
              </button>
              .
            </div>
          )}

          {/* Account */}
          <section className={cardClass}>
            <p className="text-sm font-medium text-[#1a1a1a]">Account</p>
            <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-[#78716c]">Email</p>
                <p className="mt-1 text-base text-[#1a1a1a]">{userEmail}</p>
              </div>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordOpen((open) => !open);
                    setPasswordState(null);
                  }}
                  className={linkButton}
                >
                  Change password
                </button>
                <button type="button" onClick={handleSignOut} className={linkButton}>
                  Sign out
                </button>
              </div>
            </div>

            {passwordOpen && (
              <form onSubmit={handleChangePassword} className="mt-5 max-w-[400px] space-y-3 border-t border-[#e7e5e4] pt-4">
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputClass}
                  placeholder="New password"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClass}
                  placeholder="Repeat new password"
                />
                {passwordState && (
                  <p className={`text-sm ${passwordState.type === "ok" ? "text-green-600" : "text-red-600"}`}>
                    {passwordState.text}
                  </p>
                )}
                <button type="submit" disabled={passwordSaving} className={primaryButton}>
                  {passwordSaving ? "Saving..." : "Save new password"}
                </button>
              </form>
            )}
          </section>

          {/* Frequently asked questions */}
          <section className="mt-4">
            <h2 className="mb-3 text-lg font-medium text-[#1a1a1a]">Frequently asked questions</h2>
            <div className="flex flex-col gap-2">
              {FAQ.map((item) => (
                <details key={item.q} className="group rounded-lg border border-[#e7e5e4] bg-white px-5 py-3">
                  <summary className="cursor-pointer list-none text-sm font-medium text-[#1a1a1a]">
                    <span className="flex items-center justify-between gap-4">
                      {item.q}
                      <svg
                        viewBox="0 0 20 20"
                        className="h-4 w-4 shrink-0 text-[#a8a29e] transition-transform group-open:rotate-180"
                        aria-hidden
                      >
                        <path d="M5 7.5 10 12.5 15 7.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </summary>
                  <p className="mt-2 text-sm leading-relaxed text-[#57534e]">{item.a}</p>
                </details>
              ))}
            </div>
          </section>

          {/* Delete account: an active subscription has to be cancelled first */}
          <section className="mt-4 border-t border-[#e7e5e4] pt-6">
            <h2 className="text-lg font-medium text-[#1a1a1a]">Delete account</h2>
            {isPro && !cancelAt ? (
              <p className="mt-2 text-sm text-[#57534e]">
                To delete your account, first cancel your Pro subscription with “Click here to cancel” above.
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm text-[#57534e]">
                  Permanently delete your account and everything in it.
                </p>
                {!deleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    className="mt-3 rounded border border-[#dc2626] px-4 py-2 text-sm font-medium text-[#dc2626] hover:bg-[#fef2f2]"
                  >
                    Delete account
                  </button>
                ) : (
                  <form onSubmit={handleDeleteAccount} className="mt-4 max-w-[480px] rounded-lg border border-[#fecaca] bg-[#fef2f2] p-5">
                    <p className="text-sm font-medium text-[#991b1b]">This can't be undone. We will delete:</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#7f1d1d]">
                      <li>your books, uploaded files and reading progress</li>
                      <li>your saved words and collections</li>
                      <li>your profile and sign-in</li>
                    </ul>
                    {isPro && cancelAt && (
                      <p className="mt-3 text-sm text-[#7f1d1d]">
                        Your Pro access until {formatDate(cancelAt)} ends now and is not refunded.
                      </p>
                    )}
                    <label className="mt-4 block text-sm text-[#7f1d1d]" htmlFor="delete-confirm">
                      Type <strong>DELETE</strong> to confirm
                    </label>
                    <input
                      id="delete-confirm"
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      autoComplete="off"
                      className={`mt-1 ${inputClass}`}
                    />
                    {deleteError && <p className="mt-2 text-sm text-red-600">{deleteError}</p>}
                    <div className="mt-4 flex items-center gap-4">
                      <button
                        type="submit"
                        disabled={deleteConfirm !== "DELETE" || deleting}
                        className="rounded bg-[#dc2626] px-4 py-2 text-sm font-medium text-white hover:bg-[#b91c1c] disabled:opacity-40"
                      >
                        {deleting ? "Deleting..." : "Delete my account permanently"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteOpen(false);
                          setDeleteConfirm("");
                          setDeleteError(null);
                        }}
                        className={linkButton}
                      >
                        Keep my account
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
