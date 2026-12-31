import { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

type ButtonProps =
  | (ButtonHTMLAttributes<HTMLButtonElement> & { as?: "button"; variant?: "default" | "secondary" })
  | (AnchorHTMLAttributes<HTMLAnchorElement> & { as: "a"; variant?: "default" | "secondary" });

export function Button({ className, variant = "default", as = "button", ...props }: ButtonProps) {
  const classes = cn(
    "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm",
    variant === "secondary" ? "bg-secondary text-secondary-foreground" : "bg-primary text-primary-foreground",
    className,
  );
  return as === "a" ? (
    <a className={classes} {...(props as AnchorHTMLAttributes<HTMLAnchorElement>)} />
  ) : (
    <button className={classes} {...(props as ButtonHTMLAttributes<HTMLButtonElement>)} />
  );
}
