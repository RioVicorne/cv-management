import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

function Empty({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="empty"
      className={cn(
        "flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-4 rounded-xl border-dashed p-6 text-center text-balance",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

function EmptyHeader({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="empty-header"
      className={cn("flex max-w-sm flex-col items-center gap-2", className, rawClass)}
      {...props}
    />
  )
}

const emptyMediaVariants = cva(
  "mb-2 flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        icon: "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function EmptyMedia({
  className,
  class: rawClass,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyMediaVariants> & { class?: string }) {
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      className={cn(emptyMediaVariants({ variant, className }), rawClass)}
      {...props}
    />
  )
}

function EmptyTitle({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="empty-title"
      className={cn(
        "font-heading text-sm font-medium tracking-tight",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

function EmptyDescription({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"p"> & { class?: string }) {
  return (
    <div
      data-slot="empty-description"
      className={cn(
        "text-sm/relaxed text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

function EmptyContent({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="empty-content"
      className={cn(
        "flex w-full max-w-sm min-w-0 flex-col items-center gap-2.5 text-sm text-balance",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

export {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
}
