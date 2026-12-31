import { InputHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const Checkbox = ({ className, type = "checkbox", ...props }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={cn("h-4 w-4 rounded border border-input accent-primary", className)} type={type} {...props} />
);
