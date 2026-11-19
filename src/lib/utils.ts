import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getProductBrand(product: { name?: string; brand?: string } | null | undefined): string {
  if (!product) return "";
  const name = product.name || "";
  const nameLower = name.toLowerCase();
  
  // Define standard brands to check in order of checking
  const brandsToCheck = [
    { key: "Argon 18", patterns: ["argon 18", "argon18", "argon"] },
    { key: "Trek", patterns: ["trek"] },
    { key: "Scott", patterns: ["scott"] },
    { key: "Merida", patterns: ["merida"] },
    { key: "Lapierre", patterns: ["lapierre"] },
    { key: "Colnago", patterns: ["colnago"] },
    { key: "Cannondale", patterns: ["cannondale"] },
    { key: "BMC", patterns: ["bmc"] },
    { key: "Cervelo", patterns: ["cervelo", "cervélo"] },
    { key: "Specialized", patterns: ["specialized"] },
    { key: "Wilier", patterns: ["wilier", "willier"] },
    { key: "Polygon", patterns: ["polygon"] },
    { key: "Surly", patterns: ["surly"] },
    { key: "Avanti", patterns: ["avanti"] },
    { key: "Pinarello", patterns: ["pinarello"] },
    { key: "BH", patterns: ["bh"] },
    { key: "Marin", patterns: ["marin"] },
    { key: "Look", patterns: ["look"] },
    { key: "Guerciotti", patterns: ["guerciotti"] },
    { key: "Cipollini", patterns: ["cipollini"] },
    { key: "Bergamont", patterns: ["bergamont"] },
    { key: "Bottachia", patterns: ["bottachia"] },
    { key: "Java", patterns: ["java"] },
    { key: "Giant", patterns: ["giant"] },
    { key: "GT", patterns: ["gt"] },
    { key: "Firefox", patterns: ["firefox"] },
    { key: "Veloce", patterns: ["veloce"] },
    { key: "Shnell", patterns: ["shnell"] },
    { key: "Fantom", patterns: ["fantom"] },
    { key: "Keysto", patterns: ["keysto"] },
    { key: "Schwinn", patterns: ["schwinn"] },
    { key: "Urban", patterns: ["urban"] },
    { key: "Titanium", patterns: ["titanium"] },
    { key: "Corratec", patterns: ["corratec"] }
  ];

  for (const brand of brandsToCheck) {
    if (brand.patterns.some(p => nameLower.includes(p))) {
      return brand.key;
    }
  }

  // Fallback to the product brand field directly
  return product.brand || "";
}
