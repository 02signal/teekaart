import { organizationId } from "./organization";

// Teekaart.ee WebSite-sõlm; väljaandja on ühine Organization.
export const websiteId = "https://teekaart.ee/#website";

export const websiteNode = {
  "@type": "WebSite",
  "@id": websiteId,
  name: "Teekaart.ee",
  url: "https://teekaart.ee/",
  inLanguage: "et",
  publisher: { "@id": organizationId }
};
