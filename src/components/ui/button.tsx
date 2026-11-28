import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius)] px-3.5 py-[9px] text-[13px] leading-tight font-medium whitespace-nowrap transition-[filter,box-shadow,transform,background-color] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default:
          "bg-[image:var(--g-primary)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),var(--shadow-violet)] hover:brightness-[1.05] active:translate-y-px active:brightness-[0.97]",
        outline:
          "border border-[var(--border-strong)] bg-card text-[var(--text-secondary)] hover:bg-muted",
        ghost: "text-[var(--text-secondary)] hover:bg-muted",
        destructive: "bg-destructive text-white hover:brightness-95",
        link: "h-auto px-0 py-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "",
        sm: "px-2.5 py-1.5 text-[12px]",
        lg: "px-4 py-2.5",
        icon: "size-9 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
