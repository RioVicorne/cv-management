import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
        outline:
          "border border-border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-border/80 dark:bg-muted/20 dark:hover:bg-muted/50",
        secondary:
          "bg-secondary text-secondary-foreground shadow-xs hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground",
        destructive:
          "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-3.5 py-2 text-sm",
        xs: "h-6 gap-1 rounded-md px-2 text-xs",
        sm: "h-8 gap-1.5 rounded-md px-3 text-xs",
        lg: "h-10 gap-2 rounded-lg px-5 text-sm sm:text-base font-semibold",
        icon: "size-9 rounded-lg p-0",
        "icon-sm": "size-8 rounded-md p-0",
        "icon-xs": "size-6 rounded-md p-0",
        "icon-lg": "size-10 rounded-lg p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  href?: string
  target?: string
  rel?: string
  class?: string
}

const Button = React.forwardRef<any, ButtonProps>(
  (
    {
      className,
      class: rawClass,
      variant = "default",
      size = "default",
      asChild = false,
      href,
      ...props
    },
    ref
  ) => {
    // Xóa class thô truyền từ Astro để tránh thuộc tính trùng lặp <tag class="..." class="...">
    const finalClassName = cn(buttonVariants({ variant, size }), className, rawClass)

    if (href) {
      return (
        <a
          ref={ref}
          href={href}
          data-slot="button"
          data-variant={variant}
          data-size={size}
          className={finalClassName}
          {...(props as any)}
        />
      )
    }

    if (asChild) {
      return (
        <Slot.Root
          ref={ref}
          data-slot="button"
          data-variant={variant}
          data-size={size}
          className={finalClassName}
          {...props}
        />
      )
    }

    return (
      <button
        ref={ref}
        data-slot="button"
        data-variant={variant}
        data-size={size}
        className={finalClassName}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
