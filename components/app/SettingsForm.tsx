"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { translator } from "@/lib/i18n";
import type { Lang } from "@/lib/validation/auth";
import { Alert, Button, Card, Input, Label, PageHeader } from "@/components/ui";
import { LanguageSelect } from "@/components/auth/shared";

interface Initial {
  lang: Lang;
  area: string;
  lat: number | null;
  lng: number | null;
}

async function putMe(body: Record<string, unknown>) {
  return fetch("/api/me", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function SettingsForm({ initial, email, voice }: { initial: Initial; email: string; voice: { consented: boolean } | null }) {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>(initial.lang);
  const [area, setArea] = useState(initial.area);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    initial.lat !== null && initial.lng !== null ? { lat: initial.lat, lng: initial.lng } : null,
  );
  const [status, setStatus] = useState<{ tone: "teal" | "warm"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const t = translator(lang);

  async function withdrawVoice() {
    const res = await fetch("/api/me/voice-consent", { method: "DELETE" });
    if (res.ok) router.refresh();
    else setStatus({ tone: "warm", text: t("auth.error.generic") });
  }

  async function saveProfile() {
    setBusy(true);
    setStatus(null);
    const res = await putMe({ preferredLang: lang, area: area.trim() || null });
    setBusy(false);
    if (res.ok) {
      setStatus({ tone: "teal", text: t("common.saved") });
      router.refresh();
    } else {
      setStatus({ tone: "warm", text: t("auth.error.generic") });
    }
  }

  function requestLocation() {
    setStatus(null);
    if (!("geolocation" in navigator)) {
      setStatus({ tone: "warm", text: t("settings.locationDenied") });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        // Round to ~100 m: enough for "near me", less precise than a home address.
        const next = { lat: Number(pos.coords.latitude.toFixed(3)), lng: Number(pos.coords.longitude.toFixed(3)) };
        const res = await putMe(next);
        if (res.ok) {
          setCoords(next);
          setStatus({ tone: "teal", text: t("settings.locationSaved") });
        } else {
          setStatus({ tone: "warm", text: t("auth.error.generic") });
        }
      },
      () => setStatus({ tone: "warm", text: t("settings.locationDenied") }),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  async function clearLocation() {
    const res = await putMe({ lat: null, lng: null });
    if (res.ok) setCoords(null);
  }

  async function deleteAccount() {
    setBusy(true);
    const res = await fetch("/api/me", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    });
    setBusy(false);
    if (res.ok) {
      router.replace("/signup");
      router.refresh();
    } else {
      setStatus({ tone: "warm", text: t("auth.error.generic") });
    }
  }

  return (
    <>
      <PageHeader title={t("settings.title")} subtitle={email} />
      <div className="space-y-6">
        {status ? <Alert tone={status.tone}>{status.text}</Alert> : null}

        <Card>
          <h2 className="mb-4 text-lg font-extrabold">{t("settings.profile")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <LanguageSelect id="language" lang={lang} onChange={setLang} />
            <div>
              <Label htmlFor="area">{t("settings.area")}</Label>
              <Input id="area" value={area} maxLength={120} placeholder={t("settings.areaPlaceholder")} onChange={(e) => setArea(e.target.value)} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button onClick={saveProfile} disabled={busy}>
              {busy ? t("common.saving") : t("common.save")}
            </Button>
            <Button variant="secondary" onClick={requestLocation}>
              {t("settings.useLocation")}
            </Button>
            {coords ? (
              <>
                <span className="text-sm text-muted">
                  {coords.lat}, {coords.lng}
                </span>
                <Button variant="ghost" onClick={clearLocation}>
                  {t("settings.clearLocation")}
                </Button>
              </>
            ) : null}
          </div>
        </Card>

        {voice ? (
          <Card>
            <h2 className="text-lg font-extrabold">{t("voice.consentTitle")}</h2>
            <p className="mt-2 text-muted">{t("voice.consentBody")}</p>
            <p className="mt-3 font-bold">{voice.consented ? t("voice.on") : t("voice.off")}</p>
            {voice.consented ? (
              <Button variant="secondary" className="mt-3" onClick={withdrawVoice}>{t("voice.withdraw")}</Button>
            ) : null}
          </Card>
        ) : null}

        <Card className="border-warm-ink/30">
          <h2 className="text-lg font-extrabold text-warm-ink">{t("settings.delete.title")}</h2>
          <p className="mt-2 text-muted">{t("settings.delete.body")}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {confirmDelete ? (
              <>
                <Button variant="danger" onClick={deleteAccount} disabled={busy}>
                  {t("settings.delete.confirm")}
                </Button>
                <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                  {t("common.cancel")}
                </Button>
              </>
            ) : (
              <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
                {t("settings.delete.button")}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
