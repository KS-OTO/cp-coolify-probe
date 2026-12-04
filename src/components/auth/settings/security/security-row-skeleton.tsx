"use client";

import { Item, ItemContent, ItemMedia } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Placeholder row shared by the security lists (active sessions, linked
 * accounts) while their first page is loading.
 *
 * @returns A skeleton `Item` matching the list row layout
 */
export function SecurityRowSkeleton() {
  return (
    <Item>
      <ItemMedia>
        <Skeleton className="size-10 rounded-md" />
      </ItemMedia>
      <ItemContent>
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-3 w-32" />
      </ItemContent>
    </Item>
  );
}
