import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * The frame every signed-out page sits in: login, signup, forgot, reset, verify.
 *
 * A centred card on a quiet ground — the shadcn sign-in pattern. The form is
 * the page; a second decorative panel would only repeat it.
 */
export function AuthShell({
  children,
  pitch,
}: {
  children: React.ReactNode;
  /** One line under the wordmark. Defaults to the product's. */
  pitch?: string;
}) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-muted">
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
        <div className="mb-6 flex w-full max-w-[400px] flex-col items-center text-center">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-[17px] font-bold text-primary-foreground"
          >
            ◆
          </div>
          <div className="mt-3 text-[15px] font-semibold text-foreground">Ads + CRM</div>
          <p className="mt-1 max-w-[36ch] text-[13px] leading-relaxed text-muted-foreground">
            {pitch ?? "Ad spend and pipeline, on the same page."}
          </p>
        </div>
        <Card className="w-full max-w-[400px] border-input bg-card shadow-sm">
          <CardContent>{children}</CardContent>
        </Card>
        <p className="mt-6 text-[12px] text-muted-foreground">
          <Link href="/about" className="hover:text-foreground hover:underline">
            About
          </Link>
          {" · "}
          <Link href="/legal/privacy" className="hover:text-foreground hover:underline">
            Privacy
          </Link>
          {" · "}
          <Link href="/legal/terms" className="hover:text-foreground hover:underline">
            Terms
          </Link>
        </p>
      </main>
    </div>
  );
}

/** The heading pair every auth page opens with, so the type ramp stays put. */
export function AuthHeading({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <>
      <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
        {title}
      </h1>
      {children && (
        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{children}</p>
      )}
    </>
  );
}

/** A labelled input. The label is the eyebrow; the input is the shadcn field. */
export function AuthField({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Label className="mt-4 block">
      <span className="eyebrow">{label}</span>
      <Input {...input} className="mt-1.5" />
      {hint && (
        <span className="mt-1.5 block text-[11px] font-normal text-muted-foreground">{hint}</span>
      )}
    </Label>
  );
}

/** The inline form error. Red type on the page, not a badge — it isn't a status. */
export function AuthError({ children }: { children: React.ReactNode }) {
  return (
    <Alert variant="destructive" className="mt-3">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
