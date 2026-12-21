import { Link, useRouterState } from "@tanstack/react-router";
import {
  IconBrandSafari,
  IconBookmarks,
  IconBookmarksFilled,
  IconDiscFilled,
  IconHome,
  IconHomeFilled,
  IconSearch,
  IconSearchFilled,
  IconSettings,
  IconVinyl,
} from "@tabler/icons-react";
import { IconBrandSafariFilled } from "@/components/shared/filled-icons";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { IS_BETA_PLATFORM, IS_WEB, WEB_AUDIO } from "@/lib/platform";
import { openSettings } from "@/lib/store/settings-dialog";

const NAV_ITEMS = [
  { to: "/", label: "Inicio", icon: IconHome, iconOn: IconHomeFilled },
  {
    to: "/explore",
    label: "Explorar",
    icon: IconBrandSafari,
    iconOn: IconBrandSafariFilled,
  },
  {
    to: "/search",
    label: "Buscar",
    icon: IconSearch,
    iconOn: IconSearchFilled,
  },
  {
    to: "/library",
    label: "Biblioteca",
    icon: IconBookmarks,
    iconOn: IconBookmarksFilled,
  },
  {
    to: "/dj",
    label: "Mini DJ",
    icon: IconVinyl,
    iconOn: IconDiscFilled,
  },
] as const;

/** El modo DJ necesita el motor de audio local: no existe en la versión web. */
const VISIBLE_NAV = IS_WEB && !WEB_AUDIO ? NAV_ITEMS.filter((i) => i.to !== "/dj") : NAV_ITEMS;

export function AppSidebar() {
  const { location } = useRouterState();

  return (
    <Sidebar
      variant="floating"
      collapsible="icon"
      className="px-2 pb-2 pt-0 duration-300 ease-out [&>[data-slot=sidebar-inner]]:rounded-[12px] [&>[data-slot=sidebar-inner]]:border [&>[data-slot=sidebar-inner]]:border-w110 [&>[data-slot=sidebar-inner]]:bg-glass1 [&>[data-slot=sidebar-inner]]:shadow-[0_6px_18px_-14px_var(--k550)] [&>[data-slot=sidebar-inner]]:backdrop-blur-[24px]"
    >
      <SidebarHeader className="flex-row items-center gap-[9px] overflow-hidden px-4 pb-2 pt-4 group-data-[collapsible=icon]:ps-3.5 group-data-[collapsible=icon]:pe-2">
        <img
          src="/nivu-logo.svg"
          alt="NIVU Music"
          className="size-7 shrink-0 rounded-full"
        />
        <span
          data-sidebar-label
          className="shrink-0 text-[17px] font-semibold leading-none tracking-[-0.015em] text-t1"
        >
          NIVU Music
        </span>
        {IS_BETA_PLATFORM && (
          <span
            data-sidebar-label
            title="Esta versión para tu sistema está en fase beta. Informa de cualquier problema desde ⋯ → Informar de un problema."
            className="shrink-0 rounded-[4px] border border-border/60 bg-muted/40 px-1 pb-px pt-0.5 text-[10px] font-semibold uppercase leading-none tracking-wider text-muted-foreground"
          >
            Beta
          </span>
        )}
      </SidebarHeader>

      <SidebarContent className="gap-0 overflow-hidden">
        <SidebarGroup className="shrink-0 py-1 group-data-[collapsible=icon]:mt-1">
          <SidebarGroupLabel>Explorar</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {VISIBLE_NAV.map(({ to, label, icon, iconOn }) => {
                const active = location.pathname === to;
                const Icon = active ? iconOn : icon;
                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={label}
                    >
                      <Link to={to}>
                        <Icon />
                        <span>{label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2 border-t border-transparent pt-3 group-data-[collapsible=icon]:px-2.5 group-data-[collapsible=icon]:pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Ajustes"
              onClick={() => openSettings()}
            >
              <IconSettings />
              <span>Ajustes</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
