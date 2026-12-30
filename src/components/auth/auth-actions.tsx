import Link from "next/link";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { buttonVariants } from "@/components/ui/button";
import { buildAuthHref } from "@/lib/login-redirect";
import { cn } from "@/lib/utils";

export const authActionClass = "h-auto min-h-12 w-full whitespace-normal px-3 py-2 text-base";
export const authSecondaryClass = cn(authActionClass, "border-brand-strong/35 text-brand-strong hover:bg-accent/55 active:bg-accent");
export const authCompactClass = "h-auto min-h-11 shrink whitespace-normal border-border bg-muted/75 px-3 py-1.5 text-brand-strong hover:bg-accent/65 active:bg-accent";

export function AuthSwitch({ register = false, next }: { register?: boolean; next: string }) {
  return (
    <Link
      href={buildAuthHref(register ? "/register" : "/login", next)}
      className={cn(buttonVariants({ variant: "outline" }), authSecondaryClass)}
    >
      {register ? (
        <>注册账号<WenyouIcon id="navigation.next" className="size-4" /></>
      ) : (
        <><WenyouIcon id="navigation.previous" className="size-4" />返回登录</>
      )}
    </Link>
  );
}
