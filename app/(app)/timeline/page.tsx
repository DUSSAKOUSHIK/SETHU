import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { currentParent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dateLocale, translator } from "@/lib/i18n";
import { loadTimeline } from "@/lib/timeline/load";
import { formatDay, isValidISODate, ZONE } from "@/lib/track/dates";
import { Card, PageHeader } from "@/components/ui";
import { DeleteLog } from "@/components/timeline/DeleteLog";

const hm = (iso: string | null) => (iso ? DateTime.fromISO(iso).setZone(ZONE).toFormat("HH:mm") : "?");
const link = "inline-flex min-h-11 items-center rounded-xl border border-teal px-4 font-bold text-teal hover:bg-teal-soft";

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ child?: string; before?: string }> }) {
  const parent = await currentParent();
  if (!parent) redirect("/login");
  const params = await searchParams;
  const children = await prisma.child.findMany({
    where: { parentId: parent.id },
    select: { id: true, firstName: true, nickname: true },
    orderBy: { createdAt: "asc" },
  });
  // Only ever one of this parent's own children, whatever the URL says.
  const child = children.find((c) => c.id === params.child) ?? children[0];
  if (!child) redirect("/onboarding/child");
  const before = params.before && isValidISODate(params.before) ? params.before : undefined;
  const { days, nextBefore } = await loadTimeline(child.id, before);
  const lang = parent.preferredLang;
  const t = translator(lang);
  const href = (q: Record<string, string>) => `/timeline?${new URLSearchParams({ child: child.id, ...q })}`;

  return (
    <>
      <PageHeader title={t("timeline.title")} subtitle={t("timeline.subtitle")} />
      {children.length > 1 ? (
        <nav className="mb-4 flex flex-wrap gap-2">
          {children.map((c) => (
            <Link key={c.id} href={`/timeline?child=${c.id}`} aria-current={c.id === child.id ? "page" : undefined} className={link}>
              {c.nickname || c.firstName}
            </Link>
          ))}
        </nav>
      ) : null}
      {days.length === 0 ? (
        <Card>
          <h2 className="text-lg font-extrabold">{t("timeline.empty")}</h2>
          <p className="mt-2 text-muted">{t("timeline.emptyHint")}</p>
        </Card>
      ) : null}
      <div className="space-y-4">
        {days.map((day) => (
          <Card key={day.date}>
            <h2 className="mb-3 text-lg font-extrabold">
              {formatDay(day.date, dateLocale[lang], { weekday: "long", day: "numeric", month: "long" })}
            </h2>
            <ul className="space-y-3">
              {day.logs.map((l) => (
                <li key={l.id} className="rounded-xl bg-paper p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 font-semibold">{l.caption}</p>
                    <DeleteLog id={l.id} label={t("timeline.delete")} confirmLabel={t("timeline.confirmDelete")} cancelLabel={t("common.cancel")} />
                  </div>
                  <p className="text-sm text-muted">
                    {[
                      l.sleepStart || l.sleepEnd ? `${t("chat.sleep")}: ${hm(l.sleepStart)} → ${hm(l.sleepEnd)}` : null,
                      l.meals !== null ? `${t("chat.meals")}: ${l.meals}` : null,
                      l.mood ? `${t("chat.mood")}: ${l.mood}` : null,
                      l.activities.length ? l.activities.join(", ") : null,
                      l.voice ? t("timeline.voiceNote") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
            {day.entries.length ? (
              <div className="mt-3">
                <h3 className="text-sm font-bold text-muted">{t("timeline.entries")}</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {day.entries.map((e) => (
                    <li key={e.id}>
                      {e.isNewSkill ? "⭐ " : ""}
                      {e.behaviour}
                      {e.count > 1 ? ` ×${e.count}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {before ? <Link href={href({})} className={link}>{t("timeline.latest")}</Link> : null}
        {nextBefore ? <Link href={href({ before: nextBefore })} className={link}>{t("timeline.older")}</Link> : null}
      </div>
    </>
  );
}
