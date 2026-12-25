"use client";

import {
  Files,
  LogOut,
  MessageSquareText,
  Settings,
  Trash2,
  Waypoints,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { DeleteAccountDialog } from "@/components/auth/delete-account-dialog";
import { Logo } from "@/components/brand/logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isLocalAuth, useAuthActions, useAuthUser } from "@/lib/auth/client";
import { gsap, useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/dashboard", label: "Documents", icon: Files },
  { href: "/chat", label: "Ask", icon: MessageSquareText },
  { href: "/graph", label: "Graph", icon: Waypoints },
];

// Where the current page was marked, kept while going from page to page
let lastMark: { left: number; width: number } | undefined;

export function Header() {
  const { user, isLoaded } = useAuthUser();
  const { signOut, openUserProfile } = useAuthActions();
  const pathname = usePathname();
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const markRef = useRef<HTMLSpanElement>(null);
  const email = user?.emailAddresses[0]?.emailAddress;

  useMotion(() => {
    const mark = markRef.current;
    if (!mark) return;
    const { left, width } = mark.getBoundingClientRect();
    if (lastMark && lastMark.left !== left) {
      gsap.from(mark, {
        x: lastMark.left - left,
        width: lastMark.width,
        duration: 0.45,
        ease: "power3.out",
      });
    }
    lastMark = { left, width };
  }, [pathname]);

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-border bg-card">
      <div className="mx-auto flex h-full max-w-screen-2xl items-center gap-2 px-3 sm:gap-8 sm:px-6">
        <Link href="/" aria-label="Documind" className="flex rounded-md">
          <Logo className="max-sm:gap-0 max-sm:text-[0px]" />
        </Link>

        <nav className="flex h-full items-center gap-1">
          {LINKS.map(({ href, label, icon: Icon }) => {
            const current = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative isolate flex h-10 items-center gap-2 rounded-lg px-2 font-semibold transition-colors max-[360px]:px-1.5 max-[360px]:text-[0.9375rem] sm:px-3",
                  current
                    ? "text-white"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {current && (
                  <span
                    ref={markRef}
                    className="absolute left-0 top-0 -z-10 h-full w-full rounded-lg bg-foreground"
                  />
                )}
                <Icon aria-hidden="true" className="size-4 max-sm:hidden" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {isLoaded && user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  aria-label="Your account"
                >
                  <Avatar className="size-8">
                    <AvatarImage src={user.imageUrl ?? undefined} alt="" />
                    <AvatarFallback>
                      {(user.firstName || email || "U").charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60" align="end">
                <DropdownMenuLabel className="font-normal">
                  <p className="font-semibold">
                    {user.firstName} {user.lastName}
                  </p>
                  <p className="truncate text-muted-foreground">{email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {!isLocalAuth && (
                  <DropdownMenuItem onClick={() => openUserProfile()}>
                    <Settings className="mr-2.5 size-4" />
                    Manage account
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => signOut()}>
                  <LogOut className="mr-2.5 size-4" />
                  Sign out
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:bg-destructive-tint focus:text-destructive"
                  onClick={() => setDeleteAccountOpen(true)}
                >
                  <Trash2 className="mr-2.5 size-4" />
                  Delete account
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {isLoaded && !user && (
            <Button size="sm" asChild>
              <Link href="/sign-in">Sign in</Link>
            </Button>
          )}
        </div>
      </div>
      <DeleteAccountDialog
        open={deleteAccountOpen}
        onOpenChange={setDeleteAccountOpen}
      />
    </header>
  );
}
