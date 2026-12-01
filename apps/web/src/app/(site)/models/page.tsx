import { PageHead } from "@/components/site/page-head";
import { ModelsSection } from "@/components/site/sections";

export const metadata = { title: "Models" };

export default function ModelsPage() {
  return (
    <>
      <PageHead label="Catalog" lines={["Every model,", "one key"]}>
        Prices are versioned: a price change never rewrites a call already billed.
      </PageHead>
      <ModelsSection full />
    </>
  );
}
