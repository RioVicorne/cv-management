import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const alertVariants = cva(
  "relative w-full rounded-xl border p-4 text-sm [&>svg~*]:pl-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg]:text-foreground",
  {
    variants: {
      variant: {
        default: "bg-background text-foreground border-border",
        destructive:
          "border-destructive/40 text-destructive dark:border-destructive [&>svg]:text-destructive bg-destructive/5",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Alert({
  className,
  class: rawClass,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants> & { class?: string }) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className, rawClass)}
      {...props}
    />
  )
}

function AlertTitle({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="alert-title"
      className={cn("mb-1 font-semibold leading-none tracking-tight", className, rawClass)}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="alert-description"
      className={cn("text-xs leading-relaxed text-muted-foreground", className, rawClass)}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription }
