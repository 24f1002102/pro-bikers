// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { getBikeModelUrl } from "@/lib/bikeModels";

const PUBLIC_DIR = path.resolve(__dirname, "../../public");

describe("getBikeModelUrl", () => {
  it("returns .glb URLs for mapped cycle products and verifies files exist on disk", () => {
    const cases = [
      { id: "4313cfca-2b36-4cf6-98b0-2aefa53a0db4", name: "Argon 18 SUM " },
      { id: "f2d689f7-963d-4f53-b41d-ad79941ad9a8", name: "Avanti Giro F2 - Blue" },
      { id: "ec2f4568-feff-4c94-af4e-c31b28ec0587", name: "Cannondale CAAD Optimo 4 (Electric Blue)" },
      { id: "476f5f63-6bd2-4d79-8624-8e8f86eba933", name: "Cannondale SuperSix EVO 3 (Black)" },
      { id: "a90d3670-426a-434f-aaee-cb7ec8f26de0", name: "Cannondale Synapse Carbon 5 (Phoenix Yellow)" },
      { id: "53067733-8a29-4ae8-bb07-a416852c6ff2", name: "Marin Rift Zone 1 2023 (Orange/Blue)" },
      { id: "1f71a3aa-fc39-4468-9c6b-63cf7c49b5c9", name: "Marin Sky Trail 27.5 Red/Charcoal" },
      { id: "349201cb-a1a8-4822-a61a-722121a8d53f", name: "Merida Reacto 4000 (Mineral Gold)" },
      { id: "411740a8-888d-47e9-bab4-c65c2738b58f", name: "Merida Scultura 4000 (Heritage Red/Grey)" },
      { id: "b46e6122-3928-416d-8680-77f1ddbc287b", name: "Polygon Path 3 2026 - Green" },
      { id: "e0ef9f0b-72b3-4e5c-9b1a-405a38d9efa5", name: "Trek Domane AL 2 Gen 4 (Fury Red)" },
      { id: "ecfcb98d-c48c-4a7e-8b13-5da4bd877bf0", name: "Trek Domane AL 5 Gen 4 (Litchen Green)" },
      { id: "419c5a4b-ad83-43b2-875f-ac235599cca7", name: "Trek Dual Sport 3 Gen 5 (Pennyflake)" },
      { id: "8fdb460d-f61f-4bab-96cb-31b65c212ee2", name: "Trek Emonda ALR 5 (Prismatic/Black Prismatic Fade)" },
      { id: "86deecd3-0938-4069-8b5b-8d921b96d292", name: "Trek Emonda SL 5 (Solid Charcoal)" },
      { id: "167442dc-7c63-46e2-862d-8ff9f05e7c82", name: "Trek FX 3 Gen 4 (Lunar Silver)" },
      { id: "9fc7580e-ff01-4666-9146-0d4d7fb9879b", name: "Trek Madone SL 6 Gen 8 (Gloss Fury Red/Matte Deep Smoke)" },
      { id: "193bb15b-1d4f-4fe8-ba29-9fc817fb69bd", name: "Trek Marlin 4 Gen 3 (Purple Flip/Black Fade)" },
      { id: "6149a29b-0a91-4f61-a72e-25057750edf2", name: "Trek Marlin 4 Gen 3" },
      { id: "ee13e41b-c8c9-4ec2-8394-edeaf7ea1270", name: "Trek Marlin 5 Gen 3 (Fury Red)" },
      { id: "c7a5c901-ae7e-4c69-9b13-82f303df6bf1", name: "Trek Speed Concept SLR 7 (Emerald Iris/Trek Black)" },
      { id: "56c37897-eebc-40b3-b9b6-4cbf5c9b256f", name: "Wilier GTR Team Ultegra Disc (Red/Grey)" },
    ];

    for (const c of cases) {
      const byId = getBikeModelUrl({ id: c.id, type: "bike" });
      const byName = getBikeModelUrl({ name: c.name, type: "bike" });
      expect(byId).toMatch(/^\/models\/.+\.glb$/);
      expect(byName).toBe(byId);
      const diskPath = path.join(PUBLIC_DIR, byId!.replace(/^\//, ""));
      expect(fs.existsSync(diskPath)).toBe(true);
    }
  });

  it("returns null for non-bike products (components, apparel, accessories)", () => {
    expect(getBikeModelUrl({ id: "6149a29b-0a91-4f61-a72e-25057750edf2", type: "component" })).toBeNull();
    expect(getBikeModelUrl({ name: "Trek Marlin 4 Gen 3", type: "apparel" })).toBeNull();
    expect(getBikeModelUrl({ name: "Trek Marlin 4 Gen 3", type: "accessory" })).toBeNull();
  });
});
