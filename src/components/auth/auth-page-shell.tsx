import type { ReactNode } from "react";
import Link from "next/link";
import { BRAND_NAME, BRAND_TAGLINE } from "@wenyousite/foundation/brand";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { BrandTitleMark } from "@/components/ui/brand-title-mark";

interface AuthPageShellProps {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** 同一列内完成输入、提交和换页，保留原生表单与链接语义。 */
export function AuthPageShell({ title, children, footer }: AuthPageShellProps) {
  return (
    <div
      data-slot="auth-page"
      className="mx-auto grid w-full max-w-md items-center px-3 py-6 sm:px-4 md:min-h-svh md:py-16"
    >
      <Card className="min-w-0 [--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(8)]">
        <CardHeader className="justify-items-center gap-2">
          <Link
            href="/"
            aria-label={`${BRAND_NAME}首页`}
            title={BRAND_TAGLINE}
            className="inline-flex items-center justify-center rounded-[var(--radius-control)] transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring active:bg-accent"
          >
            <BrandTitleMark size={48} priority />
          </Link>
          <h1 className="text-center text-2xl font-semibold text-foreground">{title}</h1>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-3">
          {children}
          {footer}
        </CardContent>
      </Card>
    </div>
  );
}
