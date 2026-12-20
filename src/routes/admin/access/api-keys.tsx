import { createFileRoute } from "@tanstack/react-router";
import { API_KEY_CREATE_ACTION } from "@/features/api-keys/create-action";
import { ApiKeySettingsSection } from "@/features/api-keys/components/api-key-settings-section";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/access/api-keys")({
  ssr: false,
  staticData: { primaryAction: API_KEY_CREATE_ACTION },
  loader: () => ({ title: m.settings_nav_api_keys() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: ApiKeySettingsSection,
});
