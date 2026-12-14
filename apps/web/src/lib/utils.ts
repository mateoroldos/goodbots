import type { ClassValue } from "clsx";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names, letting a later Tailwind utility win over an earlier one. */
export const cn = (...inputs: ReadonlyArray<ClassValue>) => twMerge(clsx(inputs));

/** shadcn-svelte's props helpers: a `ref` for `bind:this`, and props without snippet children. */
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };

export type WithoutChildren<T> = Omit<T, "children">;

export type WithoutChild<T> = Omit<T, "child">;

export type WithoutChildrenOrChild<T> = Omit<T, "children" | "child">;
