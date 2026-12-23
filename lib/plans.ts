// One source of truth for plan prices and features: the pricing page and the account page use these.
// Keep the amounts equal to the Stripe prices (NEXT_PUBLIC_STRIPE_PRO_MONTHLY/YEARLY_PRICE_ID).
export const PRO_PRICES = {
  month: { label: "Monthly", amount: "$6.99", period: "month", perMonth: "$6.99", billed: "Billed once per month" },
  year: { label: "Yearly", amount: "$69.99", period: "year", perMonth: "$5.83", billed: "Billed once per year" },
} as const;

export type BillingInterval = keyof typeof PRO_PRICES; // "month" | "year", as Stripe names them

export const FREE_FEATURES = ["Read books from the library", "Save up to 100 words and phrases"];

export const PRO_FEATURES = [
  "Upload your own texts — .txt, .epub, or .pdf",
  "Simplified retelling of uploaded texts (save time, read easy)",
  "Up to 2,000,000 characters processed per month",
  "Unlimited saved words",
];
