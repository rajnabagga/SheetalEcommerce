import type { ButtonHTMLAttributes } from "react";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ className, ...props }: ButtonProps) {
  const classes = [
    "inline-flex min-h-10 items-center justify-center rounded-md px-4 py-2",
    "bg-slate-900 text-sm font-medium text-white transition-colors",
    "hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2",
    "focus-visible:outline-slate-700 disabled:pointer-events-none disabled:opacity-50",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <button className={classes} {...props} />;
}
