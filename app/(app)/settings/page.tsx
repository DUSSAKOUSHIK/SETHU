import { redirect } from "next/navigation";
import { currentParent } from "@/lib/auth";
import { voiceFor } from "@/lib/stt/consent";
import { SettingsForm } from "@/components/app/SettingsForm";

export default async function SettingsPage() {
  const parent = await currentParent();
  if (!parent) redirect("/login");
  const voice = await voiceFor(parent.id);
  return (
    <SettingsForm
      voice={voice}
      initial={{ lang: parent.preferredLang, area: parent.area ?? "", lat: parent.lat, lng: parent.lng }}
      email={parent.email}
    />
  );
}
