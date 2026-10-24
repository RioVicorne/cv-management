import { useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { displayName } from '@/lib/utils';
import { FileTextIcon, LogOutIcon, ChevronDownIcon, WalletIcon } from 'lucide-react';

interface UserNavProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

export default function UserNav({ user }: UserNavProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Hover-open only applies to devices with a real pointer; click/keyboard opens stay sticky.
  const hoverOpened = useRef(false);
  const hoverCloseTimer = useRef<number | undefined>(undefined);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const cancelHoverClose = () => window.clearTimeout(hoverCloseTimer.current);
  const openOnHover = () => {
    if (!window.matchMedia('(hover: hover)').matches) return;
    cancelHoverClose();
    hoverOpened.current = true;
    setMenuOpen(true);
  };
  const scheduleHoverClose = () => {
    cancelHoverClose();
    hoverCloseTimer.current = window.setTimeout(() => {
      if (hoverOpened.current) setMenuOpen(false);
    }, 200);
  };

  useEffect(() => cancelHoverClose, []);

  const name = displayName(user.name, user.email);
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  return (
    <>
      <DropdownMenu
        modal={false}
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (!next) {
            hoverOpened.current = false;
            cancelHoverClose();
          }
        }}
      >
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          variant="outline"
          aria-label={`Tài khoản ${user.email}`}
          className="group h-10 max-w-60 gap-2 rounded-lg border-border/70 bg-background px-2 hover:bg-muted"
          onPointerDown={(e) => {
            // Hover-only menu: swallow Radix's open-on-pointerdown so click/tap toggles nothing.
            // Keyboard open (Enter/ArrowDown) still works for a11y.
            e.preventDefault();
          }}
          onMouseEnter={openOnHover}
          onMouseLeave={scheduleHoverClose}
        >
          <Avatar className="size-8 shrink-0 ring-1 ring-border/80">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" />}
            <AvatarFallback className="bg-muted text-foreground border border-border text-[11px] font-bold">{initials || 'U'}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col text-left leading-tight">
            <span className="max-w-32 truncate text-xs font-semibold">{name}</span>
            <span className="max-w-36 truncate font-mono text-[10px] font-normal text-muted-foreground">{user.email}</span>
          </span>
          <ChevronDownIcon className="size-3 text-muted-foreground transition-transform duration-200 group-hover:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-56 p-1.5"
        align="end"
        sideOffset={6}
        onMouseEnter={cancelHoverClose}
        onMouseLeave={scheduleHoverClose}
        onPointerDownOutside={(event) => {
          // Hover-only menu: a pointerdown on the trigger must not dismiss the content either —
          // Radix's DismissableLayer closes on any outside pointerdown unless prevented here.
          if (triggerRef.current?.contains(event.detail.originalEvent.target as Node)) {
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuLabel className="font-normal px-2.5 py-2">
          <div className="flex flex-col space-y-0.5">
            <p className="truncate text-sm font-semibold text-foreground">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup className="space-y-0.5">
          <DropdownMenuItem asChild>
            <a href="/wallet" className="flex w-full cursor-pointer items-center gap-2.5">
              <WalletIcon className="size-4 opacity-75" />
              <span>Ví hồ sơ</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/profiles" className="flex w-full cursor-pointer items-center gap-2.5">
              <FileTextIcon className="size-4 opacity-75" />
              <span>CV đã lưu</span>
            </a>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => setLogoutOpen(true)}
          className="cursor-pointer gap-2.5"
        >
          <LogOutIcon className="size-4" />
          <span>Đăng xuất</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
      </DropdownMenu>
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
