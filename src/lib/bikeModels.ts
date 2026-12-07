/**
 * Maps cycle products (`type === "bike"`) to their `.glb` 3D models in `public/models/`.
 * Non-bike products (components, apparel, accessories) always return null.
 */

const BIKE_MODEL_SLUGS = new Set([
  "argon-18-sum-red-gloss",
  "avanti-giro-f2-blue",
  "cannondale-caad-optimo-4-electric-blue",
  "cannondale-supersix-evo-3-black",
  "cannondale-synapse-carbon-5-phoenix-yellow",
  "marin-rift-zone-1-2023-orange-blue",
  "marin-sky-trail-27-5-red-charcoal",
  "merida-reacto-4000-mineral-gold",
  "merida-scultura-4000-heritage-red-grey",
  "polygon-path-3-2026-green",
  "trek-domane-al-2-gen-4-fury-red",
  "trek-domane-al-5-gen-4-litchen-green",
  "trek-dual-sport-3-gen-5-pennyflake",
  "trek-emonda-alr-5-prismatic-black-prismatic-fade",
  "trek-emonda-sl-5-solid-charcoal",
  "trek-fx-3-gen-4-lunar-silver",
  "trek-madone-sl-6-gen-8-gloss-fury-red-matte-deep-smoke",
  "trek-marlin-4-gen-3-purple-flip-black-fade",
  "trek-marlin-4-gen-3",
  "trek-marlin-5-gen-3-fury-red",
  "trek-speed-concept-slr-7-emerald-iris-trek-black",
  "wilier-gtr-team-ultegra-disc-red-grey",
]);

const BIKE_MODEL_SLUG_ALIASES: Record<string, string> = {
  "argon-18-sum": "argon-18-sum-red-gloss",
};

const BIKE_MODEL_BY_ID: Record<string, string> = {
  "4313cfca-2b36-4cf6-98b0-2aefa53a0db4": "argon-18-sum-red-gloss",
  "f2d689f7-963d-4f53-b41d-ad79941ad9a8": "avanti-giro-f2-blue",
  "ec2f4568-feff-4c94-af4e-c31b28ec0587": "cannondale-caad-optimo-4-electric-blue",
  "476f5f63-6bd2-4d79-8624-8e8f86eba933": "cannondale-supersix-evo-3-black",
  "a90d3670-426a-434f-aaee-cb7ec8f26de0": "cannondale-synapse-carbon-5-phoenix-yellow",
  "53067733-8a29-4ae8-bb07-a416852c6ff2": "marin-rift-zone-1-2023-orange-blue",
  "1f71a3aa-fc39-4468-9c6b-63cf7c49b5c9": "marin-sky-trail-27-5-red-charcoal",
  "349201cb-a1a8-4822-a61a-722121a8d53f": "merida-reacto-4000-mineral-gold",
  "411740a8-888d-47e9-bab4-c65c2738b58f": "merida-scultura-4000-heritage-red-grey",
  "b46e6122-3928-416d-8680-77f1ddbc287b": "polygon-path-3-2026-green",
  "e0ef9f0b-72b3-4e5c-9b1a-405a38d9efa5": "trek-domane-al-2-gen-4-fury-red",
  "ecfcb98d-c48c-4a7e-8b13-5da4bd877bf0": "trek-domane-al-5-gen-4-litchen-green",
  "419c5a4b-ad83-43b2-875f-ac235599cca7": "trek-dual-sport-3-gen-5-pennyflake",
  "8fdb460d-f61f-4bab-96cb-31b65c212ee2": "trek-emonda-alr-5-prismatic-black-prismatic-fade",
  "86deecd3-0938-4069-8b5b-8d921b96d292": "trek-emonda-sl-5-solid-charcoal",
  "167442dc-7c63-46e2-862d-8ff9f05e7c82": "trek-fx-3-gen-4-lunar-silver",
  "9fc7580e-ff01-4666-9146-0d4d7fb9879b": "trek-madone-sl-6-gen-8-gloss-fury-red-matte-deep-smoke",
  "193bb15b-1d4f-4fe8-ba29-9fc817fb69bd": "trek-marlin-4-gen-3-purple-flip-black-fade",
  "6149a29b-0a91-4f61-a72e-25057750edf2": "trek-marlin-4-gen-3",
  "ee13e41b-c8c9-4ec2-8394-edeaf7ea1270": "trek-marlin-5-gen-3-fury-red",
  "c7a5c901-ae7e-4c69-9b13-82f303df6bf1": "trek-speed-concept-slr-7-emerald-iris-trek-black",
  "56c37897-eebc-40b3-b9b6-4cbf5c9b256f": "wilier-gtr-team-ultegra-disc-red-grey",
};

export function toBikeModelSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function getBikeModelUrl(product: {
  id?: string | null;
  name?: string | null;
  type?: string | null;
}): string | null {
  if (!product || product.type !== "bike") return null;

  if (product.id && product.id in BIKE_MODEL_BY_ID) {
    return `/models/${BIKE_MODEL_BY_ID[product.id]}.glb`;
  }

  if (product.name) {
    const rawSlug = toBikeModelSlug(product.name);
    const slug = BIKE_MODEL_SLUG_ALIASES[rawSlug] ?? rawSlug;
    if (BIKE_MODEL_SLUGS.has(slug)) {
      return `/models/${slug}.glb`;
    }
  }

  return null;
}
