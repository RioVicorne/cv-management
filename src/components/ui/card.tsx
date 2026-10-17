import * as React from "react"
import { cn } from "@/lib/utils"

function Card({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card"
      className={cn(
        "rounded-2xl border border-border/80 bg-card text-card-foreground shadow-xs transition-colors",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

function CardHeader({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col space-y-1.5 p-5 sm:p-6", className, rawClass)}
      {...props}
    />
  )
}

function CardTitle({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-bold leading-none tracking-tight text-foreground",
        className,
        rawClass
      )}
      {...props}
    />
  )
}

function CardDescription({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-xs sm:text-sm text-muted-foreground leading-relaxed", className, rawClass)}
      {...props}
    />
  )
}

function CardContent({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card-content"
      className={cn("p-5 pt-0 sm:p-6 sm:pt-0", className, rawClass)}
      {...props}
    />
  )
}

function CardFooter({
  className,
  class: rawClass,
  ...props
}: React.ComponentProps<"div"> & { class?: string }) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center p-5 pt-0 sm:p-6 sm:pt-0", className, rawClass)}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardDescription,
  CardContent,
}
