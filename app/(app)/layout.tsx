import { Suspense } from "react";
import { redirect } from "next/navigation";
import { currentParent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { translator } from "@/lib/i18n";
import { voiceFor } from "@/lib/stt/consent";
import { NavLinks } from "@/components/app/NavLinks";
import { LogoutButton } from "@/components/app/LogoutButton";
import { MannoLauncher } from "@/components/chat/MannoLauncher";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const parent = await currentParent();
  if (!parent) redirect("/login");
  const childOptions = await prisma.child.findMany({
    where: { parentId: parent.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, firstName: true, nickname: true },
  });
  const firstChild = childOptions[0];
  if (!firstChild) redirect("/onboarding/child");

  const voice = await voiceFor(parent.id);
  const t = translator(parent.preferredLang);
  // Order is fixed by the spec: Track sheet → CDC sessions → Chat with Manno, then Timeline and Settings.
  const primary = [
    { href: "/track", label: t("nav.track") },
    { href: "/sessions", label: t("nav.sessions") },
    { href: "/chat", label: t("nav.chat") },
  ];
  const secondary = [
    { href: "/timeline", label: t("nav.timeline") },
    { href: "/settings", label: t("nav.settings") },
    ...(parent.role === "admin" ? [{ href: "/admin", label: t("nav.admin") }] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-line bg-card px-4 py-4 md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:border-r md:border-b-0 md:py-6">
        <div className="mb-4 flex items-center justify-between gap-3 md:mb-6 md:block">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-teal font-extrabold text-white">
              S
            </span>
            <span className="text-xl font-extrabold">Sethu</span>
          </div>
          <p className="truncate rounded-full bg-paper px-3 py-1 text-sm font-bold text-muted md:mt-4 md:inline-block">
            {firstChild.nickname || firstChild.firstName}
          </p>
        </div>
        <nav aria-label={t("nav.menu")}>
          <NavLinks primary={primary} secondary={secondary} />
        </nav>
        <div className="mt-2 md:mt-4">
          <LogoutButton label={t("nav.logout")} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-10">
        <div className="mx-auto max-w-5xl">
          {children}
          {/* Floating Manno panel: renders only on /track and /sessions. */}
          <Suspense fallback={null}>
            <MannoLauncher
              lang={parent.preferredLang}
              childOptions={childOptions}
              parentArea={parent.area}
              hasLocation={parent.lat !== null && parent.lng !== null}
              voice={voice}
            />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
